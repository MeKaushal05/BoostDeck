import type { RunningProcessDto } from '@shared/ipc';
import { evaluateProcessLock, normalizeExeKey } from '../background/locked';
import { runInternalPowerShell, type ExecRunner } from '../exec';
import { createJournalStore, type JournalStore } from '../journal';

export interface SmartBalanceOptions {
  activeGameExe: string;
  cpuThresholdPct?: number;
  exec?: ExecRunner;
  journal?: JournalStore;
}

export interface SmartBalanceCycleResult {
  lowered: Array<{ pid: number; exe: string; previous: string }>;
  skipped: Array<{ pid: number; exe: string; reason: string }>;
}

/**
 * Temporarily lowers priority of heavy non-locked background processes while a
 * configured game runs. Never touches the active game or locked processes, and
 * records every change as a volatile `'priority'` journal entry so exit/restore
 * puts everything back cleanly.
 */
export async function applySmartBalanceCycle(
  processes: readonly RunningProcessDto[],
  options: SmartBalanceOptions,
): Promise<SmartBalanceCycleResult> {
  const threshold = options.cpuThresholdPct ?? 10;
  const gameKey = normalizeExeKey(options.activeGameExe);
  const journal = options.journal ?? createJournalStore();
  const lowered: SmartBalanceCycleResult['lowered'] = [];
  const skipped: SmartBalanceCycleResult['skipped'] = [];

  for (const proc of processes) {
    const exeKey = normalizeExeKey(proc.exe);
    if (exeKey === gameKey) continue;
    const lock = evaluateProcessLock(exeKey, {
      pid: proc.pid,
      category: proc.category,
      activeGameExes: new Set([gameKey]),
    });
    if (proc.locked || lock.locked) continue;
    if (proc.cpuPct < threshold) continue;
    if (proc.priorityClass === 'BelowNormal' || proc.priorityClass === 'Idle') continue;

    for (const ident of proc.identities) {
      const env: Record<string, string> = {
        BOOSTDECK_TARGET_PID: String(ident.pid),
        BOOSTDECK_PRIORITY_CLASS: 'BelowNormal',
        BOOSTDECK_EXPECTED_EXE: exeKey,
      };
      if (ident.executablePath) env.BOOSTDECK_EXPECTED_PATH = ident.executablePath;
      if (ident.startTimeTicks) env.BOOSTDECK_EXPECTED_START_TICKS = ident.startTimeTicks;

      try {
        const res = await runInternalPowerShell(
          'setProcessPriority',
          { env, timeoutMs: 10_000 },
          options.exec,
        );
        if (res.dryRun || !res.stdout.trim()) continue;
        const parsed = JSON.parse(res.stdout.trim()) as {
          ok: boolean;
          skipped?: boolean;
          reason?: string;
          previous?: string;
          executablePath?: string;
          startTimeTicks?: string;
        };
        if (parsed.skipped) {
          skipped.push({ pid: ident.pid, exe: exeKey, reason: parsed.reason ?? 'PID mismatch' });
          continue;
        }
        if (parsed.ok && parsed.previous) {
          await journal.recordBeforeChange({
            kind: 'priority',
            subjectId: `${exeKey}:${ident.pid}`,
            label: `Smart Balance: ${proc.name} → BelowNormal`,
            previous: {
              pid: ident.pid,
              exe: exeKey,
              priorityClass: parsed.previous,
              executablePath: parsed.executablePath ?? ident.executablePath,
              startTimeTicks: parsed.startTimeTicks ?? ident.startTimeTicks,
            },
            applied: { priorityClass: 'BelowNormal' },
          });
          lowered.push({ pid: ident.pid, exe: exeKey, previous: parsed.previous });
        }
      } catch (err) {
        skipped.push({
          pid: ident.pid,
          exe: exeKey,
          reason: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  return { lowered, skipped };
}
