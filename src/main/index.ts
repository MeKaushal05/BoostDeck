import { app, BrowserWindow, Notification, session } from 'electron';
import path from 'node:path';
import { checkElevationStatus } from './elevation';
import { createRulesStore } from './ops/background/rulesStore';
import { createAutoBoostWatcher } from './ops/boost/autoBoostWatcher';
import { createBoostEngine } from './ops/boost/boostEngine';
import { createSmartSuggestionsWatcher } from './ops/boost/smartSuggestions';
import { runInternalPowerShell } from './ops/exec';
import { createJournalStore, migrateLegacyJournal } from './ops/journal';
import { getDefaultPrivacyGuard } from './ops/privacyGuard';
import { createSettingsStore } from './ops/settings';
import { createBoostTray, type BoostTrayController } from './tray';
import { createMainWindow } from './window';
import { registerIpcHandlers } from './ipc';

function logDiag(event: string, detail?: Record<string, unknown>): void {
  const payload = detail ? ` ${JSON.stringify(detail)}` : '';
  process.stderr.write(`[boostdeck:${event}]${payload}\n`);
}

async function runStartupSelfTest(win: BrowserWindow): Promise<void> {
  const failures: string[] = [];
  if (app.commandLine.hasSwitch('no-sandbox')) {
    failures.push('no-sandbox switch is active');
  }

  let finished = false;
  let timer: NodeJS.Timeout | null = null;
  const finish = (ok: boolean, info: Record<string, unknown>): void => {
    if (finished) return;
    finished = true;
    if (timer) clearTimeout(timer);
    const line = JSON.stringify({
      ok,
      noSandboxSwitch: app.commandLine.hasSwitch('no-sandbox'),
      ...info,
      failures,
    });
    if (ok) {
      process.stdout.write(`STARTUP_SELFTEST_OK ${line}\n`);
    } else {
      process.stderr.write(`STARTUP_SELFTEST_FAIL ${line}\n`);
    }
    if (!win.isDestroyed()) win.destroy();
    app.exit(ok ? 0 : 1);
  };

  timer = setTimeout(() => {
    failures.push('timeout waiting for renderer load');
    finish(false, {});
  }, 15_000);

  const onChildGone = (_event: Electron.Event, details: Electron.Details) => {
    if (details.reason !== 'clean-exit') {
      failures.push(`child-process-gone:${details.type}:${details.reason}:${details.exitCode}`);
    }
  };
  app.on('child-process-gone', onChildGone);

  win.webContents.on('render-process-gone', (_event, details) => {
    failures.push(`render-process-gone:${details.reason}:${details.exitCode}`);
    finish(false, { reason: details.reason, exitCode: details.exitCode });
  });

  win.webContents.on('did-fail-load', (_event, code, desc, url, isMainFrame) => {
    if (isMainFrame) {
      failures.push(`did-fail-load:${code}:${desc}:${url}`);
      finish(false, { code, desc, url });
    }
  });

  try {
    await loadRenderer(win);
    await waitFrames(win, 500);
    const probe = (await win.webContents.executeJavaScript(
      `(async () => {
        const hasApi = typeof window.boostdeck === 'object' && window.boostdeck !== null && typeof window.boostdeck.app?.getVersion === 'function';
        let version = null;
        let ipcError = null;
        if (hasApi) {
          try {
            version = await window.boostdeck.app.getVersion();
          } catch (err) {
            ipcError = String(err);
          }
        }
        const root = document.getElementById('root');
        const rootChildren = root ? root.childElementCount : 0;
        return { hasApi, version, ipcError, rootChildren };
      })()`,
      true,
    )) as {
      hasApi: boolean;
      version: string | null;
      ipcError: string | null;
      rootChildren: number;
    };

    const appVersion = app.getVersion();
    const versionValue =
      typeof probe.version === 'string'
        ? probe.version
        : (probe.version as { version?: string } | null)?.version;
    const preloadOk = probe.hasApi === true;
    const ipcOk = versionValue === appVersion && probe.ipcError === null;
    const rootMounted = probe.rootChildren > 0;
    if (!preloadOk) failures.push('window.boostdeck missing from sandboxed preload');
    if (!ipcOk) failures.push(`IPC getVersion failed: ${JSON.stringify(probe.version)}`);
    if (!rootMounted) failures.push('renderer root element did not mount');

    finish(failures.length === 0, {
      preloadOk,
      ipcOk,
      rootMounted,
      appVersion,
      rootChildren: probe.rootChildren,
    });
  } catch (err) {
    failures.push(`load-error:${err instanceof Error ? err.message : String(err)}`);
    finish(false, {});
  } finally {
    app.removeListener('child-process-gone', onChildGone);
  }
}

let mainWindow: BrowserWindow | null = null;
let trayController: BoostTrayController | null = null;
let autoBoostWatcherRef: { stop(): void } | null = null;
let smartSuggestionsRef: { stop(): void } | null = null;
let isQuitting = false;

function buildCsp(devUrl: string | undefined): string {
  if (devUrl) {
    let origin = devUrl;
    let wsOrigin = devUrl.replace(/^http/i, 'ws');
    try {
      const parsed = new URL(devUrl);
      origin = parsed.origin;
      wsOrigin = `${parsed.protocol === 'https:' ? 'wss:' : 'ws:'}//${parsed.host}`;
    } catch {
      // Fall back to strict policy if devUrl is invalid.
    }
    return [
      `default-src 'self' ${origin}`,
      `script-src 'self' 'unsafe-inline' ${origin}`,
      `style-src 'self' 'unsafe-inline' ${origin}`,
      `img-src 'self' data: ${origin}`,
      `font-src 'self' data: ${origin}`,
      `connect-src 'self' ${origin} ${wsOrigin}`,
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'none'",
      "frame-ancestors 'none'",
    ].join('; ');
  }

  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
}

function getDevRendererUrl(): string | undefined {
  return !app.isPackaged ? process.env.ELECTRON_RENDERER_URL : undefined;
}

function installCspHeaders(): void {
  const csp = buildCsp(getDevRendererUrl());
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [csp],
      },
    });
  });
}

async function loadRenderer(win: BrowserWindow, hash = ''): Promise<void> {
  const devUrl = getDevRendererUrl();
  if (devUrl) {
    const target = hash ? `${devUrl}#${hash}` : devUrl;
    await win.loadURL(target);
  } else {
    await win.loadFile(path.join(__dirname, '../renderer/index.html'), {
      hash: hash || undefined,
    });
  }
}

async function waitFrames(win: BrowserWindow, ms = 250): Promise<void> {
  await win.webContents.executeJavaScript(
    'document.fonts.ready.then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))',
  );
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function writeCapturePng(outDir: string, fileName: string, data: Buffer): Promise<void> {
  await getDefaultPrivacyGuard().writeFile(path.join(outDir, fileName), data, {
    ensureParentDir: true,
  });
}

async function runGateACapture(outDir: string): Promise<void> {
  const views = [
    { id: 'design-system', hash: '/preview/design-system' },
    { id: 'boost', hash: '/preview/boost' },
    { id: 'background', hash: '/preview/background' },
  ];
  const themes: Array<'dark' | 'light'> = ['dark', 'light'];
  const sizes = [
    { width: 1100, height: 720, label: '1100x720' },
    { width: 960, height: 620, label: '960x620' },
  ];

  const win = createMainWindow({
    width: 1100,
    height: 720,
    show: false,
    paintWhenInitiallyHidden: true,
  });
  mainWindow = win;
  await loadRenderer(win);

  const navigateHash = async (hash: string) => {
    await win.webContents.executeJavaScript(`
      window.location.hash = ${JSON.stringify(hash)};
      document.querySelector('main')?.scrollTo(0, 0);
    `);
    await waitFrames(win, 180);
  };

  for (const size of sizes) {
    win.setContentSize(size.width, size.height);
    for (const theme of themes) {
      for (const view of views) {
        await navigateHash(`${view.hash}?theme=${theme}&capture=1`);
        const image = await win.webContents.capturePage();
        const fileName = `${view.id}_${theme}_${size.label}.png`;
        await writeCapturePng(outDir, fileName, image.toPNG());
      }
    }
  }

  win.setContentSize(1100, 720);
  for (const theme of themes) {
    await navigateHash(`/preview/boost?theme=${theme}&state=active&capture=1`);
    const image = await win.webContents.capturePage();
    await writeCapturePng(outDir, `boost-active_${theme}_1100x720.png`, image.toPNG());
  }
  await navigateHash('/preview/design-system?theme=dark&capture=1');
  await win.webContents.executeJavaScript(
    "const m = document.querySelector('main'); if (m) m.scrollTop = m.scrollHeight;",
  );
  await waitFrames(win, 150);
  await writeCapturePng(
    outDir,
    'design-system-bottom_dark_1100x720.png',
    (await win.webContents.capturePage()).toPNG(),
  );

  win.destroy();
  app.quit();
}

async function runShellCapture(outDir: string): Promise<void> {
  const win = createMainWindow({
    width: 1100,
    height: 720,
    show: false,
    paintWhenInitiallyHidden: true,
  });
  mainWindow = win;
  await loadRenderer(win);
  await waitFrames(win, 400);

  const navigateHash = async (hash: string) => {
    await win.webContents.executeJavaScript(`
      window.location.hash = ${JSON.stringify(hash)};
      document.querySelector('main')?.scrollTo(0, 0);
    `);
    await waitFrames(win, 260);
  };

  const sizes = [
    { width: 1100, height: 720, label: '1100x720' },
    { width: 960, height: 620, label: '960x620' },
  ];
  const themes: Array<'dark' | 'light'> = ['dark', 'light'];
  const routes: Array<[string, string]> = [
    ['boost', '/'],
    ['background', '/background'],
    ['clean', '/clean'],
    ['tweaks', '/tweaks'],
    ['diagnose', '/diagnose'],
    ['vault', '/vault'],
    ['storage', '/storage'],
    ['arcade', '/arcade'],
    ['library', '/library'],
    ['fix', '/fix'],
    ['settings', '/settings'],
  ];

  for (const size of sizes) {
    win.setContentSize(size.width, size.height);
    for (const theme of themes) {
      for (const [label, route] of routes) {
        await navigateHash(`${route}?theme=${theme}&capture=1`);
        if (label === 'boost' || label === 'background' || label === 'tweaks') {
          await waitFrames(win, 1000);
        }
        const fileName = `polish-${label}_${theme}_${size.label}.png`;
        await writeCapturePng(outDir, fileName, (await win.webContents.capturePage()).toPNG());
      }
    }
  }

  win.destroy();
  app.quit();
}

const singleInstanceLock = app.requestSingleInstanceLock();
if (!singleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.on('before-quit', () => {
    isQuitting = true;
    autoBoostWatcherRef?.stop();
    autoBoostWatcherRef = null;
    smartSuggestionsRef?.stop();
    smartSuggestionsRef = null;
    trayController?.destroy();
    trayController = null;
  });

  app.on('child-process-gone', (_event, details) => {
    if (details.reason !== 'clean-exit') {
      logDiag('child-process-gone', {
        type: details.type,
        reason: details.reason,
        exitCode: details.exitCode,
        name: details.name,
      });
    }
  });

  app.whenReady().then(async () => {
    installCspHeaders();

    const isStartupSelfTest = process.argv.includes('--startup-selftest');
    const isRestoreAndQuit = process.argv.includes('--restore-and-quit');
    const skipAutoElevate =
      process.platform !== 'win32' ||
      !app.isPackaged ||
      isStartupSelfTest ||
      isRestoreAndQuit ||
      process.env.BOOSTDECK_DRY_RUN === '1' ||
      process.argv.includes('--no-elevate') ||
      process.argv.includes('--elevated-attempted');

    // Keep the PE manifest asInvoker so Chromium's sandbox broker can spawn
    // restricted renderer tokens; self-elevate interactively via ShellExecute "runas".
    if (!skipAutoElevate) {
      const elev = await checkElevationStatus().catch(() => ({
        isAdmin: false,
        checkedBy: 'unknown' as const,
      }));
      if (!elev.isAdmin) {
        app.releaseSingleInstanceLock();
        try {
          const res = await runInternalPowerShell('relaunchSelfElevated', {
            timeoutMs: 60_000,
            env: { BOOSTDECK_SELF_EXE: process.execPath },
          });
          if (res.stdout.includes('ELEVATE_OK')) {
            app.exit(0);
            return;
          }
        } catch (err) {
          logDiag('self-elevate-skipped', {
            reason: err instanceof Error ? err.message : String(err),
          });
          app.requestSingleInstanceLock();
        }
      }
    }

    const journal = createJournalStore();
    if (
      !isStartupSelfTest &&
      process.platform === 'win32' &&
      process.env.BOOSTDECK_DRY_RUN !== '1' &&
      process.env.APPDATA
    ) {
      const legacyJournalPath = path.join(process.env.APPDATA, 'BoostDeck', 'journal.json');
      await migrateLegacyJournal(legacyJournalPath, journal).catch(() => undefined);
    }
    const rulesStore = createRulesStore();
    const settingsStore = createSettingsStore();
    const boostEngine = createBoostEngine({
      journal,
      rulesStore,
      settingsStore,
      onStateChanged: () => {
        void trayController?.refresh();
      },
    });

    registerIpcHandlers(() => mainWindow, { boostEngine, journal, rulesStore, settingsStore });

    // Support safe NSIS uninstaller "--restore-and-quit" flow without opening the UI.
    // Exit 0 only when Restore everything completed cleanly and no pending journal entries remain.
    if (isRestoreAndQuit) {
      let exitCode = 1;
      try {
        const res = await boostEngine.restoreEverything({ force: false });
        const remaining = await journal.listPending();
        if (
          res.status === 'restored' &&
          res.conflictCount === 0 &&
          res.failedCount === 0 &&
          remaining.length === 0
        ) {
          exitCode = 0;
        } else {
          exitCode = 2;
          logDiag('restore-and-quit-incomplete', {
            status: res.status,
            conflictCount: res.status === 'restored' ? res.conflictCount : undefined,
            failedCount: res.status === 'restored' ? res.failedCount : undefined,
            remainingPending: remaining.length,
          });
        }
      } catch (err) {
        exitCode = 1;
        logDiag('restore-and-quit-error', {
          error: err instanceof Error ? err.message : String(err),
        });
      } finally {
        app.exit(exitCode);
      }
      return;
    }

    if (isStartupSelfTest) {
      mainWindow = createMainWindow({ show: false });
      await runStartupSelfTest(mainWindow);
      return;
    }

    const captureDir = !app.isPackaged ? process.env.BOOSTDECK_CAPTURE_DIR : undefined;
    if (captureDir) {
      if (process.env.BOOSTDECK_CAPTURE_SHELL === '1') {
        await runShellCapture(captureDir);
      } else {
        await runGateACapture(captureDir);
      }
      return;
    }

    const showMainWindow = () => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    };

    mainWindow = createMainWindow();
    let showFallbackTimer: NodeJS.Timeout | null = null;
    const clearShowFallback = () => {
      if (showFallbackTimer) {
        clearTimeout(showFallbackTimer);
        showFallbackTimer = null;
      }
    };
    const revealWindow = () => {
      clearShowFallback();
      if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
        mainWindow.show();
      }
    };
    mainWindow.once('ready-to-show', revealWindow);
    mainWindow.webContents.once('did-finish-load', () => {
      if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
        showFallbackTimer = setTimeout(revealWindow, 1000);
      }
    });
    const initialSettings = await settingsStore.load().catch(() => null);
    let minimizeToTrayPref = initialSettings?.minimizeToTray !== false;
    mainWindow.on('close', (event) => {
      if (isQuitting) return;
      if (trayController && minimizeToTrayPref) {
        event.preventDefault();
        mainWindow?.hide();
        void settingsStore.load().then((s) => {
          minimizeToTrayPref = s.minimizeToTray;
        });
      }
    });
    mainWindow.on('closed', () => {
      clearShowFallback();
      mainWindow = null;
    });

    trayController = createBoostTray({
      engine: boostEngine,
      onShowWindow: showMainWindow,
      onQuit: () => {
        isQuitting = true;
        app.quit();
      },
    });

    const autoBoost = createAutoBoostWatcher({
      engine: boostEngine,
      settingsStore,
      onEvent: (evt) => {
        if (Notification.isSupported()) {
          new Notification({
            title: evt.type === 'auto-boosted' ? 'Boost started' : 'Settings restored',
            body:
              evt.type === 'auto-boosted'
                ? `Detected ${evt.gameExe}. Boost checklist applied.`
                : `${evt.gameExe} closed. Previous settings restored.`,
          }).show();
        }
      },
    });
    autoBoost.start();
    autoBoostWatcherRef = autoBoost;

    const suggestions = createSmartSuggestionsWatcher({
      settingsStore,
      notify: (suggestion) => {
        if (Notification.isSupported()) {
          new Notification({
            title: suggestion.title,
            body: suggestion.body,
          }).show();
        }
      },
    });
    suggestions.start();
    smartSuggestionsRef = suggestions;

    mainWindow.webContents.on('render-process-gone', (_event, details) => {
      logDiag('render-process-gone', {
        reason: details.reason,
        exitCode: details.exitCode,
      });
    });
    mainWindow.webContents.on('did-fail-load', (_event, code, desc, url, isMainFrame) => {
      if (isMainFrame) {
        logDiag('did-fail-load', { code, desc, url });
      }
    });

    try {
      await loadRenderer(mainWindow);
    } catch (err) {
      logDiag('load-renderer-failed', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
