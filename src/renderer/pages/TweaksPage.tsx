import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import type {
  AccountContextDto,
  JournalPendingDto,
  RevertTweakResultDto,
  TweakDto,
} from '@shared/ipc';
import { PageShell } from '../components/PageShell';
import { Button, Chip, ConfirmDialogCard, RiskChip } from '../components/Primitives';

interface TweaksPageProps {
  onJournalChanged?: () => void;
  onOpenFixer?: () => void;
}

type ConflictState = Extract<RevertTweakResultDto, { status: 'conflict' }>;

export function TweaksPage({ onJournalChanged, onOpenFixer }: TweaksPageProps) {
  const [tweaks, setTweaks] = useState<TweakDto[]>([]);
  const [pending, setPending] = useState<JournalPendingDto>({ items: [] });
  const [account, setAccount] = useState<AccountContextDto | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Record<string, string>>({});
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [riskConfirm, setRiskConfirm] = useState<TweakDto | null>(null);

  const refresh = useCallback(async () => {
    const bridge = window.boostdeck;
    if (!bridge) return;
    const [nextTweaks, nextPending, nextAccount] = await Promise.all([
      bridge.tweaks.list(),
      bridge.journal.listPending(),
      bridge.app.getAccountContext(),
    ]);
    setTweaks(nextTweaks);
    setPending(nextPending);
    setAccount(nextAccount);
    onJournalChanged?.();
  }, [onJournalChanged]);

  useEffect(() => {
    let active = true;
    const bridge = window.boostdeck;
    if (!bridge) return;

    // Load tweaks and journal immediately without waiting for account-context WMI query.
    Promise.all([bridge.tweaks.list(), bridge.journal.listPending()])
      .then(([nextTweaks, nextPending]) => {
        if (!active) return;
        setTweaks(nextTweaks);
        setPending(nextPending);
      })
      .catch((err) => {
        if (!active) return;
        setErrorBanner(err instanceof Error ? err.message : 'Unable to read current settings.');
      });

    bridge.app
      .getAccountContext()
      .then((nextAccount) => {
        if (active) setAccount(nextAccount);
      })
      .catch(() => {
        // Keep tweaks readable if account-context probe fails.
      });
    bridge.app
      .getElevationStatus()
      .then((elev) => {
        if (active) setIsAdmin(elev.isAdmin);
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, []);

  const executeApply = async (tweak: TweakDto) => {
    const bridge = window.boostdeck;
    if (!bridge) return;
    setBusyId(tweak.meta.id);
    setErrorBanner(null);
    setRiskConfirm(null);
    try {
      const res = await bridge.tweaks.apply(tweak.meta.id);
      if (res.status === 'applied') {
        setMessages((prev) => ({
          ...prev,
          [tweak.meta.id]: res.note ?? 'Applied.',
        }));
      } else if (res.status === 'account-mismatch' || res.status === 'error') {
        setErrorBanner(res.message);
      } else {
        setMessages((prev) => ({ ...prev, [tweak.meta.id]: res.message }));
      }
      await refresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleApply = async (tweak: TweakDto) => {
    if (tweak.meta.risk === 'medium' || tweak.meta.risk === 'high') {
      setRiskConfirm(tweak);
      return;
    }
    await executeApply(tweak);
  };

  const handleRevert = async (tweak: TweakDto, entryId: string, force = false) => {
    const bridge = window.boostdeck;
    if (!bridge) return;
    setBusyId(tweak.meta.id);
    setErrorBanner(null);
    try {
      const res = await bridge.tweaks.revert(entryId, { force });
      if (res.status === 'conflict') {
        setConflict(res);
      } else if (res.status === 'reverted' || res.status === 'already-reverted') {
        setConflict(null);
        const msg =
          res.note ?? (res.status === 'already-reverted' ? res.message : undefined) ?? 'Reverted.';
        setMessages((prev) => ({
          ...prev,
          [tweak.meta.id]: msg,
        }));
      } else {
        setErrorBanner(res.message);
      }
      await refresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleRestoreAll = async () => {
    const bridge = window.boostdeck;
    if (!bridge) return;
    setBusyId('all');
    setErrorBanner(null);
    try {
      const res = await bridge.journal.revertAll();
      if (res.accountMismatch) {
        setErrorBanner(res.accountMismatch);
      } else if (res.conflicts.length > 0) {
        setConflict(res.conflicts[0]);
      } else if (res.failed.length > 0) {
        setErrorBanner(res.failed.map((f) => f.error).join(' '));
      }
      await refresh();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <PageShell
      title="Tweaks"
      subtitle="Journaled Windows gaming settings. Previous values are saved before anything changes."
      actions={
        <Button
          size="sm"
          variant={pending.items.length > 0 ? 'primary' : 'secondary'}
          leadingIcon={<RotateCcw size={14} strokeWidth={1.5} />}
          disabled={pending.items.length === 0 || busyId !== null || Boolean(account?.mismatch)}
          onClick={() => void handleRestoreAll()}
        >
          Restore everything{pending.items.length > 0 ? ` (${pending.items.length})` : ''}
        </Button>
      }
    >
      <div className="space-y-4">
        {account?.mismatch && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-[6px] border border-[var(--danger)]/40 bg-[var(--danger-soft)] px-3.5 py-2.5 text-[13px] text-[var(--danger)]"
          >
            <AlertTriangle size={16} strokeWidth={1.5} className="mt-0.5 shrink-0" />
            <span>{account.reason}</span>
          </div>
        )}

        {pending.recoveredFromCorruptFile && (
          <div
            role="status"
            className="rounded-[6px] border border-[var(--warning)]/40 bg-[var(--warning-soft)] px-3.5 py-2.5 text-[12px] text-[var(--warning)]"
          >
            A corrupted journal file was preserved as{' '}
            <span className="font-mono-num">{pending.recoveredFromCorruptFile}</span> and a clean
            journal was started.
          </div>
        )}

        {errorBanner && (
          <div
            role="alert"
            className="rounded-[6px] border border-[var(--danger)]/40 bg-[var(--danger-soft)] px-3.5 py-2.5 text-[13px] text-[var(--danger)]"
          >
            {errorBanner}
          </div>
        )}

        <section className="overflow-hidden rounded-[6px] border border-[var(--line)] bg-[var(--surface)]">
          <ul className="divide-y divide-[var(--line)]">
            {tweaks.map((tweak) => {
              const busy = busyId === tweak.meta.id || busyId === 'all';
              const hasPending = Boolean(tweak.pendingEntryId);
              const note = messages[tweak.meta.id];
              return (
                <li
                  key={tweak.meta.id}
                  className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[14px] font-medium text-[var(--text)]">
                        {tweak.meta.name}
                      </span>
                      <RiskChip risk={tweak.meta.risk} />
                      <Chip tone={tweak.applied ? 'signal' : 'neutral'}>{tweak.currentLabel}</Chip>
                      {!tweak.supported && <Chip tone="neutral">Not supported on this PC</Chip>}
                      {tweak.meta.needsReboot && <Chip tone="warning">Restart required</Chip>}
                      {tweak.meta.needsAdmin && !isAdmin && <Chip tone="warning">Needs Admin</Chip>}
                      {hasPending && <Chip tone="warning">Pending in journal</Chip>}
                    </div>
                    <p className="mt-1 text-[12px] leading-relaxed text-[var(--muted)]">
                      {tweak.meta.description}
                    </p>
                    <p className="mt-1 break-words font-mono-num text-[12px] text-[var(--text-secondary)]">
                      {tweak.meta.registryPaths.join(' · ')}
                    </p>
                    {note && (
                      <p className="mt-1 text-[12px] font-medium text-[var(--signal-text)]">
                        {note}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {hasPending && tweak.pendingEntryId && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busy || Boolean(account?.mismatch)}
                        onClick={() => void handleRevert(tweak, tweak.pendingEntryId!)}
                      >
                        Revert
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant={tweak.applied ? 'secondary' : 'primary'}
                      disabled={
                        busy ||
                        tweak.applied ||
                        !tweak.supported ||
                        (tweak.meta.needsAdmin && !isAdmin) ||
                        Boolean(account?.mismatch)
                      }
                      onClick={() => void handleApply(tweak)}
                    >
                      {tweak.applied ? 'Applied' : 'Apply'}
                    </Button>
                  </div>
                </li>
              );
            })}
            {tweaks.length === 0 && (
              <li className="px-4 py-6 text-[13px] text-[var(--muted)]">
                Reading current Windows settings…
              </li>
            )}
          </ul>
        </section>

        {onOpenFixer && (
          <div className="flex items-center justify-between gap-3 rounded-[6px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3 text-[13px]">
            <span className="text-[var(--text-secondary)]">
              Looking for per-game fullscreen optimizations or GPU preference? Set them safely per
              executable in Game Fixer.
            </span>
            <Button size="sm" variant="secondary" onClick={onOpenFixer}>
              Open Game Fixer
            </Button>
          </div>
        )}

        {riskConfirm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)] p-4">
            <div className="w-full max-w-[480px]">
              <ConfirmDialogCard
                title={`Apply ${riskConfirm.meta.name}?`}
                risk={riskConfirm.meta.risk === 'high' ? 'high' : 'medium'}
                summary={riskConfirm.meta.description}
                changes={[
                  ...riskConfirm.meta.registryPaths.map((p) => `Key: ${p}`),
                  ...(riskConfirm.meta.needsReboot
                    ? ['Requires restarting Windows to take effect.']
                    : []),
                  'Previous value is saved to journal.json before changing.',
                ]}
                confirmLabel="Apply tweak"
                onCancel={() => setRiskConfirm(null)}
                onConfirm={() => void executeApply(riskConfirm)}
              />
            </div>
          </div>
        )}

        {conflict && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)] p-4">
            <div className="w-full max-w-[480px]">
              <ConfirmDialogCard
                title={`Overwrite ${conflict.tweakName}?`}
                risk="medium"
                summary={conflict.message}
                changes={[
                  `Current value: ${conflict.currentLabel}`,
                  `BoostDeck wrote: ${conflict.expectedAppliedLabel}`,
                  `Previous snapshot: ${conflict.previousLabel}`,
                ]}
                confirmLabel="Overwrite with previous"
                onCancel={() => setConflict(null)}
                onConfirm={() => {
                  const target = tweaks.find((t) => t.pendingEntryId === conflict.entryId);
                  if (target) {
                    void handleRevert(target, conflict.entryId, true);
                  } else {
                    setConflict(null);
                  }
                }}
              />
            </div>
          </div>
        )}
      </div>
    </PageShell>
  );
}
