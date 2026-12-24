import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  FolderOpen,
  Lock,
  Pin,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Wrench,
} from 'lucide-react';
import type {
  GameLibraryDto,
  GameLibraryEntryDto,
  GamePriorityLevelDto,
  SavedPriorityDto,
} from '@shared/ipc';
import { PageShell } from '../components/PageShell';
import { Button, Chip, ConfirmDialogCard, Toggle } from '../components/Primitives';

interface LibraryPageProps {
  onJournalChanged?: () => void;
  onOpenFixer?: () => void;
}

const PRIORITY_LABELS: Record<GamePriorityLevelDto, string> = {
  normal: 'Normal (2)',
  'above-normal': 'Above normal (6)',
  high: 'High (3)',
};

const LAUNCHER_LABELS: Record<string, string> = {
  steam: 'Steam',
  epic: 'Epic',
  xbox: 'Xbox',
  ea: 'EA App',
  ubisoft: 'Ubisoft',
  roblox: 'Roblox',
  gog: 'GOG',
  manual: 'Manual',
};

export function LibraryPage({ onJournalChanged, onOpenFixer }: LibraryPageProps) {
  const [tab, setTab] = useState<'games' | 'priorities'>('games');
  const [library, setLibrary] = useState<GameLibraryDto>({
    games: [],
    launchers: [],
    hiddenCount: 0,
  });
  const [savedPriorities, setSavedPriorities] = useState<SavedPriorityDto[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [launcherFilter, setLauncherFilter] = useState<string>('all');
  const [showHidden, setShowHidden] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{
    tone: 'info' | 'warning' | 'danger' | 'signal';
    text: string;
  } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Manual add modal
  const [addOpen, setAddOpen] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualExePath, setManualExePath] = useState('');
  const [manualPriority, setManualPriority] = useState<GamePriorityLevelDto>('normal');
  const [manualArgs, setManualArgs] = useState('');

  // Profile editor modal
  const [editing, setEditing] = useState<GameLibraryEntryDto | null>(null);

  // Permanent IFEO confirm modal
  const [ifeoConfirm, setIfeoConfirm] = useState<{
    exeName: string;
    priority: GamePriorityLevelDto;
    antiCheatHint?: boolean;
    antiCheatReason?: string;
  } | null>(null);

  // Manual IFEO input in Saved priorities tab
  const [newIfeoExe, setNewIfeoExe] = useState('');
  const [newIfeoPriority, setNewIfeoPriority] = useState<GamePriorityLevelDto>('high');

  const refresh = useCallback(async () => {
    const bridge = window.boostdeck;
    if (!bridge) return;
    setLoading(true);
    try {
      const [lib, saved, elev] = await Promise.all([
        bridge.games.detect(),
        bridge.priority.listSaved(),
        bridge.app.getElevationStatus(),
      ]);
      setLibrary(lib);
      setSavedPriorities(saved);
      setIsAdmin(elev.isAdmin);
      onJournalChanged?.();
    } catch (err) {
      setStatusBanner({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Unable to scan game library.',
      });
    } finally {
      setLoading(false);
    }
  }, [onJournalChanged]);

  useEffect(() => {
    let active = true;
    const bridge = window.boostdeck;
    if (!bridge) return;
    Promise.all([
      bridge.games.detect(),
      bridge.priority.listSaved(),
      bridge.app.getElevationStatus(),
    ])
      .then(([lib, saved, elev]) => {
        if (!active) return;
        setLibrary(lib);
        setSavedPriorities(saved);
        setIsAdmin(elev.isAdmin);
        onJournalChanged?.();
      })
      .catch((err) => {
        if (!active) return;
        setStatusBanner({
          tone: 'danger',
          text: err instanceof Error ? err.message : 'Unable to scan game library.',
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [onJournalChanged]);

  const visibleGames = useMemo(() => {
    const q = search.trim().toLowerCase();
    return library.games.filter((g) => {
      if (!showHidden && g.hidden) return false;
      if (launcherFilter !== 'all' && g.launcher !== launcherFilter) return false;
      if (q && !g.name.toLowerCase().includes(q) && !(g.exeName ?? '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [library.games, launcherFilter, search, showHidden]);

  const handleLaunch = async (game: GameLibraryEntryDto) => {
    const bridge = window.boostdeck;
    if (!bridge) return;
    setBusyId(game.id);
    setStatusBanner(null);
    try {
      const res = await bridge.games.launch(game.id, game.priority);
      setStatusBanner({
        tone: res.status === 'launched' ? 'signal' : 'danger',
        text: res.message,
      });
      onJournalChanged?.();
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenFolder = async (game: GameLibraryEntryDto) => {
    const res = await window.boostdeck?.games.openFolder(game.installDir);
    if (res && !res.ok) {
      setStatusBanner({ tone: 'danger', text: res.message ?? 'Could not open folder.' });
    }
  };

  const handleVerify = async (game: GameLibraryEntryDto) => {
    const res = await window.boostdeck?.games.verifyFiles(game.id);
    if (res) {
      setStatusBanner({
        tone: res.ok ? 'info' : 'warning',
        text: res.message ?? (res.ok ? 'Opened Steam verification.' : 'Unavailable.'),
      });
    }
  };

  const handleTogglePin = async (game: GameLibraryEntryDto) => {
    await window.boostdeck?.games.updateProfile(game.id, { pinned: !game.pinned });
    await refresh();
  };

  const handleToggleHidden = async (game: GameLibraryEntryDto) => {
    await window.boostdeck?.games.setHidden(game.id, !game.hidden);
    await refresh();
  };

  const handleMove = async (gameId: string, dir: -1 | 1) => {
    const list = [...library.games];
    const idx = list.findIndex((g) => g.id === gameId);
    const targetIdx = idx + dir;
    if (idx < 0 || targetIdx < 0 || targetIdx >= list.length) return;
    const [item] = list.splice(idx, 1);
    list.splice(targetIdx, 0, item);
    await window.boostdeck?.games.saveOrder(list.map((g) => g.id));
    await refresh();
  };

  const handleAddManual = async () => {
    const bridge = window.boostdeck;
    if (!bridge) return;
    const res = await bridge.games.addManual({
      name: manualName,
      exePath: manualExePath,
      priority: manualPriority,
      launchArgs: manualArgs,
    });
    if (res.status === 'added') {
      setAddOpen(false);
      setManualName('');
      setManualExePath('');
      setManualArgs('');
      setManualPriority('normal');
      setStatusBanner({ tone: 'signal', text: `Added ${res.game.name}.` });
      await refresh();
    } else {
      setStatusBanner({ tone: 'danger', text: res.message });
    }
  };

  const handleSaveProfile = async () => {
    if (!editing || !window.boostdeck) return;
    const res = await window.boostdeck.games.updateProfile(editing.id, {
      name: editing.name,
      priority: editing.priority,
      boostOnLaunch: editing.boostOnLaunch,
      smartBalance: editing.smartBalance,
      launchArgs: editing.launchArgs ?? '',
    });
    if (res.status === 'updated') {
      setEditing(null);
      setStatusBanner({ tone: 'signal', text: `Saved profile for ${res.game.name}.` });
      await refresh();
    } else {
      setStatusBanner({ tone: 'danger', text: res.message });
    }
  };

  const handleConfirmIfeo = async () => {
    if (!ifeoConfirm || !window.boostdeck) return;
    const target = ifeoConfirm;
    setIfeoConfirm(null);
    const res = await window.boostdeck.priority.setPermanent(target.exeName, target.priority, true);
    if (res.status === 'applied') {
      setStatusBanner({
        tone: 'signal',
        text: `Saved permanent priority ${target.priority} (${res.dword}) for ${res.exeName}.`,
      });
      setNewIfeoExe('');
      await refresh();
    } else {
      setStatusBanner({
        tone: res.status === 'needs-admin' ? 'warning' : 'danger',
        text: res.message,
      });
    }
  };

  const handleRemoveIfeo = async (exeName: string) => {
    const res = await window.boostdeck?.priority.removePermanent(exeName);
    if (!res) return;
    setStatusBanner({
      tone: res.status === 'removed' ? 'info' : res.status === 'needs-admin' ? 'warning' : 'danger',
      text: res.message,
    });
    await refresh();
  };

  return (
    <PageShell
      title="Library"
      subtitle="Read-only launcher detection, per-game profiles, non-elevated priority launches, and saved IFEO priorities."
      actions={
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            leadingIcon={<RefreshCw size={14} strokeWidth={1.5} />}
            disabled={loading}
            onClick={() => void refresh()}
          >
            Rescan
          </Button>
          <Button
            size="sm"
            variant="primary"
            leadingIcon={<Plus size={14} strokeWidth={1.5} />}
            onClick={() => setAddOpen(true)}
          >
            Add .exe
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Tabs */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] pb-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setTab('games')}
              className={`rounded-[5px] px-3 py-1.5 text-[13px] font-medium transition-colors cursor-pointer ${
                tab === 'games'
                  ? 'bg-[var(--raised)] text-[var(--text)] border border-[var(--line-strong)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              Games ({library.games.filter((g) => !g.hidden).length})
            </button>
            <button
              type="button"
              onClick={() => setTab('priorities')}
              className={`rounded-[5px] px-3 py-1.5 text-[13px] font-medium transition-colors cursor-pointer ${
                tab === 'priorities'
                  ? 'bg-[var(--raised)] text-[var(--text)] border border-[var(--line-strong)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              Saved priorities ({savedPriorities.length})
            </button>
          </div>
          {onOpenFixer && (
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={<Wrench size={13} strokeWidth={1.5} />}
              onClick={onOpenFixer}
            >
              Game Fixer
            </Button>
          )}
        </div>

        {statusBanner && (
          <div
            role="status"
            className={`rounded-[6px] border px-3.5 py-2.5 text-[13px] ${
              statusBanner.tone === 'danger'
                ? 'border-[var(--danger)]/40 bg-[var(--danger-soft)] text-[var(--danger)]'
                : statusBanner.tone === 'warning'
                  ? 'border-[var(--warning)]/40 bg-[var(--warning-soft)] text-[var(--warning)]'
                  : statusBanner.tone === 'signal'
                    ? 'border-[var(--signal)]/40 bg-[var(--signal-soft)] text-[var(--signal-text)]'
                    : 'border-[var(--line)] bg-[var(--surface)] text-[var(--text-secondary)]'
            }`}
          >
            {statusBanner.text}
          </div>
        )}

        {tab === 'games' ? (
          <>
            {/* Honest launcher summary strip */}
            <section className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setLauncherFilter('all')}
                className={`rounded-[5px] border px-2.5 py-1 text-[12px] font-medium cursor-pointer ${
                  launcherFilter === 'all'
                    ? 'border-[var(--signal)]/50 bg-[var(--signal-soft)] text-[var(--signal-text)]'
                    : 'border-[var(--line)] bg-[var(--surface)] text-[var(--text-secondary)]'
                }`}
              >
                All launchers
              </button>
              {library.launchers.map((l) => (
                <button
                  key={l.launcher}
                  type="button"
                  title={l.note ?? `${l.label}: ${l.foundCount} game(s)`}
                  onClick={() => setLauncherFilter(l.launcher)}
                  className={`rounded-[5px] border px-2.5 py-1 font-mono-num text-[12px] cursor-pointer ${
                    launcherFilter === l.launcher
                      ? 'border-[var(--signal)]/50 bg-[var(--signal-soft)] text-[var(--signal-text)]'
                      : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)]'
                  }`}
                >
                  {l.label}: {l.foundCount}
                </button>
              ))}
            </section>

            {/* Search & Show Hidden */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search games or executable…"
                className="h-8 w-full max-w-[300px] rounded-[5px] border border-[var(--line)] bg-[var(--surface)] px-2.5 text-[13px] text-[var(--text)] placeholder:text-[var(--muted)]"
              />
              {library.hiddenCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowHidden((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-[5px] border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text)] cursor-pointer"
                >
                  {showHidden ? <EyeOff size={13} /> : <Eye size={13} />}
                  {showHidden ? 'Hide hidden' : `Show hidden (${library.hiddenCount})`}
                </button>
              )}
            </div>

            {/* Game grid */}
            {loading ? (
              <div className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-6 text-[13px] text-[var(--muted)]">
                Scanning launcher manifests…
              </div>
            ) : visibleGames.length === 0 ? (
              <div className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-6 text-[13px] text-[var(--muted)]">
                No games match this filter. Launchers with 0 games found are shown honestly above,
                or click <strong className="text-[var(--text)]">Add .exe</strong> to add a game
                manually.
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {visibleGames.map((game) => (
                  <article
                    key={game.id}
                    className={`flex flex-col rounded-[6px] border bg-[var(--surface)] p-3.5 ${
                      game.hidden
                        ? 'border-dashed border-[var(--line)] opacity-70'
                        : 'border-[var(--line)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="truncate text-[14px] font-medium text-[var(--text)]">
                          {game.name}
                        </h3>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <Chip tone="neutral">
                            {LAUNCHER_LABELS[game.launcher] ?? game.launcher}
                          </Chip>
                          {game.priority !== 'normal' && <Chip tone="signal">{game.priority}</Chip>}
                          {game.antiCheatHint && <Chip tone="warning">Anti-cheat detected</Chip>}
                          {game.hidden && <Chip tone="neutral">Hidden</Chip>}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleTogglePin(game)}
                        aria-label={game.pinned ? 'Unpin game' : 'Pin game'}
                        className={`rounded-[4px] p-1 cursor-pointer ${
                          game.pinned
                            ? 'text-[var(--signal-text)]'
                            : 'text-[var(--muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        <Pin size={14} strokeWidth={1.5} />
                      </button>
                    </div>

                    <p
                      title={game.exePath ?? game.installDir}
                      className="mt-2 truncate font-mono-num text-[12px] text-[var(--muted)]"
                    >
                      {game.exeName ?? game.installDir}
                    </p>

                    <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-3">
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={busyId === game.id}
                        leadingIcon={<Play size={12} strokeWidth={1.5} />}
                        onClick={() => void handleLaunch(game)}
                      >
                        Launch
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => setEditing({ ...game })}>
                        Profile
                      </Button>
                      <button
                        type="button"
                        title="Open install folder"
                        onClick={() => void handleOpenFolder(game)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-[5px] border border-[var(--line)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
                      >
                        <FolderOpen size={13} strokeWidth={1.5} />
                      </button>
                      <button
                        type="button"
                        title="Move up"
                        onClick={() => void handleMove(game.id, -1)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-[5px] border border-[var(--line)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
                      >
                        <ArrowUp size={13} strokeWidth={1.5} />
                      </button>
                      <button
                        type="button"
                        title="Move down"
                        onClick={() => void handleMove(game.id, 1)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-[5px] border border-[var(--line)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
                      >
                        <ArrowDown size={13} strokeWidth={1.5} />
                      </button>
                      <button
                        type="button"
                        title={game.hidden ? 'Unhide' : 'Hide item'}
                        onClick={() => void handleToggleHidden(game)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-[5px] border border-[var(--line)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
                      >
                        {game.hidden ? <Eye size={13} /> : <EyeOff size={13} />}
                      </button>
                      {game.isManual && (
                        <button
                          type="button"
                          title="Remove manual entry"
                          onClick={() => {
                            void window.boostdeck?.games
                              .removeManual(game.id)
                              .then(() => refresh());
                          }}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-[5px] border border-[var(--line)] bg-[var(--bg)] text-[var(--danger)] hover:bg-[var(--danger-soft)] cursor-pointer"
                        >
                          <Trash2 size={13} strokeWidth={1.5} />
                        </button>
                      )}
                    </div>
                    {game.verifyUri && (
                      <button
                        type="button"
                        onClick={() => void handleVerify(game)}
                        className="mt-2 text-left text-[12px] text-[var(--text-secondary)] underline underline-offset-2 hover:text-[var(--text)] cursor-pointer"
                      >
                        Verify files in Steam
                      </button>
                    )}
                  </article>
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="space-y-4">
            <div className="rounded-[6px] border border-[var(--warning)]/40 bg-[var(--warning-soft)] px-4 py-3 text-[12px] leading-relaxed text-[var(--warning)]">
              <div className="flex items-start gap-2">
                <ShieldAlert size={16} strokeWidth={1.5} className="mt-0.5 shrink-0" />
                <div>
                  <p className="font-medium">Needs Administrator — HKLM IFEO PerfOptions</p>
                  <p className="mt-0.5 text-[var(--text)]">
                    Permanent priorities write only{' '}
                    <code className="font-mono-num">PerfOptions\CpuPriorityClass</code> (Above
                    normal = 6, High = 3, Normal = 2; never Realtime). Some anti-cheat systems may
                    object to registry-level changes — use <strong>Launch with priority</strong>{' '}
                    instead for anti-cheat games. Windows shares IFEO across 64-bit and WOW6432Node
                    keys on Windows 10/11. Keys with a <code>Debugger</code> value or locked system
                    executables are always refused.
                  </p>
                </div>
              </div>
            </div>

            {/* Add entry form */}
            <section className="flex flex-wrap items-end gap-3 rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-4">
              <div className="min-w-[200px] flex-1">
                <label className="block text-[12px] font-medium text-[var(--text-secondary)]">
                  Executable name (.exe only)
                </label>
                <input
                  type="text"
                  value={newIfeoExe}
                  onChange={(e) => setNewIfeoExe(e.target.value)}
                  placeholder="MyGame.exe"
                  className="mt-1 h-8 w-full rounded-[5px] border border-[var(--line)] bg-[var(--bg)] px-2.5 font-mono-num text-[13px] text-[var(--text)]"
                />
              </div>
              <div>
                <label className="block text-[12px] font-medium text-[var(--text-secondary)]">
                  Priority
                </label>
                <select
                  value={newIfeoPriority}
                  onChange={(e) => setNewIfeoPriority(e.target.value as GamePriorityLevelDto)}
                  className="mt-1 h-8 rounded-[5px] border border-[var(--line)] bg-[var(--bg)] px-2.5 text-[13px] text-[var(--text)]"
                >
                  <option value="above-normal">Above normal (6)</option>
                  <option value="high">High (3)</option>
                  <option value="normal">Normal (2)</option>
                </select>
              </div>
              <Button
                size="sm"
                variant="primary"
                disabled={!isAdmin || !newIfeoExe.trim()}
                onClick={() =>
                  setIfeoConfirm({
                    exeName: newIfeoExe.trim(),
                    priority: newIfeoPriority,
                  })
                }
              >
                Save permanent priority
              </Button>
              {!isAdmin && (
                <span className="text-[12px] text-[var(--warning)]">
                  Restart BoostDeck as Administrator to edit HKLM IFEO priorities.
                </span>
              )}
            </section>

            <section className="overflow-hidden rounded-[6px] border border-[var(--line)] bg-[var(--surface)]">
              <table className="w-full text-left text-[13px]">
                <thead className="border-b border-[var(--line)] bg-[var(--bg)] text-[12px] text-[var(--muted)]">
                  <tr>
                    <th className="px-4 py-2 font-medium">Executable</th>
                    <th className="px-4 py-2 font-medium">Priority</th>
                    <th className="px-4 py-2 font-medium">Status</th>
                    <th className="px-4 py-2 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]">
                  {savedPriorities.map((entry) => (
                    <tr key={entry.exeName}>
                      <td className="px-4 py-2.5 font-mono-num text-[var(--text)]">
                        {entry.exeName}
                      </td>
                      <td className="px-4 py-2.5 font-mono-num text-[var(--text-secondary)]">
                        {entry.priority !== 'other'
                          ? PRIORITY_LABELS[entry.priority]
                          : `Value ${entry.cpuPriorityClass}`}
                      </td>
                      <td className="px-4 py-2.5">
                        {entry.hasDebugger ? (
                          <Chip tone="danger">
                            <Lock size={12} className="mr-1 inline" /> Debugger present
                          </Chip>
                        ) : entry.managedByBoostDeck ? (
                          <Chip tone="signal">Journaled</Chip>
                        ) : (
                          <Chip tone="neutral">Existing entry</Chip>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={!isAdmin || entry.hasDebugger}
                          onClick={() => void handleRemoveIfeo(entry.exeName)}
                        >
                          Remove
                        </Button>
                      </td>
                    </tr>
                  ))}
                  {savedPriorities.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-[var(--muted)]">
                        No IFEO PerfOptions priority entries found on this PC.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </section>
          </div>
        )}
      </div>

      {/* Add Manual .exe Dialog */}
      {addOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)] p-4">
          <div className="w-full max-w-[460px] space-y-3 rounded-[6px] border border-[var(--line-strong)] bg-[var(--surface)] p-5">
            <h2 className="font-display text-[18px] font-semibold text-[var(--text)]">
              Add game executable
            </h2>
            <p className="text-[12px] text-[var(--muted)]">
              Manual games always launch at normal user level via Windows Explorer (never elevated).
            </p>
            <div className="space-y-2.5">
              <div>
                <label className="block text-[12px] text-[var(--text-secondary)]">
                  Display name
                </label>
                <input
                  type="text"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  className="mt-1 h-8 w-full rounded-[5px] border border-[var(--line)] bg-[var(--bg)] px-2.5 text-[13px] text-[var(--text)]"
                />
              </div>
              <div>
                <label className="block text-[12px] text-[var(--text-secondary)]">Executable</label>
                <div className="mt-1 flex gap-2">
                  <input
                    type="text"
                    value={manualExePath}
                    onChange={(e) => setManualExePath(e.target.value)}
                    placeholder="C:\Games\Example\game.exe"
                    className="h-8 flex-1 rounded-[5px] border border-[var(--line)] bg-[var(--bg)] px-2.5 font-mono-num text-[12px] text-[var(--text)]"
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      void window.boostdeck?.games.pickExe().then((p) => {
                        if (p) {
                          setManualExePath(p);
                          if (!manualName.trim()) {
                            const base = p.split(/[\\/]/).pop() ?? p;
                            setManualName(base.replace(/\.exe$/i, ''));
                          }
                        }
                      });
                    }}
                  >
                    Browse
                  </Button>
                </div>
              </div>
              <div>
                <label className="block text-[12px] text-[var(--text-secondary)]">
                  Launch priority
                </label>
                <select
                  value={manualPriority}
                  onChange={(e) => setManualPriority(e.target.value as GamePriorityLevelDto)}
                  className="mt-1 h-8 w-full rounded-[5px] border border-[var(--line)] bg-[var(--bg)] px-2.5 text-[13px] text-[var(--text)]"
                >
                  <option value="normal">Normal</option>
                  <option value="above-normal">Above normal</option>
                  <option value="high">High</option>
                </select>
              </div>
              <div>
                <label className="block text-[12px] text-[var(--text-secondary)]">
                  Launch arguments (optional)
                </label>
                <input
                  type="text"
                  value={manualArgs}
                  onChange={(e) => setManualArgs(e.target.value)}
                  className="mt-1 h-8 w-full rounded-[5px] border border-[var(--line)] bg-[var(--bg)] px-2.5 font-mono-num text-[12px] text-[var(--text)]"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button size="sm" variant="secondary" onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={!manualName.trim() || !manualExePath.trim()}
                onClick={() => void handleAddManual()}
              >
                Add game
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Profile Dialog */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)] p-4">
          <div className="w-full max-w-[480px] space-y-3 rounded-[6px] border border-[var(--line-strong)] bg-[var(--surface)] p-5">
            <h2 className="font-display text-[18px] font-semibold text-[var(--text)]">
              Profile: {editing.name}
            </h2>
            {editing.antiCheatHint && (
              <div className="flex items-start gap-2 rounded-[5px] border border-[var(--warning)]/40 bg-[var(--warning-soft)] p-2.5 text-[12px] text-[var(--warning)]">
                <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                <span>
                  {editing.antiCheatReason ?? 'Anti-cheat detected.'} Use Launch with priority
                  instead of permanent IFEO registry changes.
                </span>
              </div>
            )}
            <div className="space-y-3">
              <div>
                <label className="block text-[12px] text-[var(--text-secondary)]">
                  Launch priority (never Realtime)
                </label>
                <select
                  value={editing.priority}
                  onChange={(e) =>
                    setEditing({ ...editing, priority: e.target.value as GamePriorityLevelDto })
                  }
                  className="mt-1 h-8 w-full rounded-[5px] border border-[var(--line)] bg-[var(--bg)] px-2.5 text-[13px] text-[var(--text)]"
                >
                  <option value="normal">Normal</option>
                  <option value="above-normal">Above normal</option>
                  <option value="high">High</option>
                </select>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[13px] text-[var(--text)]">Boost when launching</span>
                <Toggle
                  checked={editing.boostOnLaunch}
                  onChange={(checked) => setEditing({ ...editing, boostOnLaunch: checked })}
                  label="Boost when launching"
                />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[13px] text-[var(--text)]">
                  Smart Balance (lower heavy background apps)
                </span>
                <Toggle
                  checked={editing.smartBalance}
                  onChange={(checked) => setEditing({ ...editing, smartBalance: checked })}
                  label="Smart Balance"
                />
              </div>
              {editing.exeName && (
                <div className="border-t border-[var(--line)] pt-2.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!isAdmin}
                    onClick={() => {
                      setIfeoConfirm({
                        exeName: editing.exeName!,
                        priority: editing.priority,
                        antiCheatHint: editing.antiCheatHint,
                        antiCheatReason: editing.antiCheatReason,
                      });
                    }}
                  >
                    Set permanent IFEO priority (Admin)
                  </Button>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button size="sm" variant="secondary" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button size="sm" variant="primary" onClick={() => void handleSaveProfile()}>
                Save profile
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Permanent IFEO confirmation modal */}
      {ifeoConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)] p-4">
          <div className="w-full max-w-[500px]">
            <ConfirmDialogCard
              title={`Save permanent priority for ${ifeoConfirm.exeName}?`}
              risk="high"
              summary="Some anti-cheat systems may reject registry-level Image File Execution Options changes. For anti-cheat games, prefer Launch with priority instead."
              changes={[
                `Key: HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\${ifeoConfirm.exeName}\\PerfOptions`,
                `Value: CpuPriorityClass = ${PRIORITY_LABELS[ifeoConfirm.priority]}`,
                'Journaled before writing; Remove deletes only CpuPriorityClass and empty keys created by BoostDeck.',
                ...(ifeoConfirm.antiCheatHint
                  ? [ifeoConfirm.antiCheatReason ?? 'Anti-cheat files were detected for this game.']
                  : []),
              ]}
              confirmLabel="Save IFEO priority"
              onCancel={() => setIfeoConfirm(null)}
              onConfirm={() => void handleConfirmIfeo()}
            />
          </div>
        </div>
      )}
    </PageShell>
  );
}
