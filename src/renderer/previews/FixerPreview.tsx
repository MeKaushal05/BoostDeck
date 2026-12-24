import { Play } from 'lucide-react';
import { PageShell } from '../components/PageShell';
import { Button, Chip } from '../components/Primitives';

export function FixerPreview() {
  return (
    <PageShell
      title="Game Fixer"
      subtitle="Sample dataset preview for layout review. Only allowlisted HKCU hints, Clean's guarded deleter, and official settings links run."
    >
      <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
        <aside className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-2 space-y-1">
          <div className="rounded-[5px] border border-[var(--line-strong)] bg-[var(--raised)] px-2.5 py-2">
            <div className="text-[13px] font-medium text-[var(--text)]">
              Standard game optimizations
            </div>
            <div className="text-[12px] text-[var(--muted)]">4 steps · game</div>
          </div>
          <div className="rounded-[5px] px-2.5 py-2 text-[var(--text-secondary)]">
            <div className="text-[13px] font-medium">Steam client cache repair</div>
            <div className="text-[12px] text-[var(--muted)]">2 steps · launcher</div>
          </div>
        </aside>
        <section className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-[19px] font-semibold text-[var(--text)]">
                Standard game optimizations
              </h2>
              <p className="mt-1 text-[13px] text-[var(--muted)]">
                Reversible per-app display and GPU hints plus optional DirectX shader cache clear.
              </p>
            </div>
            <Button size="sm" variant="primary" leadingIcon={<Play size={13} />}>
              Attempt all fixes
            </Button>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Chip tone="neutral">HKCU Compat Flag</Chip>
            <Chip tone="neutral">HKCU GPU Preference</Chip>
            <Chip tone="neutral">Cache Clean</Chip>
            <Chip tone="neutral">Windows Settings</Chip>
          </div>
        </section>
      </div>
    </PageShell>
  );
}
