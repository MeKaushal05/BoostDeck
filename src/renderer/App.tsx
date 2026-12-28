import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { RotateCcw } from 'lucide-react';
import { WindowChrome, type NavRouteId } from './components/WindowChrome';
import { CommandPalette } from './components/CommandPalette';
import { Button } from './components/Primitives';
import { BoostPage } from './pages/BoostPage';
import { useAppStore } from './store/useAppStore';

const BackgroundPage = lazy(() =>
  import('./pages/BackgroundPage').then((m) => ({ default: m.BackgroundPage })),
);
const LibraryPage = lazy(() =>
  import('./pages/LibraryPage').then((m) => ({ default: m.LibraryPage })),
);
const CleanPage = lazy(() => import('./pages/CleanPage').then((m) => ({ default: m.CleanPage })));
const FixerPage = lazy(() => import('./pages/FixerPage').then((m) => ({ default: m.FixerPage })));
const TweaksPage = lazy(() =>
  import('./pages/TweaksPage').then((m) => ({ default: m.TweaksPage })),
);
const DiagnosePage = lazy(() =>
  import('./pages/DiagnosePage').then((m) => ({ default: m.DiagnosePage })),
);
const VaultPage = lazy(() => import('./pages/VaultPage').then((m) => ({ default: m.VaultPage })));
const StoragePage = lazy(() =>
  import('./pages/StoragePage').then((m) => ({ default: m.StoragePage })),
);
const ArcadePage = lazy(() =>
  import('./pages/ArcadePage').then((m) => ({ default: m.ArcadePage })),
);
const DiscoverPage = lazy(() =>
  import('./pages/DiscoverPage').then((m) => ({ default: m.DiscoverPage })),
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const DesignSystemPreview = lazy(() =>
  import('./previews/DesignSystemPreview').then((m) => ({ default: m.DesignSystemPreview })),
);

const DevBoostPreview = import.meta.env.DEV
  ? lazy(() => import('./previews/BoostPreview').then((m) => ({ default: m.BoostPreview })))
  : null;
const DevBackgroundPreview = import.meta.env.DEV
  ? lazy(() =>
      import('./previews/BackgroundPreview').then((m) => ({ default: m.BackgroundPreview })),
    )
  : null;
const DevCleanPreview = import.meta.env.DEV
  ? lazy(() => import('./previews/CleanPreview').then((m) => ({ default: m.CleanPreview })))
  : null;
const DevDiagnosePreview = import.meta.env.DEV
  ? lazy(() => import('./previews/DiagnosePreview').then((m) => ({ default: m.DiagnosePreview })))
  : null;
const DevFixerPreview = import.meta.env.DEV
  ? lazy(() => import('./previews/FixerPreview').then((m) => ({ default: m.FixerPreview })))
  : null;
const DevLibraryPreview = import.meta.env.DEV
  ? lazy(() => import('./previews/LibraryPreview').then((m) => ({ default: m.LibraryPreview })))
  : null;

function RouteFallback() {
  return (
    <div className="flex h-full items-center justify-center p-8 text-[13px] text-[var(--muted)]">
      Loading…
    </div>
  );
}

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
  const [corruptBackupFile, setCorruptBackupFile] = useState<string | null>(null);
  const [restoreNote, setRestoreNote] = useState<string | null>(null);

  const loadPendingJournal = useCallback(() => {
    const bridge = window.boostdeck;
    if (!bridge) return;
    bridge.journal
      .listPending()
      .then((res) => {
        setPendingCount(res.items.length);
        if (res.recoveredFromCorruptFile) {
          setCorruptBackupFile(res.recoveredFromCorruptFile);
        }
      })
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
        {corruptBackupFile && activeRoute !== 'tweaks' && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--warning)]/35 bg-[var(--warning-soft)] px-5 py-2 text-[12px] text-[var(--warning)]"
          >
            <span>
              A corrupted journal file was preserved as{' '}
              <span className="font-mono-num">{corruptBackupFile}</span> and a clean journal was
              started.
            </span>
            <Button size="sm" variant="secondary" onClick={() => setCorruptBackupFile(null)}>
              Dismiss
            </Button>
          </div>
        )}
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
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route path="/" element={<BoostPage onJournalChanged={loadPendingJournal} />} />
            {DevBoostPreview && (
              <Route
                path="/preview/boost"
                element={<DevBoostPreview key={boostState} initialState={boostState} />}
              />
            )}
            <Route
              path="/background"
              element={<BackgroundPage onJournalChanged={loadPendingJournal} />}
            />
            {DevBackgroundPreview && (
              <Route path="/preview/background" element={<DevBackgroundPreview />} />
            )}

            <Route
              path="/library"
              element={
                <LibraryPage
                  onJournalChanged={loadPendingJournal}
                  onOpenFixer={() => handleSelectRoute('fix')}
                />
              }
            />
            {DevLibraryPreview && <Route path="/preview/library" element={<DevLibraryPreview />} />}
            <Route path="/clean" element={<CleanPage />} />
            {DevCleanPreview && <Route path="/preview/clean" element={<DevCleanPreview />} />}
            <Route path="/fix" element={<FixerPage onJournalChanged={loadPendingJournal} />} />
            {DevFixerPreview && <Route path="/preview/fix" element={<DevFixerPreview />} />}
            <Route
              path="/tweaks"
              element={
                <TweaksPage
                  onJournalChanged={loadPendingJournal}
                  onOpenFixer={() => handleSelectRoute('fix')}
                />
              }
            />
            <Route path="/diagnose" element={<DiagnosePage />} />
            {DevDiagnosePreview && (
              <Route path="/preview/diagnose" element={<DevDiagnosePreview />} />
            )}
            <Route path="/vault" element={<VaultPage />} />
            <Route path="/storage" element={<StoragePage />} />
            <Route path="/arcade" element={<ArcadePage />} />
            <Route
              path="/discover"
              element={
                showDiscover ? (
                  <DiscoverPage
                    onDisable={() => {
                      setShowDiscover(false);
                      handleSelectRoute('boost');
                    }}
                  />
                ) : (
                  <Navigate to="/" replace />
                )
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
                  onJournalChanged={loadPendingJournal}
                />
              }
            />
            <Route path="/design-system" element={<DesignSystemPreview theme={theme} />} />
            {import.meta.env.DEV && (
              <Route
                path="/preview/design-system"
                element={<DesignSystemPreview theme={theme} />}
              />
            )}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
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
