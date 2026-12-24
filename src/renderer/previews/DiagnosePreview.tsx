import { PageShell } from '../components/PageShell';
import { Chip } from '../components/Primitives';

export function DiagnosePreview() {
  return (
    <PageShell
      title="Diagnose"
      subtitle="Sample dataset preview for layout review. Missing sensors show 'Not available on this PC'."
    >
      <div className="grid gap-3 md:grid-cols-3">
        <div className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <p className="text-[12px] text-[var(--muted)]">CPU load</p>
          <p className="mt-1 font-mono-num text-[22px] font-semibold text-[var(--text)]">18.4%</p>
          <Chip tone="neutral">Sample CPU</Chip>
        </div>
        <div className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <p className="text-[12px] text-[var(--muted)]">Memory usage</p>
          <p className="mt-1 font-mono-num text-[22px] font-semibold text-[var(--text)]">42.1%</p>
          <p className="text-[12px] text-[var(--muted)]">6.7 / 16.0 GB</p>
        </div>
        <div className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <p className="text-[12px] text-[var(--muted)]">CPU temperature</p>
          <p className="mt-1 text-[14px] font-medium text-[var(--muted)]">
            Not available on this PC
          </p>
        </div>
      </div>
    </PageShell>
  );
}
