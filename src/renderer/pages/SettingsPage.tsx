import { useCallback, useEffect, useState } from 'react';
import { Palette, RefreshCw, RotateCcw, Shield, ShieldAlert, ShieldCheck } from 'lucide-react';
import { PageShell } from '../components/PageShell';
import { Button, Chip, Toggle } from '../components/Primitives';
import { IS_DEV_UI } from '../utils/devFlags';
import type {
  AppVersionInfo,
  BoostSettingsDto,
  ElevationStatus,
  JournalAllItemDto,
  RestorePointResultDto,
} from '@shared/ipc';

interface SettingsPageProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  showDiscover: boolean;
  onToggleDiscover: (show: boolean) => void;
  versionInfo: AppVersionInfo | null;
  elevation: ElevationStatus | null;
  onRefreshIpc: () => void;
  onOpenDesignSystem: () => void;
  onJournalChanged?: () => void;
}

export function SettingsPage({
  theme,
  onToggleTheme,
  showDiscover,
  onToggleDiscover,
  versionInfo,
  elevation,
  onRefreshIpc,
  onOpenDesignSystem,
  onJournalChanged,
}: SettingsPageProps) {
  const [settings, setSettings] = useState<BoostSettingsDto | null>(null);
  const [journalItems, setJournalItems] = useState<JournalAllItemDto[]>([]);
  const [rpResult, setRpResult] = useState<RestorePointResultDto | null>(null);
  const [rpBusy, setRpBusy] = useState(false);
  const [restoreMsg, setRestoreMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const bridge = window.boostdeck;
    if (!bridge) return;
    const [s, j] = await Promise.all([bridge.settings.get(), bridge.journal.listAll()]);
    setSettings(s);
    setJournalItems(j.items);
    onJournalChanged?.();
  }, [onJournalChanged]);

  useEffect(() => {
    let active = true;
    const bridge = window.boostdeck;
    if (!bridge) return;
    Promise.all([bridge.settings.get(), bridge.journal.listAll()])
      .then(([s, j]) => {
        if (!active) return;
        setSettings(s);
        setJournalItems(j.items);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const updateSetting = async (patch: Partial<Omit<BoostSettingsDto, 'schemaVersion'>>) => {
    const updated = await window.boostdeck?.settings.update(patch);
    if (updated) setSettings(updated);
  };

  const handleCreateRestorePoint = async () => {
    const bridge = window.boostdeck;
    if (!bridge) return;
    setRpBusy(true);
    setRpResult(null);
    try {
      const res = await bridge.settings.createRestorePoint('BoostDeck Manual Backup');
      setRpResult(res);
    } finally {
      setRpBusy(false);
    }
  };

  const handleRestoreAll = async () => {
    const res = await window.boostdeck?.journal.revertAll();
    if (!res) return;
    setRestoreMsg(
      res.accountMismatch
        ? res.accountMismatch
        : res.conflicts.length > 0
          ? `${res.conflicts.length} conflict(s) need review in Tweaks.`
          : res.failed.length > 0
            ? res.failed.map((f) => f.error).join(' ')
            : `Reverted ${res.reverted.length} journal entry(s).`,
    );
    await loadData();
  };

  const pendingCount = journalItems.filter(
    (e) => e.status === 'pending' || e.status === 'failed',
  ).length;

  return (
    <PageShell
      title="Settings"
      subtitle="Preferences, restore points, change journal, runtime info, and privacy commitments."
      actions={IS_DEV_UI ? <Chip>Dev build</Chip> : undefined}
    >
      <div className="space-y-4">
        {/* Live typed IPC readout */}
        <section className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)]">
          <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-2.5">
            <h2 className="font-display text-[13px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
              App & Runtime
            </h2>
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={<RefreshCw size={13} strokeWidth={1.5} />}
              onClick={onRefreshIpc}
            >
              Refresh
            </Button>
          </div>
          <dl className="grid grid-cols-1 divide-y divide-[var(--line)] sm:grid-cols-2 sm:divide-y-0">
            <div className="space-y-2 px-4 py-3 sm:border-r sm:border-[var(--line)]">
              <div className="flex items-center justify-between gap-3 text-[13px]">
                <dt className="text-[var(--muted)]">App version</dt>
                <dd className="font-mono-num font-medium text-[var(--text)]">
                  {versionInfo ? versionInfo.version : 'Unavailable'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 text-[13px]">
                <dt className="text-[var(--muted)]">Electron</dt>
                <dd className="font-mono-num text-[var(--text-secondary)]">
                  {versionInfo ? versionInfo.electron : '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 text-[13px]">
                <dt className="text-[var(--muted)]">Chromium</dt>
                <dd className="font-mono-num text-[var(--text-secondary)]">
                  {versionInfo ? versionInfo.chrome : '—'}
                </dd>
              </div>
            </div>
            <div className="space-y-2 px-4 py-3">
              <div className="flex items-center justify-between gap-3 text-[13px]">
                <dt className="text-[var(--muted)]">Node.js</dt>
                <dd className="font-mono-num text-[var(--text-secondary)]">
                  {versionInfo ? versionInfo.node : '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 text-[13px]">
                <dt className="text-[var(--muted)]">Platform</dt>
                <dd className="font-mono-num text-[var(--text-secondary)]">
                  {versionInfo ? versionInfo.platform : '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 text-[13px]">
                <dt className="text-[var(--muted)]">Privilege level</dt>
                <dd className="inline-flex items-center gap-1.5 text-[12px] font-medium">
                  {elevation?.isAdmin ? (
                    <>
                      <Shield size={14} strokeWidth={1.5} className="text-[var(--signal-text)]" />
                      <span className="text-[var(--text)]">Administrator</span>
                    </>
                  ) : (
                    <>
                      <ShieldAlert size={14} strokeWidth={1.5} className="text-[var(--warning)]" />
                      <span className="text-[var(--text-secondary)]">Standard user</span>
                    </>
                  )}
                </dd>
              </div>
            </div>
          </dl>
          <p className="border-t border-[var(--line)] px-4 py-2 text-[12px] text-[var(--muted)]">
            BoostDeck asks for Administrator permission once via UAC when it starts (keeping the
            Chromium sandbox enabled). If you decline, it continues in limited Standard-user mode.
          </p>
        </section>

        {/* Restore point */}
        <section className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3 sm:flex-nowrap">
            <div className="min-w-0 flex-1">
              <h2 className="text-[14px] font-medium text-[var(--text)]">Windows restore point</h2>
              <p className="mt-0.5 text-[12px] text-[var(--muted)]">
                Creates a System Protection restore point before making major tweaks. Windows
                enforces a 24-hour creation limit and requires Administrator rights.
              </p>
            </div>
            <Button
              size="sm"
              variant="primary"
              className="shrink-0"
              disabled={rpBusy}
              leadingIcon={<ShieldCheck size={14} strokeWidth={1.5} />}
              onClick={() => void handleCreateRestorePoint()}
            >
              {rpBusy ? 'Creating…' : 'Create restore point now'}
            </Button>
          </div>
          {rpResult && (
            <div
              role="status"
              className={`mt-3 rounded-[5px] border px-3 py-2 text-[12px] ${
                rpResult.status === 'created'
                  ? 'border-[var(--signal)]/40 bg-[var(--signal-soft)] text-[var(--signal-text)]'
                  : rpResult.status === 'needs-admin' ||
                      rpResult.status === 'protection-disabled' ||
                      rpResult.status === 'frequency-limited'
                    ? 'border-[var(--warning)]/40 bg-[var(--warning-soft)] text-[var(--warning)]'
                    : 'border-[var(--danger)]/40 bg-[var(--danger-soft)] text-[var(--danger)]'
              }`}
            >
              <strong className="uppercase">{rpResult.status}:</strong> {rpResult.message}
              {rpResult.detail ? ` (${rpResult.detail})` : ''}
            </div>
          )}
        </section>

        {/* Preferences */}
        <section className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)]">
          <div className="border-b border-[var(--line)] px-4 py-2.5">
            <h2 className="font-display text-[13px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
              Behavior & Interface
            </h2>
          </div>
          <ul className="divide-y divide-[var(--line)]">
            <li className="flex items-center justify-between gap-4 px-4 py-3">
              <div>
                <div className="text-[13px] font-medium text-[var(--text)]">Dark theme</div>
                <div className="text-[12px] text-[var(--muted)]">
                  Graphite palette with volt signal accent. Switch to light mode for daylight
                  clarity.
                </div>
              </div>
              <Toggle
                checked={theme === 'dark'}
                label="Toggle dark theme"
                onChange={() => onToggleTheme()}
              />
            </li>
            <li className="flex items-center justify-between gap-4 px-4 py-3">
              <div>
                <div className="text-[13px] font-medium text-[var(--text)]">
                  Minimize to tray on close
                </div>
                <div className="text-[12px] text-[var(--muted)]">
                  Closing the window hides BoostDeck to the notification area; use Tray → Quit to
                  exit.
                </div>
              </div>
              <Toggle
                checked={settings?.minimizeToTray ?? true}
                label="Minimize to tray"
                onChange={(checked) => void updateSetting({ minimizeToTray: checked })}
              />
            </li>
            <li className="flex items-center justify-between gap-4 px-4 py-3">
              <div>
                <div className="text-[13px] font-medium text-[var(--text)]">
                  Auto-boost on game launch
                </div>
                <div className="text-[12px] text-[var(--muted)]">
                  Off by default. Polls the process list only (no hooks) and restores when the game
                  exits.
                </div>
              </div>
              <Toggle
                checked={settings?.autoBoostEnabled ?? false}
                label="Auto-boost"
                onChange={(checked) => void updateSetting({ autoBoostEnabled: checked })}
              />
            </li>
            <li className="flex items-center justify-between gap-4 px-4 py-3">
              <div>
                <div className="text-[13px] font-medium text-[var(--text)]">Smart suggestions</div>
                <div className="text-[12px] text-[var(--muted)]">
                  Off by default. Shows gentle notifications only — never closes or slows apps
                  silently.
                </div>
              </div>
              <Toggle
                checked={settings?.smartSuggestionsEnabled ?? false}
                label="Smart suggestions"
                onChange={(checked) => void updateSetting({ smartSuggestionsEnabled: checked })}
              />
            </li>
            <li className="flex items-center justify-between gap-4 px-4 py-3">
              <div>
                <div className="text-[13px] font-medium text-[var(--text)]">
                  Show Discover tab (opt-in)
                </div>
                <div className="text-[12px] text-[var(--muted)]">
                  Off by default. Public static JSON feed only; never sends identifiers or game
                  lists.
                </div>
              </div>
              <Toggle
                checked={showDiscover}
                label="Show Discover tab"
                onChange={onToggleDiscover}
              />
            </li>
            <li className="flex items-center justify-between gap-4 px-4 py-3">
              <div>
                <div className="text-[13px] font-medium text-[var(--text)]">Design System</div>
                <div className="text-[12px] text-[var(--muted)]">
                  Inspect bundled fonts, color tokens, controls, and table states.
                </div>
              </div>
              <Button
                size="sm"
                variant="secondary"
                leadingIcon={<Palette size={14} strokeWidth={1.5} />}
                onClick={onOpenDesignSystem}
              >
                Open Design System
              </Button>
            </li>
          </ul>
        </section>

        {/* Journal viewer */}
        <section className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-2.5">
            <h2 className="font-display text-[13px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
              Change Journal ({journalItems.length})
            </h2>
            <Button
              size="sm"
              variant={pendingCount > 0 ? 'primary' : 'secondary'}
              disabled={pendingCount === 0}
              leadingIcon={<RotateCcw size={13} strokeWidth={1.5} />}
              onClick={() => void handleRestoreAll()}
            >
              Restore everything{pendingCount > 0 ? ` (${pendingCount})` : ''}
            </Button>
          </div>
          {restoreMsg && (
            <div className="border-b border-[var(--line)] px-4 py-2 text-[12px] text-[var(--text-secondary)]">
              {restoreMsg}
            </div>
          )}
          {journalItems.length === 0 ? (
            <p className="px-4 py-4 text-[12px] text-[var(--muted)]">
              No changes recorded yet. Every tweak, startup toggle, IFEO priority, and Game Fixer
              registry change is written here before applying.
            </p>
          ) : (
            <ul className="max-h-[260px] divide-y divide-[var(--line)] overflow-y-auto">
              {journalItems.slice(0, 50).map((e) => (
                <li
                  key={e.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-[12px]"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-medium text-[var(--text)]">{e.label}</span>
                    <span className="ml-2 font-mono-num text-[var(--muted)]">
                      {e.kind} · {new Date(e.timestamp).toLocaleString()}
                    </span>
                    {e.lastError && <p className="text-[var(--danger)]">{e.lastError}</p>}
                  </div>
                  <Chip
                    tone={
                      e.status === 'pending'
                        ? 'warning'
                        : e.status === 'failed'
                          ? 'danger'
                          : e.status === 'reverted'
                            ? 'signal'
                            : 'neutral'
                    }
                  >
                    {e.status}
                  </Chip>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* What BoostDeck never touches */}
        <section className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3.5">
          <h2 className="font-display text-[13px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
            What BoostDeck never touches
          </h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-[12px] leading-relaxed text-[var(--text-secondary)]">
            <li>
              <strong>Personal & cloud folders:</strong> Documents, Desktop, Pictures, Videos,
              Music, Downloads, OneDrive, Dropbox, Google Drive, iCloud, and other users’ profiles
              (only Vault allows copy-only reads of a folder you explicitly pick, and writes solely
              inside a <code className="font-mono-num">BoostDeck Backups</code> subfolder).
            </li>
            <li>
              <strong>Secrets & credentials:</strong> <code>.ssh</code>, <code>.gnupg</code>,{' '}
              <code>.1password</code>, Windows Credentials/Protect, password managers, and{' '}
              <code>*.kdbx</code> files — permanently blocked even in Vault.
            </li>
            <li>
              <strong>Browser, chat & email data:</strong> profiles, cookies, history, saved
              passwords, Discord, Slack, Telegram, Signal, and Thunderbird.
            </li>
            <li>
              <strong>Games & anti-cheat memory:</strong> never injects into, hooks, attaches to, or
              reads the memory of any game or anti-cheat process.
            </li>
            <li>
              <strong>Windows security:</strong> never disables Defender, SmartScreen, or Windows
              Update, never performs registry “cleaning”, and never installs drivers or bundled
              apps.
            </li>
          </ul>
        </section>
      </div>
    </PageShell>
  );
}
