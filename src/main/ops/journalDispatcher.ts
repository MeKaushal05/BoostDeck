import { checkAccountContext } from './accountCheck';
import { revertBackgroundJournalEntry } from './background/rulesEngine';
import { revertStartupEntry } from './background/startup';
import type { ExecRunner } from './exec';
import { revertCompatFixJournalEntry } from './games/fixerEngine';
import { revertIfeoJournalEntry } from './games/priority';
import { createJournalStore, validateJournalEntryPayload, type JournalStore } from './journal';
import { getActivePowerPlan, listPowerPlans, setActivePowerPlan } from './power';
import type { PrivacyGuard } from './privacyGuard';
import {
  revertJournalEntry as revertTweakEntry,
  type RevertAllResponse,
  type RevertTweakResponse,
} from './tweaks';

export interface PowerJournalPrevious {
  guid: string;
  name: string;
}

export async function revertAnyJournalEntry(
  entryId: string,
  options: {
    journal?: JournalStore;
    exec?: ExecRunner;
    guard?: PrivacyGuard;
    force?: boolean;
    skipAccountCheck?: boolean;
  } = {},
): Promise<RevertTweakResponse> {
  const journal = options.journal ?? createJournalStore();
  await journal.expirePostRebootEntries();
  const snapshot = await journal.load();
  const entry = snapshot.entries.find((e) => e.id === entryId);
  if (!entry || entry.status === 'reverted' || entry.status === 'expired') {
    return {
      status: 'already-reverted',
      entryId,
      message:
        entry?.status === 'expired'
          ? (entry.expiredReason ?? 'Expired after reboot.')
          : 'This change has already been reverted.',
    };
  }

  const payloadCheck = validateJournalEntryPayload(entry);
  if (!payloadCheck.valid) {
    await journal.markFailed(entry.id, `Rejected invalid journal entry: ${payloadCheck.reason}`);
    return {
      status: 'error',
      message: `Rejected invalid journal entry: ${payloadCheck.reason}`,
    };
  }

  if (entry.kind === 'tweak') {
    return revertTweakEntry(entryId, {
      journal,
      exec: options.exec,
      force: options.force,
      skipAccountCheck: options.skipAccountCheck,
    });
  }

  if (
    !options.skipAccountCheck &&
    (entry.kind === 'startup' || entry.kind === 'compat-fix' || entry.kind === 'ifeo')
  ) {
    const account = await checkAccountContext(options.exec);
    if (account.mismatch) {
      return {
        status: 'account-mismatch',
        message: account.reason ?? 'Account mismatch detected.',
      };
    }
  }

  try {
    let note: string | undefined;
    if (entry.kind === 'startup' || entry.kind === 'task') {
      await revertStartupEntry(entry, options.exec);
      note = `Restored ${entry.label}.`;
    } else if (entry.kind === 'priority' || entry.kind === 'closed-app') {
      const outcome = await revertBackgroundJournalEntry(entry, {
        exec: options.exec,
        guard: options.guard,
      });
      note = outcome.note;
    } else if (entry.kind === 'ifeo') {
      const outcome = await revertIfeoJournalEntry(entry, {
        exec: options.exec,
        force: options.force,
      });
      if (outcome.status === 'refused-debugger') {
        return { status: 'error', message: outcome.note ?? 'IFEO Debugger value is present.' };
      }
      if (outcome.status === 'conflict') {
        return {
          status: 'conflict',
          entryId: entry.id,
          tweakName: entry.label,
          message: `${entry.label} was changed outside BoostDeck. Overwrite?`,
          currentLabel: outcome.currentLabel ?? 'Unknown',
          expectedAppliedLabel: outcome.expectedLabel ?? 'Unknown',
          previousLabel: outcome.previousLabel ?? 'Unknown',
        };
      }
      note = outcome.note;
    } else if (entry.kind === 'compat-fix') {
      const outcome = await revertCompatFixJournalEntry(entry, {
        exec: options.exec,
        force: options.force,
      });
      if (outcome.status === 'conflict') {
        return {
          status: 'conflict',
          entryId: entry.id,
          tweakName: entry.label,
          message: outcome.note ?? `${entry.label} was changed outside BoostDeck.`,
          currentLabel: 'Modified externally',
          expectedAppliedLabel: 'BoostDeck value',
          previousLabel: 'Previous snapshot',
        };
      }
      note = outcome.note;
    } else if (entry.kind === 'power') {
      const prev = entry.previous as PowerJournalPrevious;
      const applied = entry.applied as PowerJournalPrevious | undefined;
      if (prev?.guid) {
        const availablePlans = await listPowerPlans(options.exec).catch(() => []);
        if (
          availablePlans.length > 0 &&
          !availablePlans.some((p) => p.guid.toLowerCase() === prev.guid.toLowerCase())
        ) {
          return {
            status: 'error',
            message: `Previous power plan GUID (${prev.guid}) does not exist on this PC.`,
          };
        }
        const live = await getActivePowerPlan(options.exec).catch(() => null);
        if (live && live.guid.toLowerCase() === prev.guid.toLowerCase()) {
          await journal.markReverted(entry.id);
          return {
            status: 'already-reverted',
            entryId: entry.id,
            liveApplied: true,
            note: `Power plan is already ${prev.name}.`,
          };
        }
        if (
          !options.force &&
          live &&
          applied?.guid &&
          live.guid.toLowerCase() !== applied.guid.toLowerCase()
        ) {
          return {
            status: 'conflict',
            entryId: entry.id,
            tweakName: entry.label,
            message: 'The active power plan was changed outside BoostDeck. Overwrite it?',
            currentLabel: live.name,
            expectedAppliedLabel: applied.name,
            previousLabel: prev.name,
          };
        }
        await setActivePowerPlan(prev.guid, options.exec);
        note = `Restored power plan (${prev.name}).`;
      }
    } else {
      return { status: 'error', message: `Unsupported journal entry kind: ${entry.kind}` };
    }

    await journal.markReverted(entry.id);
    return { status: 'reverted', entryId: entry.id, liveApplied: true, note };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await journal.markFailed(entry.id, message);
    return { status: 'error', message };
  }
}

export async function revertAllAnyPending(
  options: {
    journal?: JournalStore;
    exec?: ExecRunner;
    guard?: PrivacyGuard;
    force?: boolean;
    skipAccountCheck?: boolean;
  } = {},
): Promise<RevertAllResponse> {
  if (!options.skipAccountCheck) {
    const account = await checkAccountContext(options.exec);
    if (account.mismatch) {
      return {
        reverted: [],
        conflicts: [],
        failed: [],
        accountMismatch: account.reason ?? 'Account mismatch detected.',
      };
    }
  }

  const journal = options.journal ?? createJournalStore();
  const pending = [...(await journal.listPending())].reverse();
  const reverted: string[] = [];
  const conflicts: Array<Extract<RevertTweakResponse, { status: 'conflict' }>> = [];
  const failed: Array<{ id: string; error: string }> = [];

  for (const entry of pending) {
    const res = await revertAnyJournalEntry(entry.id, {
      journal,
      exec: options.exec,
      guard: options.guard,
      force: options.force,
      skipAccountCheck: true,
    });
    if (res.status === 'reverted' || res.status === 'already-reverted') {
      reverted.push(entry.id);
    } else if (res.status === 'conflict') {
      conflicts.push(res);
    } else {
      failed.push({ id: entry.id, error: res.message });
    }
  }

  return { reverted, conflicts, failed };
}
