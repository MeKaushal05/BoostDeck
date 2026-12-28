import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronRight, Eye, RefreshCw, Search } from 'lucide-react';
import type {
  BackgroundRule,
  BackgroundRulePreviewItemDto,
  ProcessCategory,
  RunningProcessDto,
  StartupItemDto,
  WindowsServiceDto,
} from '@shared/ipc';
import { PageShell } from '../components/PageShell';
import {
  Button,
  Checkbox,
  Chip,
  ConfirmDialogCard,
  LockBadge,
  SkeletonBar,
  Toast,
  Toggle,
} from '../components/Primitives';

type TabId = 'running' | 'startup' | 'services';
type SortKey = 'name' | 'memoryMb' | 'cpuPct';

const RULE_LABELS: Record<BackgroundRule, string> = {
  leave: 'Leave alone',
  lower_priority: 'Lower priority',
  close_reopen: 'Close & reopen',
  keep_off_startup: 'Keep off startup',
};

const CATEGORIES: Array<'All' | ProcessCategory> = [
  'All',
  'Game',
  'Launcher',
  'Overlay',
  'Browser',
  'Chat',
  'Cloud sync',
  'Updater',
  'System',
  'Other',
];

function categoryTone(cat: ProcessCategory) {
  if (cat === 'Game') return 'signal' as const;
  if (cat === 'Launcher' || cat === 'Overlay') return 'info' as const;
  return 'neutral' as const;
}

interface BackgroundPageProps {
  onJournalChanged?: () => void;
}

export function BackgroundPage({ onJournalChanged }: BackgroundPageProps) {
  const [tab, setTab] = useState<TabId>('running');
  const [processes, setProcesses] = useState<RunningProcessDto[]>([]);
  const [startupItems, setStartupItems] = useState<StartupItemDto[]>([]);
  const [services, setServices] = useState<WindowsServiceDto[]>([]);
  const [previewItems, setPreviewItems] = useState<BackgroundRulePreviewItemDto[]>([]);

  const [loadingProcs, setLoadingProcs] = useState(true);
  const [loadingStartup, setLoadingStartup] = useState(false);
  const [loadingServices, setLoadingServices] = useState(false);
  const [startupLoaded, setStartupLoaded] = useState(false);
  const [servicesLoaded, setServicesLoaded] = useState(false);

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'All' | ProcessCategory>('All');
  const [sortKey, setSortKey] = useState<SortKey>('memoryMb');
  const [sortDesc, setSortDesc] = useState(true);
  const [expandedExe, setExpandedExe] = useState<string | null>(null);
  const [selectedExes, setSelectedExes] = useState<Set<string>>(() => new Set());
  const [showPlan, setShowPlan] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [pendingCloseConfirm, setPendingCloseConfirm] = useState<{
    mode: 'single' | 'bulk';
    procs: RunningProcessDto[];
    hasVisibleWindow: boolean;
  } | null>(null);
  const [toast, setToast] = useState<{
    message: string;
    detail?: string;
    undo?: () => void;
  } | null>(null);

  const loadProcesses = useCallback(async () => {
    const bridge = window.boostdeck;
    if (!bridge) {
      setLoadingProcs(false);
      return;
    }
    setLoadingProcs(true);
    setErrorBanner(null);
    try {
      const list = await bridge.background.listProcesses();
      setProcesses(list);
      // Drop any selection for processes that disappeared or became locked.
      setSelectedExes((prev) => {
        if (prev.size === 0) return prev;
        const unlocked = new Set(list.filter((p) => !p.locked).map((p) => p.exe));
        return new Set([...prev].filter((exe) => unlocked.has(exe)));
      });
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to list running processes.');
    } finally {
      setLoadingProcs(false);
    }
  }, []);

  const loadStartup = useCallback(async () => {
    const bridge = window.boostdeck;
    if (!bridge) return;
    setLoadingStartup(true);
    setErrorBanner(null);
    try {
      const list = await bridge.background.listStartup();
      setStartupItems(list);
      setStartupLoaded(true);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to read startup apps.');
    } finally {
      setLoadingStartup(false);
    }
  }, []);

  const loadServices = useCallback(async () => {
    const bridge = window.boostdeck;
    if (!bridge) return;
    setLoadingServices(true);
    setErrorBanner(null);
    try {
      const list = await bridge.background.listServices();
      setServices(list);
      setServicesLoaded(true);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to read Windows services.');
    } finally {
      setLoadingServices(false);
    }
  }, []);

  const refreshPreview = useCallback(async () => {
    const bridge = window.boostdeck;
    if (!bridge) return;
    try {
      const items = await bridge.background.previewRules();
      setPreviewItems(items);
    } catch {
      // Keep previous preview state silently if preview query fails.
    }
  }, []);

  useEffect(() => {
    let active = true;
    const bridge = window.boostdeck;
    if (!bridge) return;
    bridge.background
      .listProcesses()
      .then((list) => {
        if (!active) return;
        setProcesses(list);
        setLoadingProcs(false);
      })
      .catch((err) => {
        if (!active) return;
        setErrorBanner(err instanceof Error ? err.message : 'Unable to list running processes.');
        setLoadingProcs(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSelectTab = (nextTab: TabId) => {
    setTab(nextTab);
    if (nextTab === 'startup' && !startupLoaded && !loadingStartup) {
      void loadStartup();
    }
    if (nextTab === 'services' && !servicesLoaded && !loadingServices) {
      void loadServices();
    }
  };

  const filteredProcesses = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...processes]
      .filter((p) => (category === 'All' ? true : p.category === category))
      .filter((p) =>
        q
          ? p.name.toLowerCase().includes(q) ||
            p.exe.toLowerCase().includes(q) ||
            p.publisher.toLowerCase().includes(q) ||
            p.description.toLowerCase().includes(q)
          : true,
      )
      .sort((a, b) => {
        const dir = sortDesc ? -1 : 1;
        if (sortKey === 'name') return a.name.localeCompare(b.name) * dir;
        return (a[sortKey] - b[sortKey]) * dir;
      });
  }, [category, processes, query, sortDesc, sortKey]);

  const filteredStartup = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return startupItems;
    return startupItems.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.publisher.toLowerCase().includes(q) ||
        s.source.toLowerCase().includes(q),
    );
  }, [query, startupItems]);

  const filteredServices = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return services;
    return services.filter(
      (s) =>
        s.displayName.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.explanation.toLowerCase().includes(q),
    );
  }, [query, services]);

  const activeRuleCount = useMemo(
    () => processes.filter((p) => !p.locked && p.rule !== 'leave').length,
    [processes],
  );

  const unlockedVisible = useMemo(
    () => filteredProcesses.filter((p) => !p.locked),
    [filteredProcesses],
  );

  const allUnlockedSelected =
    unlockedVisible.length > 0 && unlockedVisible.every((p) => selectedExes.has(p.exe));

  const setSort = (key: SortKey) => {
    if (sortKey === key) setSortDesc((d) => !d);
    else {
      setSortKey(key);
      setSortDesc(key !== 'name');
    }
  };

  const commitSingleRule = async (proc: RunningProcessDto, nextRule: BackgroundRule) => {
    const bridge = window.boostdeck;
    if (!bridge || proc.locked) return;
    const prevRule = proc.rule;
    setErrorBanner(null);

    const res = await bridge.background.setRule(proc.exe, nextRule, proc.name);
    if (res.status === 'saved') {
      setProcesses((prev) =>
        prev.map((row) =>
          row.exe === proc.exe ? { ...row, rule: res.rule, forceClose: res.forceClose } : row,
        ),
      );
      if (showPlan) void refreshPreview();
      setToast({
        message: `${proc.name}: ${RULE_LABELS[res.rule]}`,
        detail:
          res.rule === 'keep_off_startup'
            ? 'Review its entry in the Startup apps tab to turn it off at sign-in.'
            : 'Saved to rules.json for Boost sessions.',
        undo: () => {
          void bridge.background.setRule(proc.exe, prevRule, proc.name).then((undoRes) => {
            if (undoRes.status === 'saved') {
              setProcesses((prev) =>
                prev.map((row) =>
                  row.exe === proc.exe
                    ? { ...row, rule: undoRes.rule, forceClose: undoRes.forceClose }
                    : row,
                ),
              );
              if (showPlan) void refreshPreview();
            }
            setToast(null);
          });
        },
      });
    } else {
      setErrorBanner(res.message);
    }
  };

  const handleSetRule = async (proc: RunningProcessDto, nextRule: BackgroundRule) => {
    if (proc.locked) return;
    if (nextRule === 'close_reopen' && proc.rule !== 'close_reopen') {
      setPendingCloseConfirm({
        mode: 'single',
        procs: [proc],
        hasVisibleWindow: proc.hasWindow,
      });
      return;
    }
    await commitSingleRule(proc, nextRule);
  };

  const handleSetForceClose = async (proc: RunningProcessDto, nextForce: boolean) => {
    const bridge = window.boostdeck;
    if (!bridge || proc.locked) return;
    const res = await bridge.background.setForceClose(proc.exe, nextForce);
    if (res.status === 'saved') {
      setProcesses((prev) =>
        prev.map((row) => (row.exe === proc.exe ? { ...row, forceClose: res.forceClose } : row)),
      );
      if (showPlan) void refreshPreview();
    } else {
      setErrorBanner(res.message);
    }
  };

  const commitBulkRule = async (exes: string[], nextRule: BackgroundRule) => {
    const bridge = window.boostdeck;
    if (!bridge || exes.length === 0) return;

    const prevMap = new Map<string, BackgroundRule>();
    for (const p of processes) {
      if (exes.includes(p.exe)) prevMap.set(p.exe, p.rule);
    }

    const res = await bridge.background.setBulkRule(exes, nextRule);
    if (res.status === 'saved') {
      const updatedSet = new Set(res.updated);
      setProcesses((prev) =>
        prev.map((row) => (updatedSet.has(row.exe) ? { ...row, rule: nextRule } : row)),
      );
      setSelectedExes(new Set());
      if (showPlan) void refreshPreview();

      setToast({
        message: `Updated ${res.updated.length} app${res.updated.length === 1 ? '' : 's'} to "${RULE_LABELS[nextRule]}"`,
        detail:
          res.skippedLocked.length > 0
            ? `Skipped ${res.skippedLocked.length} locked item${res.skippedLocked.length === 1 ? '' : 's'}.`
            : 'Saved to rules.json.',
        undo: () => {
          void Promise.all(
            res.updated.map((exe) => bridge.background.setRule(exe, prevMap.get(exe) ?? 'leave')),
          ).then(() => {
            setProcesses((prev) =>
              prev.map((row) =>
                updatedSet.has(row.exe) ? { ...row, rule: prevMap.get(row.exe) ?? 'leave' } : row,
              ),
            );
            if (showPlan) void refreshPreview();
            setToast(null);
          });
        },
      });
    } else {
      setErrorBanner(res.message);
    }
  };

  const handleBulkRule = async (nextRule: BackgroundRule) => {
    const exes = [...selectedExes];
    if (exes.length === 0) return;
    if (nextRule === 'close_reopen') {
      const targets = processes.filter((p) => !p.locked && exes.includes(p.exe));
      if (targets.length === 0) return;
      setPendingCloseConfirm({
        mode: 'bulk',
        procs: targets,
        hasVisibleWindow: targets.some((p) => p.hasWindow),
      });
      return;
    }
    await commitBulkRule(exes, nextRule);
  };

  const handleToggleStartup = async (item: StartupItemDto) => {
    const bridge = window.boostdeck;
    if (!bridge || item.locked) return;
    const nextEnabled = !item.enabled;
    setErrorBanner(null);

    const res = await bridge.background.toggleStartup(item.id, nextEnabled);
    if (res.status === 'updated') {
      setStartupItems((prev) =>
        prev.map((row) => (row.id === item.id ? { ...row, enabled: nextEnabled } : row)),
      );
      onJournalChanged?.();
      setToast({
        message: `${item.name} ${nextEnabled ? 'enabled' : 'disabled'} at startup`,
        detail: 'Recorded in journal; matches Windows Task Manager.',
        undo: () => {
          void bridge.background.revertEntry(res.entryId).then((undoRes) => {
            if (undoRes.status === 'reverted' || undoRes.status === 'already-reverted') {
              setStartupItems((prev) =>
                prev.map((row) => (row.id === item.id ? { ...row, enabled: !nextEnabled } : row)),
              );
              onJournalChanged?.();
            } else {
              setErrorBanner(undoRes.message);
            }
            setToast(null);
          });
        },
      });
    } else if (res.status === 'account-mismatch' || res.status === 'error') {
      setErrorBanner(res.message);
    } else {
      setErrorBanner(res.message);
    }
  };

  const handleTogglePlan = () => {
    const next = !showPlan;
    setShowPlan(next);
    if (next) void refreshPreview();
  };

  const handleRefresh = () => {
    if (tab === 'running') void loadProcesses();
    else if (tab === 'startup') void loadStartup();
    else void loadServices();
    if (showPlan) void refreshPreview();
  };

  const footerCount =
    tab === 'running'
      ? `${filteredProcesses.length} apps shown`
      : tab === 'startup'
        ? `${filteredStartup.length} items`
        : `${filteredServices.length} services`;

  return (
    <PageShell
      fillHeight
      title="Background Manager"
      subtitle="See what is running now. Defaults leave every app alone; locked items stay untouched."
      actions={
        <>
          <Chip tone={activeRuleCount > 0 ? 'signal' : 'neutral'}>{activeRuleCount} rules</Chip>
          <Button
            variant="secondary"
            size="sm"
            leadingIcon={<RefreshCw size={14} strokeWidth={1.5} />}
            onClick={handleRefresh}
          >
            Refresh
          </Button>
          <Button
            variant="secondary"
            size="sm"
            leadingIcon={<Eye size={14} strokeWidth={1.5} />}
            onClick={handleTogglePlan}
          >
            What will happen
          </Button>
        </>
      }
      subHeader={
        <div className="flex items-center gap-5" role="tablist" aria-label="Background tabs">
          {(
            [
              ['running', `Running now (${processes.length})`],
              ['startup', startupLoaded ? `Startup apps (${startupItems.length})` : 'Startup apps'],
              ['services', 'Services (view only)'],
            ] as Array<[TabId, string]>
          ).map(([id, label]) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleSelectTab(id)}
                className={`relative -mb-[13px] pb-3 text-[13px] font-medium transition-colors cursor-pointer ${
                  active ? 'text-[var(--text)]' : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {label}
                {active && (
                  <span className="absolute right-0 bottom-0 left-0 h-[2px] bg-[var(--signal)]" />
                )}
              </button>
            );
          })}
        </div>
      }
      footer={
        <div className="flex items-center justify-between text-[12px] text-[var(--muted)]">
          <span>
            {tab === 'running'
              ? 'Hover an app name for full description and path. Click a row for PID and options.'
              : tab === 'startup'
                ? 'StartupApproved toggles stay reversible and appear in Task Manager too.'
                : 'Read-only in v1. BoostDeck never stops or disables Windows services automatically.'}
          </span>
          <span className="font-mono-num">{footerCount}</span>
        </div>
      }
    >
      {errorBanner && (
        <div
          role="alert"
          className="mb-3 rounded-[6px] border border-[var(--danger)]/40 bg-[var(--danger-soft)] px-3.5 py-2 text-[12px] text-[var(--danger)]"
        >
          {errorBanner}
        </div>
      )}

      {showPlan && (
        <div className="mb-3 rounded-[6px] border border-[var(--line-strong)] bg-[var(--raised)] px-3.5 py-2.5 text-[12px]">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[var(--text)]">
              Boost action preview ({previewItems.length} running app
              {previewItems.length === 1 ? '' : 's'})
            </span>
            <button
              type="button"
              onClick={() => setShowPlan(false)}
              className="text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
            >
              Hide
            </button>
          </div>
          {previewItems.length === 0 ? (
            <p className="mt-1 text-[var(--muted)]">
              No active rules affect currently running unlocked apps. Boost will leave every
              background app alone.
            </p>
          ) : (
            <ul className="mt-1.5 space-y-1 text-[var(--text-secondary)]">
              {previewItems.map((item) => (
                <li key={item.exe} className="flex flex-wrap items-baseline justify-between gap-2">
                  <span>
                    <span className="font-medium text-[var(--text)]">{item.name}</span> (
                    <span className="font-mono-num">{item.exe}</span>) — {item.actionSummary}
                  </span>
                  <span className="font-mono-num text-[var(--muted)]">
                    {item.estimatedMemoryMb.toLocaleString()} MB
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Search bar shared across tabs */}
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative flex items-center">
          <Search
            size={14}
            strokeWidth={1.5}
            className="pointer-events-none absolute left-2.5 text-[var(--muted)]"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              tab === 'running'
                ? 'Filter app, exe, publisher…'
                : tab === 'startup'
                  ? 'Filter startup item or source…'
                  : 'Filter service name or description…'
            }
            className={`h-8 rounded-[6px] border border-[var(--line)] bg-[var(--surface)] pl-8 pr-2 text-[12px] text-[var(--text)] placeholder:text-[var(--muted)] focus:border-[var(--signal-border)] ${
              tab === 'services' ? 'w-[260px]' : 'w-[220px]'
            }`}
          />
        </label>

        {tab === 'running' && (
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`h-7 rounded-[4px] border px-2 text-[12px] transition-colors cursor-pointer whitespace-nowrap ${
                  category === cat
                    ? 'border-[var(--signal-border)] bg-[var(--signal-soft)] font-medium text-[var(--signal-text)]'
                    : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* RUNNING TAB */}
      {tab === 'running' && (
        <>
          {selectedExes.size > 0 && (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-[var(--signal-border)] bg-[var(--signal-soft)] px-3 py-1.5 text-[12px]">
              <span className="font-medium text-[var(--text)]">
                {selectedExes.size} unlocked app{selectedExes.size === 1 ? '' : 's'} selected
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="secondary" onClick={() => void handleBulkRule('leave')}>
                  Leave alone
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void handleBulkRule('lower_priority')}
                >
                  Lower priority
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void handleBulkRule('close_reopen')}
                >
                  Close & reopen
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setSelectedExes(new Set())}>
                  Clear
                </Button>
              </div>
            </div>
          )}

          <div className="mt-3 min-h-0 flex-1 overflow-auto rounded-[6px] border border-[var(--line)] bg-[var(--surface)]">
            <table className="w-full min-w-[660px] table-fixed border-collapse text-left text-[13px]">
              <thead className="sticky top-0 z-10 bg-[var(--raised)] text-[12px] font-medium text-[var(--muted)]">
                <tr className="border-b border-[var(--line)]">
                  <th className="w-[36px] px-2.5 py-2">
                    <Checkbox
                      checked={allUnlockedSelected}
                      indeterminate={selectedExes.size > 0 && !allUnlockedSelected}
                      ariaLabel="Select all unlocked processes"
                      onChange={(checked) => {
                        setSelectedExes(
                          checked ? new Set(unlockedVisible.map((p) => p.exe)) : new Set(),
                        );
                      }}
                    />
                  </th>
                  <th className="px-2 py-2">
                    <button
                      type="button"
                      onClick={() => setSort('name')}
                      className="inline-flex items-center gap-1 hover:text-[var(--text)] cursor-pointer"
                    >
                      App / Process
                      {sortKey === 'name' &&
                        (sortDesc ? <ArrowDown size={12} /> : <ArrowUp size={12} />)}
                    </button>
                  </th>
                  <th className="w-[92px] px-1.5 py-2">Category</th>
                  <th className="w-[82px] px-1.5 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => setSort('memoryMb')}
                      className="inline-flex items-center gap-1 hover:text-[var(--text)] cursor-pointer"
                    >
                      Memory
                      {sortKey === 'memoryMb' &&
                        (sortDesc ? <ArrowDown size={12} /> : <ArrowUp size={12} />)}
                    </button>
                  </th>
                  <th className="w-[58px] px-1.5 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => setSort('cpuPct')}
                      className="inline-flex items-center gap-1 hover:text-[var(--text)] cursor-pointer"
                    >
                      CPU
                      {sortKey === 'cpuPct' &&
                        (sortDesc ? <ArrowDown size={12} /> : <ArrowUp size={12} />)}
                    </button>
                  </th>
                  <th className="w-[166px] px-2.5 py-2">Rule while gaming</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {loadingProcs && processes.length === 0 && (
                  <>
                    {[0, 1, 2, 3, 4, 5].map((idx) => (
                      <tr key={idx}>
                        <td className="px-2.5 py-3">
                          <SkeletonBar className="h-4 w-4" />
                        </td>
                        <td className="px-2 py-3">
                          <SkeletonBar className="h-4 w-44" />
                        </td>
                        <td className="px-1.5 py-3">
                          <SkeletonBar className="h-5 w-16" />
                        </td>
                        <td className="px-1.5 py-3">
                          <SkeletonBar className="ml-auto h-4 w-12" />
                        </td>
                        <td className="px-1.5 py-3">
                          <SkeletonBar className="ml-auto h-4 w-8" />
                        </td>
                        <td className="px-2.5 py-3">
                          <SkeletonBar className="h-7 w-full" />
                        </td>
                      </tr>
                    ))}
                  </>
                )}

                {!loadingProcs &&
                  filteredProcesses.map((proc) => {
                    const expanded = expandedExe === proc.exe;
                    const selected = !proc.locked && selectedExes.has(proc.exe);
                    const tooltip = [
                      `${proc.name} (${proc.exe})`,
                      `${proc.publisher} — ${proc.description}`,
                      proc.pathHint ?? 'Executable path unavailable or protected',
                    ].join('\n');

                    return (
                      <Fragment key={proc.exe}>
                        <tr
                          onClick={() => setExpandedExe(expanded ? null : proc.exe)}
                          className={`transition-colors cursor-pointer ${
                            selected
                              ? 'bg-[var(--signal-soft)]'
                              : proc.locked
                                ? 'bg-[var(--bg)]/45 hover:bg-[var(--hover)]/50'
                                : 'hover:bg-[var(--hover)]'
                          }`}
                        >
                          <td className="px-2.5 py-2">
                            <Checkbox
                              checked={selected}
                              disabled={proc.locked}
                              ariaLabel={
                                proc.locked
                                  ? `${proc.name} is locked: ${proc.lockedReason}`
                                  : `Select ${proc.name}`
                              }
                              onChange={(checked) => {
                                if (proc.locked) return;
                                setSelectedExes((prev) => {
                                  const next = new Set(prev);
                                  if (checked) next.add(proc.exe);
                                  else next.delete(proc.exe);
                                  return next;
                                });
                              }}
                            />
                          </td>
                          <td className="px-2 py-2" title={tooltip}>
                            <div className="flex items-start gap-1.5">
                              <ChevronRight
                                size={14}
                                strokeWidth={1.5}
                                className={`mt-1 shrink-0 text-[var(--muted)] transition-transform ${
                                  expanded ? 'rotate-90' : ''
                                }`}
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-baseline gap-2">
                                  <span
                                    className={`truncate font-medium ${proc.locked ? 'text-[var(--text-secondary)]' : 'text-[var(--text)]'}`}
                                  >
                                    {proc.name}
                                  </span>
                                  <span className="hidden shrink-0 truncate font-mono-num text-[12px] text-[var(--muted)] min-[1040px]:inline">
                                    {proc.exe}
                                  </span>
                                  {proc.instanceCount > 1 && (
                                    <span className="shrink-0 font-mono-num text-[12px] text-[var(--muted)]">
                                      ×{proc.instanceCount}
                                    </span>
                                  )}
                                </div>
                                <div className="truncate text-[12px] text-[var(--muted)]">
                                  {proc.publisher} · {proc.description}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-1.5 py-2">
                            <Chip tone={categoryTone(proc.category)} className="px-1.5">
                              {proc.category}
                            </Chip>
                          </td>
                          <td className="px-1.5 py-2 text-right font-mono-num text-[12px] whitespace-nowrap text-[var(--text)]">
                            {proc.memoryMb.toLocaleString()} MB
                          </td>
                          <td className="px-1.5 py-2 text-right font-mono-num text-[12px] whitespace-nowrap text-[var(--text-secondary)]">
                            {proc.cpuPct.toFixed(1)}%
                          </td>
                          <td
                            className="overflow-hidden px-2.5 py-2"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {proc.locked ? (
                              <LockBadge reason={proc.lockedReason ?? 'Locked'} />
                            ) : (
                              <select
                                aria-label={`Rule for ${proc.name}`}
                                value={proc.rule}
                                onChange={(e) =>
                                  void handleSetRule(proc, e.target.value as BackgroundRule)
                                }
                                className={`h-7 w-full rounded-[4px] border bg-[var(--bg)] px-2 text-[12px] cursor-pointer ${
                                  proc.rule !== 'leave'
                                    ? 'border-[var(--signal-border)] text-[var(--signal-text)] font-medium'
                                    : 'border-[var(--line-strong)] text-[var(--text-secondary)]'
                                }`}
                              >
                                {Object.entries(RULE_LABELS).map(([val, label]) => (
                                  <option
                                    key={val}
                                    value={val}
                                    className="bg-[var(--surface)] text-[var(--text)]"
                                  >
                                    {label}
                                  </option>
                                ))}
                              </select>
                            )}
                          </td>
                        </tr>

                        {expanded && (
                          <tr className="bg-[var(--bg)]/80">
                            <td />
                            <td colSpan={5} className="px-2 py-2.5 text-[12px]">
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="space-y-0.5 text-[var(--muted)]">
                                  <div>
                                    <span className="font-medium text-[var(--text)]">
                                      {proc.name}
                                    </span>{' '}
                                    (<span className="font-mono-num">{proc.exe}</span>) · PID{' '}
                                    <span className="font-mono-num text-[var(--text)]">
                                      {proc.pid}
                                    </span>
                                    {proc.instanceCount > 1 && (
                                      <span> ({proc.instanceCount} processes)</span>
                                    )}{' '}
                                    · Threads{' '}
                                    <span className="font-mono-num text-[var(--text)]">
                                      {proc.threads}
                                    </span>
                                    {proc.priorityClass && (
                                      <>
                                        {' '}
                                        · Priority{' '}
                                        <span className="font-mono-num text-[var(--text)]">
                                          {proc.priorityClass}
                                        </span>
                                      </>
                                    )}
                                  </div>
                                  <div className="text-[var(--text-secondary)]">
                                    {proc.publisher} — {proc.description}
                                  </div>
                                  <div className="font-mono-num text-[var(--muted)] break-all">
                                    {proc.pathHint ?? 'Executable path unavailable or protected'}
                                  </div>
                                </div>
                                {!proc.locked && proc.rule === 'close_reopen' && (
                                  <label className="inline-flex items-center gap-2 text-[var(--text-secondary)] cursor-pointer">
                                    <Checkbox
                                      checked={proc.forceClose}
                                      ariaLabel={`Allow force close for ${proc.name}`}
                                      onChange={(c) => void handleSetForceClose(proc, c)}
                                    />
                                    Force close if unresponsive (may lose unsaved work)
                                  </label>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}

                {!loadingProcs && filteredProcesses.length === 0 && (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-8 text-center text-[13px] text-[var(--muted)]"
                    >
                      No running apps match your search. Clear the filter to view all processes.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* STARTUP TAB */}
      {tab === 'startup' && (
        <div className="mt-3 min-h-0 flex-1 overflow-auto rounded-[6px] border border-[var(--line)] bg-[var(--surface)]">
          <table className="w-full min-w-[620px] table-fixed border-collapse text-left text-[13px]">
            <thead className="sticky top-0 z-10 bg-[var(--raised)] text-[12px] font-medium text-[var(--muted)]">
              <tr className="border-b border-[var(--line)]">
                <th className="px-3 py-2">Startup item</th>
                <th className="w-[155px] px-2 py-2">Source</th>
                <th className="w-[82px] px-2 py-2">Impact</th>
                <th className="w-[170px] px-3 py-2 text-right">Enabled at sign-in</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {loadingStartup && startupItems.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-3 py-6 text-[13px] text-[var(--muted)]">
                    Reading Windows startup entries and scheduled logon tasks…
                  </td>
                </tr>
              )}
              {!loadingStartup &&
                filteredStartup.map((item) => (
                  <tr
                    key={item.id}
                    className="hover:bg-[var(--hover)]"
                    title={`${item.name}\n${item.command}`}
                  >
                    <td className="px-3 py-2.5">
                      <div className="truncate font-medium text-[var(--text)]">{item.name}</div>
                      <div className="truncate text-[12px] text-[var(--muted)]">
                        {item.publisher}
                        {item.needsAdmin ? ' · Needs Admin' : ''}
                      </div>
                    </td>
                    <td className="truncate px-2 py-2.5 font-mono-num text-[12px] text-[var(--text-secondary)]">
                      {item.source}
                    </td>
                    <td className="px-2 py-2.5">
                      <Chip
                        tone={
                          item.impact === 'High'
                            ? 'warning'
                            : item.impact === 'Medium'
                              ? 'info'
                              : 'neutral'
                        }
                      >
                        {item.impact}
                      </Chip>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {item.locked ? (
                        <LockBadge reason={item.lockedReason ?? 'Locked'} />
                      ) : (
                        <div className="inline-flex justify-end">
                          <Toggle
                            checked={item.enabled}
                            label={`Toggle ${item.name} at startup`}
                            onChange={() => void handleToggleStartup(item)}
                          />
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              {!loadingStartup && filteredStartup.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-[13px] text-[var(--muted)]">
                    No startup items found matching your filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* SERVICES TAB (READ ONLY) */}
      {tab === 'services' && (
        <div className="mt-3 min-h-0 flex-1 overflow-auto rounded-[6px] border border-[var(--line)] bg-[var(--surface)]">
          <table className="w-full min-w-[640px] table-fixed border-collapse text-left text-[13px]">
            <thead className="sticky top-0 z-10 bg-[var(--raised)] text-[12px] font-medium text-[var(--muted)]">
              <tr className="border-b border-[var(--line)]">
                <th className="w-[220px] px-3 py-2">Service</th>
                <th className="w-[92px] px-2 py-2">Status</th>
                <th className="w-[90px] px-2 py-2">Startup</th>
                <th className="px-3 py-2">What it does</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {loadingServices && services.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-3 py-6 text-[13px] text-[var(--muted)]">
                    Reading Windows services…
                  </td>
                </tr>
              )}
              {!loadingServices &&
                filteredServices.map((svc) => (
                  <tr key={svc.name} title={`${svc.displayName} (${svc.name})\n${svc.explanation}`}>
                    <td className="px-3 py-2">
                      <div className="truncate font-medium text-[var(--text)]">
                        {svc.displayName}
                      </div>
                      <div className="truncate font-mono-num text-[12px] text-[var(--muted)]">
                        {svc.name}
                      </div>
                    </td>
                    <td className="px-2 py-2">
                      <Chip tone={svc.status === 'Running' ? 'signal' : 'neutral'}>
                        {svc.status}
                      </Chip>
                    </td>
                    <td className="truncate px-2 py-2 text-[12px] text-[var(--text-secondary)]">
                      {svc.startup}
                    </td>
                    <td className="truncate px-3 py-2 text-[12px] text-[var(--muted)]">
                      {svc.explanation}
                    </td>
                  </tr>
                ))}
              {!loadingServices && filteredServices.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-[13px] text-[var(--muted)]">
                    No Windows services match your filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {pendingCloseConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)] p-4">
          <div className="w-full max-w-[460px]">
            <ConfirmDialogCard
              title={
                pendingCloseConfirm.mode === 'single'
                  ? `Close ${pendingCloseConfirm.procs[0].name} while gaming?`
                  : `Close ${pendingCloseConfirm.procs.length} apps while gaming?`
              }
              risk={pendingCloseConfirm.hasVisibleWindow ? 'high' : 'medium'}
              summary={
                pendingCloseConfirm.hasVisibleWindow
                  ? 'Warning: at least one selected app has a visible main window and may contain unsaved work. Save your files before running Boost. Closing is graceful first, and apps reopen at standard user level on Restore.'
                  : 'Boost will ask these apps to close gracefully and reopen them at standard user level on Restore. Unsaved work may be lost if an app closes without asking to save.'
              }
              changes={pendingCloseConfirm.procs.map(
                (p) => `${p.name} (${p.exe})${p.hasWindow ? ' — visible window open' : ''}`,
              )}
              confirmLabel="Save Close & reopen rule"
              onCancel={() => setPendingCloseConfirm(null)}
              onConfirm={() => {
                const pending = pendingCloseConfirm;
                setPendingCloseConfirm(null);
                if (pending.mode === 'single') {
                  void commitSingleRule(pending.procs[0], 'close_reopen');
                } else {
                  void commitBulkRule(
                    pending.procs.map((p) => p.exe),
                    'close_reopen',
                  );
                }
              }}
            />
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed right-5 bottom-5 z-30 max-w-[400px]">
          <Toast
            floating
            message={toast.message}
            detail={toast.detail}
            onUndo={toast.undo}
            onDismiss={() => setToast(null)}
          />
        </div>
      )}
    </PageShell>
  );
}
