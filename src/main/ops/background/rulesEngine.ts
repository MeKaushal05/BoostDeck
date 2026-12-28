import type {
  BackgroundRulePreviewItemDto,
  ProcessIdentityDto,
  RunningProcessDto,
} from '@shared/ipc';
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
  executablePath?: string;
  startTimeTicks?: string;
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

function identityEnvFor(
  identity: ProcessIdentityDto | undefined,
  exeKey: string,
  pid: number,
  fallbackPath?: string,
): Record<string, string> {
  const env: Record<string, string> = {
    BOOSTDECK_TARGET_PID: String(pid),
    BOOSTDECK_EXPECTED_EXE: identity?.exe || exeKey,
  };
  const expPath = identity?.executablePath || fallbackPath;
  if (expPath) {
    env.BOOSTDECK_EXPECTED_PATH = expPath;
  }
  if (identity?.startTimeTicks) {
    env.BOOSTDECK_EXPECTED_START_TICKS = identity.startTimeTicks;
  }
  return env;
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

    const identityByPid = new Map<number, ProcessIdentityDto>();
    for (const id of proc.identities ?? []) {
      identityByPid.set(id.pid, id);
    }

    if (saved.rule === 'lower_priority') {
      const loweredPids: number[] = [];
      for (const pid of proc.pids) {
        if (evaluateProcessLock(exeKey, { pid, category: proc.category }).locked) continue;
        const identity = identityByPid.get(pid);
        try {
          const idEnv = identityEnvFor(identity, exeKey, pid, proc.pathHint);
          const res = await runInternalPowerShell(
            'setProcessPriority',
            {
              timeoutMs: 6000,
              env: {
                ...idEnv,
                BOOSTDECK_PRIORITY_CLASS: 'BelowNormal',
              },
            },
            options.exec,
          );
          if (!res.dryRun && res.stdout.trim()) {
            const parsed = JSON.parse(res.stdout.trim()) as {
              ok?: boolean;
              skipped?: boolean;
              reason?: string;
              previous?: string;
              executablePath?: string;
              startTimeTicks?: string;
            };
            if (parsed.skipped || parsed.ok === false) {
              summary.skipped.push({
                exe: exeKey,
                reason: parsed.reason ?? 'PID identity changed; skipped',
              });
              continue;
            }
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
                priorityClass: parsed.previous || proc.priorityClass || 'Normal',
                executablePath: parsed.executablePath || identity?.executablePath,
                startTimeTicks: parsed.startTimeTicks || identity?.startTimeTicks,
              },
              applied: { priorityClass: 'BelowNormal' },
            });
            summary.entryIds.push(entry.id);
          } else {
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
                executablePath: identity?.executablePath,
                startTimeTicks: identity?.startTimeTicks,
              },
              applied: { priorityClass: 'BelowNormal' },
            });
            summary.entryIds.push(entry.id);
          }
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
      let anyMismatch = false;

      const targetPids = [proc.pid, ...proc.pids.filter((p) => p !== proc.pid)];
      for (const pid of targetPids) {
        if (evaluateProcessLock(exeKey, { pid, category: proc.category }).locked) continue;
        const identity = identityByPid.get(pid);
        const idEnv = identityEnvFor(identity, exeKey, pid, proc.pathHint);
        try {
          const gracefulRes = await runInternalPowerShell(
            'closeProcessGraceful',
            {
              timeoutMs: 12_000,
              env: {
                ...idEnv,
                BOOSTDECK_WAIT_MS: waitMs,
              },
            },
            options.exec,
          );

          let exited = false;
          let skippedMismatch = false;
          if (gracefulRes.dryRun) {
            exited = true;
          } else if (gracefulRes.stdout.trim()) {
            const parsed = JSON.parse(gracefulRes.stdout.trim()) as {
              exited?: boolean;
              skipped?: boolean;
              reason?: string;
              executablePath?: string | null;
            };
            if (parsed.skipped) {
              skippedMismatch = true;
              anyMismatch = true;
              summary.skipped.push({
                exe: exeKey,
                reason: parsed.reason ?? 'PID identity changed; skipped',
              });
            } else {
              exited = Boolean(parsed.exited);
              if (!safeExePath && parsed.executablePath?.toLowerCase().endsWith('.exe')) {
                const check = await guard.checkPath(parsed.executablePath, 'read');
                if (check.allowed) safeExePath = parsed.executablePath;
              }
            }
          }

          if (skippedMismatch) continue;

          if (!exited && saved.forceClose) {
            const forceRes = await runInternalPowerShell(
              'forceCloseProcess',
              {
                timeoutMs: 8000,
                env: idEnv,
              },
              options.exec,
            );
            if (!forceRes.dryRun && forceRes.stdout.trim()) {
              const fParsed = JSON.parse(forceRes.stdout.trim()) as {
                exited?: boolean;
                skipped?: boolean;
                reason?: string;
              };
              if (fParsed.skipped) {
                anyMismatch = true;
                summary.skipped.push({
                  exe: exeKey,
                  reason: fParsed.reason ?? 'PID identity changed; skipped force close',
                });
                continue;
              }
              exited = Boolean(fParsed.exited);
            } else {
              exited = true;
            }
            if (exited) usedForce = true;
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
      } else if (!anyMismatch) {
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
    const env: Record<string, string> = {
      BOOSTDECK_TARGET_PID: String(prev.pid),
      BOOSTDECK_PRIORITY_CLASS: validClass,
      BOOSTDECK_EXPECTED_EXE: prev.exe,
    };
    if (prev.executablePath) env.BOOSTDECK_EXPECTED_PATH = prev.executablePath;
    if (prev.startTimeTicks) env.BOOSTDECK_EXPECTED_START_TICKS = prev.startTimeTicks;

    try {
      const res = await runInternalPowerShell(
        'setProcessPriority',
        { timeoutMs: 6000, env },
        options.exec,
      );
      if (!res.dryRun && res.stdout.trim()) {
        const parsed = JSON.parse(res.stdout.trim()) as { skipped?: boolean; reason?: string };
        if (parsed.skipped) {
          return { note: `Skipped restoring priority for ${prev.name}: ${parsed.reason}.` };
        }
      }
      return { note: `Priority restored for ${prev.name}.` };
    } catch {
      return { note: `${prev.name} is no longer running.` };
    }
  }

  if (entry.kind === 'closed-app') {
    const prev = entry.previous as ClosedAppJournalPrevious;
    if (
      !prev.executablePath ||
      !prev.executablePath.toLowerCase().endsWith('.exe') ||
      prev.executablePath.includes('..') ||
      /["\0\r\n]/.test(prev.executablePath)
    ) {
      return { note: `Skipped reopening ${prev.name} (path unavailable or invalid).` };
    }
    if (evaluateProcessLock(prev.executablePath).locked) {
      return { note: `Skipped reopening ${prev.name} (protected executable).` };
    }
    const check = await guard.checkPath(prev.executablePath, 'read');
    if (!check.allowed) {
      return { note: `Blocked reopening ${prev.name} (path denied by privacy guard).` };
    }
    const st = await guard.lstatEntry(prev.executablePath).catch(() => null);
    if (st?.isSymbolicLink) {
      return { note: `Blocked reopening ${prev.name} (symlink or junction).` };
    }
    await runInternalPowerShell(
      'relaunchApp',
      {
        timeoutMs: 8000,
        env: { BOOSTDECK_RELAUNCH_EXE: prev.executablePath },
      },
      options.exec,
    );
    return { note: `Reopened ${prev.name} at standard user level.` };
  }

  throw new Error(`Unsupported background journal entry kind: ${entry.kind}`);
}
