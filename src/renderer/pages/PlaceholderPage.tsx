import type { ComponentType } from 'react';
import { PageShell } from '../components/PageShell';
import { Button, Chip } from '../components/Primitives';

interface PlaceholderPageProps {
  title: string;
  phase: string;
  summary: string;
  scopeNotes: string[];
  guardrail: string;
  icon: ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
  onGoToBoost?: () => void;
}

export function PlaceholderPage({
  title,
  phase,
  summary,
  scopeNotes,
  guardrail,
  icon: Icon,
  onGoToBoost,
}: PlaceholderPageProps) {
  return (
    <PageShell title={title} subtitle={summary} actions={<Chip>{phase}</Chip>}>
      <div className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] border border-[var(--line-strong)] bg-[var(--raised)] text-[var(--muted)]">
            <Icon size={18} strokeWidth={1.5} />
          </div>
          <div className="min-w-0 flex-1 max-w-[700px]">
            <h2 className="font-display text-[17px] font-semibold text-[var(--text)]">
              Not wired yet
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-[var(--muted)]">
              No system scans, registry reads, or file operations run on this screen yet. Planned
              for {phase}.
            </p>

            <div className="mt-4 border-t border-[var(--line)] pt-3">
              <div className="font-display text-[12px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
                Planned scope
              </div>
              <ul className="mt-2 space-y-1.5 text-[13px] text-[var(--text-secondary)]">
                {scopeNotes.map((note) => (
                  <li key={note} className="flex items-start gap-2">
                    <span
                      aria-hidden="true"
                      className="mt-2 h-1 w-1 shrink-0 rounded-full bg-[var(--muted)]"
                    />
                    <span>{note}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-4 rounded-[4px] border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-[12px] text-[var(--muted)]">
              <span className="font-medium text-[var(--text-secondary)]">Guardrail: </span>
              {guardrail}
            </div>

            {onGoToBoost && (
              <div className="mt-4">
                <Button size="sm" variant="secondary" onClick={onGoToBoost}>
                  Back to Boost
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </PageShell>
  );
}
