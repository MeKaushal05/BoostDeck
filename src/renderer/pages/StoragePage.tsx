import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import type { GameStorageEntryDto } from '@shared/ipc';
import { PageShell } from '../components/PageShell';
import { Button, Chip } from '../components/Primitives';

function formatGb(bytes: number): string {
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function StoragePage() {
  const [items, setItems] = useState<GameStorageEntryDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);

  const scan = useCallback(async () => {
    setLoading(true);
    setMessage(null);
    try {
      const data = await window.boostdeck?.storage.scan();
      if (data) setItems(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    window.boostdeck?.storage
      .scan()
      .then((data) => {
        if (active && data) setItems(data);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const totalBytes = items.reduce((sum, i) => sum + i.sizeBytes, 0);

  return (
    <PageShell
      title="Game Storage"
      subtitle="Disk usage measured strictly inside detected game install folders. Uninstall always opens the launcher or Windows Installed apps."
      actions={
        <Button
          size="sm"
          variant="secondary"
          disabled={loading}
          leadingIcon={<RefreshCw size={14} strokeWidth={1.5} />}
          onClick={() => void scan()}
        >
          Rescan
        </Button>
      }
    >
      <div className="space-y-4">
        {message && (
          <div
            role="status"
            className="rounded-[6px] border border-[var(--line-strong)] bg-[var(--surface)] px-3.5 py-2.5 text-[13px] text-[var(--text)]"
          >
            {message}
          </div>
        )}

        <div className="flex items-center justify-between rounded-[6px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3 text-[13px]">
          <span className="text-[var(--muted)]">Total detected game installs</span>
          <span className="font-mono-num font-semibold text-[var(--text)]">
            {items.length} game{items.length === 1 ? '' : 's'} · {formatGb(totalBytes)}
          </span>
        </div>

        <section className="overflow-hidden rounded-[6px] border border-[var(--line)] bg-[var(--surface)]">
          {loading ? (
            <div className="p-6 text-[13px] text-[var(--muted)]">Measuring install folders…</div>
          ) : items.length === 0 ? (
            <div className="p-6 text-[13px] text-[var(--muted)]">
              No detected games are installed on this PC. BoostDeck never deletes game files and
              never scans personal folders.
            </div>
          ) : (
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-[var(--line)] bg-[var(--bg)] text-[12px] text-[var(--muted)]">
                <tr>
                  <th className="px-4 py-2 font-medium">Game</th>
                  <th className="px-4 py-2 font-medium">Size</th>
                  <th className="px-4 py-2 font-medium">Last played</th>
                  <th className="px-4 py-2 text-right font-medium">Uninstall</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {items.map((g) => (
                  <tr key={g.id}>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-[var(--text)]">{g.name}</div>
                      <div className="flex items-center gap-2">
                        <Chip tone="neutral">{g.launcher}</Chip>
                        <span className="truncate font-mono-num text-[12px] text-[var(--muted)]">
                          {g.installDir}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-2.5 font-mono-num text-[var(--text)]">
                      {formatGb(g.sizeBytes)}
                    </td>
                    <td className="px-4 py-2.5 text-[12px] text-[var(--muted)]">
                      {g.lastPlayedIso ? g.lastPlayedIso.slice(0, 10) : 'Not available'}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Button
                        size="sm"
                        variant="secondary"
                        leadingIcon={<ExternalLink size={12} />}
                        onClick={() => {
                          void window.boostdeck?.storage.uninstall(g.id).then((res) => {
                            setMessage(res.message);
                          });
                        }}
                      >
                        {g.uninstallMethod === 'steam-uri' ? 'Via Steam' : 'Installed apps'}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </PageShell>
  );
}
