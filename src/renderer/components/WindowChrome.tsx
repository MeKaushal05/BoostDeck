import type { ComponentType, ReactNode } from 'react';
import {
  Activity,
  Archive,
  Compass,
  Gamepad2,
  Gauge,
  HardDrive,
  Layers,
  LayoutGrid,
  Minus,
  Moon,
  Palette,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  SlidersHorizontal,
  Square,
  Sun,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { BrandMark } from './BrandMark';
import { IS_DEV_UI } from '../utils/devFlags';

export type NavRouteId =
  | 'boost'
  | 'background'
  | 'library'
  | 'clean'
  | 'fix'
  | 'tweaks'
  | 'diagnose'
  | 'vault'
  | 'storage'
  | 'arcade'
  | 'discover'
  | 'settings'
  | 'style-tile';

interface NavEntry {
  id: NavRouteId;
  label: string;
  icon: ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
  previewReady?: boolean;
  /** Phase tag for unfinished routes shown consistently in the sidebar. */
  phaseTag?: string;
}

const CORE_NAV: NavEntry[] = [
  { id: 'boost', label: 'Boost', icon: Gauge, previewReady: true },
  { id: 'background', label: 'Background', icon: Layers, previewReady: true },
  { id: 'library', label: 'Library', icon: LayoutGrid, phaseTag: 'P5' },
  { id: 'clean', label: 'Clean', icon: Trash2, phaseTag: 'P4' },
  { id: 'fix', label: 'Game Fixer', icon: Wrench, phaseTag: 'P5' },
  { id: 'tweaks', label: 'Tweaks', icon: SlidersHorizontal, phaseTag: 'P6' },
  { id: 'diagnose', label: 'Diagnose', icon: Activity, phaseTag: 'P6' },
  { id: 'vault', label: 'Vault', icon: Archive, phaseTag: 'P7' },
  { id: 'storage', label: 'Storage', icon: HardDrive, phaseTag: 'P7' },
  { id: 'arcade', label: 'Arcade', icon: Gamepad2, phaseTag: 'P7' },
];

interface WindowChromeProps {
  activeRoute: NavRouteId;
  onSelectRoute: (route: NavRouteId) => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onOpenCommandPalette: () => void;
  showDiscover?: boolean;
  isAdmin: boolean | null;
  previewMode?: boolean;
  children: ReactNode;
}

export function WindowChrome({
  activeRoute,
  onSelectRoute,
  theme,
  onToggleTheme,
  onOpenCommandPalette,
  showDiscover = false,
  isAdmin,
  previewMode = false,
  children,
}: WindowChromeProps) {
  const handleMinimize = () => {
    void window.boostdeck?.window.minimize();
  };
  const handleToggleMaximize = () => {
    void window.boostdeck?.window.toggleMaximize();
  };
  const handleClose = () => {
    void window.boostdeck?.window.close();
  };

  return (
    <div className="flex h-full w-full flex-col bg-[var(--bg)] text-[var(--text)]">
      {/* Custom frameless title bar (38px) */}
      <header className="titlebar-drag flex h-[var(--titlebar-h)] shrink-0 items-center justify-between border-b border-[var(--line)] bg-[var(--surface)] pl-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <BrandMark size={18} />
          <span className="font-display text-[16px] font-semibold tracking-[0.02em] text-[var(--text)]">
            BoostDeck
          </span>
          {IS_DEV_UI && previewMode && (
            <span className="rounded-[4px] border border-[var(--line-strong)] bg-[var(--raised)] px-1.5 py-0.5 font-mono-num text-[12px] leading-none text-[var(--muted)]">
              Phase 0 Preview
            </span>
          )}
        </div>

        <div className="titlebar-no-drag flex h-full items-center gap-1">
          <button
            type="button"
            onClick={onOpenCommandPalette}
            title="Open command palette (Ctrl+K)"
            className="mr-1 inline-flex h-7 items-center gap-2 rounded-[4px] border border-[var(--line)] bg-[var(--bg)] px-2 text-[12px] text-[var(--muted)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--text)] cursor-pointer"
          >
            <Search size={13} strokeWidth={1.5} />
            <span className="hidden sm:inline">Jump</span>
            <kbd className="rounded-[3px] border border-[var(--line-strong)] bg-[var(--surface)] px-1 font-mono-num text-[12px] leading-tight text-[var(--muted)]">
              Ctrl K
            </kbd>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            className="inline-flex h-7 w-7 items-center justify-center rounded-[4px] text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--text)] cursor-pointer"
          >
            {theme === 'dark' ? (
              <Sun size={15} strokeWidth={1.5} />
            ) : (
              <Moon size={15} strokeWidth={1.5} />
            )}
          </button>

          <div className="ml-1 flex h-full items-center border-l border-[var(--line)]">
            <button
              type="button"
              onClick={handleMinimize}
              aria-label="Minimize window"
              className="inline-flex h-full w-10 items-center justify-center text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--text)] cursor-pointer"
            >
              <Minus size={14} strokeWidth={1.5} />
            </button>
            <button
              type="button"
              onClick={handleToggleMaximize}
              aria-label="Maximize or restore window"
              className="inline-flex h-full w-10 items-center justify-center text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--text)] cursor-pointer"
            >
              <Square size={11} strokeWidth={1.5} />
            </button>
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close window"
              className="inline-flex h-full w-10 items-center justify-center text-[var(--muted)] transition-colors hover:bg-[var(--danger)] hover:text-white cursor-pointer"
            >
              <X size={15} strokeWidth={1.5} />
            </button>
          </div>
        </div>
      </header>

      {/* Main split: fixed 200px sidebar + flexible workspace */}
      <div className="flex min-h-0 flex-1">
        <aside className="flex w-[var(--sidebar-w)] shrink-0 flex-col border-r border-[var(--line)] bg-[var(--surface)]">
          <nav className="flex-1 overflow-y-auto py-2" aria-label="Primary navigation">
            <ul className="space-y-0.5 px-2">
              {(showDiscover
                ? [
                    ...CORE_NAV,
                    {
                      id: 'discover',
                      label: 'Discover',
                      icon: Compass,
                      phaseTag: 'P7',
                    } as NavEntry,
                  ]
                : CORE_NAV
              ).map((item) => {
                const Icon = item.icon;
                const active = activeRoute === item.id;
                const unfinished = Boolean(item.phaseTag);
                const disabled = previewMode && !item.previewReady;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        if (!disabled) onSelectRoute(item.id);
                      }}
                      disabled={disabled}
                      aria-current={active ? 'page' : undefined}
                      title={
                        unfinished
                          ? `${item.label} — planned for Phase ${item.phaseTag?.slice(1)}`
                          : undefined
                      }
                      className={`group relative flex h-8 w-full items-center gap-2.5 rounded-[5px] px-2.5 text-[13px] transition-colors duration-150 ${
                        active
                          ? 'bg-[var(--raised)] font-medium text-[var(--text)]'
                          : disabled
                            ? 'cursor-default text-[var(--muted)]'
                            : unfinished
                              ? 'cursor-pointer text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]'
                              : 'cursor-pointer text-[var(--text-secondary)] hover:bg-[var(--hover)] hover:text-[var(--text)]'
                      }`}
                    >
                      {active && (
                        <span
                          aria-hidden="true"
                          className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-r bg-[var(--signal)]"
                        />
                      )}
                      <Icon
                        size={16}
                        strokeWidth={1.5}
                        className={active ? 'text-[var(--signal-text)]' : 'text-current'}
                      />
                      <span className="truncate">{item.label}</span>
                      {unfinished && (
                        <span className="ml-auto shrink-0 rounded-[4px] border border-[var(--line)] bg-[var(--bg)] px-1.5 font-mono-num text-[12px] leading-[18px] text-[var(--muted)]">
                          {item.phaseTag}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          <div className="border-t border-[var(--line)] p-2 space-y-0.5">
            {previewMode && (
              <button
                type="button"
                onClick={() => onSelectRoute('style-tile')}
                aria-current={activeRoute === 'style-tile' ? 'page' : undefined}
                className={`relative flex h-8 w-full items-center gap-2.5 rounded-[5px] px-2.5 text-[13px] transition-colors cursor-pointer ${
                  activeRoute === 'style-tile'
                    ? 'bg-[var(--raised)] font-medium text-[var(--text)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--hover)] hover:text-[var(--text)]'
                }`}
              >
                {activeRoute === 'style-tile' && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-r bg-[var(--signal)]"
                  />
                )}
                <Palette
                  size={16}
                  strokeWidth={1.5}
                  className={
                    activeRoute === 'style-tile' ? 'text-[var(--signal-text)]' : 'text-current'
                  }
                />
                <span>Style Tile</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (!previewMode) onSelectRoute('settings');
              }}
              disabled={previewMode}
              aria-current={activeRoute === 'settings' ? 'page' : undefined}
              className={`relative flex h-8 w-full items-center gap-2.5 rounded-[5px] px-2.5 text-[13px] transition-colors ${
                activeRoute === 'settings'
                  ? 'bg-[var(--raised)] font-medium text-[var(--text)]'
                  : previewMode
                    ? 'cursor-default text-[var(--muted)]/55'
                    : 'cursor-pointer text-[var(--text-secondary)] hover:bg-[var(--hover)] hover:text-[var(--text)]'
              }`}
            >
              {activeRoute === 'settings' && (
                <span
                  aria-hidden="true"
                  className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-r bg-[var(--signal)]"
                />
              )}
              <Settings
                size={16}
                strokeWidth={1.5}
                className={
                  activeRoute === 'settings' ? 'text-[var(--signal-text)]' : 'text-current'
                }
              />
              <span>Settings</span>
            </button>

            <div className="mt-1.5 flex items-center gap-2 rounded-[5px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5">
              {isAdmin ? (
                <>
                  <Shield
                    size={14}
                    strokeWidth={1.5}
                    className="shrink-0 text-[var(--signal-text)]"
                  />
                  <span className="text-[12px] font-medium text-[var(--text)]">Administrator</span>
                </>
              ) : (
                <>
                  <ShieldAlert
                    size={14}
                    strokeWidth={1.5}
                    className="shrink-0 text-[var(--warning)]"
                  />
                  <span className="text-[12px] text-[var(--muted)]">
                    {isAdmin === null ? 'Checking…' : 'Standard user'}
                  </span>
                </>
              )}
            </div>
          </div>
        </aside>

        <main className="min-w-0 flex-1 overflow-y-auto bg-[var(--bg)]">{children}</main>
      </div>
    </div>
  );
}
