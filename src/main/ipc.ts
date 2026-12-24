import { app, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import {
  IPC_CHANNELS,
  type AppVersionInfo,
  type BackgroundRule,
  type BoostChecklistPrefsDto,
  type BoostSettingsDto,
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
import { createJournalStore, type JournalStore } from './ops/journal';
import { revertAllAnyPending, revertAnyJournalEntry } from './ops/journalDispatcher';
import { applyTweakWithJournal, listTweaks } from './ops/tweaks';

const VALID_TWEAK_IDS = new Set<string>(['game-mode', 'pointer-precision', 'pause-notifications']);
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
  if (!win || win.isDestroyed() || event.sender.id !== win.webContents.id) {
    throw new Error('Rejected IPC call from untrusted sender.');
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
  options: { boostEngine?: BoostEngine; journal?: JournalStore; rulesStore?: RulesStore } = {},
): void {
  const journal = options.journal ?? createJournalStore();
  const rulesStore = options.rulesStore ?? createRulesStore();
  const boostEngine = options.boostEngine ?? createBoostEngine({ journal, rulesStore });
  const cleanLogStore = createCleanLogStore();
  let lastCleanScan: InternalCleanScanSnapshot | null = null;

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
    return applyTweakWithJournal(id as TweakIdDto, { journal });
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

  ipcMain.handle(IPC_CHANNELS.JOURNAL_REVERT_ALL, async (event, options?: { force?: unknown }) => {
    assertTrustedSender(event, getMainWindow);
    const result = await revertAllAnyPending({
      journal,
      force: options?.force === true,
    });
    if (result.conflicts.length === 0 && result.failed.length === 0) {
      await boostEngine.restoreEverything({ force: options?.force === true });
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
