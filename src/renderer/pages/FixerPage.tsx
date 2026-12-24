import { useEffect, useState } from 'react';
import { ExternalLink, Play, RotateCcw, ShieldCheck } from 'lucide-react';
import type { FixRecipeDto, FixStepLogDto } from '@shared/ipc';
import { PageShell } from '../components/PageShell';
import { Button, Chip, ConfirmDialogCard } from '../components/Primitives';

interface FixerPageProps {
  onJournalChanged?: () => void;
}

const ACTION_TYPE_LABELS: Record<string, string> = {
  'set-compat-flag': 'HKCU Compat Flag',
  'set-gpu-preference': 'HKCU GPU Preference',
  'clear-cache-folder': 'Cache Clean',
  'open-settings-page': 'Windows Settings',
};

export function FixerPage({ onJournalChanged }: FixerPageProps) {
  const [recipes, setRecipes] = useState<FixRecipeDto[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [exePath, setExePath] = useState('');
  const [busy, setBusy] = useState(false);
  const [stepLogs, setStepLogs] = useState<FixStepLogDto[]>([]);
  const [cacheConfirmOpen, setCacheConfirmOpen] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    window.boostdeck?.fixer
      .listRecipes()
      .then((list) => {
        if (!active || !list) return;
        setRecipes(list);
        setSelectedId((prev) => prev ?? list[0]?.id ?? null);
      })
      .catch(() => {
        if (active) setBanner('Unable to load fix recipes.');
      });
    return () => {
      active = false;
    };
  }, []);

  const selected = recipes.find((r) => r.id === selectedId) ?? null;

  const handleRun = async (confirmCacheDelete = false) => {
    if (!selected || !window.boostdeck) return;
    setBusy(true);
    setBanner(null);
    setCacheConfirmOpen(false);
    try {
      const res = await window.boostdeck.fixer.runRecipe(selected.id, {
        exePath: exePath.trim() || undefined,
        confirmCacheDelete,
      });
      setStepLogs(res.steps);
      if (res.pendingCacheConfirmation && !confirmCacheDelete) {
        setCacheConfirmOpen(true);
      }
      onJournalChanged?.();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Unable to run recipe.');
    } finally {
      setBusy(false);
    }
  };

  const handleRevert = async (entryId: string) => {
    const res = await window.boostdeck?.fixer.revertEntry(entryId);
    if (!res) return;
    setBanner(
      res.status === 'reverted'
        ? (res.note ?? 'Reverted successfully.')
        : (res.message ?? 'Could not revert.'),
    );
    setStepLogs((prev) =>
      prev.map((s) =>
        s.entryId === entryId && res.status === 'reverted'
          ? {
              ...s,
              status: 'skipped',
              entryId: undefined,
              message: 'Reverted to previous snapshot.',
            }
          : s,
      ),
    );
    onJournalChanged?.();
  };

  const pendingCacheSteps = stepLogs.filter((s) => s.status === 'needs-confirmation');

  return (
    <PageShell
      title="Game Fixer"
      subtitle="Strict JSON recipes using only journaled HKCU compatibility/GPU hints, Clean's guarded cache deleter, and official Windows settings links."
    >
      <div className="space-y-4">
        {banner && (
          <div
            role="status"
            className="rounded-[6px] border border-[var(--line-strong)] bg-[var(--surface)] px-3.5 py-2.5 text-[13px] text-[var(--text)]"
          >
            {banner}
          </div>
        )}

        <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
          {/* Recipe selector */}
          <aside className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-2">
            <p className="px-2 py-1 text-[12px] font-medium text-[var(--muted)]">Recipes</p>
            <ul className="space-y-1">
              {recipes.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(r.id);
                      setStepLogs([]);
                      setBanner(null);
                    }}
                    className={`w-full rounded-[5px] px-2.5 py-2 text-left transition-colors cursor-pointer ${
                      r.id === selectedId
                        ? 'bg-[var(--raised)] text-[var(--text)] border border-[var(--line-strong)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--hover)]'
                    }`}
                  >
                    <div className="text-[13px] font-medium">{r.name}</div>
                    <div className="mt-0.5 text-[12px] text-[var(--muted)]">
                      {r.actions.length} step{r.actions.length === 1 ? '' : 's'} · {r.targetType}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </aside>

          {/* Selected recipe detail */}
          <section className="space-y-4">
            {selected && (
              <div className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-4">
                <div className="flex flex-wrap items-start justify-between gap-3 sm:flex-nowrap">
                  <div className="min-w-0 flex-1">
                    <h2 className="font-display text-[19px] font-semibold text-[var(--text)]">
                      {selected.name}
                    </h2>
                    <p className="mt-1 text-[13px] text-[var(--muted)]">{selected.description}</p>
                  </div>
                  <Button
                    size="sm"
                    variant="primary"
                    className="shrink-0"
                    disabled={busy}
                    leadingIcon={<Play size={13} strokeWidth={1.5} />}
                    onClick={() => void handleRun(false)}
                  >
                    Attempt all fixes
                  </Button>
                </div>

                {selected.actions.some(
                  (a) => a.type === 'set-compat-flag' || a.type === 'set-gpu-preference',
                ) && (
                  <div className="mt-4 rounded-[5px] border border-[var(--line)] bg-[var(--bg)] p-3">
                    <label className="block text-[12px] font-medium text-[var(--text-secondary)]">
                      Target executable (for HKCU flags & GPU preference)
                    </label>
                    <div className="mt-1.5 flex gap-2">
                      <input
                        type="text"
                        value={exePath}
                        onChange={(e) => setExePath(e.target.value)}
                        placeholder="Select a game .exe…"
                        className="h-8 flex-1 rounded-[5px] border border-[var(--line)] bg-[var(--surface)] px-2.5 font-mono-num text-[12px] text-[var(--text)]"
                      />
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          void window.boostdeck?.games.pickExe().then((p) => {
                            if (p) setExePath(p);
                          });
                        }}
                      >
                        Browse
                      </Button>
                    </div>
                  </div>
                )}

                <ul className="mt-4 divide-y divide-[var(--line)] rounded-[5px] border border-[var(--line)] bg-[var(--bg)]">
                  {selected.actions.map((a) => (
                    <li key={a.id} className="flex items-start justify-between gap-3 px-3.5 py-2.5">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13px] font-medium text-[var(--text)]">
                            {a.label}
                          </span>
                          <Chip tone="neutral">{ACTION_TYPE_LABELS[a.type] ?? a.type}</Chip>
                        </div>
                        <p className="mt-0.5 text-[12px] text-[var(--muted)]">{a.description}</p>
                      </div>
                      {a.type === 'open-settings-page' && (
                        <ExternalLink size={14} className="mt-1 shrink-0 text-[var(--muted)]" />
                      )}
                      {(a.type === 'set-compat-flag' || a.type === 'set-gpu-preference') && (
                        <ShieldCheck
                          size={14}
                          className="mt-1 shrink-0 text-[var(--signal-text)]"
                        />
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Execution log */}
            {stepLogs.length > 0 && (
              <div className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-4">
                <h3 className="text-[13px] font-semibold text-[var(--text)]">Fix log</h3>
                <ul className="mt-2 divide-y divide-[var(--line)]">
                  {stepLogs.map((s) => (
                    <li
                      key={`${s.actionId}-${s.status}`}
                      className="flex flex-wrap items-center justify-between gap-3 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13px] font-medium text-[var(--text)]">
                            {s.label}
                          </span>
                          <Chip
                            tone={
                              s.status === 'applied' || s.status === 'opened'
                                ? 'signal'
                                : s.status === 'error'
                                  ? 'danger'
                                  : s.status === 'needs-confirmation' ||
                                      s.status === 'blocked-running'
                                    ? 'warning'
                                    : 'neutral'
                            }
                          >
                            {s.status}
                          </Chip>
                        </div>
                        <p className="mt-0.5 text-[12px] text-[var(--muted)]">{s.message}</p>
                      </div>
                      {s.entryId && (
                        <Button
                          size="sm"
                          variant="secondary"
                          leadingIcon={<RotateCcw size={12} />}
                          onClick={() => void handleRevert(s.entryId!)}
                        >
                          Revert
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>
      </div>

      {cacheConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)] p-4">
          <div className="w-full max-w-[480px]">
            <ConfirmDialogCard
              title="Confirm permanent cache deletion?"
              risk="medium"
              summary="Non-destructive recipe steps ran above. Cache cleanup permanently removes allowlisted cache files (rebuilt automatically by Windows or launchers)."
              changes={pendingCacheSteps.map((s) => `${s.label}: ${s.message}`)}
              confirmLabel="Delete previewed caches"
              onCancel={() => setCacheConfirmOpen(false)}
              onConfirm={() => void handleRun(true)}
            />
          </div>
        </div>
      )}
    </PageShell>
  );
}
