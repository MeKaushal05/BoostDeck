import { checkAccountContext } from '../accountCheck';
import type { ExecRunner } from '../exec';
import {
  createJournalStore,
  validateJournalEntryPayload,
  type JournalEntry,
  type JournalStore,
} from '../journal';
import { gameBarShortcutTweak } from './gameBarShortcut';
import { gameDvrTweak } from './gameDvr';
import { gameModeTweak } from './gameMode';
import { hagsTweak } from './hags';
import { pauseNotificationsTweak } from './notifications';
import { pointerPrecisionTweak } from './pointerPrecision';
import { powerPlanTweak } from './powerPlanTweak';
import type { Tweak, TweakId, TweakMeta } from './types';

export type { Tweak, TweakId, TweakMeta, TweakRisk } from './types';
export { gameBarShortcutTweak } from './gameBarShortcut';
export { gameDvrTweak } from './gameDvr';
export { gameModeTweak } from './gameMode';
export { hagsTweak } from './hags';
export { pauseNotificationsTweak } from './notifications';
export { pointerPrecisionTweak } from './pointerPrecision';
export { powerPlanTweak } from './powerPlanTweak';

const ALL_TWEAKS: readonly Tweak<unknown>[] = [
  gameModeTweak as Tweak<unknown>,
  pointerPrecisionTweak as Tweak<unknown>,
  pauseNotificationsTweak as Tweak<unknown>,
  gameDvrTweak as Tweak<unknown>,
  gameBarShortcutTweak as Tweak<unknown>,
  powerPlanTweak as Tweak<unknown>,
  hagsTweak as Tweak<unknown>,
];

export function getTweakById(id: string): Tweak<unknown> | undefined {
  return ALL_TWEAKS.find((t) => t.meta.id === id);
}

export interface ListedTweak {
  meta: TweakMeta;
  applied: boolean;
  supported: boolean;
  currentLabel: string;
  pendingEntryId: string | null;
}

export type ApplyTweakResponse =
  | {
      status: 'applied';
      entryId: string;
      liveApplied: boolean;
      note?: string;
    }
  | {
      status: 'already-applied';
      message: string;
    }
  | {
      status: 'account-mismatch';
      message: string;
    }
  | {
      status: 'error';
      message: string;
    };

export type RevertTweakResponse =
  | {
      status: 'reverted';
      entryId: string;
      liveApplied: boolean;
      note?: string;
    }
  | {
      status: 'already-reverted';
      entryId: string;
      message?: string;
      liveApplied?: boolean;
      note?: string;
    }
  | {
      status: 'conflict';
      entryId: string;
      tweakName: string;
      message: string;
      currentLabel: string;
      expectedAppliedLabel: string;
      previousLabel: string;
    }
  | {
      status: 'account-mismatch';
      message: string;
    }
  | {
      status: 'error';
      message: string;
    };

export interface RevertAllResponse {
  reverted: string[];
  conflicts: Array<Extract<RevertTweakResponse, { status: 'conflict' }>>;
  failed: Array<{ id: string; error: string }>;
  accountMismatch?: string;
}

export async function listTweaks(
  journal: JournalStore = createJournalStore(),
  exec?: ExecRunner,
): Promise<ListedTweak[]> {
  const pending = await journal.listPending();
  const pendingBySubject = new Map<string, JournalEntry>();
  for (const entry of pending) {
    if (entry.kind === 'tweak') {
      pendingBySubject.set(entry.subjectId, entry);
    }
  }

  return Promise.all(
    ALL_TWEAKS.map(async (tweak) => {
      const det = await tweak.detect(exec);
      const pendingEntry = pendingBySubject.get(tweak.meta.id);
      return {
        meta: tweak.meta,
        applied: det.applied,
        supported: det.supported,
        currentLabel: det.currentLabel,
        pendingEntryId: pendingEntry ? pendingEntry.id : null,
      };
    }),
  );
}

export async function applyTweakWithJournal(
  id: TweakId,
  options: {
    journal?: JournalStore;
    exec?: ExecRunner;
    skipAccountCheck?: boolean;
    isAdmin?: boolean;
  } = {},
): Promise<ApplyTweakResponse> {
  const tweak = getTweakById(id);
  if (!tweak) {
    return { status: 'error', message: `Unknown tweak: ${id}` };
  }

  if (tweak.meta.needsAdmin && options.isAdmin === false) {
    return {
      status: 'error',
      message: `${tweak.meta.name} requires Administrator rights.`,
    };
  }

  if (!options.skipAccountCheck) {
    const account = await checkAccountContext(options.exec);
    if (account.mismatch) {
      return {
        status: 'account-mismatch',
        message: account.reason ?? 'Account mismatch detected.',
      };
    }
  }

  const journal = options.journal ?? createJournalStore();
  const detection = await tweak.detect(options.exec);
  if (!detection.supported) {
    return { status: 'error', message: `${tweak.meta.name} is not supported on this PC.` };
  }
  if (detection.applied) {
    return { status: 'already-applied', message: `${tweak.meta.name} is already active.` };
  }

  const resolvedTarget = tweak.resolveTarget
    ? await tweak.resolveTarget(options.exec)
    : tweak.targetState;

  // Record exact previous snapshot BEFORE modifying Windows.
  const entry = await journal.recordBeforeChange({
    kind: 'tweak',
    subjectId: tweak.meta.id,
    label: tweak.meta.name,
    previous: detection.snapshot,
    applied: resolvedTarget,
  });

  try {
    const outcome = await tweak.apply(options.exec);
    return {
      status: 'applied',
      entryId: entry.id,
      liveApplied: outcome.liveApplied,
      note: outcome.note,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await journal.markFailed(entry.id, message);
    return { status: 'error', message };
  }
}

export async function revertJournalEntry(
  entryId: string,
  options: {
    journal?: JournalStore;
    exec?: ExecRunner;
    force?: boolean;
    skipAccountCheck?: boolean;
  } = {},
): Promise<RevertTweakResponse> {
  if (!options.skipAccountCheck) {
    const account = await checkAccountContext(options.exec);
    if (account.mismatch) {
      return {
        status: 'account-mismatch',
        message: account.reason ?? 'Account mismatch detected.',
      };
    }
  }

  const journal = options.journal ?? createJournalStore();
  const snapshot = await journal.load();
  const entry = snapshot.entries.find((e) => e.id === entryId);
  if (!entry || entry.status === 'reverted') {
    return {
      status: 'already-reverted',
      entryId,
      message: 'This change has already been reverted.',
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

  const tweak = getTweakById(entry.subjectId);
  if (!tweak) {
    return { status: 'error', message: `Unsupported journal entry: ${entry.subjectId}` };
  }

  try {
    const current = await tweak.detect(options.exec);

    // Idempotent: if the live value already matches previous, mark reverted cleanly.
    if (tweak.statesEqual(current.snapshot, entry.previous)) {
      await journal.markReverted(entry.id);
      return {
        status: 'already-reverted',
        entryId: entry.id,
        liveApplied: true,
        message: 'Already matches previous value.',
        note: 'Already matches previous value.',
      };
    }

    // Warn before overwriting if the live value drifted from what BoostDeck wrote.
    if (!options.force && !tweak.statesEqual(current.snapshot, entry.applied)) {
      return {
        status: 'conflict',
        entryId: entry.id,
        tweakName: tweak.meta.name,
        message: `${tweak.meta.name} was changed outside BoostDeck after it was applied. Overwrite the current value with the previous snapshot?`,
        currentLabel: tweak.formatState(current.snapshot),
        expectedAppliedLabel: tweak.formatState(entry.applied),
        previousLabel: tweak.formatState(entry.previous),
      };
    }

    const revertResult = await tweak.revert(entry.previous, options.exec);
    await journal.markReverted(entry.id);
    return {
      status: 'reverted',
      entryId: entry.id,
      liveApplied: revertResult.liveApplied,
      note: revertResult.note,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await journal.markFailed(entry.id, message);
    return { status: 'error', message };
  }
}

export async function revertAllPending(
  options: {
    journal?: JournalStore;
    exec?: ExecRunner;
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
    const result = await revertJournalEntry(entry.id, {
      journal,
      exec: options.exec,
      force: options.force,
      skipAccountCheck: true,
    });
    if (result.status === 'reverted' || result.status === 'already-reverted') {
      reverted.push(entry.id);
    } else if (result.status === 'conflict') {
      conflicts.push(result);
    } else {
      failed.push({ id: entry.id, error: result.message });
    }
  }

  return { reverted, conflicts, failed };
}
