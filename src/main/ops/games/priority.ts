import path from 'node:path';
import { checkAccountContext } from '../accountCheck';
import { evaluateProcessLock, normalizeExeKey } from '../background/locked';
import { runInternalPowerShell, type ExecRunner } from '../exec';
import { createJournalStore, type JournalEntry, type JournalStore } from '../journal';
import { getDefaultPrivacyGuard, type PrivacyGuard } from '../privacyGuard';
import {
  deleteRegistryValue,
  readRegistryValue,
  regValuesEqual,
  restoreRegistryValue,
  validateExeName,
  writeRegistryValue,
  type RegKeyTarget,
  type RegValue,
} from '../registry';
import {
  GAME_PRIORITY_TO_IFEO,
  GAME_PRIORITY_TO_PS_CLASS,
  IFEO_TO_GAME_PRIORITY,
  isAllowedLauncherUri,
  sanitizeLaunchArgs,
  type GamePriorityLevel,
  type GameProfileRecord,
} from './types';

export const IFEO_BASE_SUBKEY =
  'SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options';

export interface IfeoKeyState {
  parentExists: boolean;
  perfExists: boolean;
  hasDebugger: boolean;
  cpuPriorityClass: number | null;
}

export interface IfeoJournalPrevious {
  exeName: string;
  parentExistedBefore: boolean;
  perfExistedBefore: boolean;
  createdParent: boolean;
  previousValue: RegValue;
}

export interface IfeoJournalApplied {
  exeName: string;
  value: RegValue;
  priority: GamePriorityLevel | null;
}

export interface SavedPriorityEntry {
  exeName: string;
  cpuPriorityClass: number;
  priority: GamePriorityLevel | 'other';
  hasDebugger: boolean;
  managedByBoostDeck: boolean;
  pendingEntryId: string | null;
}

export function buildIfeoPerfTarget(exeName: string): RegKeyTarget {
  const safe = validateExeName(exeName);
  return {
    hive: 'HKLM',
    subKey: `${IFEO_BASE_SUBKEY}\\${safe}\\PerfOptions`,
    valueName: 'CpuPriorityClass',
  };
}

export function validateIfeoTarget(exeName: string): { safeExe: string; target: RegKeyTarget } {
  const safeExe = validateExeName(exeName);
  const lock = evaluateProcessLock(safeExe);
  if (lock.locked) {
    throw new Error(
      `Refused to set permanent priority on locked executable "${safeExe}" (${lock.reason}).`,
    );
  }
  return { safeExe, target: buildIfeoPerfTarget(safeExe) };
}

export async function inspectIfeoKeyState(
  exeName: string,
  exec?: ExecRunner,
): Promise<IfeoKeyState> {
  const safeExe = validateExeName(exeName);
  const res = await runInternalPowerShell(
    'checkIfeoKeyState',
    { env: { BOOSTDECK_IFEO_EXE: safeExe }, timeoutMs: 10_000 },
    exec,
  );
  if (res.dryRun || !res.stdout.trim()) {
    return { parentExists: false, perfExists: false, hasDebugger: false, cpuPriorityClass: null };
  }
  return JSON.parse(res.stdout.trim()) as IfeoKeyState;
}

export async function listSavedPriorities(
  options: { journal?: JournalStore; exec?: ExecRunner } = {},
): Promise<SavedPriorityEntry[]> {
  const journal = options.journal ?? createJournalStore();
  const pending = await journal.listPending({ persistentOnly: true });
  const pendingByExe = new Map<string, JournalEntry>();
  for (const e of pending) {
    if (e.kind === 'ifeo') {
      pendingByExe.set(e.subjectId.toLowerCase(), e);
    }
  }

  let rawList: Array<{ exeName: string; cpuPriorityClass: number; hasDebugger: boolean }> = [];
  try {
    const res = await runInternalPowerShell(
      'listIfeoPerfOptions',
      { timeoutMs: 10_000, allowNonZeroExit: true },
      options.exec,
    );
    if (!res.dryRun && res.stdout.trim()) {
      const parsed = JSON.parse(res.stdout.trim());
      rawList = Array.isArray(parsed) ? parsed : [parsed];
    }
  } catch {
    rawList = [];
  }

  return rawList.map((item) => {
    const jEntry = pendingByExe.get(item.exeName.toLowerCase());
    const mapped = IFEO_TO_GAME_PRIORITY[item.cpuPriorityClass];
    return {
      exeName: item.exeName,
      cpuPriorityClass: item.cpuPriorityClass,
      priority: mapped ?? 'other',
      hasDebugger: Boolean(item.hasDebugger),
      managedByBoostDeck: Boolean(jEntry),
      pendingEntryId: jEntry?.id ?? null,
    };
  });
}

export type SetPermanentPriorityResult =
  | {
      status: 'applied';
      exeName: string;
      priority: GamePriorityLevel;
      entryId: string;
      dword: number;
    }
  | { status: 'refused-locked' | 'refused-debugger' | 'needs-admin' | 'error'; message: string };

export async function setPermanentPriority(
  exeName: string,
  priority: GamePriorityLevel,
  options: {
    confirmed?: boolean;
    isAdmin?: boolean;
    journal?: JournalStore;
    exec?: ExecRunner;
    skipAccountCheck?: boolean;
  } = {},
): Promise<SetPermanentPriorityResult> {
  if (options.confirmed !== true) {
    return {
      status: 'error',
      message: 'Setting permanent IFEO priority requires explicit confirmation.',
    };
  }
  if (!(priority in GAME_PRIORITY_TO_IFEO)) {
    return { status: 'error', message: `Unsupported priority level: ${String(priority)}` };
  }

  let safeExe: string;
  let target: RegKeyTarget;
  try {
    safeExe = validateExeName(exeName);
    const lock = evaluateProcessLock(safeExe);
    if (lock.locked) {
      return {
        status: 'refused-locked',
        message: `Cannot set permanent priority on locked executable "${safeExe}" (${lock.reason}).`,
      };
    }
    target = buildIfeoPerfTarget(safeExe);
  } catch (err) {
    return { status: 'error', message: err instanceof Error ? err.message : String(err) };
  }

  if (options.isAdmin === false) {
    return {
      status: 'needs-admin',
      message: 'Administrator rights are required to save a permanent IFEO priority.',
    };
  }
  if (!options.skipAccountCheck) {
    const account = await checkAccountContext(options.exec);
    if (account.mismatch) {
      return { status: 'error', message: account.reason ?? 'Account mismatch detected.' };
    }
  }

  const keyState = await inspectIfeoKeyState(safeExe, options.exec);
  if (keyState.hasDebugger) {
    return {
      status: 'refused-debugger',
      message: `Refused: "${safeExe}" has a Debugger value under Image File Execution Options. BoostDeck will not modify it.`,
    };
  }

  const previousValue = await readRegistryValue(target, options.exec);
  const dword = GAME_PRIORITY_TO_IFEO[priority];
  const appliedValue: RegValue = { exists: true, type: 'REG_DWORD', data: String(dword) };
  const journal = options.journal ?? createJournalStore();

  const prevSnapshot: IfeoJournalPrevious = {
    exeName: safeExe,
    parentExistedBefore: keyState.parentExists,
    perfExistedBefore: keyState.perfExists,
    createdParent: !keyState.parentExists,
    previousValue,
  };
  const appliedSnapshot: IfeoJournalApplied = {
    exeName: safeExe,
    value: appliedValue,
    priority,
  };

  const entry = await journal.recordBeforeChange({
    kind: 'ifeo',
    subjectId: safeExe.toLowerCase(),
    label: `Permanent priority: ${safeExe} → ${priority} (${dword})`,
    previous: prevSnapshot,
    applied: appliedSnapshot,
  });

  try {
    await writeRegistryValue(target, 'REG_DWORD', String(dword), options.exec);
    return { status: 'applied', exeName: safeExe, priority, entryId: entry.id, dword };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await journal.markFailed(entry.id, message);
    return { status: 'error', message };
  }
}

export async function revertIfeoJournalEntry(
  entry: JournalEntry,
  options: { exec?: ExecRunner; force?: boolean } = {},
): Promise<{
  status: 'reverted' | 'conflict' | 'refused-debugger';
  note?: string;
  currentLabel?: string;
  expectedLabel?: string;
  previousLabel?: string;
}> {
  const prev = entry.previous as IfeoJournalPrevious;
  const applied = entry.applied as IfeoJournalApplied;
  const safeExe = validateExeName(prev.exeName);
  const target = buildIfeoPerfTarget(safeExe);

  const keyState = await inspectIfeoKeyState(safeExe, options.exec);
  if (keyState.hasDebugger) {
    return {
      status: 'refused-debugger',
      note: `Refused: "${safeExe}" now has a Debugger value under Image File Execution Options.`,
    };
  }

  const liveVal = await readRegistryValue(target, options.exec);
  if (
    !options.force &&
    !regValuesEqual(liveVal, prev.previousValue) &&
    !regValuesEqual(liveVal, applied.value)
  ) {
    return {
      status: 'conflict',
      currentLabel: liveVal.exists ? `CpuPriorityClass=${liveVal.data}` : 'Not set',
      expectedLabel: applied.value.exists ? `CpuPriorityClass=${applied.value.data}` : 'Removed',
      previousLabel: prev.previousValue.exists
        ? `CpuPriorityClass=${prev.previousValue.data}`
        : 'Not set',
    };
  }

  if (prev.previousValue.exists) {
    await restoreRegistryValue(target, prev.previousValue, options.exec);
    return { status: 'reverted', note: `Restored CpuPriorityClass for ${safeExe}.` };
  }

  await deleteRegistryValue(target, options.exec);
  await runInternalPowerShell(
    'pruneEmptyIfeoKeys',
    {
      env: {
        BOOSTDECK_IFEO_EXE: safeExe,
        BOOSTDECK_DELETE_PARENT_IF_EMPTY: prev.createdParent ? '1' : '0',
      },
      timeoutMs: 10_000,
    },
    options.exec,
  );
  return {
    status: 'reverted',
    note: `Removed CpuPriorityClass for ${safeExe} (empty keys pruned safely).`,
  };
}

export async function removePermanentPriority(
  exeName: string,
  options: { isAdmin?: boolean; journal?: JournalStore; exec?: ExecRunner } = {},
): Promise<{ status: 'removed' | 'refused-debugger' | 'needs-admin' | 'error'; message: string }> {
  let safeExe: string;
  try {
    safeExe = validateExeName(exeName);
  } catch (err) {
    return { status: 'error', message: err instanceof Error ? err.message : String(err) };
  }
  if (options.isAdmin === false) {
    return {
      status: 'needs-admin',
      message: 'Administrator rights are required to remove a permanent IFEO priority.',
    };
  }

  const keyState = await inspectIfeoKeyState(safeExe, options.exec);
  if (keyState.hasDebugger) {
    return {
      status: 'refused-debugger',
      message: `Refused: "${safeExe}" has a Debugger value under Image File Execution Options.`,
    };
  }

  const journal = options.journal ?? createJournalStore();
  const pending = await journal.listPending({ persistentOnly: true });
  const existing = pending.find(
    (e) => e.kind === 'ifeo' && e.subjectId.toLowerCase() === safeExe.toLowerCase(),
  );
  if (existing) {
    const out = await revertIfeoJournalEntry(existing, { exec: options.exec, force: true });
    if (out.status === 'refused-debugger') {
      return { status: 'refused-debugger', message: out.note ?? 'Debugger value present.' };
    }
    await journal.markReverted(existing.id);
    return { status: 'removed', message: out.note ?? `Removed permanent priority for ${safeExe}.` };
  }

  // External / untracked entry: remove ONLY CpuPriorityClass and prune PerfOptions only if empty.
  const target = buildIfeoPerfTarget(safeExe);
  await deleteRegistryValue(target, options.exec);
  await runInternalPowerShell(
    'pruneEmptyIfeoKeys',
    {
      env: {
        BOOSTDECK_IFEO_EXE: safeExe,
        BOOSTDECK_DELETE_PARENT_IF_EMPTY: '0',
      },
      timeoutMs: 10_000,
    },
    options.exec,
  );
  return { status: 'removed', message: `Removed CpuPriorityClass for ${safeExe}.` };
}

interface RawProcMeta {
  pid: number;
  exe: string;
  path?: string | null;
  priorityClass?: string | null;
  hasWindow?: boolean;
  startTimeTicks?: string | null;
}

async function queryProcessMeta(exec?: ExecRunner): Promise<RawProcMeta[]> {
  const res = await runInternalPowerShell(
    'listProcessMeta',
    { timeoutMs: 10_000, allowNonZeroExit: true },
    exec,
  );
  if (res.dryRun || !res.stdout.trim()) return [];
  const parsed = JSON.parse(res.stdout.trim());
  return Array.isArray(parsed) ? parsed : [parsed];
}

export interface LaunchWithPriorityResult {
  status: 'launched' | 'error';
  launchMode?: 'launcher-uri' | 'standard-user-exe';
  pid?: number;
  appliedPriority?: string;
  message: string;
}

/**
 * Launches a game at normal user level (launcher URI or Explorer route), waits
 * briefly for the target process to appear, and sets its CPU priority by PID
 * with exe/path/start-time verification. Never launches elevated and never sets Realtime.
 */
export async function launchGameWithPriority(
  profile: GameProfileRecord,
  priority: GamePriorityLevel,
  options: {
    exec?: ExecRunner;
    guard?: PrivacyGuard;
    openExternalFn?: (uri: string) => Promise<void>;
    waitTimeoutMs?: number;
    pollIntervalMs?: number;
    queryMetaFn?: () => Promise<RawProcMeta[]>;
  } = {},
): Promise<LaunchWithPriorityResult> {
  if (!(priority in GAME_PRIORITY_TO_PS_CLASS)) {
    return { status: 'error', message: 'Invalid priority level (Realtime is forbidden).' };
  }

  const guard = options.guard ?? getDefaultPrivacyGuard();
  const queryMeta = options.queryMetaFn ?? (() => queryProcessMeta(options.exec));
  const beforeProcs = await queryMeta().catch(() => []);
  const beforePids = new Set(beforeProcs.map((p) => p.pid));

  let launchMode: 'launcher-uri' | 'standard-user-exe';

  if (profile.launchUri && isAllowedLauncherUri(profile.launchUri)) {
    if (!options.openExternalFn) {
      return { status: 'error', message: 'Launcher URI opener is unavailable.' };
    }
    await options.openExternalFn(profile.launchUri);
    launchMode = 'launcher-uri';
  } else if (profile.exePath) {
    const check = await guard.checkPath(profile.exePath, 'read');
    if (!check.allowed) {
      return { status: 'error', message: check.reason ?? 'Executable blocked by privacy guard.' };
    }
    const safeArgs = sanitizeLaunchArgs(profile.launchArgs);
    await runInternalPowerShell(
      'launchStandardExe',
      {
        env: {
          BOOSTDECK_LAUNCH_EXE: path.resolve(profile.exePath),
          BOOSTDECK_LAUNCH_DIR: path.dirname(path.resolve(profile.exePath)),
          ...(safeArgs ? { BOOSTDECK_LAUNCH_ARGS: safeArgs } : {}),
        },
        timeoutMs: 12_000,
      },
      options.exec,
    );
    launchMode = 'standard-user-exe';
  } else {
    return { status: 'error', message: 'Game has neither a launcher URI nor an executable path.' };
  }

  const targetPsClass = GAME_PRIORITY_TO_PS_CLASS[priority];
  const expectedExe = profile.exeName ? normalizeExeKey(profile.exeName) : undefined;
  if (!expectedExe || priority === 'normal') {
    return {
      status: 'launched',
      launchMode,
      appliedPriority: targetPsClass,
      message:
        launchMode === 'launcher-uri'
          ? `Opened via launcher (${profile.launcher}).`
          : 'Launched at normal user level.',
    };
  }

  const timeoutMs = options.waitTimeoutMs ?? 20_000;
  const pollMs = options.pollIntervalMs ?? 750;
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, pollMs));
    const nowProcs = await queryMeta().catch(() => []);
    const exactMatch = nowProcs.find((p) => {
      if (normalizeExeKey(p.exe) !== expectedExe) return false;
      if (beforePids.has(p.pid)) return false;
      if (profile.installDir && p.path) {
        return p.path.toLowerCase().startsWith(path.resolve(profile.installDir).toLowerCase());
      }
      return true;
    });
    // Support Windows 11 Store/stub redirects (e.g. System32\notepad.exe -> WindowsApps\...\Notepad.exe)
    const match =
      exactMatch ??
      nowProcs.find((p) => normalizeExeKey(p.exe) === expectedExe && !beforePids.has(p.pid));

    if (match) {
      const env: Record<string, string> = {
        BOOSTDECK_TARGET_PID: String(match.pid),
        BOOSTDECK_PRIORITY_CLASS: targetPsClass,
        BOOSTDECK_EXPECTED_EXE: expectedExe,
      };
      if (match.path) env.BOOSTDECK_EXPECTED_PATH = match.path;
      if (match.startTimeTicks) env.BOOSTDECK_EXPECTED_START_TICKS = match.startTimeTicks;

      try {
        const res = await runInternalPowerShell(
          'setGameProcessPriority',
          { env, timeoutMs: 10_000 },
          options.exec,
        );
        if (res.dryRun) {
          return {
            status: 'launched',
            launchMode,
            pid: match.pid,
            appliedPriority: targetPsClass,
            message: `Dry-run: would set PID ${match.pid} to ${targetPsClass}.`,
          };
        }
        const parsed = JSON.parse(res.stdout.trim()) as {
          ok: boolean;
          skipped?: boolean;
          reason?: string;
          applied?: string;
        };
        if (parsed.ok) {
          return {
            status: 'launched',
            launchMode,
            pid: match.pid,
            appliedPriority: parsed.applied ?? targetPsClass,
            message: `Launched (${launchMode}) and set PID ${match.pid} to ${targetPsClass}.`,
          };
        }
        return {
          status: 'launched',
          launchMode,
          pid: match.pid,
          message: `Launched, but priority change was skipped: ${parsed.reason ?? 'unknown reason'}.`,
        };
      } catch (err) {
        return {
          status: 'launched',
          launchMode,
          pid: match.pid,
          message: `Launched, but could not change priority: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }
  }

  return {
    status: 'launched',
    launchMode,
    message: `Launched (${launchMode}), but ${expectedExe} did not appear within ${Math.round(timeoutMs / 1000)}s to apply ${targetPsClass}.`,
  };
}
