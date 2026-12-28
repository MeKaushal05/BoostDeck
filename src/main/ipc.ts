import { app, dialog, ipcMain, shell, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import {
  IPC_CHANNELS,
  type AppVersionInfo,
  type BackgroundRule,
  type BoostChecklistPrefsDto,
  type BoostSettingsDto,
  type GameLibraryEntryDto,
  type GamePriorityLevelDto,
  type SetBulkRuleResultDto,
  type SetRuleResultDto,
  type TweakIdDto,
} from '@shared/ipc';
import { checkElevationStatus } from './elevation';
import { checkAccountContext } from './ops/accountCheck';
import { detectActiveGameExes, listRunningProcesses } from './ops/background/processes';
import { buildRulesPreview } from './ops/background/rulesEngine';
import { createRulesStore, LockedItemError, type RulesStore } from './ops/background/rulesStore';
import { listWindowsServices } from './ops/background/services';
import { listStartupItems, toggleStartupItem } from './ops/background/startup';
import { createBoostEngine, type BoostEngine } from './ops/boost/boostEngine';
import { executeClean } from './ops/cleaners/cleaner';
import { createCleanLogStore } from './ops/cleaners/cleanLog';
import { scanCleaners, type InternalCleanScanSnapshot } from './ops/cleaners/scanner';
import { gatherPcHealth } from './ops/diagnose/health';
import {
  createNetworkPrefsStore,
  flushDnsCache,
  getConnectionsForPid,
  isValidHttpsStatusUrl,
  pingHost,
  resetWinsockStack,
  type NetworkPrefsFile,
} from './ops/diagnose/network';
import crypto from 'node:crypto';
import path from 'node:path';
import { createArcadeStore } from './ops/arcadeStore';
import { fetchDiscoverFeed, isValidDiscoverUrl } from './ops/discover';
import { detectAllGames } from './ops/games/detectors';
import { buildUninstallAction, measureGameStorage } from './ops/games/storage';
import { runFixRecipe } from './ops/games/fixerEngine';
import { ALLOWED_SETTINGS_URIS, loadBundledFixRecipes } from './ops/games/fixerLoader';
import {
  launchGameWithPriority,
  listSavedPriorities,
  removePermanentPriority,
  setPermanentPriority,
} from './ops/games/priority';
import { createGamesProfileStore } from './ops/games/profileStore';
import { applySmartBalanceCycle } from './ops/games/smartBalance';
import { isAllowedLauncherUri, type DetectedGame, type GameProfileRecord } from './ops/games/types';
import { createJournalStore, type JournalStore } from './ops/journal';
import { revertAllAnyPending, revertAnyJournalEntry } from './ops/journalDispatcher';
import { createPrivacyGuard, getDefaultPrivacyGuard } from './ops/privacyGuard';
import { createRestorePoint } from './ops/restorePoint';
import { createSettingsStore, type SettingsStore } from './ops/settings';
import { applyTweakWithJournal, listTweaks } from './ops/tweaks';
import {
  createVaultBackup,
  createVaultStore,
  executeVaultRestore,
  previewVaultRestore,
  resolveVaultBackupsRoot,
} from './ops/vault/vaultEngine';

const VALID_TWEAK_IDS = new Set<string>([
  'game-mode',
  'pointer-precision',
  'pause-notifications',
  'hags',
  'game-dvr',
  'game-bar-shortcut',
  'power-plan',
]);
const VALID_BG_RULES = new Set<string>([
  'leave',
  'lower_priority',
  'close_reopen',
  'keep_off_startup',
]);

function assertTrustedSender(
  event: IpcMainInvokeEvent,
  getMainWindow: () => BrowserWindow | null,
): BrowserWindow {
  const win = getMainWindow();
  if (
    !win ||
    win.isDestroyed() ||
    event.sender.id !== win.webContents.id ||
    !event.senderFrame ||
    event.senderFrame !== win.webContents.mainFrame
  ) {
    throw new Error('Rejected IPC call from untrusted sender.');
  }
  const frameUrl = event.senderFrame.url;
  if (frameUrl) {
    const devUrl = !app.isPackaged ? process.env.ELECTRON_RENDERER_URL : undefined;
    let allowed = false;
    try {
      const parsed = new URL(frameUrl);
      if (parsed.protocol === 'file:') {
        allowed = true;
      } else if (devUrl && parsed.origin === new URL(devUrl).origin) {
        allowed = true;
      }
    } catch {
      allowed = false;
    }
    if (!allowed) {
      throw new Error('Rejected IPC call from untrusted origin.');
    }
  }
  return win;
}

export interface BackgroundIpcDeps {
  rulesStore?: RulesStore;
  journal?: JournalStore;
  activeGamesProvider?: () => Promise<string[]>;
}

/**
 * Direct-callable rule mutators reused by IPC handlers and unit tests
 * to guarantee locked items can never be altered even bypassing the UI.
 */
export async function handleSetBackgroundRule(
  exe: unknown,
  rule: unknown,
  displayName: unknown,
  deps: BackgroundIpcDeps = {},
): Promise<SetRuleResultDto> {
  if (typeof exe !== 'string' || exe.trim().length === 0) {
    return { status: 'error', message: 'Invalid process name.' };
  }
  if (typeof rule !== 'string' || !VALID_BG_RULES.has(rule)) {
    return { status: 'error', message: `Invalid rule: ${String(rule)}` };
  }
  const rulesStore = deps.rulesStore ?? createRulesStore();
  const activeGames = deps.activeGamesProvider
    ? await deps.activeGamesProvider()
    : await detectActiveGameExes().catch(() => []);
  try {
    const saved = await rulesStore.setRule({
      exe,
      rule: rule as BackgroundRule,
      displayName: typeof displayName === 'string' ? displayName : undefined,
      activeGameExes: new Set(activeGames),
    });
    const key = exe.trim().toLowerCase().split(/[/\\]/).pop() ?? exe.trim().toLowerCase();
    const entry = saved.rules[key];
    return {
      status: 'saved',
      exe: key,
      rule: entry?.rule ?? 'leave',
      forceClose: Boolean(entry?.forceClose),
    };
  } catch (err) {
    if (err instanceof LockedItemError) {
      return { status: 'locked', exe: err.exeKey, message: err.message };
    }
    return { status: 'error', message: err instanceof Error ? err.message : String(err) };
  }
}

export async function handleSetBulkBackgroundRule(
  exes: unknown,
  rule: unknown,
  deps: BackgroundIpcDeps = {},
): Promise<SetBulkRuleResultDto> {
  if (!Array.isArray(exes) || exes.some((x) => typeof x !== 'string')) {
    return { status: 'error', message: 'Invalid process list.' };
  }
  if (typeof rule !== 'string' || !VALID_BG_RULES.has(rule)) {
    return { status: 'error', message: `Invalid rule: ${String(rule)}` };
  }
  const rulesStore = deps.rulesStore ?? createRulesStore();
  const activeGames = deps.activeGamesProvider
    ? await deps.activeGamesProvider()
    : await detectActiveGameExes().catch(() => []);
  try {
    const result = await rulesStore.setBulkRule({
      exes: exes as string[],
      rule: rule as BackgroundRule,
      activeGameExes: new Set(activeGames),
    });
    return {
      status: 'saved',
      updated: result.updated,
      skippedLocked: result.skippedLocked,
    };
  } catch (err) {
    return { status: 'error', message: err instanceof Error ? err.message : String(err) };
  }
}

export async function handleSetForceClose(
  exe: unknown,
  forceClose: unknown,
  deps: BackgroundIpcDeps = {},
): Promise<SetRuleResultDto> {
  if (typeof exe !== 'string' || exe.trim().length === 0) {
    return { status: 'error', message: 'Invalid process name.' };
  }
  if (typeof forceClose !== 'boolean') {
    return { status: 'error', message: 'Invalid force-close flag.' };
  }
  const rulesStore = deps.rulesStore ?? createRulesStore();
  try {
    const saved = await rulesStore.setForceClose({ exe, forceClose });
    const key = exe.trim().toLowerCase().split(/[/\\]/).pop() ?? exe.trim().toLowerCase();
    const entry = saved.rules[key];
    return {
      status: 'saved',
      exe: key,
      rule: entry?.rule ?? 'leave',
      forceClose: Boolean(entry?.forceClose),
    };
  } catch (err) {
    if (err instanceof LockedItemError) {
      return { status: 'locked', exe: err.exeKey, message: err.message };
    }
    return { status: 'error', message: err instanceof Error ? err.message : String(err) };
  }
}

export function registerIpcHandlers(
  getMainWindow: () => BrowserWindow | null,
  options: {
    boostEngine?: BoostEngine;
    journal?: JournalStore;
    rulesStore?: RulesStore;
    settingsStore?: SettingsStore;
  } = {},
): void {
  const journal = options.journal ?? createJournalStore();
  const rulesStore = options.rulesStore ?? createRulesStore();
  const settingsStore = options.settingsStore ?? createSettingsStore();
  const boostEngine =
    options.boostEngine ?? createBoostEngine({ journal, rulesStore, settingsStore });
  const cleanLogStore = createCleanLogStore();
  const gamesStore = createGamesProfileStore();
  const networkPrefsStore = createNetworkPrefsStore();
  const vaultStore = createVaultStore();
  const arcadeStore = createArcadeStore();
  const privacyGuard = getDefaultPrivacyGuard();
  let lastCleanScan: InternalCleanScanSnapshot | null = null;
  let lastDetectedMap = new Map<string, DetectedGame>();

  const toLibraryDto = (
    profile: GameProfileRecord,
    hiddenSet: ReadonlySet<string>,
  ): GameLibraryEntryDto => ({
    ...profile,
    hidden: hiddenSet.has(profile.id),
  });

  const buildLibraryResponse = async () => {
    const [detected, store] = await Promise.all([detectAllGames(), gamesStore.load()]);
    lastDetectedMap = new Map(detected.games.map((g) => [g.id, g]));
    const hiddenSet = new Set(store.hiddenIds);
    const merged: GameLibraryEntryDto[] = [];

    for (const d of detected.games) {
      const saved = store.profiles[d.id];
      const entry: GameProfileRecord = saved
        ? {
            ...d,
            ...saved,
            // Refresh live install/URI hints from detector while keeping user preferences.
            installDir: d.installDir || saved.installDir,
            exePath: saved.exePath || d.exePath,
            exeName: saved.exeName || d.exeName,
            launchUri: d.launchUri || saved.launchUri,
            verifyUri: d.verifyUri || saved.verifyUri,
            antiCheatHint: d.antiCheatHint || saved.antiCheatHint,
            antiCheatReason: d.antiCheatReason || saved.antiCheatReason,
          }
        : {
            ...d,
            priority: 'normal',
            boostOnLaunch: false,
            smartBalance: false,
            pinned: false,
            sortOrder: 9999,
          };
      merged.push(toLibraryDto(entry, hiddenSet));
    }

    for (const p of Object.values(store.profiles)) {
      if (p.isManual && !lastDetectedMap.has(p.id)) {
        merged.push(toLibraryDto(p, hiddenSet));
      }
    }

    merged.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      return a.name.localeCompare(b.name);
    });

    return {
      games: merged,
      launchers: detected.launchers,
      hiddenCount: merged.filter((g) => g.hidden).length,
    };
  };

  ipcMain.handle(IPC_CHANNELS.APP_GET_VERSION, (event): AppVersionInfo => {
    assertTrustedSender(event, getMainWindow);
    return {
      version: app.getVersion(),
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      platform: `${process.platform}-${process.arch}`,
    };
  });

  ipcMain.handle(IPC_CHANNELS.APP_GET_ELEVATION, async (event) => {
    assertTrustedSender(event, getMainWindow);
    return checkElevationStatus();
  });

  ipcMain.handle(IPC_CHANNELS.APP_GET_ACCOUNT_CONTEXT, async (event) => {
    assertTrustedSender(event, getMainWindow);
    const ctx = await checkAccountContext();
    return {
      currentUser: ctx.currentUser,
      interactiveUsers: ctx.interactiveUsers,
      mismatch: ctx.mismatch,
      reason: ctx.reason,
    };
  });

  ipcMain.handle(IPC_CHANNELS.TWEAKS_LIST, async (event) => {
    assertTrustedSender(event, getMainWindow);
    return listTweaks(journal);
  });

  ipcMain.handle(IPC_CHANNELS.TWEAKS_APPLY, async (event, id: unknown) => {
    assertTrustedSender(event, getMainWindow);
    if (typeof id !== 'string' || !VALID_TWEAK_IDS.has(id)) {
      return { status: 'error', message: `Invalid tweak ID: ${String(id)}` };
    }
    const elev = await checkElevationStatus();
    return applyTweakWithJournal(id as TweakIdDto, { journal, isAdmin: elev.isAdmin });
  });

  ipcMain.handle(
    IPC_CHANNELS.TWEAKS_REVERT,
    async (event, entryId: unknown, options?: { force?: unknown }) => {
      assertTrustedSender(event, getMainWindow);
      if (typeof entryId !== 'string' || entryId.length === 0) {
        return { status: 'error', message: 'Invalid journal entry ID.' };
      }
      return revertAnyJournalEntry(entryId, {
        journal,
        force: options?.force === true,
      });
    },
  );

  ipcMain.handle(IPC_CHANNELS.JOURNAL_LIST_PENDING, async (event) => {
    assertTrustedSender(event, getMainWindow);
    await journal.expirePostRebootEntries();
    const snapshot = await journal.load();
    const persistent = await journal.listPending({ persistentOnly: true });
    const items = persistent.map((e) => ({
      id: e.id,
      kind: e.kind,
      subjectId: e.subjectId,
      label: e.label,
      timestamp: e.timestamp,
      status: e.status as 'pending' | 'failed',
      lastError: e.lastError,
    }));
    return {
      items,
      recoveredFromCorruptFile: snapshot.recoveredFromCorruptFile,
    };
  });

  ipcMain.handle(IPC_CHANNELS.JOURNAL_LIST_ALL, async (event) => {
    assertTrustedSender(event, getMainWindow);
    await journal.expirePostRebootEntries();
    const snapshot = await journal.load();
    return {
      items: [...snapshot.entries].reverse().map((e) => ({
        id: e.id,
        kind: e.kind,
        subjectId: e.subjectId,
        label: e.label,
        timestamp: e.timestamp,
        status: e.status,
        revertedAt: e.revertedAt,
        expiredReason: e.expiredReason,
        lastError: e.lastError,
      })),
      recoveredFromCorruptFile: snapshot.recoveredFromCorruptFile,
    };
  });

  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET, async (event) => {
    assertTrustedSender(event, getMainWindow);
    return settingsStore.load();
  });

  ipcMain.handle(IPC_CHANNELS.SETTINGS_UPDATE, async (event, patch: unknown) => {
    assertTrustedSender(event, getMainWindow);
    if (!patch || typeof patch !== 'object') return settingsStore.load();
    return settingsStore.update(patch as Partial<Omit<BoostSettingsDto, 'schemaVersion'>>);
  });

  ipcMain.handle(IPC_CHANNELS.RESTORE_POINT_CREATE, async (event, description?: unknown) => {
    assertTrustedSender(event, getMainWindow);
    return createRestorePoint(
      typeof description === 'string' ? description : 'BoostDeck Manual Backup',
    );
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_LOAD, async (event) => {
    assertTrustedSender(event, getMainWindow);
    return vaultStore.load();
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_PICK_FOLDER, async (event, title?: unknown) => {
    const win = assertTrustedSender(event, getMainWindow);
    const picked = await dialog.showOpenDialog(win, {
      title: typeof title === 'string' ? title : 'Select folder',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (picked.canceled || picked.filePaths.length === 0) return null;
    return picked.filePaths[0];
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_SET_DEST, async (event, dirPath: unknown) => {
    assertTrustedSender(event, getMainWindow);
    const current = await vaultStore.load();
    if (typeof dirPath !== 'string' || !dirPath.trim()) {
      return { ok: false, message: 'Destination folder is required.', store: current };
    }
    const backupsRoot = resolveVaultBackupsRoot(dirPath);
    const scoped = createPrivacyGuard({ vaultApprovedDestinations: [backupsRoot] });
    const check = await scoped.checkPath(backupsRoot, 'write');
    if (!check.allowed) {
      return {
        ok: false,
        message: check.reason ?? 'Selected destination is blocked for security.',
        store: current,
      };
    }
    const updated = await vaultStore.save({ ...current, destinationRoot: path.resolve(dirPath) });
    return { ok: true, store: updated };
  });

  ipcMain.handle(
    IPC_CHANNELS.VAULT_ADD_SOURCE,
    async (event, label: unknown, sourcePath: unknown) => {
      assertTrustedSender(event, getMainWindow);
      const current = await vaultStore.load();
      if (
        typeof label !== 'string' ||
        !label.trim() ||
        typeof sourcePath !== 'string' ||
        !sourcePath.trim()
      ) {
        return { ok: false, message: 'Label and source folder are required.', store: current };
      }
      const resolved = path.resolve(sourcePath);
      const scoped = createPrivacyGuard({ vaultApprovedSources: [resolved] });
      const check = await scoped.checkPath(resolved, 'copy');
      if (!check.allowed) {
        return {
          ok: false,
          message: check.reason ?? 'Selected source folder is permanently protected.',
          store: current,
        };
      }
      const next = await vaultStore.save({
        ...current,
        savedSources: [
          ...current.savedSources,
          { id: crypto.randomUUID(), label: label.trim().slice(0, 64), sourcePath: resolved },
        ],
      });
      return { ok: true, store: next };
    },
  );

  ipcMain.handle(IPC_CHANNELS.VAULT_REMOVE_SOURCE, async (event, id: unknown) => {
    assertTrustedSender(event, getMainWindow);
    const current = await vaultStore.load();
    if (typeof id !== 'string' || !id.trim()) {
      return current;
    }
    return vaultStore.save({
      ...current,
      savedSources: current.savedSources.filter((s) => s.id !== id),
    });
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_BACKUP, async (event, sourceId: unknown) => {
    assertTrustedSender(event, getMainWindow);
    const current = await vaultStore.load();
    if (typeof sourceId !== 'string' || !sourceId.trim()) {
      return { ok: false, message: 'Invalid backup source ID.', store: current };
    }
    if (!current.destinationRoot) {
      return { ok: false, message: 'Pick a backup destination folder first.', store: current };
    }
    const src = current.savedSources.find((s) => s.id === sourceId);
    if (!src) {
      return { ok: false, message: 'Saved source not found.', store: current };
    }
    try {
      const out = await createVaultBackup({
        label: src.label,
        sourceDir: src.sourcePath,
        destinationDir: current.destinationRoot,
      });
      const updated = await vaultStore.save({
        ...current,
        backups: [out.summary, ...current.backups],
      });
      return {
        ok: true,
        message: `Backed up ${out.summary.fileCount} file(s) to ${out.summary.backupDir}.`,
        cloudWarning: out.cloudWarning,
        store: updated,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : String(err),
        store: current,
      };
    }
  });

  ipcMain.handle(
    IPC_CHANNELS.VAULT_PREVIEW_RESTORE,
    async (event, backupDir: unknown, targetDir: unknown) => {
      assertTrustedSender(event, getMainWindow);
      if (typeof backupDir !== 'string' || typeof targetDir !== 'string' || !targetDir.trim()) {
        return { ok: false, message: 'Pick a target folder for restore first.' };
      }
      try {
        const preview = await previewVaultRestore({ backupDir, targetDir });
        return { ok: true, preview };
      } catch (err) {
        return { ok: false, message: err instanceof Error ? err.message : String(err) };
      }
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.VAULT_EXECUTE_RESTORE,
    async (
      event,
      backupDir: unknown,
      targetDir: unknown,
      confirmed: unknown,
      createSafetyCopy?: unknown,
    ) => {
      assertTrustedSender(event, getMainWindow);
      const current = await vaultStore.load();
      if (typeof backupDir !== 'string' || typeof targetDir !== 'string' || confirmed !== true) {
        return {
          ok: false,
          message: 'Restore requires selecting a target folder and confirming the preview.',
          store: current,
        };
      }
      try {
        const res = await executeVaultRestore({
          backupDir,
          targetDir,
          confirmed: true,
          createSafetyCopy: createSafetyCopy !== false,
        });
        return { ok: true, message: res.message, store: current };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : String(err),
          store: current,
        };
      }
    },
  );

  ipcMain.handle(IPC_CHANNELS.STORAGE_SCAN, async (event) => {
    assertTrustedSender(event, getMainWindow);
    const detected = await detectAllGames();
    lastDetectedMap = new Map(detected.games.map((g) => [g.id, g]));
    return measureGameStorage(detected.games);
  });

  ipcMain.handle(IPC_CHANNELS.STORAGE_UNINSTALL, async (event, gameId: unknown) => {
    assertTrustedSender(event, getMainWindow);
    if (typeof gameId !== 'string') return { ok: false, message: 'Invalid game ID.' };
    const game = lastDetectedMap.get(gameId);
    if (!game) {
      return { ok: false, message: 'Game not found. Refresh storage first.' };
    }
    const action = buildUninstallAction(game);
    if (!action.uninstallUri) {
      return { ok: false, message: 'No uninstall flow available for this launcher.' };
    }
    if (
      !isAllowedLauncherUri(action.uninstallUri) &&
      !ALLOWED_SETTINGS_URIS.has(action.uninstallUri)
    ) {
      return { ok: false, message: 'Disallowed uninstall URI.' };
    }
    await shell.openExternal(action.uninstallUri);
    return {
      ok: true,
      message:
        action.uninstallMethod === 'steam-uri'
          ? `Opened Steam uninstall dialog for ${game.name}.`
          : 'Opened Windows Installed apps to uninstall via the launcher.',
    };
  });

  ipcMain.handle(IPC_CHANNELS.ARCADE_LOAD, async (event) => {
    assertTrustedSender(event, getMainWindow);
    return arcadeStore.load();
  });

  ipcMain.handle(IPC_CHANNELS.ARCADE_SAVE, async (event, state: unknown) => {
    assertTrustedSender(event, getMainWindow);
    if (!state || typeof state !== 'object') return arcadeStore.load();
    return arcadeStore.save(state as Parameters<typeof arcadeStore.save>[0]);
  });

  ipcMain.handle(IPC_CHANNELS.DISCOVER_FETCH, async (event, enabled: unknown) => {
    assertTrustedSender(event, getMainWindow);
    return fetchDiscoverFeed({ enabled: enabled === true });
  });

  ipcMain.handle(IPC_CHANNELS.DISCOVER_OPEN_URL, async (event, url: unknown) => {
    assertTrustedSender(event, getMainWindow);
    if (typeof url !== 'string' || !isValidDiscoverUrl(url)) {
      return { ok: false, message: 'Only valid https:// URLs can be opened.' };
    }
    await shell.openExternal(new URL(url.trim()).href);
    return { ok: true };
  });

  ipcMain.handle(IPC_CHANNELS.JOURNAL_REVERT_ALL, async (event, options?: { force?: unknown }) => {
    assertTrustedSender(event, getMainWindow);
    const result = await revertAllAnyPending({
      journal,
      force: options?.force === true,
    });
    if (result.conflicts.length === 0 && result.failed.length === 0) {
      await boostEngine.restoreEverything({
        force: options?.force === true,
        skipJournalRevert: true,
      });
    }
    return result;
  });

  // Background Manager IPC handlers
  ipcMain.handle(IPC_CHANNELS.BG_LIST_PROCESSES, async (event) => {
    assertTrustedSender(event, getMainWindow);
    const rules = await rulesStore.load();
    return listRunningProcesses(rules);
  });

  ipcMain.handle(IPC_CHANNELS.BG_GET_RULES, async (event) => {
    assertTrustedSender(event, getMainWindow);
    const rules = await rulesStore.load();
    return rules.rules;
  });

  ipcMain.handle(
    IPC_CHANNELS.BG_SET_RULE,
    async (event, exe: unknown, rule: unknown, displayName?: unknown) => {
      assertTrustedSender(event, getMainWindow);
      return handleSetBackgroundRule(exe, rule, displayName, { rulesStore, journal });
    },
  );

  ipcMain.handle(IPC_CHANNELS.BG_SET_BULK_RULE, async (event, exes: unknown, rule: unknown) => {
    assertTrustedSender(event, getMainWindow);
    return handleSetBulkBackgroundRule(exes, rule, { rulesStore, journal });
  });

  ipcMain.handle(
    IPC_CHANNELS.BG_SET_FORCE_CLOSE,
    async (event, exe: unknown, forceClose: unknown) => {
      assertTrustedSender(event, getMainWindow);
      return handleSetForceClose(exe, forceClose, { rulesStore, journal });
    },
  );

  ipcMain.handle(IPC_CHANNELS.BG_PREVIEW_RULES, async (event) => {
    assertTrustedSender(event, getMainWindow);
    const rules = await rulesStore.load();
    const procs = await listRunningProcesses(rules);
    return buildRulesPreview(procs, rules);
  });

  ipcMain.handle(IPC_CHANNELS.BG_LIST_STARTUP, async (event) => {
    assertTrustedSender(event, getMainWindow);
    return listStartupItems();
  });

  ipcMain.handle(IPC_CHANNELS.BG_TOGGLE_STARTUP, async (event, id: unknown, enabled: unknown) => {
    assertTrustedSender(event, getMainWindow);
    if (typeof id !== 'string' || typeof enabled !== 'boolean') {
      return { status: 'error', message: 'Invalid startup toggle arguments.' };
    }
    return toggleStartupItem(id, enabled, { journal });
  });

  ipcMain.handle(IPC_CHANNELS.BG_LIST_SERVICES, async (event) => {
    assertTrustedSender(event, getMainWindow);
    return listWindowsServices();
  });

  ipcMain.handle(IPC_CHANNELS.BG_REVERT_ENTRY, async (event, entryId: unknown) => {
    assertTrustedSender(event, getMainWindow);
    if (typeof entryId !== 'string' || entryId.length === 0) {
      return { status: 'error', message: 'Invalid journal entry ID.' };
    }
    return revertAnyJournalEntry(entryId, { journal });
  });

  // Boost IPC handlers
  ipcMain.handle(IPC_CHANNELS.BOOST_GET_STATUS, async (event) => {
    assertTrustedSender(event, getMainWindow);
    return boostEngine.getStatus();
  });

  ipcMain.handle(IPC_CHANNELS.BOOST_GET_TELEMETRY, async (event) => {
    assertTrustedSender(event, getMainWindow);
    return boostEngine.getTelemetry();
  });

  ipcMain.handle(IPC_CHANNELS.BOOST_APPLY, async (event) => {
    assertTrustedSender(event, getMainWindow);
    return boostEngine.applyBoost('manual');
  });

  ipcMain.handle(IPC_CHANNELS.BOOST_RESTORE, async (event, options?: { force?: unknown }) => {
    assertTrustedSender(event, getMainWindow);
    return boostEngine.restoreEverything({ force: options?.force === true });
  });

  ipcMain.handle(IPC_CHANNELS.BOOST_UPDATE_SETTINGS, async (event, patch: unknown) => {
    assertTrustedSender(event, getMainWindow);
    if (!patch || typeof patch !== 'object') {
      return boostEngine.getStatus();
    }
    return boostEngine.updateSettings(patch as Partial<Omit<BoostSettingsDto, 'schemaVersion'>>);
  });

  ipcMain.handle(IPC_CHANNELS.BOOST_UPDATE_CHECKLIST, async (event, patch: unknown) => {
    assertTrustedSender(event, getMainWindow);
    if (!patch || typeof patch !== 'object') {
      return boostEngine.getStatus();
    }
    return boostEngine.updateChecklist(patch as Partial<BoostChecklistPrefsDto>);
  });

  // Clean IPC handlers (preview mandatory before permanent deletion)
  ipcMain.handle(IPC_CHANNELS.CLEAN_SCAN, async (event) => {
    assertTrustedSender(event, getMainWindow);
    lastCleanScan = await scanCleaners();
    return lastCleanScan.result;
  });

  ipcMain.handle(
    IPC_CHANNELS.CLEAN_EXECUTE,
    async (event, cleanerIds: unknown, confirmed: unknown) => {
      assertTrustedSender(event, getMainWindow);
      if (confirmed !== true) {
        return {
          status: 'error',
          message: 'Cleaning requires explicit confirmation after preview.',
        };
      }
      if (!Array.isArray(cleanerIds) || cleanerIds.some((x) => typeof x !== 'string')) {
        return { status: 'error', message: 'Invalid cleaner selection.' };
      }
      const outcome = await executeClean({
        cleanerIds: cleanerIds as string[],
        confirmed: true,
        snapshot: lastCleanScan,
        logStore: cleanLogStore,
      });
      if (outcome.status === 'completed') {
        lastCleanScan = null;
      }
      return outcome;
    },
  );

  ipcMain.handle(IPC_CHANNELS.CLEAN_GET_LOG, async (event) => {
    assertTrustedSender(event, getMainWindow);
    return cleanLogStore.load();
  });

  // Library, High Priority Mode & Game Fixer IPC handlers
  ipcMain.handle(IPC_CHANNELS.GAMES_DETECT, async (event) => {
    assertTrustedSender(event, getMainWindow);
    return buildLibraryResponse();
  });

  ipcMain.handle(IPC_CHANNELS.GAMES_PICK_EXE, async (event) => {
    const win = assertTrustedSender(event, getMainWindow);
    const picked = await dialog.showOpenDialog(win, {
      title: 'Select game executable',
      properties: ['openFile'],
      filters: [{ name: 'Windows Executables', extensions: ['exe'] }],
    });
    if (picked.canceled || picked.filePaths.length === 0) return null;
    const target = picked.filePaths[0];
    const check = await privacyGuard.checkPath(target, 'read');
    if (!check.allowed) {
      return null;
    }
    return target;
  });

  ipcMain.handle(IPC_CHANNELS.GAMES_ADD_MANUAL, async (event, input: unknown) => {
    assertTrustedSender(event, getMainWindow);
    if (!input || typeof input !== 'object') {
      return { status: 'error', message: 'Invalid game details.' };
    }
    const data = input as {
      name?: unknown;
      exePath?: unknown;
      priority?: unknown;
      launchArgs?: unknown;
    };
    if (typeof data.name !== 'string' || typeof data.exePath !== 'string') {
      return { status: 'error', message: 'Name and executable path are required.' };
    }
    try {
      const added = await gamesStore.addManualGame({
        name: data.name,
        exePath: data.exePath,
        priority:
          data.priority === 'above-normal' || data.priority === 'high' || data.priority === 'normal'
            ? data.priority
            : 'normal',
        launchArgs: typeof data.launchArgs === 'string' ? data.launchArgs : undefined,
      });
      const store = await gamesStore.load();
      return { status: 'added', game: toLibraryDto(added, new Set(store.hiddenIds)) };
    } catch (err) {
      return { status: 'error', message: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(IPC_CHANNELS.GAMES_REMOVE_MANUAL, async (event, id: unknown) => {
    assertTrustedSender(event, getMainWindow);
    if (typeof id !== 'string') return false;
    return gamesStore.removeManualGame(id);
  });

  ipcMain.handle(IPC_CHANNELS.GAMES_UPDATE_PROFILE, async (event, id: unknown, patch: unknown) => {
    assertTrustedSender(event, getMainWindow);
    if (typeof id !== 'string' || !patch || typeof patch !== 'object') {
      return { status: 'error', message: 'Invalid profile update.' };
    }
    try {
      const raw = patch as Partial<GameProfileRecord>;
      const safePatch: Partial<GameProfileRecord> = {};
      if (typeof raw.name === 'string' && raw.name.trim()) safePatch.name = raw.name.trim();
      if (raw.priority === 'normal' || raw.priority === 'above-normal' || raw.priority === 'high') {
        safePatch.priority = raw.priority;
      }
      if (typeof raw.boostOnLaunch === 'boolean') safePatch.boostOnLaunch = raw.boostOnLaunch;
      if (typeof raw.smartBalance === 'boolean') safePatch.smartBalance = raw.smartBalance;
      if (typeof raw.pinned === 'boolean') safePatch.pinned = raw.pinned;
      if (typeof raw.launchArgs === 'string') safePatch.launchArgs = raw.launchArgs;

      const updated = await gamesStore.upsertProfile(id, safePatch, lastDetectedMap.get(id));
      const store = await gamesStore.load();
      return { status: 'updated', game: toLibraryDto(updated, new Set(store.hiddenIds)) };
    } catch (err) {
      return { status: 'error', message: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(IPC_CHANNELS.GAMES_SET_HIDDEN, async (event, id: unknown, hidden: unknown) => {
    assertTrustedSender(event, getMainWindow);
    if (typeof id !== 'string' || typeof hidden !== 'boolean') return;
    await gamesStore.setHidden(id, hidden);
  });

  ipcMain.handle(IPC_CHANNELS.GAMES_SAVE_ORDER, async (event, orderedIds: unknown) => {
    assertTrustedSender(event, getMainWindow);
    if (!Array.isArray(orderedIds) || orderedIds.some((x) => typeof x !== 'string')) return;
    await gamesStore.saveOrder(orderedIds as string[]);
  });

  ipcMain.handle(IPC_CHANNELS.GAMES_OPEN_FOLDER, async (event, dirPath: unknown) => {
    assertTrustedSender(event, getMainWindow);
    if (typeof dirPath !== 'string' || !dirPath.trim()) {
      return { ok: false, message: 'Folder path is missing.' };
    }
    const check = await privacyGuard.checkPath(dirPath, 'list');
    if (!check.allowed) {
      return { ok: false, message: check.reason ?? 'Blocked by privacy guard.' };
    }
    const errText = await shell.openPath(check.resolvedPath);
    return errText ? { ok: false, message: errText } : { ok: true };
  });

  ipcMain.handle(IPC_CHANNELS.GAMES_VERIFY_FILES, async (event, id: unknown) => {
    assertTrustedSender(event, getMainWindow);
    if (typeof id !== 'string') return { ok: false, message: 'Invalid game ID.' };
    const game = lastDetectedMap.get(id);
    if (!game?.verifyUri || !isAllowedLauncherUri(game.verifyUri)) {
      return { ok: false, message: 'File verification is only available for Steam games.' };
    }
    await shell.openExternal(game.verifyUri);
    return { ok: true, message: `Opened Steam verification for ${game.name}.` };
  });

  ipcMain.handle(
    IPC_CHANNELS.GAMES_LAUNCH,
    async (event, id: unknown, overridePriority?: unknown) => {
      assertTrustedSender(event, getMainWindow);
      if (typeof id !== 'string') return { status: 'error', message: 'Invalid game ID.' };
      const store = await gamesStore.load();
      const detected = lastDetectedMap.get(id);
      const saved = store.profiles[id];
      const profile: GameProfileRecord | undefined = saved
        ? {
            ...saved,
            installDir: detected?.installDir || saved.installDir,
            exePath: saved.exePath || detected?.exePath,
            exeName: saved.exeName || detected?.exeName,
            launchUri: detected?.launchUri || saved.launchUri,
            verifyUri: detected?.verifyUri || saved.verifyUri,
          }
        : detected
          ? {
              ...detected,
              priority: 'normal',
              boostOnLaunch: false,
              smartBalance: false,
              pinned: false,
              sortOrder: 0,
            }
          : undefined;
      if (!profile) {
        return { status: 'error', message: 'Game not found. Refresh the library first.' };
      }

      const priority: GamePriorityLevelDto =
        overridePriority === 'high' ||
        overridePriority === 'above-normal' ||
        overridePriority === 'normal'
          ? overridePriority
          : profile.priority;

      if (profile.boostOnLaunch) {
        await boostEngine.applyBoost('manual', profile.exeName).catch(() => undefined);
      }

      const result = await launchGameWithPriority(profile, priority, {
        openExternalFn: async (uri) => {
          if (!isAllowedLauncherUri(uri)) {
            throw new Error('Blocked disallowed launcher URI.');
          }
          await shell.openExternal(uri);
        },
      });

      if (result.status === 'launched' && profile.smartBalance && profile.exeName) {
        const rules = await rulesStore.load();
        const procs = await listRunningProcesses(rules).catch(() => []);
        await applySmartBalanceCycle(procs, { activeGameExe: profile.exeName, journal }).catch(
          () => undefined,
        );
      }
      return result;
    },
  );

  ipcMain.handle(IPC_CHANNELS.PRIORITY_LIST_SAVED, async (event) => {
    assertTrustedSender(event, getMainWindow);
    return listSavedPriorities({ journal });
  });

  ipcMain.handle(
    IPC_CHANNELS.PRIORITY_SET_PERMANENT,
    async (event, exeName: unknown, priority: unknown, confirmed: unknown) => {
      assertTrustedSender(event, getMainWindow);
      if (typeof exeName !== 'string') {
        return { status: 'error', message: 'Executable name is required.' };
      }
      if (priority !== 'normal' && priority !== 'above-normal' && priority !== 'high') {
        return { status: 'error', message: 'Invalid priority level.' };
      }
      const elev = await checkElevationStatus();
      return setPermanentPriority(exeName, priority, {
        confirmed: confirmed === true,
        isAdmin: elev.isAdmin,
        journal,
      });
    },
  );

  ipcMain.handle(IPC_CHANNELS.PRIORITY_REMOVE_PERMANENT, async (event, exeName: unknown) => {
    assertTrustedSender(event, getMainWindow);
    if (typeof exeName !== 'string') {
      return { status: 'error', message: 'Executable name is required.' };
    }
    const elev = await checkElevationStatus();
    return removePermanentPriority(exeName, { isAdmin: elev.isAdmin, journal });
  });

  ipcMain.handle(IPC_CHANNELS.PRIORITY_SMART_BALANCE_RUN, async (event, activeGameExe: unknown) => {
    assertTrustedSender(event, getMainWindow);
    if (typeof activeGameExe !== 'string' || !activeGameExe.trim()) {
      return { lowered: 0, skipped: 0 };
    }
    const rules = await rulesStore.load();
    const procs = await listRunningProcesses(rules);
    const out = await applySmartBalanceCycle(procs, { activeGameExe, journal });
    return { lowered: out.lowered.length, skipped: out.skipped.length };
  });

  ipcMain.handle(IPC_CHANNELS.FIXER_LIST_RECIPES, async (event) => {
    assertTrustedSender(event, getMainWindow);
    return loadBundledFixRecipes();
  });

  ipcMain.handle(
    IPC_CHANNELS.FIXER_RUN_RECIPE,
    async (
      event,
      recipeId: unknown,
      opts?: { exePath?: unknown; confirmCacheDelete?: unknown },
    ) => {
      assertTrustedSender(event, getMainWindow);
      if (typeof recipeId !== 'string') {
        return {
          recipeId: String(recipeId),
          pendingCacheConfirmation: false,
          steps: [
            {
              actionId: 'invalid',
              type: 'open-settings-page',
              label: 'Recipe lookup',
              status: 'error',
              message: 'Invalid recipe ID.',
            },
          ],
        };
      }
      const recipes = await loadBundledFixRecipes();
      const recipe = recipes.find((r) => r.id === recipeId);
      if (!recipe) {
        return {
          recipeId,
          pendingCacheConfirmation: false,
          steps: [
            {
              actionId: 'missing',
              type: 'open-settings-page',
              label: 'Recipe lookup',
              status: 'error',
              message: `Unknown fix recipe: ${recipeId}`,
            },
          ],
        };
      }
      return runFixRecipe(recipe, {
        exePath:
          typeof opts?.exePath === 'string' && opts.exePath.trim() ? opts.exePath : undefined,
        confirmCacheDelete: opts?.confirmCacheDelete === true,
        journal,
        openExternalFn: async (uri) => {
          if (!ALLOWED_SETTINGS_URIS.has(uri)) {
            throw new Error(`Disallowed settings URI: ${uri}`);
          }
          await shell.openExternal(uri);
        },
      });
    },
  );

  ipcMain.handle(IPC_CHANNELS.FIXER_REVERT_ENTRY, async (event, entryId: unknown) => {
    assertTrustedSender(event, getMainWindow);
    if (typeof entryId !== 'string' || entryId.length === 0) {
      return { status: 'error', message: 'Invalid journal entry ID.' };
    }
    return revertAnyJournalEntry(entryId, { journal });
  });

  // Diagnose IPC handlers
  ipcMain.handle(IPC_CHANNELS.DIAG_HEALTH, async (event) => {
    assertTrustedSender(event, getMainWindow);
    const drives = new Set<string>();
    for (const g of lastDetectedMap.values()) {
      if (g.installDir && /^[a-z]:/i.test(g.installDir)) {
        drives.add(g.installDir.slice(0, 2));
      }
    }
    return gatherPcHealth({ gameDriveLetters: drives });
  });

  ipcMain.handle(IPC_CHANNELS.DIAG_GET_NETWORK_PREFS, async (event) => {
    assertTrustedSender(event, getMainWindow);
    return networkPrefsStore.load();
  });

  ipcMain.handle(IPC_CHANNELS.DIAG_SAVE_NETWORK_PREFS, async (event, prefs: unknown) => {
    assertTrustedSender(event, getMainWindow);
    if (!prefs || typeof prefs !== 'object') {
      return networkPrefsStore.load();
    }
    return networkPrefsStore.save(prefs as NetworkPrefsFile);
  });

  ipcMain.handle(IPC_CHANNELS.DIAG_PING_HOST, async (event, host: unknown, count?: unknown) => {
    assertTrustedSender(event, getMainWindow);
    if (typeof host !== 'string') {
      return {
        host: String(host),
        sent: 0,
        received: 0,
        lossPct: 100,
        minMs: null,
        avgMs: null,
        maxMs: null,
        jitterMs: null,
        samplesMs: [],
        error: 'Host must be a string.',
      };
    }
    return pingHost(host, {
      count: typeof count === 'number' ? count : 4,
    });
  });

  ipcMain.handle(IPC_CHANNELS.DIAG_OPEN_STATUS_URL, async (event, url: unknown) => {
    assertTrustedSender(event, getMainWindow);
    if (typeof url !== 'string' || !isValidHttpsStatusUrl(url)) {
      return { ok: false, message: 'Only valid https:// official status URLs are allowed.' };
    }
    await shell.openExternal(new URL(url.trim()).href);
    return { ok: true };
  });

  ipcMain.handle(IPC_CHANNELS.DIAG_GET_CONNECTIONS, async (event, pid: unknown) => {
    assertTrustedSender(event, getMainWindow);
    if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) {
      return [];
    }
    return getConnectionsForPid(pid);
  });

  ipcMain.handle(IPC_CHANNELS.DIAG_FLUSH_DNS, async (event) => {
    assertTrustedSender(event, getMainWindow);
    return flushDnsCache();
  });

  ipcMain.handle(IPC_CHANNELS.DIAG_RESET_WINSOCK, async (event, confirmed: unknown) => {
    assertTrustedSender(event, getMainWindow);
    const elev = await checkElevationStatus();
    return resetWinsockStack({
      confirmed: confirmed === true,
      isAdmin: elev.isAdmin,
    });
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_MINIMIZE, (event) => {
    const win = assertTrustedSender(event, getMainWindow);
    win.minimize();
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_TOGGLE_MAXIMIZE, (event): boolean => {
    const win = assertTrustedSender(event, getMainWindow);
    if (win.isMaximized()) {
      win.unmaximize();
      return false;
    }
    win.maximize();
    return true;
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_CLOSE, (event) => {
    const win = assertTrustedSender(event, getMainWindow);
    win.close();
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_IS_MAXIMIZED, (event): boolean => {
    const win = assertTrustedSender(event, getMainWindow);
    return win.isMaximized();
  });
}
