import { Palette, RefreshCw, Shield, ShieldAlert } from 'lucide-react';
import { PageShell } from '../components/PageShell';
import { Button, Chip, Toggle } from '../components/Primitives';
import { IS_DEV_UI } from '../utils/devFlags';
import type { AppVersionInfo, ElevationStatus } from '@shared/ipc';

interface SettingsPageProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  showDiscover: boolean;
  onToggleDiscover: (show: boolean) => void;
  versionInfo: AppVersionInfo | null;
  elevation: ElevationStatus | null;
  onRefreshIpc: () => void;
  onOpenStyleTile: () => void;
}

export function SettingsPage({
  theme,
  onToggleTheme,
  showDiscover,
  onToggleDiscover,
  versionInfo,
  elevation,
  onRefreshIpc,
  onOpenStyleTile,
}: SettingsPageProps) {
  return (
    <PageShell
      title="Settings"
      subtitle="Appearance, runtime info from the typed IPC bridge, and privacy commitments."
      actions={IS_DEV_UI ? <Chip>Phase 0 shell</Chip> : undefined}
    >
      <div className="space-y-4">
        {/* Live typed IPC readout */}
        <section className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)]">
          <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-2.5">
            <h2 className="font-display text-[13px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
              App & Runtime (Live IPC)
            </h2>
            <Button
              size="sm"
              variant="ghost"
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
        </section>

        {/* Preferences */}
        <section className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)]">
          <div className="border-b border-[var(--line)] px-4 py-2.5">
            <h2 className="font-display text-[13px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
              Interface
            </h2>
          </div>
          <ul className="divide-y divide-[var(--line)]">
            <li className="flex items-center justify-between gap-4 px-4 py-3">
              <div>
                <div className="text-[13px] font-medium text-[var(--text)]">Dark theme</div>
                <div className="text-[12px] text-[var(--muted)]">
                  Graphite palette with volt signal accent. Toggle light mode for daylight clarity.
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
                  Show Discover tab (optional)
                </div>
                <div className="text-[12px] text-[var(--muted)]">
                  Off by default. Wired in Phase 7 as the only non-diagnostic network feature.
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
                onClick={onOpenStyleTile}
              >
                Open Style Tile
              </Button>
            </li>
          </ul>
        </section>

        {/* What BoostDeck never touches */}
        <section className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3">
          <h2 className="font-display text-[13px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
            What BoostDeck never touches
          </h2>
          <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--text-secondary)]">
            Personal folders (Documents, Desktop, Pictures, Videos, Music, Downloads), OneDrive and
            cloud-sync folders, browser profiles/caches/passwords, messaging and email data, game
            process memory, and anti-cheat software. Enforced in code by{' '}
            <span className="font-mono-num text-[var(--text)]">privacyGuard.ts</span> starting in
            Phase 1.
          </p>
          <p className="mt-2 text-[12px] text-[var(--muted)]">
            Restore point creation, settings export/import, and minimize-to-tray arrive in Phases 1,
            3, and 7.
          </p>
        </section>
      </div>
    </PageShell>
  );
}
