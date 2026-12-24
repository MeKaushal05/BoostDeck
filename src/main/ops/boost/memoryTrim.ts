import type { ProcessIdentityDto, RunningProcessDto } from '@shared/ipc';
import { evaluateProcessLock, normalizeExeKey } from '../background/locked';
import { runInternalPowerShell, type ExecRunner } from '../exec';

export interface MemoryTrimResult {
  trimmed: Array<{ exe: string; name: string; pid: number; freedBytes: number }>;
  skipped: Array<{ exe: string; reason: string }>;
  totalFreedBytes: number;
}

/**
 * Requests Windows to trim working-set pages strictly for unlocked, non-game
 * background executables that the user explicitly ticked. Re-verifies process
 * identity (exe name, path, and start time) before every trim call to guard
 * against PID reuse. Windows may page trimmed memory back in on demand.
 */
export async function trimTickedProcesses(
  processes: readonly RunningProcessDto[],
  tickedExes: readonly string[],
  exec?: ExecRunner,
): Promise<MemoryTrimResult> {
  const allowedSet = new Set(tickedExes.map((e) => normalizeExeKey(e)));
  const result: MemoryTrimResult = {
    trimmed: [],
    skipped: [],
    totalFreedBytes: 0,
  };

  if (allowedSet.size === 0) return result;

  for (const proc of processes) {
    const exeKey = normalizeExeKey(proc.exe);
    if (!allowedSet.has(exeKey)) continue;

    const lock = evaluateProcessLock(exeKey, { pid: proc.pid, category: proc.category });
    if (proc.locked || lock.locked) {
      result.skipped.push({
        exe: exeKey,
        reason: proc.lockedReason ?? lock.reason ?? 'Locked process',
      });
      continue;
    }

    const identityByPid = new Map<number, ProcessIdentityDto>();
    for (const id of proc.identities ?? []) {
      identityByPid.set(id.pid, id);
    }

    for (const pid of proc.pids) {
      if (evaluateProcessLock(exeKey, { pid, category: proc.category }).locked) continue;
      const identity = identityByPid.get(pid);
      const env: Record<string, string> = {
        BOOSTDECK_TARGET_PID: String(pid),
        BOOSTDECK_EXPECTED_EXE: identity?.exe || exeKey,
      };
      const expPath = identity?.executablePath || proc.pathHint;
      if (expPath) env.BOOSTDECK_EXPECTED_PATH = expPath;
      if (identity?.startTimeTicks) env.BOOSTDECK_EXPECTED_START_TICKS = identity.startTimeTicks;

      try {
        const res = await runInternalPowerShell(
          'trimProcessWorkingSet',
          { timeoutMs: 6000, env },
          exec,
        );
        if (res.dryRun || !res.stdout.trim()) continue;
        const parsed = JSON.parse(res.stdout.trim()) as {
          ok?: boolean;
          skipped?: boolean;
          reason?: string;
          beforeBytes?: number;
          afterBytes?: number;
        };
        if (parsed.skipped || parsed.ok === false) {
          result.skipped.push({
            exe: exeKey,
            reason: parsed.reason ?? `PID ${pid} identity changed; skipped`,
          });
          continue;
        }
        const freed = Math.max(0, (parsed.beforeBytes ?? 0) - (parsed.afterBytes ?? 0));
        result.trimmed.push({ exe: exeKey, name: proc.name, pid, freedBytes: freed });
        result.totalFreedBytes += freed;
      } catch {
        result.skipped.push({ exe: exeKey, reason: `Could not trim PID ${pid}` });
      }
    }
  }

  return result;
}
