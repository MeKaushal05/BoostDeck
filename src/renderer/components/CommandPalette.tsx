import { useEffect, useMemo, useRef, useState } from 'react';
import { Moon, Search, Sun } from 'lucide-react';
import type { NavRouteId } from './WindowChrome';

interface PaletteAction {
  id: string;
  label: string;
  group: 'Navigate' | 'Actions';
  keywords: string;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onNavigate: (route: NavRouteId) => void;
  showDiscover: boolean;
}

export function CommandPalette({
  open,
  onClose,
  theme,
  onToggleTheme,
  onNavigate,
  showDiscover,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const actions = useMemo<PaletteAction[]>(() => {
    const navItems: Array<[NavRouteId, string, string]> = [
      ['boost', 'Boost', 'home session ring restore power'],
      ['background', 'Background Manager', 'processes startup services rules'],
      ['library', 'Game Library', 'steam epic xbox ea ubisoft roblox gog'],
      ['clean', 'Clean', 'cache shader temp dry run'],
      ['fix', 'Game Fixer', 'recipes repair verify runtimes'],
      ['tweaks', 'Tweaks', 'game mode gpu scheduling pointer'],
      ['diagnose', 'Diagnose', 'health network ping dns winsock'],
      ['vault', 'Vault', 'saves config backup zip restore'],
      ['storage', 'Game Storage', 'disk size uninstall'],
      ['arcade', 'Arcade', 'mini game rig idle'],
      ['settings', 'Settings', 'version admin restore point theme'],
      ['design-system', 'Design System', 'design system palette typography icons'],
    ];
    if (showDiscover) {
      navItems.splice(10, 0, ['discover', 'Discover', 'new upcoming games optional']);
    }
    const items: PaletteAction[] = navItems.map(([id, label, keywords]) => ({
      id: `nav-${id}`,
      label,
      group: 'Navigate',
      keywords,
      run: () => {
        onNavigate(id);
        onClose();
      },
    }));
    items.push({
      id: 'action-theme',
      label: `Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`,
      group: 'Actions',
      keywords: 'theme appearance dark light color',
      run: () => {
        onToggleTheme();
        onClose();
      },
    });
    return items;
  }, [onClose, onNavigate, onToggleTheme, showDiscover, theme]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) => a.label.toLowerCase().includes(q) || a.keywords.toLowerCase().includes(q),
    );
  }, [actions, query]);

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  if (!open) return null;

  const clampedIdx = Math.min(activeIdx, Math.max(0, filtered.length - 1));

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[var(--scrim)] pt-[14vh]"
      onMouseDown={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
    >
      <div
        className="w-full max-w-[460px] overflow-hidden rounded-[6px] bg-[var(--surface)] shadow-[var(--shadow-popover)]"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActiveIdx((i) => Math.min(filtered.length - 1, i + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActiveIdx((i) => Math.max(0, i - 1));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            filtered[clampedIdx]?.run();
          }
        }}
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--line)] px-3.5 py-2.5">
          <Search size={15} strokeWidth={1.5} className="shrink-0 text-[var(--muted)]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            placeholder="Jump to screen or action…"
            className="w-full bg-transparent text-[13px] text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
          />
          <kbd className="rounded-[3px] border border-[var(--line-strong)] bg-[var(--raised)] px-1.5 py-0.5 font-mono-num text-[12px] leading-none text-[var(--muted)]">
            Esc
          </kbd>
        </div>

        <ul className="max-h-[300px] overflow-y-auto py-1.5" role="listbox">
          {filtered.map((item, idx) => {
            const active = idx === clampedIdx;
            return (
              <li key={item.id} role="option" aria-selected={active}>
                <button
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={item.run}
                  className={`flex w-full items-center justify-between px-3.5 py-2 text-left text-[13px] transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--raised)] text-[var(--text)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--hover)]'
                  }`}
                >
                  <span className="inline-flex items-center gap-2">
                    {item.id === 'action-theme' &&
                      (theme === 'dark' ? (
                        <Sun size={14} strokeWidth={1.5} className="text-[var(--muted)]" />
                      ) : (
                        <Moon size={14} strokeWidth={1.5} className="text-[var(--muted)]" />
                      ))}
                    <span>{item.label}</span>
                  </span>
                  <span className="font-mono-num text-[12px] text-[var(--muted)]">
                    {item.group}
                  </span>
                </button>
              </li>
            );
          })}
          {filtered.length === 0 && (
            <li className="px-3.5 py-6 text-center text-[13px] text-[var(--muted)]">
              No matching screens or actions.
            </li>
          )}
        </ul>
      </div>
    </div>
  );
}
