import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronRight,
  FileText,
  ScanSearch,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { CleanPreviewCleanerDto, CleanRunLogDto, CleanScanResultDto } from '@shared/ipc';
import { PageShell } from '../components/PageShell';
import { Button, Checkbox, Chip, ConfirmDialogCard, SkeletonBar } from '../components/Primitives';

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1000 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function groupTone(group: CleanPreviewCleanerDto['group']) {
  if (group === 'GPU Shader') return 'info' as const;
  if (group === 'Launcher') return 'signal' as const;
  return 'neutral' as const;
}

export function CleanPage() {
  const [scan, setScan] = useState<CleanScanResultDto | null>(null);
  const [scanning, setScanning] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showSkippedMixed, setShowSkippedMixed] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [lastLog, setLastLog] = useState<CleanRunLogDto | null>(null);
  const [lastResultBanner, setLastResultBanner] = useState<CleanRunLogDto | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const bridge = window.boostdeck;
    if (!bridge) return;
    bridge.clean
      .getLog()
      .then((log) => {
        if (active) setLastLog(log);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const handleScan = async () => {
    const bridge = window.boostdeck;
    if (!bridge) return;
    setScanning(true);
    setErrorBanner(null);
    setSelectedIds(new Set());
    try {
      const result = await bridge.clean.scan();
      setScan(result);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to scan cache folders.');
    } finally {
      setScanning(false);
    }
  };

  const selectedCleaners = useMemo(() => {
    if (!scan) return [];
    return scan.cleaners.filter(
      (c) => selectedIds.has(c.id) && c.status === 'ready' && !c.blockedByProcess,
    );
  }, [scan, selectedIds]);

  const selectedBytes = useMemo(
    () => selectedCleaners.reduce((sum, c) => sum + c.eligibleBytes, 0),
    [selectedCleaners],
  );
  const selectedFiles = useMemo(
    () => selectedCleaners.reduce((sum, c) => sum + c.eligibleFileCount, 0),
    [selectedCleaners],
  );

  const selectableReady = useMemo(() => {
    if (!scan) return [];
    return scan.cleaners.filter((c) => c.status === 'ready' && !c.blockedByProcess);
  }, [scan]);

  const allReadySelected =
    selectableReady.length > 0 && selectableReady.every((c) => selectedIds.has(c.id));

  const handleConfirmClean = async () => {
    const bridge = window.boostdeck;
    if (!bridge || selectedCleaners.length === 0) return;
    setConfirmOpen(false);
    setCleaning(true);
    setErrorBanner(null);
    try {
      const ids = selectedCleaners.map((c) => c.id);
      const outcome = await bridge.clean.execute(ids, true);
      if (outcome.status === 'completed') {
        setLastResultBanner(outcome.log);
        setLastLog(outcome.log);
        setSelectedIds(new Set());
        // Require a fresh preview scan before any subsequent clean.
        setScan(null);
      } else {
        setErrorBanner(outcome.message);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Cleaning failed.');
    } finally {
      setCleaning(false);
    }
  };

  return (
    <PageShell
      fillHeight
      title="Clean"
      subtitle="Preview first. Only explicit cache folders are scanned; logins, cookies, saves, and personal files are never touched."
      actions={
        <>
          {lastLog && (
            <Button
              size="sm"
              variant="ghost"
              leadingIcon={<FileText size={14} strokeWidth={1.5} />}
              onClick={() => setShowLog((v) => !v)}
            >
              Last clean log
            </Button>
          )}
          <Button
            size="sm"
            variant="primary"
            leadingIcon={<ScanSearch size={14} strokeWidth={1.5} />}
            disabled={scanning || cleaning}
            onClick={() => void handleScan()}
          >
            {scanning ? 'Scanning…' : scan ? 'Re-scan' : 'Scan caches'}
          </Button>
        </>
      }
      footer={
        <div className="flex items-center justify-between gap-4 rounded-[6px] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5">
          <div className="min-w-0 flex-1 text-[12px] leading-snug text-[var(--muted)]">
            <span className="font-medium text-[var(--text-secondary)]">Permanent delete: </span>
            cleaning removes cache files permanently (cannot be undone). Windows, drivers, and
            launchers rebuild them automatically.
          </div>
          <Button
            size="sm"
            variant={selectedCleaners.length > 0 ? 'danger' : 'secondary'}
            leadingIcon={<Trash2 size={14} strokeWidth={1.5} />}
            disabled={selectedCleaners.length === 0 || scanning || cleaning || !scan}
            onClick={() => setConfirmOpen(true)}
            className="shrink-0"
          >
            {cleaning
              ? 'Cleaning…'
              : selectedCleaners.length > 0
                ? `Clean selected (${formatBytes(selectedBytes)})`
                : 'Clean selected'}
          </Button>
        </div>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        {errorBanner && (
          <div
            role="alert"
            className="rounded-[6px] border border-[var(--danger)]/40 bg-[var(--danger-soft)] px-3.5 py-2 text-[12px] text-[var(--danger)]"
          >
            {errorBanner}
          </div>
        )}

        {lastResultBanner && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[var(--signal-border)] bg-[var(--signal-soft)] px-3.5 py-2 text-[12px]"
          >
            <span className="text-[var(--text)]">
              <strong className="font-semibold">Clean complete:</strong> freed{' '}
              <span className="font-mono-num font-semibold">
                {formatBytes(lastResultBanner.totalFreedBytes)}
              </span>{' '}
              ({lastResultBanner.totalDeletedCount} deleted, {lastResultBanner.totalSkippedCount}{' '}
              skipped).
            </span>
            <button
              type="button"
              onClick={() => {
                setShowLog(true);
                setLastResultBanner(null);
              }}
              className="font-medium text-[var(--signal-text)] hover:underline cursor-pointer"
            >
              View details
            </button>
          </div>
        )}

        {scan?.steamSkipReason && (
          <div className="flex items-start gap-2 rounded-[6px] border border-[var(--warning)]/35 bg-[var(--warning-soft)] px-3.5 py-2 text-[12px] text-[var(--warning)]">
            <AlertTriangle size={15} strokeWidth={1.5} className="mt-0.5 shrink-0" />
            <span>Steam folder checks skipped: {scan.steamSkipReason}</span>
          </div>
        )}

        {/* Summary strip */}
        {scan && (
          <div className="grid grid-cols-3 divide-x divide-[var(--line)] rounded-[6px] border border-[var(--line)] bg-[var(--surface)] text-center">
            <div className="px-3 py-2">
              <div className="text-[12px] text-[var(--muted)]">Eligible found</div>
              <div className="font-mono-num text-[15px] font-semibold text-[var(--text)]">
                {formatBytes(scan.totalEligibleBytes)}
              </div>
              <div className="font-mono-num text-[12px] text-[var(--muted)]">
                {scan.totalEligibleFiles.toLocaleString()} files
              </div>
            </div>
            <div className="px-3 py-2">
              <div className="text-[12px] text-[var(--muted)]">Selected</div>
              <div className="font-mono-num text-[15px] font-semibold text-[var(--signal-text)]">
                {formatBytes(selectedBytes)}
              </div>
              <div className="font-mono-num text-[12px] text-[var(--muted)]">
                {selectedCleaners.length} cleaners · {selectedFiles.toLocaleString()} files
              </div>
            </div>
            <div className="px-3 py-2">
              <div className="text-[12px] text-[var(--muted)]">Protection</div>
              <div className="mt-0.5 inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text)]">
                <ShieldCheck size={14} strokeWidth={1.5} className="text-[var(--signal-text)]" />
                Allowlist active
              </div>
              <div className="text-[12px] text-[var(--muted)]">
                <button
                  type="button"
                  onClick={() => setShowSkippedMixed((v) => !v)}
                  className="hover:text-[var(--text)] underline cursor-pointer"
                >
                  {scan.skippedMixedFolders.length} excluded folders
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Collapsible skipped mixed-data folders panel */}
        {scan && showSkippedMixed && (
          <div className="max-h-[150px] overflow-y-auto rounded-[6px] border border-[var(--line-strong)] bg-[var(--raised)] px-3.5 py-2.5 text-[12px]">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[var(--text)]">
                Never cleaned (mixed login/cookie data or protected folders)
              </span>
              <button
                type="button"
                onClick={() => setShowSkippedMixed(false)}
                className="text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
              >
                Hide
              </button>
            </div>
            <ul className="mt-1.5 space-y-1 text-[var(--text-secondary)]">
              {scan.skippedMixedFolders.map((item) => (
                <li key={item.path}>
                  <span className="font-mono-num text-[var(--text)]">{item.path}</span> —{' '}
                  {item.reason}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Collapsible local-only clean log */}
        {showLog && lastLog && (
          <div className="max-h-[170px] overflow-y-auto rounded-[6px] border border-[var(--line-strong)] bg-[var(--raised)] px-3.5 py-2.5 text-[12px]">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[var(--text)]">
                Last clean log ({new Date(lastLog.timestamp).toLocaleString()}) — local only
              </span>
              <button
                type="button"
                onClick={() => setShowLog(false)}
                className="text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
              >
                Hide
              </button>
            </div>
            <p className="mt-1 text-[var(--muted)]">
              Deleted {lastLog.totalDeletedCount} files ({formatBytes(lastLog.totalFreedBytes)}) ·
              Skipped {lastLog.totalSkippedCount} items.
            </p>
            <ul className="mt-1.5 space-y-1 text-[var(--text-secondary)]">
              {lastLog.cleaners.map((entry) => (
                <li key={entry.id}>
                  <span className="font-medium text-[var(--text)]">{entry.name}:</span>{' '}
                  {entry.deletedCount} deleted ({formatBytes(entry.freedBytes)}),{' '}
                  {entry.skippedCount} skipped
                  {entry.blockedByProcess ? ` (blocked: close ${entry.blockedByProcess})` : ''}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Cleaners table / initial empty state */}
        <div className="min-h-0 flex-1 overflow-auto rounded-[6px] border border-[var(--line)] bg-[var(--surface)]">
          {!scan && !scanning && (
            <div className="flex h-full flex-col items-center justify-center gap-2.5 p-8 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-[6px] border border-[var(--line-strong)] bg-[var(--raised)] text-[var(--muted)]">
                <ScanSearch size={18} strokeWidth={1.5} />
              </div>
              <h2 className="font-display text-[17px] font-semibold text-[var(--text)]">
                Preview caches before deleting
              </h2>
              <p className="max-w-[440px] text-[12px] leading-relaxed text-[var(--muted)]">
                Click <strong>Scan caches</strong> to inspect sizes across explicit GPU shader,
                Windows temp (&gt; 7 days across modified, changed, and created dates), and launcher
                leaf cache folders. Nothing is ticked or deleted automatically.
              </p>
            </div>
          )}

          {scanning && (
            <div className="space-y-3 p-4">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="flex items-center gap-3">
                  <SkeletonBar className="h-4 w-4" />
                  <SkeletonBar className="h-4 flex-1" />
                  <SkeletonBar className="h-5 w-20" />
                  <SkeletonBar className="h-4 w-16" />
                </div>
              ))}
            </div>
          )}

          {scan && !scanning && (
            <table className="w-full min-w-[650px] table-fixed border-collapse text-left text-[13px]">
              <thead className="sticky top-0 z-10 bg-[var(--raised)] text-[12px] font-medium text-[var(--muted)]">
                <tr className="border-b border-[var(--line)]">
                  <th className="w-[36px] px-2.5 py-2">
                    <Checkbox
                      checked={allReadySelected}
                      indeterminate={selectedCleaners.length > 0 && !allReadySelected}
                      disabled={selectableReady.length === 0}
                      ariaLabel="Select all ready cleaners"
                      onChange={(checked) => {
                        setSelectedIds(
                          checked ? new Set(selectableReady.map((c) => c.id)) : new Set(),
                        );
                      }}
                    />
                  </th>
                  <th className="px-2 py-2">Cache cleaner</th>
                  <th className="w-[96px] px-2 py-2">Group</th>
                  <th className="w-[155px] px-2 py-2">Status</th>
                  <th className="w-[82px] px-2 py-2 text-right">Files</th>
                  <th className="w-[92px] px-2.5 py-2 text-right">Size</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {scan.cleaners.map((cleaner) => {
                  const expanded = expandedId === cleaner.id;
                  const canSelect = cleaner.status === 'ready' && !cleaner.blockedByProcess;
                  const selected = canSelect && selectedIds.has(cleaner.id);

                  return (
                    <Fragment key={cleaner.id}>
                      <tr
                        onClick={() => setExpandedId(expanded ? null : cleaner.id)}
                        className={`transition-colors cursor-pointer ${
                          selected ? 'bg-[var(--signal-soft)]' : 'hover:bg-[var(--hover)]'
                        }`}
                      >
                        <td className="px-2.5 py-2">
                          <Checkbox
                            checked={selected}
                            disabled={!canSelect}
                            ariaLabel={
                              cleaner.blockedByProcess
                                ? `${cleaner.name} blocked while ${cleaner.blockedByProcess} is running`
                                : `Select ${cleaner.name}`
                            }
                            onChange={(checked) => {
                              if (!canSelect) return;
                              setSelectedIds((prev) => {
                                const next = new Set(prev);
                                if (checked) next.add(cleaner.id);
                                else next.delete(cleaner.id);
                                return next;
                              });
                            }}
                          />
                        </td>
                        <td className="px-2 py-2">
                          <div className="flex items-start gap-1.5">
                            <ChevronRight
                              size={14}
                              strokeWidth={1.5}
                              className={`mt-1 shrink-0 text-[var(--muted)] transition-transform ${
                                expanded ? 'rotate-90' : ''
                              }`}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="truncate font-medium text-[var(--text)]">
                                  {cleaner.name}
                                </span>
                                {cleaner.minAgeDays > 0 && (
                                  <span className="shrink-0 font-mono-num text-[12px] text-[var(--muted)]">
                                    &gt;{cleaner.minAgeDays}d
                                  </span>
                                )}
                              </div>
                              <div className="text-[12px] leading-snug text-[var(--muted)]">
                                {cleaner.description}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-2 py-2">
                          <Chip tone={groupTone(cleaner.group)}>{cleaner.group}</Chip>
                        </td>
                        <td className="overflow-hidden px-2 py-2">
                          {cleaner.status === 'blocked-running' && cleaner.blockedByProcess ? (
                            <Chip tone="warning" className="max-w-full truncate">
                              Close {cleaner.blockedByProcess}
                            </Chip>
                          ) : cleaner.status === 'ready' ? (
                            <Chip tone="signal">Ready</Chip>
                          ) : cleaner.status === 'all-recent' ? (
                            <Chip>All recent</Chip>
                          ) : cleaner.status === 'not-found' ? (
                            <Chip>Not on PC</Chip>
                          ) : cleaner.status === 'skipped' ? (
                            <Chip tone="warning">Skipped</Chip>
                          ) : (
                            <Chip>Empty</Chip>
                          )}
                        </td>
                        <td className="px-2 py-2 text-right font-mono-num text-[12px] text-[var(--text-secondary)]">
                          {cleaner.eligibleFileCount.toLocaleString()}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono-num text-[12px] font-medium text-[var(--text)]">
                          {formatBytes(cleaner.eligibleBytes)}
                        </td>
                      </tr>

                      {expanded && (
                        <tr className="bg-[var(--bg)]/80">
                          <td />
                          <td colSpan={5} className="space-y-2 px-2 py-2.5 text-[12px]">
                            {cleaner.blockedByProcess && (
                              <div className="font-medium text-[var(--warning)]">
                                Close {cleaner.blockedByProcess} to clean this.
                              </div>
                            )}
                            <div className="text-[var(--muted)]">{cleaner.rebuildNote}</div>
                            {cleaner.roots.length > 0 && (
                              <div>
                                <div className="font-medium text-[var(--text-secondary)]">
                                  Allowlisted paths scanned:
                                </div>
                                <ul className="mt-0.5 space-y-0.5 font-mono-num text-[var(--muted)] break-words">
                                  {cleaner.roots.map((r) => (
                                    <li key={r}>{r}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            {cleaner.skippedRoots.length > 0 && (
                              <div>
                                <div className="font-medium text-[var(--warning)]">
                                  Skipped roots:
                                </div>
                                <ul className="mt-0.5 space-y-0.5 text-[var(--muted)]">
                                  {cleaner.skippedRoots.map((sr) => (
                                    <li key={sr.path}>
                                      <span className="font-mono-num">{sr.path}</span> — {sr.reason}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            {(cleaner.skippedTooNewCount > 0 ||
                              cleaner.skippedSymlinkCount > 0 ||
                              cleaner.skippedUnreadableCount > 0) && (
                              <div className="text-[var(--muted)]">
                                Skipped: {cleaner.skippedTooNewCount} newer than{' '}
                                {cleaner.minAgeDays}d · {cleaner.skippedSymlinkCount} links ·{' '}
                                {cleaner.skippedUnreadableCount} protected/unreadable
                              </div>
                            )}
                            {cleaner.samplePaths.length > 0 && (
                              <div>
                                <div className="font-medium text-[var(--text-secondary)]">
                                  Preview files (first {cleaner.samplePaths.length}):
                                </div>
                                <ul className="mt-0.5 max-h-[110px] space-y-0.5 overflow-y-auto font-mono-num text-[var(--muted)] break-words">
                                  {cleaner.samplePaths.map((p) => (
                                    <li key={p}>{p}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)] p-4">
          <div className="w-full max-w-[490px]">
            <ConfirmDialogCard
              title={`Permanently delete ${formatBytes(selectedBytes)}?`}
              risk="medium"
              summary="Cleaning permanently deletes these cache files (they cannot be undone from the journal). Windows, drivers, and launchers rebuild them automatically. Files in use are skipped."
              changes={selectedCleaners.map(
                (c) =>
                  `${c.name}: ${c.eligibleFileCount.toLocaleString()} files (${formatBytes(c.eligibleBytes)})`,
              )}
              confirmLabel="Delete permanently"
              onCancel={() => setConfirmOpen(false)}
              onConfirm={() => void handleConfirmClean()}
            />
          </div>
        </div>
      )}
    </PageShell>
  );
}
