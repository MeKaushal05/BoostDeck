import { app, Menu, nativeImage, nativeTheme, Tray } from 'electron';
import path from 'node:path';
import type { BoostEngine } from './ops/boost/boostEngine';
import { runExec } from './ops/exec';

export interface BoostTrayController {
  refresh(): Promise<void>;
  destroy(): void;
}

function resolveTrayIconPath(useLightTaskbarIcon: boolean): string {
  const fileName = useLightTaskbarIcon ? 'tray-light.png' : 'tray-dark.png';
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'icons', fileName);
  }
  return path.join(app.getAppPath(), 'resources', 'icons', fileName);
}

async function detectLightTaskbar(): Promise<boolean> {
  if (process.platform !== 'win32') return false;
  try {
    const res = await runExec(
      'reg.exe',
      [
        'query',
        'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize',
        '/v',
        'SystemUsesLightTheme',
      ],
      { allowNonZeroExit: true, timeoutMs: 2500 },
    );
    if (res.exitCode !== 0 || !res.stdout) return false;
    return /SystemUsesLightTheme\s+REG_DWORD\s+0x1\b/i.test(res.stdout);
  } catch {
    return false;
  }
}

export function createBoostTray(options: {
  engine: BoostEngine;
  onShowWindow: () => void;
  onQuit: () => void;
}): BoostTrayController {
  let currentLightTaskbar = false;
  let destroyed = false;
  const tray = new Tray(nativeImage.createFromPath(resolveTrayIconPath(false)));
  tray.setToolTip('BoostDeck');

  const syncIcon = async (): Promise<void> => {
    const isLight = await detectLightTaskbar();
    if (destroyed || isLight === currentLightTaskbar) return;
    currentLightTaskbar = isLight;
    tray.setImage(nativeImage.createFromPath(resolveTrayIconPath(isLight)));
  };

  const refresh = async (): Promise<void> => {
    if (destroyed) return;
    await syncIcon();
    if (destroyed) return;
    const session = await options.engine.getActiveSession().catch(() => null);
    if (destroyed) return;
    const active = Boolean(session?.active);
    tray.setToolTip(active ? 'BoostDeck — Boost active' : 'BoostDeck — Idle');

    const menu = Menu.buildFromTemplate([
      {
        label: 'Show BoostDeck',
        click: () => options.onShowWindow(),
      },
      { type: 'separator' },
      {
        label: active ? 'Boost Active' : 'Boost',
        enabled: !active,
        click: () => {
          void options.engine.applyBoost('manual').then(() => refresh());
        },
      },
      {
        label: 'Restore',
        enabled: active,
        click: () => {
          void options.engine.restoreEverything().then(() => refresh());
        },
      },
      { type: 'separator' },
      {
        label: 'Quit',
        click: () => options.onQuit(),
      },
    ]);
    tray.setContextMenu(menu);
  };

  const onThemeUpdated = (): void => {
    void syncIcon();
  };
  nativeTheme.on('updated', onThemeUpdated);

  tray.on('click', () => options.onShowWindow());
  tray.on('double-click', () => options.onShowWindow());

  void refresh();

  return {
    refresh,
    destroy: () => {
      destroyed = true;
      nativeTheme.removeListener('updated', onThemeUpdated);
      tray.destroy();
    },
  };
}
