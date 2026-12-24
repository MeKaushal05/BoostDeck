import type { RunningProcessDto } from '@shared/ipc';
import { evaluateProcessLock, normalizeExeKey } from '../background/locked';
import { runInternalPowerShell, type ExecRunner } from '../exec';

export interface MemoryTrimResult {
  trimmed: Array<{ exe: string; name: string; pid: number; freedBytes: number }>;
  skipped: Array<{ exe: string; reason: string }>;
  totalFreedBytes: number;
}

/**
 * Requests Windows to trim working-set pages strictly for unlocked, non-game
 * background executables that the user explicitly ticked. Windows may page
 * trimmed memory back in whenever those apps become active again.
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

    for (const pid of proc.pids) {
      if (evaluateProcessLock(exeKey, { pid, category: proc.category }).locked) continue;
      try {
        const res = await runInternalPowerShell(
          'trimProcessWorkingSet',
          {
            timeoutMs: 6000,
            env: { BOOSTDECK_TARGET_PID: String(pid) },
          },
          exec,
        );
        if (res.dryRun || !res.stdout.trim()) continue;
        const parsed = JSON.parse(res.stdout.trim()) as {
          ok?: boolean;
          beforeBytes?: number;
          afterBytes?: number;
        };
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
