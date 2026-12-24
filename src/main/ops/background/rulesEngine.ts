import type { BackgroundRulePreviewItemDto, RunningProcessDto } from '@shared/ipc';
import { runInternalPowerShell, type ExecRunner } from '../exec';
import { createJournalStore, type JournalEntry, type JournalStore } from '../journal';
import { getDefaultPrivacyGuard, type PrivacyGuard } from '../privacyGuard';
import { evaluateProcessLock, normalizeExeKey } from './locked';
import type { BackgroundRulesSnapshot } from './rulesStore';

export interface PriorityJournalPrevious {
  pid: number;
  exe: string;
  name: string;
  priorityClass: string;
}

export interface ClosedAppJournalPrevious {
  exe: string;
  name: string;
  executablePath: string | null;
  wasForceClosed: boolean;
}

export interface RuleExecutionSummary {
  lowered: Array<{ exe: string; name: string; pids: number[] }>;
  closed: Array<{ exe: string; name: string; executablePath: string | null; forced: boolean }>;
  skipped: Array<{ exe: string; reason: string }>;
  entryIds: string[];
  errors: string[];
}

function describeRuleAction(rule: string, forceClose: boolean): string {
  if (rule === 'lower_priority') return 'Lower priority to Below Normal while gaming';
  if (rule === 'close_reopen') {
    return forceClose
      ? 'Close gracefully (force if unresponsive), reopen on restore'
      : 'Close gracefully, reopen on restore';
  }
  if (rule === 'keep_off_startup') return 'Managed in Startup tab (stays running this session)';
  return 'Leave alone';
}

export function buildRulesPreview(
  processes: readonly RunningProcessDto[],
  rulesSnapshot: BackgroundRulesSnapshot,
): BackgroundRulePreviewItemDto[] {
  const preview: BackgroundRulePreviewItemDto[] = [];
  for (const proc of processes) {
    if (proc.locked) continue;
    const exeKey = normalizeExeKey(proc.exe);
    if (evaluateProcessLock(exeKey, { pid: proc.pid, category: proc.category }).locked) continue;
    const saved = rulesSnapshot.rules[exeKey];
    if (!saved || saved.rule === 'leave') continue;
    preview.push({
      exe: proc.exe,
      name: proc.name,
      rule: saved.rule,
      forceClose: Boolean(saved.forceClose),
      pids: proc.pids,
      estimatedMemoryMb: proc.memoryMb,
      actionSummary: describeRuleAction(saved.rule, Boolean(saved.forceClose)),
    });
  }
  return preview;
}

export async function applyBackgroundRules(
  processes: readonly RunningProcessDto[],
  rulesSnapshot: BackgroundRulesSnapshot,
  options: {
    exec?: ExecRunner;
    journal?: JournalStore;
    guard?: PrivacyGuard;
    gracefulWaitMs?: number;
  } = {},
): Promise<RuleExecutionSummary> {
  const journal = options.journal ?? createJournalStore();
  const guard = options.guard ?? getDefaultPrivacyGuard();
  const waitMs = String(options.gracefulWaitMs ?? 2500);

  const summary: RuleExecutionSummary = {
    lowered: [],
    closed: [],
    skipped: [],
    entryIds: [],
    errors: [],
  };

  for (const proc of processes) {
    const exeKey = normalizeExeKey(proc.exe);
    const saved = rulesSnapshot.rules[exeKey];
    if (!saved || saved.rule === 'leave' || saved.rule === 'keep_off_startup') {
      continue;
    }

    const lock = evaluateProcessLock(exeKey, { pid: proc.pid, category: proc.category });
    if (proc.locked || lock.locked) {
      summary.skipped.push({
        exe: exeKey,
        reason: proc.lockedReason ?? lock.reason ?? 'Locked process',
      });
      continue;
    }

    if (saved.rule === 'lower_priority') {
      const loweredPids: number[] = [];
      for (const pid of proc.pids) {
        if (evaluateProcessLock(exeKey, { pid, category: proc.category }).locked) continue;
        try {
          const entry = await journal.recordBeforeChange<
            PriorityJournalPrevious,
            { priorityClass: string }
          >({
            kind: 'priority',
            subjectId: `${exeKey}:${pid}`,
            label: `Priority: ${proc.name}`,
            previous: {
              pid,
              exe: exeKey,
              name: proc.name,
              priorityClass: proc.priorityClass ?? 'Normal',
            },
            applied: { priorityClass: 'BelowNormal' },
          });
          await runInternalPowerShell(
            'setProcessPriority',
            {
              timeoutMs: 6000,
              env: {
                BOOSTDECK_TARGET_PID: String(pid),
                BOOSTDECK_PRIORITY_CLASS: 'BelowNormal',
              },
            },
            options.exec,
          );
          summary.entryIds.push(entry.id);
          loweredPids.push(pid);
        } catch (err) {
          summary.errors.push(
            `Could not lower priority for ${proc.name} (PID ${pid}): ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }
      if (loweredPids.length > 0) {
        summary.lowered.push({ exe: exeKey, name: proc.name, pids: loweredPids });
      }
      continue;
    }

    if (saved.rule === 'close_reopen') {
      let safeExePath: string | null = null;
      if (proc.pathHint && proc.pathHint.toLowerCase().endsWith('.exe')) {
        const check = await guard.checkPath(proc.pathHint, 'read');
        if (check.allowed) safeExePath = proc.pathHint;
      }

      let closedAny = false;
      let usedForce = false;

      // Graceful close first on the primary PID (then remaining PIDs if still running).
      const targetPids = [proc.pid, ...proc.pids.filter((p) => p !== proc.pid)];
      for (const pid of targetPids) {
        if (evaluateProcessLock(exeKey, { pid, category: proc.category }).locked) continue;
        try {
          const gracefulRes = await runInternalPowerShell(
            'closeProcessGraceful',
            {
              timeoutMs: 12_000,
              env: {
                BOOSTDECK_TARGET_PID: String(pid),
                BOOSTDECK_WAIT_MS: waitMs,
              },
            },
            options.exec,
          );

          let exited = false;
          if (gracefulRes.dryRun) {
            exited = true;
          } else if (gracefulRes.stdout.trim()) {
            const parsed = JSON.parse(gracefulRes.stdout.trim()) as {
              exited?: boolean;
              executablePath?: string | null;
            };
            exited = Boolean(parsed.exited);
            if (!safeExePath && parsed.executablePath?.toLowerCase().endsWith('.exe')) {
              const check = await guard.checkPath(parsed.executablePath, 'read');
              if (check.allowed) safeExePath = parsed.executablePath;
            }
          }

          if (!exited && saved.forceClose) {
            await runInternalPowerShell(
              'forceCloseProcess',
              {
                timeoutMs: 8000,
                env: { BOOSTDECK_TARGET_PID: String(pid) },
              },
              options.exec,
            );
            exited = true;
            usedForce = true;
          }

          if (exited) {
            closedAny = true;
          }
        } catch (err) {
          summary.errors.push(
            `Could not close ${proc.name} (PID ${pid}): ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }

      if (closedAny) {
        const entry = await journal.recordBeforeChange<
          ClosedAppJournalPrevious,
          { closed: boolean }
        >({
          kind: 'closed-app',
          subjectId: exeKey,
          label: `Reopen app: ${proc.name}`,
          previous: {
            exe: exeKey,
            name: proc.name,
            executablePath: safeExePath,
            wasForceClosed: usedForce,
          },
          applied: { closed: true },
        });
        summary.entryIds.push(entry.id);
        summary.closed.push({
          exe: exeKey,
          name: proc.name,
          executablePath: safeExePath,
          forced: usedForce,
        });
      } else {
        summary.skipped.push({
          exe: exeKey,
          reason: saved.forceClose
            ? 'App could not be closed'
            : 'App did not close gracefully (force-close is off)',
        });
      }
    }
  }

  return summary;
}

export async function revertBackgroundJournalEntry(
  entry: JournalEntry,
  options: { exec?: ExecRunner; guard?: PrivacyGuard } = {},
): Promise<{ note?: string }> {
  const guard = options.guard ?? getDefaultPrivacyGuard();

  if (entry.kind === 'priority') {
    const prev = entry.previous as PriorityJournalPrevious;
    const validClass = prev.priorityClass === 'BelowNormal' ? 'BelowNormal' : 'Normal';
    try {
      await runInternalPowerShell(
        'setProcessPriority',
        {
          timeoutMs: 6000,
          env: {
            BOOSTDECK_TARGET_PID: String(prev.pid),
            BOOSTDECK_PRIORITY_CLASS: validClass,
          },
        },
        options.exec,
      );
      return { note: `Priority restored for ${prev.name}.` };
    } catch {
      // Process may already have exited; treat restore cleanly.
      return { note: `${prev.name} is no longer running.` };
    }
  }

  if (entry.kind === 'closed-app') {
    const prev = entry.previous as ClosedAppJournalPrevious;
    if (!prev.executablePath || !prev.executablePath.toLowerCase().endsWith('.exe')) {
      return { note: `Skipped reopening ${prev.name} (path unavailable).` };
    }
    const check = await guard.checkPath(prev.executablePath, 'read');
    if (!check.allowed) {
      return { note: `Blocked reopening ${prev.name} (path denied by privacy guard).` };
    }
    await runInternalPowerShell(
      'relaunchApp',
      {
        timeoutMs: 8000,
        env: { BOOSTDECK_RELAUNCH_EXE: prev.executablePath },
      },
      options.exec,
    );
    return { note: `Reopened ${prev.name}.` };
  }

  throw new Error(`Unsupported background journal entry kind: ${entry.kind}`);
}
