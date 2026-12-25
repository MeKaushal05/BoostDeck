import { useEffect, useState } from 'react';
import { Archive, FolderPlus, HardDrive, RotateCcw, ShieldCheck, Trash2 } from 'lucide-react';
import type { VaultRestorePreviewDto, VaultStoreDto } from '@shared/ipc';
import { PageShell } from '../components/PageShell';
import { Button, Chip, ConfirmDialogCard, Toggle } from '../components/Primitives';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function VaultPage() {
  const [store, setStore] = useState<VaultStoreDto>({
    schemaVersion: 1,
    destinationRoot: null,
    savedSources: [],
    backups: [],
  });
  const [sourceLabel, setSourceLabel] = useState('');
  const [sourcePath, setSourcePath] = useState('');
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{
    tone: 'info' | 'warning' | 'danger' | 'signal';
    text: string;
  } | null>(null);

  const [restoreBackupDir, setRestoreBackupDir] = useState<string | null>(null);
  const [restoreTargetDir, setRestoreTargetDir] = useState('');
  const [restoreSafetyCopy, setRestoreSafetyCopy] = useState(true);
  const [preview, setPreview] = useState<VaultRestorePreviewDto | null>(null);

  useEffect(() => {
    let active = true;
    window.boostdeck?.vault
      .load()
      .then((s) => {
        if (active && s) setStore(s);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const handlePickDest = async () => {
    const bridge = window.boostdeck;
    if (!bridge) return;
    const picked = await bridge.vault.pickFolder('Choose Vault backup destination');
    if (!picked) return;
    const res = await bridge.vault.setDestination(picked);
    setStore(res.store);
    setBanner({
      tone: res.ok ? 'signal' : 'danger',
      text: res.ok
        ? `Backup destination set. Files will be written inside "${picked}\\BoostDeck Backups".`
        : (res.message ?? 'Could not set backup destination.'),
    });
  };

  const handlePickSource = async () => {
    const picked = await window.boostdeck?.vault.pickFolder(
      'Choose save or config folder to back up',
    );
    if (!picked) return;
    setSourcePath(picked);
    if (!sourceLabel.trim()) {
      const seg = picked.split(/[\\/]/).filter(Boolean).pop() ?? 'Game saves';
      setSourceLabel(seg);
    }
  };

  const handleAddSource = async () => {
    const bridge = window.boostdeck;
    if (!bridge) return;
    const res = await bridge.vault.addSource(sourceLabel, sourcePath);
    setStore(res.store);
    if (res.ok) {
      setSourceLabel('');
      setSourcePath('');
      setBanner({ tone: 'signal', text: 'Saved copy-only source folder.' });
    } else {
      setBanner({ tone: 'danger', text: res.message ?? 'Could not add source folder.' });
    }
  };

  const handleBackup = async (sourceId: string) => {
    const bridge = window.boostdeck;
    if (!bridge) return;
    setBusy(true);
    try {
      const res = await bridge.vault.backup(sourceId);
      setStore(res.store);
      setBanner({
        tone: res.ok ? (res.cloudWarning ? 'warning' : 'signal') : 'danger',
        text: res.cloudWarning ? `${res.message} ${res.cloudWarning}` : res.message,
      });
    } finally {
      setBusy(false);
    }
  };

  const handlePreviewRestore = async () => {
    if (!restoreBackupDir || !restoreTargetDir.trim() || !window.boostdeck) return;
    const res = await window.boostdeck.vault.previewRestore(
      restoreBackupDir,
      restoreTargetDir.trim(),
    );
    if (res.ok && res.preview) {
      setPreview(res.preview);
    } else {
      setBanner({ tone: 'danger', text: res.message ?? 'Could not build restore preview.' });
    }
  };

  const handleConfirmRestore = async () => {
    if (!preview || !window.boostdeck) return;
    setBusy(true);
    try {
      const res = await window.boostdeck.vault.executeRestore(
        preview.backupDir,
        preview.targetDir,
        true,
        restoreSafetyCopy,
      );
      setStore(res.store);
      setPreview(null);
      setRestoreBackupDir(null);
      setRestoreTargetDir('');
      setBanner({ tone: res.ok ? 'signal' : 'danger', text: res.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageShell
      title="Vault"
      subtitle="Copy-only plain folder backups with per-file SHA-256 manifests inside a BoostDeck Backups subfolder. Nothing is uploaded anywhere."
    >
      <div className="space-y-4">
        {banner && (
          <div
            role="status"
            className={`rounded-[6px] border px-3.5 py-2.5 text-[13px] ${
              banner.tone === 'danger'
                ? 'border-[var(--danger)]/40 bg-[var(--danger-soft)] text-[var(--danger)]'
                : banner.tone === 'warning'
                  ? 'border-[var(--warning)]/40 bg-[var(--warning-soft)] text-[var(--warning)]'
                  : banner.tone === 'signal'
                    ? 'border-[var(--signal)]/40 bg-[var(--signal-soft)] text-[var(--signal-text)]'
                    : 'border-[var(--line)] bg-[var(--surface)] text-[var(--text-secondary)]'
            }`}
          >
            {banner.text}
          </div>
        )}

        {/* Destination */}
        <section className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[14px] font-semibold text-[var(--text)]">Backup destination</h2>
              <p className="mt-0.5 break-all font-mono-num text-[12px] text-[var(--muted)]">
                {store.destinationRoot
                  ? `${store.destinationRoot}\\BoostDeck Backups`
                  : 'No destination picked yet.'}
              </p>
            </div>
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={<HardDrive size={14} strokeWidth={1.5} />}
              onClick={() => void handlePickDest()}
            >
              Choose destination
            </Button>
          </div>
          <p className="mt-2 text-[12px] text-[var(--muted)]">
            If you pick a personal or cloud-sync folder (such as Documents or OneDrive), access is
            scoped strictly to the <code className="font-mono-num">BoostDeck Backups</code>{' '}
            subfolder. Credentials, SSH keys, browser profiles, and password databases remain
            permanently blocked.
          </p>
        </section>

        {/* Add source */}
        <section className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-4 space-y-3">
          <h2 className="text-[14px] font-semibold text-[var(--text)]">
            Saved source folders (copy-only)
          </h2>
          <div className="grid gap-2 sm:grid-cols-[180px_1fr_auto_auto]">
            <input
              type="text"
              value={sourceLabel}
              onChange={(e) => setSourceLabel(e.target.value)}
              placeholder="Label (e.g. Save Slot)"
              className="h-8 rounded-[5px] border border-[var(--line)] bg-[var(--bg)] px-2.5 text-[13px] text-[var(--text)]"
            />
            <input
              type="text"
              value={sourcePath}
              onChange={(e) => setSourcePath(e.target.value)}
              placeholder="Choose a folder…"
              className="h-8 rounded-[5px] border border-[var(--line)] bg-[var(--bg)] px-2.5 font-mono-num text-[12px] text-[var(--text)]"
            />
            <Button size="sm" variant="secondary" onClick={() => void handlePickSource()}>
              Browse
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={!sourceLabel.trim() || !sourcePath.trim()}
              leadingIcon={<FolderPlus size={13} strokeWidth={1.5} />}
              onClick={() => void handleAddSource()}
            >
              Add
            </Button>
          </div>

          <ul className="divide-y divide-[var(--line)]">
            {store.savedSources.map((src) => (
              <li key={src.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-[var(--text)]">{src.label}</div>
                  <div className="truncate font-mono-num text-[12px] text-[var(--muted)]">
                    {src.sourcePath}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={busy || !store.destinationRoot}
                    leadingIcon={<Archive size={13} strokeWidth={1.5} />}
                    onClick={() => void handleBackup(src.id)}
                  >
                    Back up now
                  </Button>
                  <button
                    type="button"
                    aria-label={`Remove ${src.label}`}
                    onClick={() => {
                      void window.boostdeck?.vault.removeSource(src.id).then(setStore);
                    }}
                    className="rounded-[4px] p-1 text-[var(--muted)] hover:text-[var(--danger)] cursor-pointer"
                  >
                    <Trash2 size={14} strokeWidth={1.5} />
                  </button>
                </div>
              </li>
            ))}
            {store.savedSources.length === 0 && (
              <li className="py-3 text-[12px] text-[var(--muted)]">
                No save folders added yet. Pick a folder you explicitly want to back up (copy-only;
                sources are never deleted).
              </li>
            )}
          </ul>
        </section>

        {/* Backup history & restore */}
        <section className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <h2 className="text-[14px] font-semibold text-[var(--text)]">Backups</h2>
          <ul className="mt-2 divide-y divide-[var(--line)]">
            {store.backups.map((b) => (
              <li
                key={b.backupId}
                className="flex flex-wrap items-center justify-between gap-3 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13px] font-medium text-[var(--text)]">{b.label}</span>
                    <Chip tone="neutral">
                      {b.fileCount} file{b.fileCount === 1 ? '' : 's'} · {formatBytes(b.totalBytes)}
                    </Chip>
                    {b.inCloudFolder && <Chip tone="warning">In cloud folder</Chip>}
                  </div>
                  <p className="mt-0.5 break-all font-mono-num text-[12px] text-[var(--muted)]">
                    {new Date(b.createdAt).toLocaleString()} · {b.backupDir}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  leadingIcon={<RotateCcw size={13} strokeWidth={1.5} />}
                  onClick={() => {
                    setRestoreBackupDir(b.backupDir);
                    setRestoreTargetDir('');
                    setRestoreSafetyCopy(true);
                    setPreview(null);
                  }}
                >
                  Restore…
                </Button>
              </li>
            ))}
            {store.backups.length === 0 && (
              <li className="py-3 text-[12px] text-[var(--muted)]">
                No backups created yet. Backups are saved as plain copied folders plus a SHA-256{' '}
                <code className="font-mono-num">manifest.json</code>.
              </li>
            )}
          </ul>
        </section>
      </div>

      {/* Step 1: Pick explicit restore target (never trusts manifest source path!) */}
      {restoreBackupDir && !preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)] p-4">
          <div className="w-full max-w-[500px] space-y-3 rounded-[6px] border border-[var(--line-strong)] bg-[var(--surface)] p-5">
            <h2 className="font-display text-[18px] font-semibold text-[var(--text)]">
              Choose restore target folder
            </h2>
            <p className="text-[12px] leading-relaxed text-[var(--muted)]">
              For safety, BoostDeck never trusts the backup manifest’s original source path for
              writes. Explicitly pick the folder where restored files should go.
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                value={restoreTargetDir}
                onChange={(e) => setRestoreTargetDir(e.target.value)}
                placeholder="Pick target folder…"
                className="h-8 flex-1 rounded-[5px] border border-[var(--line)] bg-[var(--bg)] px-2.5 font-mono-num text-[12px] text-[var(--text)]"
              />
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  void window.boostdeck?.vault
                    .pickFolder('Choose target folder to restore into')
                    .then((p) => {
                      if (p) setRestoreTargetDir(p);
                    });
                }}
              >
                Browse
              </Button>
            </div>
            <div className="flex items-center justify-between pt-1">
              <span className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text)]">
                <ShieldCheck size={14} className="text-[var(--signal-text)]" />
                Save pre-restore safety copy of overwritten files (recommended)
              </span>
              <Toggle
                checked={restoreSafetyCopy}
                label="Pre-restore safety copy"
                onChange={setRestoreSafetyCopy}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setRestoreBackupDir(null);
                  setRestoreTargetDir('');
                }}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={!restoreTargetDir.trim()}
                onClick={() => void handlePreviewRestore()}
              >
                Preview overwrite
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Step 2: Overwrite preview & confirmation */}
      {preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)] p-4">
          <div className="w-full max-w-[540px]">
            <ConfirmDialogCard
              title={`Restore ${preview.items.length} file(s)?`}
              risk={preview.overwriteCount > 0 ? 'high' : 'medium'}
              summary={
                preview.canRestore
                  ? `Target: ${preview.targetDir}. ${preview.overwriteCount} file(s) will be overwritten, ${preview.newCount} new.${restoreSafetyCopy && preview.overwriteCount > 0 ? ' Overwritten files will be backed up first.' : ''}${preview.cloudWarning ? ` ${preview.cloudWarning}` : ''}`
                  : `Restore blocked: ${preview.invalidCount} file(s) failed SHA-256 checksum or path safety checks.`
              }
              changes={preview.items
                .slice(0, 10)
                .map((it) =>
                  it.status === 'overwrite'
                    ? `OVERWRITE: ${it.relativePath} (${formatBytes(it.existingSize ?? 0)} → ${formatBytes(it.backupSize)})`
                    : `${it.status.toUpperCase()}: ${it.relativePath} (${formatBytes(it.backupSize)})`,
                )}
              confirmLabel={preview.canRestore ? 'Restore files' : 'Blocked'}
              onCancel={() => {
                setPreview(null);
                setRestoreBackupDir(null);
              }}
              onConfirm={() => {
                if (preview.canRestore) void handleConfirmRestore();
                else setPreview(null);
              }}
            />
          </div>
        </div>
      )}
    </PageShell>
  );
}
