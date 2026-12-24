import path from 'node:path';
import si from 'systeminformation';
import type {
  BoostApplyResultDto,
  BoostChecklistItemDto,
  BoostChecklistPrefsDto,
  BoostMemoryBreakdownDto,
  BoostRestoreResultDto,
  BoostSessionSnapshotDto,
  BoostSettingsDto,
  BoostStatusDto,
  PowerPlanOptionDto,
  RunningProcessDto,
} from '@shared/ipc';
import { checkAccountContext } from '../accountCheck';
import { listRunningProcesses } from '../background/processes';
import { applyBackgroundRules } from '../background/rulesEngine';
import { createRulesStore, type RulesStore } from '../background/rulesStore';
import type { ExecRunner } from '../exec';
import { createJournalStore, type JournalStore } from '../journal';
import { revertAllAnyPending } from '../journalDispatcher';
import { listPowerPlans, setActivePowerPlan, type PowerPlan } from '../power';
import { getDefaultPrivacyGuard, type PrivacyGuard } from '../privacyGuard';
import { createSettingsStore, type SettingsStore } from '../settings';
import { applyTweakWithJournal, gameModeTweak, pauseNotificationsTweak } from '../tweaks';
import { trimTickedProcesses } from './memoryTrim';

export interface ActiveBoostSessionFile {
  schemaVersion: 1;
  active: boolean;
  startedAt: string;
  entryIds: string[];
  before: BoostSessionSnapshotDto;
  after: BoostSessionSnapshotDto | null;
  trigger: 'manual' | 'auto-game';
  triggerGameExe?: string;
}

export function getDefaultBoostSessionPath(): string {
  const appData = process.env.APPDATA;
  if (!appData) {
    throw new Error('APPDATA environment variable is not set.');
  }
  return path.join(appData, 'BoostDeck', 'boost-session.json');
}

export function rankPowerPlan(plan: PowerPlan): number {
  const name = plan.name.toLowerCase();
  if (name.includes('ultimate')) return 100;
  if (name.includes('turbo')) return 90;
  if (name.includes('high performance')) return 85;
  if (name.includes('performance')) return 80;
  if (name.includes('balanced')) return 50;
  if (name.includes('silent') || name.includes('power saver') || name.includes('eco')) return 20;
  return 40;
}

export function pickTargetPowerPlan(
  plans: readonly PowerPlan[],
  preferredGuid: string | null,
): PowerPlan | null {
  if (plans.length === 0) return null;
  if (preferredGuid) {
    const match = plans.find((p) => p.guid.toLowerCase() === preferredGuid.toLowerCase());
    if (match) return match;
  }
  return [...plans].sort((a, b) => rankPowerPlan(b) - rankPowerPlan(a))[0] ?? null;
}

export function computeMemoryBreakdown(
  totalBytes: number,
  availableBytes: number,
  processes: readonly RunningProcessDto[],
): { breakdown: BoostMemoryBreakdownDto; bgAppCount: number } {
  const toGb = (bytes: number) => Math.max(0, bytes / (1024 * 1024 * 1024));
  const totalGb = Number(toGb(totalBytes).toFixed(2));
  const freeGb = Number(Math.min(totalGb, toGb(availableBytes)).toFixed(2));

  let gameMb = 0;
  let bgMb = 0;
  let bgAppCount = 0;
  for (const p of processes) {
    if (p.category === 'Game') {
      gameMb += p.memoryMb;
    } else if (!p.locked) {
      bgMb += p.memoryMb;
      bgAppCount += 1;
    }
  }

  const rawGameGb = gameMb / 1024;
  const rawBgGb = bgMb / 1024;
  const usedBudget = Math.max(0, totalGb - freeGb);
  const gameGb = Number(Math.min(usedBudget, rawGameGb).toFixed(2));
  const bgGb = Number(Math.min(Math.max(0, usedBudget - gameGb), rawBgGb).toFixed(2));
  const osGb = Number(Math.max(0, totalGb - freeGb - gameGb - bgGb).toFixed(2));

  return {
    breakdown: {
      totalGb,
      freeGb,
      osGb,
      gameGb,
      bgGb,
    },
    bgAppCount,
  };
}

export interface BoostEngineDeps {
  exec?: ExecRunner;
  journal?: JournalStore;
  rulesStore?: RulesStore;
  settingsStore?: SettingsStore;
  guard?: PrivacyGuard;
  sessionFilePath?: string;
  listProcessesFn?: () => Promise<RunningProcessDto[]>;
  getMemoryFn?: () => Promise<{ total: number; available: number }>;
  getCpuLoadFn?: () => Promise<number>;
  skipAccountCheck?: boolean;
  onStateChanged?: () => void;
}

export interface BoostEngine {
  getTelemetry(): Promise<{
    cpuPct: number;
    ramUsedPct: number;
    freeGb: number;
    totalGb: number;
  }>;
  getStatus(): Promise<BoostStatusDto>;
  getActiveSession(): Promise<ActiveBoostSessionFile | null>;
  applyBoost(
    trigger?: 'manual' | 'auto-game',
    triggerGameExe?: string,
  ): Promise<BoostApplyResultDto>;
  restoreEverything(options?: { force?: boolean }): Promise<BoostRestoreResultDto>;
  updateSettings(patch: Partial<Omit<BoostSettingsDto, 'schemaVersion'>>): Promise<BoostStatusDto>;
  updateChecklist(patch: Partial<BoostChecklistPrefsDto>): Promise<BoostStatusDto>;
}

export function createBoostEngine(deps: BoostEngineDeps = {}): BoostEngine {
  const journal = deps.journal ?? createJournalStore();
  const rulesStore = deps.rulesStore ?? createRulesStore({ guard: deps.guard });
  const settingsStore = deps.settingsStore ?? createSettingsStore({ guard: deps.guard });
  const guard = deps.guard ?? getDefaultPrivacyGuard();
  const sessionPath = deps.sessionFilePath ?? getDefaultBoostSessionPath();
  let applyingNow = false;

  const getProcesses = async (): Promise<RunningProcessDto[]> => {
    if (deps.listProcessesFn) return deps.listProcessesFn();
    const rules = await rulesStore.load();
    return listRunningProcesses(rules, { guard });
  };

  const getMemory = async (): Promise<{ total: number; available: number }> => {
    if (deps.getMemoryFn) return deps.getMemoryFn();
    const mem = await si.mem();
    return { total: mem.total, available: mem.available };
  };

  const getCpuLoad = async (): Promise<number> => {
    if (deps.getCpuLoadFn) return deps.getCpuLoadFn();
    const load = await si.currentLoad();
    return Number((load.currentLoad || 0).toFixed(1));
  };

  const readSessionFile = async (): Promise<ActiveBoostSessionFile | null> => {
    try {
      const raw = await guard.readFile(sessionPath, 'utf8');
      const parsed = JSON.parse(raw.replace(/^\uFEFF/, '')) as ActiveBoostSessionFile;
      if (parsed?.schemaVersion === 1 && parsed.active) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  };

  const writeSessionFile = async (session: ActiveBoostSessionFile | null): Promise<void> => {
    if (!session) {
      await guard.deletePath(sessionPath).catch(() => undefined);
      return;
    }
    await guard.writeFile(sessionPath, JSON.stringify(session, null, 2) + '\n', {
      ensureParentDir: true,
    });
  };

  const captureSnapshot = async (
    processes?: readonly RunningProcessDto[],
  ): Promise<BoostSessionSnapshotDto> => {
    const [mem, procs, cpuPct] = await Promise.all([
      getMemory(),
      processes ? Promise.resolve(processes) : getProcesses(),
      getCpuLoad().catch(() => 0),
    ]);
    const { breakdown, bgAppCount } = computeMemoryBreakdown(mem.total, mem.available, procs);
    const activeGames = procs.filter((p) => p.category === 'Game').map((p) => p.exe);
    return {
      capturedAt: new Date().toISOString(),
      memory: breakdown,
      bgAppCount,
      cpuPct,
      activeGames,
    };
  };

  const buildChecklistItems = async (
    settings: BoostSettingsDto,
    plans: readonly PowerPlan[],
    processes: readonly RunningProcessDto[],
  ): Promise<{
    items: BoostChecklistItemDto[];
    targetPlan: PowerPlan | null;
    activePlan: PowerPlan | null;
  }> => {
    const activePlan = plans.find((p) => p.active) ?? null;
    const targetPlan = pickTargetPowerPlan(plans, settings.checklist.preferredPowerPlanGuid);
    const [gmDet, notifDet, rules] = await Promise.all([
      gameModeTweak.detect(deps.exec),
      pauseNotificationsTweak.detect(deps.exec),
      rulesStore.load(),
    ]);

    const ruleAppsCount = processes.filter((p) => {
      if (p.locked) return false;
      const saved = rules.rules[p.exe];
      return Boolean(saved && (saved.rule === 'lower_priority' || saved.rule === 'close_reopen'));
    }).length;

    const trimCount = processes.filter(
      (p) => !p.locked && settings.checklist.trimMemoryExes.includes(p.exe),
    ).length;

    const items: BoostChecklistItemDto[] = [
      {
        id: 'power',
        label: 'Power plan',
        before: activePlan ? activePlan.name : 'Unknown',
        after: targetPlan ? targetPlan.name : 'Unavailable',
        enabled: settings.checklist.powerPlan,
        note:
          activePlan && targetPlan && activePlan.guid === targetPlan.guid
            ? 'Already active'
            : plans.length === 0
              ? 'No plans reported'
              : 'Detected via powercfg /list',
      },
      {
        id: 'gamemode',
        label: 'Windows Game Mode',
        before: gmDet.currentLabel,
        after: 'Enabled',
        enabled: settings.checklist.gameMode,
      },
      {
        id: 'notifications',
        label: 'Pause notifications',
        before: notifDet.currentLabel,
        after: 'Paused',
        enabled: settings.checklist.pauseNotifications,
        note: 'Restored afterward',
      },
      {
        id: 'memory',
        label: 'Free memory (ticked apps)',
        before: trimCount > 0 ? `${trimCount} ticked` : '0 ticked',
        after: trimCount > 0 ? 'Trim working set' : 'Skipped',
        enabled: settings.checklist.trimMemory,
        note: 'Windows may page it back',
      },
      {
        id: 'rules',
        label: 'Apply background rules',
        before: `${ruleAppsCount} matching`,
        after: ruleAppsCount > 0 ? 'Lower / close & reopen' : 'Leave alone',
        enabled: settings.checklist.applyBackgroundRules,
        note: 'From Background tab',
      },
    ];

    return { items, targetPlan, activePlan };
  };

  const getTelemetry: BoostEngine['getTelemetry'] = async () => {
    const [mem, cpuPct] = await Promise.all([getMemory(), getCpuLoad().catch(() => 0)]);
    const totalGb = Number((mem.total / (1024 * 1024 * 1024)).toFixed(2));
    const freeGb = Number((mem.available / (1024 * 1024 * 1024)).toFixed(2));
    const ramUsedPct =
      mem.total > 0 ? Number((((mem.total - mem.available) / mem.total) * 100).toFixed(1)) : 0;
    return { cpuPct, ramUsedPct, freeGb, totalGb };
  };

  const getStatus: BoostEngine['getStatus'] = async () => {
    const [settings, plans, processes, session, pending] = await Promise.all([
      settingsStore.load(),
      listPowerPlans(deps.exec).catch(() => []),
      getProcesses(),
      readSessionFile(),
      journal.listPending(),
    ]);

    const current = await captureSnapshot(processes);
    const { items } = await buildChecklistItems(settings, plans, processes);
    const powerPlans: PowerPlanOptionDto[] = plans.map((p) => ({
      guid: p.guid,
      name: p.name,
      active: p.active,
      score: rankPowerPlan(p),
    }));

    const mode: BoostStatusDto['mode'] = applyingNow
      ? 'applying'
      : session?.active
        ? 'active'
        : 'idle';

    const unlockedApps = processes
      .filter((p) => !p.locked)
      .slice(0, 30)
      .map((p) => ({
        exe: p.exe,
        name: p.name,
        memoryMb: p.memoryMb,
        ticked: settings.checklist.trimMemoryExes.includes(p.exe),
      }));

    return {
      mode,
      startedAt: session?.startedAt ?? null,
      trigger: session?.trigger ?? null,
      before: session?.before ?? current,
      after: session?.active ? current : null,
      current,
      checklist: items,
      settings,
      powerPlans,
      pendingJournalCount: pending.length,
      trimCandidates: unlockedApps,
    };
  };

  const applyBoost: BoostEngine['applyBoost'] = async (trigger = 'manual', triggerGameExe) => {
    if (applyingNow) {
      return { status: 'error', message: 'Boost is already being applied.' };
    }
    const existing = await readSessionFile();
    if (existing?.active) {
      return { status: 'already-active', message: 'Boost session is already active.' };
    }

    if (!deps.skipAccountCheck) {
      const account = await checkAccountContext(deps.exec);
      if (account.mismatch) {
        return {
          status: 'account-mismatch',
          message: account.reason ?? 'Account mismatch detected.',
        };
      }
    }

    applyingNow = true;
    deps.onStateChanged?.();

    const entryIds: string[] = [];
    const notes: string[] = [];
    const errors: string[] = [];

    try {
      const [settings, plans, processes] = await Promise.all([
        settingsStore.load(),
        listPowerPlans(deps.exec).catch(() => []),
        getProcesses(),
      ]);

      const before = await captureSnapshot(processes);
      const startedAt = new Date().toISOString();

      // Persist session marker immediately so closing mid-boost triggers recovery on reopen.
      await writeSessionFile({
        schemaVersion: 1,
        active: true,
        startedAt,
        entryIds,
        before,
        after: null,
        trigger,
        triggerGameExe,
      });

      // 1. Power plan (dynamic via powercfg /list, never hardcoded GUIDs)
      if (settings.checklist.powerPlan) {
        const activePlan = plans.find((p) => p.active) ?? null;
        const targetPlan = pickTargetPowerPlan(plans, settings.checklist.preferredPowerPlanGuid);
        if (targetPlan && activePlan && targetPlan.guid !== activePlan.guid) {
          const entry = await journal.recordBeforeChange({
            kind: 'power',
            subjectId: 'active-power-plan',
            label: `Power plan: ${targetPlan.name}`,
            previous: { guid: activePlan.guid, name: activePlan.name },
            applied: { guid: targetPlan.guid, name: targetPlan.name },
          });
          try {
            await setActivePowerPlan(targetPlan.guid, deps.exec);
            entryIds.push(entry.id);
            notes.push(`Switched power plan to ${targetPlan.name}.`);
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            await journal.markFailed(entry.id, msg);
            errors.push(`Power plan: ${msg}`);
          }
        } else if (targetPlan && activePlan && targetPlan.guid === activePlan.guid) {
          notes.push(`Power plan already set to ${activePlan.name}.`);
        }
      }

      // 2. Windows Game Mode
      if (settings.checklist.gameMode) {
        const gmRes = await applyTweakWithJournal('game-mode', {
          journal,
          exec: deps.exec,
          skipAccountCheck: true,
        });
        if (gmRes.status === 'applied') {
          entryIds.push(gmRes.entryId);
          notes.push('Enabled Windows Game Mode.');
        } else if (gmRes.status === 'already-applied') {
          notes.push('Windows Game Mode was already enabled.');
        } else if (gmRes.status === 'error') {
          errors.push(`Game Mode: ${gmRes.message}`);
        }
      }

      // 3. Pause Windows toast notifications
      if (settings.checklist.pauseNotifications) {
        const notifRes = await applyTweakWithJournal('pause-notifications', {
          journal,
          exec: deps.exec,
          skipAccountCheck: true,
        });
        if (notifRes.status === 'applied') {
          entryIds.push(notifRes.entryId);
          notes.push('Paused Windows toast notifications.');
        } else if (notifRes.status === 'already-applied') {
          notes.push('Notifications were already paused.');
        } else if (notifRes.status === 'error') {
          errors.push(`Notifications: ${notifRes.message}`);
        }
      }

      // 4. Apply saved background rules (never touches locked apps)
      if (settings.checklist.applyBackgroundRules) {
        const rules = await rulesStore.load();
        const ruleSummary = await applyBackgroundRules(processes, rules, {
          exec: deps.exec,
          journal,
          guard,
        });
        entryIds.push(...ruleSummary.entryIds);
        if (ruleSummary.lowered.length > 0) {
          notes.push(`Lowered priority for ${ruleSummary.lowered.length} app(s).`);
        }
        if (ruleSummary.closed.length > 0) {
          notes.push(`Closed ${ruleSummary.closed.length} app(s) for reopen on restore.`);
        }
        for (const err of ruleSummary.errors) {
          errors.push(err);
        }
      }

      // 5. Working-set trim strictly for user-ticked unlocked apps
      if (settings.checklist.trimMemory && settings.checklist.trimMemoryExes.length > 0) {
        const trimRes = await trimTickedProcesses(
          processes,
          settings.checklist.trimMemoryExes,
          deps.exec,
        );
        if (trimRes.trimmed.length > 0) {
          const mb = Math.round(trimRes.totalFreedBytes / (1024 * 1024));
          notes.push(
            `Trimmed working set on ${trimRes.trimmed.length} process(es) (~${mb} MB; Windows may page it back).`,
          );
        }
      }

      const after = await captureSnapshot();
      await writeSessionFile({
        schemaVersion: 1,
        active: true,
        startedAt,
        entryIds,
        before,
        after,
        trigger,
        triggerGameExe,
      });

      const status = await getStatus();
      return {
        status: 'active',
        boost: status,
        notes,
        errors,
      };
    } catch (err) {
      return {
        status: 'error',
        message: err instanceof Error ? err.message : String(err),
      };
    } finally {
      applyingNow = false;
      deps.onStateChanged?.();
    }
  };

  const restoreEverything: BoostEngine['restoreEverything'] = async (options = {}) => {
    if (!deps.skipAccountCheck) {
      const account = await checkAccountContext(deps.exec);
      if (account.mismatch) {
        return {
          status: 'account-mismatch',
          message: account.reason ?? 'Account mismatch detected.',
        };
      }
    }

    const revertResult = await revertAllAnyPending({
      journal,
      exec: deps.exec,
      guard,
      force: options.force,
      skipAccountCheck: true,
    });

    if (revertResult.conflicts.length === 0 && revertResult.failed.length === 0) {
      await writeSessionFile(null);
    }

    deps.onStateChanged?.();
    const boost = await getStatus();
    return {
      status: 'restored',
      revertedCount: revertResult.reverted.length,
      conflictCount: revertResult.conflicts.length,
      failedCount: revertResult.failed.length,
      errors: revertResult.failed.map((f) => f.error),
      boost,
    };
  };

  const updateSettings: BoostEngine['updateSettings'] = async (patch) => {
    await settingsStore.update(patch);
    deps.onStateChanged?.();
    return getStatus();
  };

  const updateChecklist: BoostEngine['updateChecklist'] = async (patch) => {
    await settingsStore.updateChecklist(patch);
    return getStatus();
  };

  return {
    getTelemetry,
    getStatus,
    getActiveSession: readSessionFile,
    applyBoost,
    restoreEverything,
    updateSettings,
    updateChecklist,
  };
}
