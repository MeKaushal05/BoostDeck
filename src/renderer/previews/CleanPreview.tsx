import { useState } from 'react';
import { ScanSearch, ShieldCheck, Trash2 } from 'lucide-react';
import { PageShell } from '../components/PageShell';
import { Button, Checkbox, Chip } from '../components/Primitives';

interface SampleCleanerRow {
  id: string;
  name: string;
  group: string;
  status: 'Ready' | 'Close Steam' | 'All recent';
  files: number;
  sizeLabel: string;
  description: string;
}

const SAMPLE_CLEANERS: SampleCleanerRow[] = [
  {
    id: 'directx-shader',
    name: 'DirectX shader cache',
    group: 'GPU Shader',
    status: 'Ready',
    files: 42,
    sizeLabel: '18.40 MB',
    description: 'Compiled Direct3D shader cache files created by Windows and games.',
  },
  {
    id: 'nvidia-dx-shader',
    name: 'NVIDIA DirectX & OpenGL shader caches',
    group: 'GPU Shader',
    status: 'Ready',
    files: 86,
    sizeLabel: '412.60 MB',
    description: 'Compiled shader caches stored by the NVIDIA graphics driver.',
  },
  {
    id: 'steam-web-cache',
    name: 'Steam embedded web leaf caches',
    group: 'Launcher',
    status: 'Close Steam',
    files: 318,
    sizeLabel: '94.12 MB',
    description:
      'Explicit leaf cache subfolders only; cookies, logins, and Local Storage excluded.',
  },
  {
    id: 'windows-temp',
    name: 'Windows temporary files (>7d)',
    group: 'Windows',
    status: 'All recent',
    files: 0,
    sizeLabel: '0 B',
    description: 'Only files where modified, changed, and created dates are all older than 7 days.',
  },
];

/**
 * Sample-data Clean screen used for public preview screenshots (no real user paths).
 */
export function CleanPreview() {
  const [selected, setSelected] = useState<Set<string>>(() => new Set(['directx-shader']));

  return (
    <PageShell
      fillHeight
      title="Clean"
      subtitle="Preview first. Only explicit cache folders are scanned. Showing sample data."
      actions={
        <Button
          size="sm"
          variant="primary"
          leadingIcon={<ScanSearch size={14} strokeWidth={1.5} />}
        >
          Re-scan
        </Button>
      }
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5">
          <div className="text-[12px] text-[var(--muted)]">
            <span className="font-medium text-[var(--text-secondary)]">Permanent delete: </span>
            Windows, drivers, and launchers rebuild caches automatically.
          </div>
          <Button size="sm" variant="danger" leadingIcon={<Trash2 size={14} strokeWidth={1.5} />}>
            Clean selected (18.40 MB)
          </Button>
        </div>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <div className="grid grid-cols-3 divide-x divide-[var(--line)] rounded-[6px] border border-[var(--line)] bg-[var(--surface)] text-center">
          <div className="px-3 py-2">
            <div className="text-[12px] text-[var(--muted)]">Eligible found</div>
            <div className="font-mono-num text-[15px] font-semibold text-[var(--text)]">
              525.12 MB
            </div>
          </div>
          <div className="px-3 py-2">
            <div className="text-[12px] text-[var(--muted)]">Selected</div>
            <div className="font-mono-num text-[15px] font-semibold text-[var(--signal-text)]">
              18.40 MB
            </div>
          </div>
          <div className="px-3 py-2">
            <div className="text-[12px] text-[var(--muted)]">Protection</div>
            <div className="mt-0.5 inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text)]">
              <ShieldCheck size={14} strokeWidth={1.5} className="text-[var(--signal-text)]" />
              Allowlist active
            </div>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-auto rounded-[6px] border border-[var(--line)] bg-[var(--surface)]">
          <table className="w-full table-fixed border-collapse text-left text-[13px]">
            <thead className="sticky top-0 bg-[var(--raised)] text-[12px] font-medium text-[var(--muted)]">
              <tr className="border-b border-[var(--line)]">
                <th className="w-[36px] px-2.5 py-2" />
                <th className="px-2 py-2">Cache cleaner</th>
                <th className="w-[100px] px-2 py-2">Group</th>
                <th className="w-[130px] px-2 py-2">Status</th>
                <th className="w-[74px] px-2 py-2 text-right">Files</th>
                <th className="w-[96px] px-2.5 py-2 text-right">Size</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {SAMPLE_CLEANERS.map((row) => {
                const canSelect = row.status === 'Ready';
                return (
                  <tr key={row.id}>
                    <td className="px-2.5 py-2">
                      <Checkbox
                        checked={canSelect && selected.has(row.id)}
                        disabled={!canSelect}
                        ariaLabel={`Select ${row.name}`}
                        onChange={(checked) => {
                          setSelected((prev) => {
                            const next = new Set(prev);
                            if (checked) next.add(row.id);
                            else next.delete(row.id);
                            return next;
                          });
                        }}
                      />
                    </td>
                    <td className="px-2 py-2">
                      <div className="truncate font-medium text-[var(--text)]">{row.name}</div>
                      <div className="truncate text-[12px] text-[var(--muted)]">
                        {row.description}
                      </div>
                    </td>
                    <td className="px-2 py-2">
                      <Chip tone={row.group === 'GPU Shader' ? 'info' : 'neutral'}>
                        {row.group}
                      </Chip>
                    </td>
                    <td className="px-2 py-2">
                      <Chip
                        tone={
                          row.status === 'Ready'
                            ? 'signal'
                            : row.status === 'Close Steam'
                              ? 'warning'
                              : 'neutral'
                        }
                      >
                        {row.status}
                      </Chip>
                    </td>
                    <td className="px-2 py-2 text-right font-mono-num text-[12px] text-[var(--text-secondary)]">
                      {row.files}
                    </td>
                    <td className="px-2.5 py-2 text-right font-mono-num text-[12px] font-medium text-[var(--text)]">
                      {row.sizeLabel}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </PageShell>
  );
}
