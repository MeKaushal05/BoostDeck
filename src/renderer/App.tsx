import { useCallback, useEffect, useState } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  Archive,
  Compass,
  Gamepad2,
  HardDrive,
  LayoutGrid,
  RotateCcw,
  Trash2,
  Wrench,
} from 'lucide-react';
import { WindowChrome, type NavRouteId } from './components/WindowChrome';
import { CommandPalette } from './components/CommandPalette';
import { Button } from './components/Primitives';
import { DesignSystemPreview } from './previews/DesignSystemPreview';
import { BoostPreview } from './previews/BoostPreview';
import { BoostPage } from './pages/BoostPage';
import { BackgroundPreview } from './previews/BackgroundPreview';
import { BackgroundPage } from './pages/BackgroundPage';
import { PlaceholderPage } from './pages/PlaceholderPage';
import { SettingsPage } from './pages/SettingsPage';
import { TweaksPage } from './pages/TweaksPage';
import { useAppStore } from './store/useAppStore';

const ROUTE_PATHS: Record<NavRouteId, string> = {
  boost: '/',
  background: '/background',
  library: '/library',
  clean: '/clean',
  fix: '/fix',
  tweaks: '/tweaks',
  diagnose: '/diagnose',
  vault: '/vault',
  storage: '/storage',
  arcade: '/arcade',
  discover: '/discover',
  settings: '/settings',
  'design-system': '/design-system',
};

function pathnameToNav(pathname: string): NavRouteId {
  if (pathname === '/background' || pathname === '/preview/background') return 'background';
  if (pathname === '/library') return 'library';
  if (pathname === '/clean') return 'clean';
  if (pathname === '/fix') return 'fix';
  if (pathname === '/tweaks') return 'tweaks';
  if (pathname === '/diagnose') return 'diagnose';
  if (pathname === '/vault') return 'vault';
  if (pathname === '/storage') return 'storage';
  if (pathname === '/arcade') return 'arcade';
  if (pathname === '/discover') return 'discover';
  if (pathname === '/settings') return 'settings';
  if (pathname === '/design-system' || pathname === '/preview/design-system') {
    return 'design-system';
  }
  return 'boost';
}

function AppShell() {
  const location = useLocation();
  const navigate = useNavigate();

  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const toggleTheme = useAppStore((s) => s.toggleTheme);
  const commandPaletteOpen = useAppStore((s) => s.commandPaletteOpen);
  const setCommandPaletteOpen = useAppStore((s) => s.setCommandPaletteOpen);
  const showDiscover = useAppStore((s) => s.showDiscover);
  const setShowDiscover = useAppStore((s) => s.setShowDiscover);
  const versionInfo = useAppStore((s) => s.versionInfo);
  const setVersionInfo = useAppStore((s) => s.setVersionInfo);
  const elevation = useAppStore((s) => s.elevation);
  const setElevation = useAppStore((s) => s.setElevation);

  const [pendingCount, setPendingCount] = useState(0);
  const [restoreNote, setRestoreNote] = useState<string | null>(null);

  const loadPendingJournal = useCallback(() => {
    const bridge = window.boostdeck;
    if (!bridge) return;
    bridge.journal
      .listPending()
      .then((res) => setPendingCount(res.items.length))
      .catch(() => setPendingCount(0));
  }, []);

  const loadIpcInfo = useCallback(() => {
    const bridge = window.boostdeck;
    if (!bridge) {
      setVersionInfo(null);
      setElevation({ isAdmin: false, checkedBy: 'unknown', detail: 'IPC bridge unavailable' });
      return;
    }
    bridge.app
      .getVersion()
      .then((info) => setVersionInfo(info))
      .catch(() => setVersionInfo(null));
    bridge.app
      .getElevationStatus()
      .then((status) => setElevation(status))
      .catch(() => setElevation({ isAdmin: false, checkedBy: 'unknown' }));
    loadPendingJournal();
  }, [loadPendingJournal, setElevation, setVersionInfo]);

  useEffect(() => {
    loadIpcInfo();
  }, [loadIpcInfo]);

  // Honor query-string theme/capture/palette params for deterministic review captures.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const themeParam = params.get('theme');
    if (themeParam === 'dark' || themeParam === 'light') {
      document.documentElement.setAttribute('data-theme', themeParam);
      setTheme(themeParam);
    }
    if (params.get('capture') === '1') {
      document.documentElement.setAttribute('data-capture', '1');
    } else {
      document.documentElement.removeAttribute('data-capture');
    }
    if (params.get('palette') === '1') {
      setCommandPaletteOpen(true);
    } else if (params.get('capture') === '1') {
      setCommandPaletteOpen(false);
    }
  }, [location.search, setCommandPaletteOpen, setTheme]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // Global Ctrl+K shortcut for command palette.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(!useAppStore.getState().commandPaletteOpen);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setCommandPaletteOpen]);

  const activeRoute = pathnameToNav(location.pathname);
  const boostStateParam = new URLSearchParams(location.search).get('state');
  const boostState =
    boostStateParam === 'active' || boostStateParam === 'applying' ? boostStateParam : 'idle';

  const handleSelectRoute = useCallback(
    (route: NavRouteId) => {
      void navigate(ROUTE_PATHS[route]);
    },
    [navigate],
  );

  return (
    <>
      <WindowChrome
        activeRoute={activeRoute}
        onSelectRoute={handleSelectRoute}
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        showDiscover={showDiscover}
        isAdmin={elevation ? elevation.isAdmin : null}
      >
        {pendingCount > 0 && activeRoute !== 'tweaks' && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--warning)]/35 bg-[var(--warning-soft)] px-5 py-2 text-[12px] text-[var(--warning)]">
            <span>
              {pendingCount} un-reverted change{pendingCount === 1 ? '' : 's'} found in journal from
              an earlier session.
              {restoreNote ? ` ${restoreNote}` : ''}
            </span>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="secondary" onClick={() => handleSelectRoute('tweaks')}>
                Review
              </Button>
              <Button
                size="sm"
                variant="primary"
                leadingIcon={<RotateCcw size={13} strokeWidth={1.5} />}
                onClick={() => {
                  const bridge = window.boostdeck;
                  if (!bridge) return;
                  bridge.journal
                    .revertAll()
                    .then((res) => {
                      if (res.accountMismatch) {
                        setRestoreNote(res.accountMismatch);
                      } else if (res.conflicts.length > 0) {
                        setRestoreNote('Conflict detected — review in Tweaks.');
                      } else {
                        setRestoreNote(null);
                      }
                      loadPendingJournal();
                    })
                    .catch(() => setRestoreNote('Restore failed — review in Tweaks.'));
                }}
              >
                Restore everything
              </Button>
            </div>
          </div>
        )}
        <Routes>
          <Route path="/" element={<BoostPage onJournalChanged={loadPendingJournal} />} />
          <Route
            path="/preview/boost"
            element={<BoostPreview key={boostState} initialState={boostState} />}
          />
          <Route
            path="/background"
            element={<BackgroundPage onJournalChanged={loadPendingJournal} />}
          />
          <Route path="/preview/background" element={<BackgroundPreview />} />

          <Route
            path="/library"
            element={
              <PlaceholderPage
                title="Game Library"
                status="Planned"
                icon={LayoutGrid}
                summary="One unified library across PC launchers plus per-game priority profiles."
                scopeNotes={[
                  'Detects installed games from Steam, Epic, Xbox app, EA App, Ubisoft Connect, Roblox, GOG Galaxy, and manual .exe additions.',
                  'Per-game profiles: launch priority, permanent IFEO PerfOptions priority, boost-on-launch, and launch options.',
                  'Steam userdata folder shortcuts and steam://validate/<appid> verification.',
                ]}
                guardrail="Only PerfOptions (CpuPriorityClass) is ever written for IFEO priorities — never any debugger value, never game memory hooks."
                onGoToBoost={() => handleSelectRoute('boost')}
              />
            }
          />
          <Route
            path="/clean"
            element={
              <PlaceholderPage
                title="Clean"
                status="Planned"
                icon={Trash2}
                summary="Gaming launcher and GPU shader cache cleanup with mandatory preview."
                scopeNotes={[
                  'Windows temp, DirectX shader cache, NVIDIA/AMD/Intel shader caches, and launcher caches.',
                  'Scan sizes first → tick groups → dry-run preview list → delete inside allowlisted roots only.',
                  'Offers Recycle Bin where possible and reports total reclaimed bytes.',
                ]}
                guardrail="Never touches browsers, Documents, Desktop, or any path denied by privacyGuard.ts."
                onGoToBoost={() => handleSelectRoute('boost')}
              />
            }
          />
          <Route
            path="/fix"
            element={
              <PlaceholderPage
                title="Game Fixer"
                status="Planned"
                icon={Wrench}
                summary="Readable JSON fix recipes for games, launchers, and custom .exe targets."
                scopeNotes={[
                  'Steps include per-game shader cache clear, backed-up config reset, verify files, run-as-admin, and fullscreen optimization toggle.',
                  'Checks Visual C++ / DirectX runtimes and firewall rules without downloading untrusted binaries.',
                  '"Attempt all fixes" logs every step and backs up changed files first.',
                ]}
                guardrail="Every recipe path is verified against privacyGuard.ts by automated unit tests."
                onGoToBoost={() => handleSelectRoute('boost')}
              />
            }
          />
          <Route path="/tweaks" element={<TweaksPage onJournalChanged={loadPendingJournal} />} />
          <Route
            path="/diagnose"
            element={
              <PlaceholderPage
                title="Diagnose"
                status="Planned"
                icon={Activity}
                summary="PC health check, live sparklines, network diagnostics, and active game connections."
                scopeNotes={[
                  'PC Health: game-drive free space, RAM/temps, power plan, Game Mode, startup count, GPU driver & pending Windows Update status (view only).',
                  'Network: ping, jitter, packet loss to editable hosts, DNS flush, and Winsock reset (with confirm + reboot note).',
                  'Active server connections for a selected running game (local view only, never saved or sent).',
                ]}
                guardrail='Missing sensors display "not available" — no fabricated telemetry.'
                onGoToBoost={() => handleSelectRoute('boost')}
              />
            }
          />
          <Route
            path="/vault"
            element={
              <PlaceholderPage
                title="Vault"
                status="Planned"
                icon={Archive}
                summary="Back up and restore game saves and configs to timestamped zip archives."
                scopeNotes={[
                  'Browse known save/config locations per game and choose your own backup destination.',
                  'Restore previews exactly which files will be overwritten before proceeding.',
                ]}
                guardrail="Vault only copies folders you explicitly select for a specific game — it never deletes source files."
                onGoToBoost={() => handleSelectRoute('boost')}
              />
            }
          />
          <Route
            path="/storage"
            element={
              <PlaceholderPage
                title="Game Storage"
                status="Planned"
                icon={HardDrive}
                summary="Installed game disk usage, last played date where known, and launcher uninstall links."
                scopeNotes={[
                  'Inspects size strictly inside detected game install folders.',
                  'Hands uninstall off to the owning launcher cleanly.',
                ]}
                guardrail="Never scans personal folders or outside game installation directories."
                onGoToBoost={() => handleSelectRoute('boost')}
              />
            }
          />
          <Route
            path="/arcade"
            element={
              <PlaceholderPage
                title="Arcade"
                status="Planned"
                icon={Gamepad2}
                summary="Original local-only idle mini game: build your dream rig."
                scopeNotes={[
                  'Performance Points earned from using the app, daily goals, achievements, and part shop.',
                  'All art, names, and progress stay 100% local in %APPDATA%/BoostDeck/ with no leaderboard in v1.',
                ]}
                guardrail="Zero network requests, ads, or microtransactions — free forever."
                onGoToBoost={() => handleSelectRoute('boost')}
              />
            }
          />
          <Route
            path="/discover"
            element={
              <PlaceholderPage
                title="Discover"
                status="Planned"
                icon={Compass}
                summary="Optional, off-by-default view of new releases and upcoming games."
                scopeNotes={[
                  'Hidden from the sidebar by default; toggle visibility in Settings.',
                  'The only non-diagnostic network feature in BoostDeck.',
                ]}
                guardrail="No process names, game library data, or playtime are ever sent over the network."
                onGoToBoost={() => handleSelectRoute('boost')}
              />
            }
          />
          <Route
            path="/settings"
            element={
              <SettingsPage
                theme={theme}
                onToggleTheme={toggleTheme}
                showDiscover={showDiscover}
                onToggleDiscover={setShowDiscover}
                versionInfo={versionInfo}
                elevation={elevation}
                onRefreshIpc={loadIpcInfo}
                onOpenDesignSystem={() => handleSelectRoute('design-system')}
              />
            }
          />
          <Route path="/design-system" element={<DesignSystemPreview theme={theme} />} />
          <Route path="/preview/design-system" element={<DesignSystemPreview theme={theme} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </WindowChrome>

      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        theme={theme}
        onToggleTheme={toggleTheme}
        onNavigate={handleSelectRoute}
        showDiscover={showDiscover}
      />
    </>
  );
}

export function App() {
  return (
    <HashRouter>
      <AppShell />
    </HashRouter>
  );
}
