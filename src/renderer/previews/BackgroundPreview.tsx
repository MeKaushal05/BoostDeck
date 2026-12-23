import { Fragment, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronRight, Eye, Search } from 'lucide-react';
import { PageShell } from '../components/PageShell';
import { Button, Checkbox, Chip, LockBadge, Toast, Toggle } from '../components/Primitives';
import {
  RULE_LABELS,
  SAMPLE_PROCESSES,
  SAMPLE_SERVICES,
  SAMPLE_STARTUP,
  type BackgroundRule,
  type ProcessCategory,
  type SampleStartupItem,
} from './sampleData';

type TabId = 'running' | 'startup' | 'services';
type SortKey = 'name' | 'memoryMb' | 'cpuPct';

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
];

function categoryTone(cat: ProcessCategory) {
  if (cat === 'Game') return 'signal' as const;
  if (cat === 'Launcher' || cat === 'Overlay') return 'info' as const;
  return 'neutral' as const;
}

export function BackgroundPreview() {
  const [tab, setTab] = useState<TabId>('running');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'All' | ProcessCategory>('All');
  const [sortKey, setSortKey] = useState<SortKey>('memoryMb');
  const [sortDesc, setSortDesc] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [forceClose, setForceClose] = useState<Record<string, boolean>>({});
  const [rules, setRules] = useState<Record<string, BackgroundRule>>(() =>
    Object.fromEntries(SAMPLE_PROCESSES.map((p) => [p.id, p.defaultRule])),
  );
  const [startupItems, setStartupItems] = useState<SampleStartupItem[]>(SAMPLE_STARTUP);
  const [toast, setToast] = useState<{ message: string; undo?: () => void } | null>(null);
  const [showPlan, setShowPlan] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...SAMPLE_PROCESSES]
      .filter((p) => (category === 'All' ? true : p.category === category))
      .filter((p) =>
        q
          ? p.name.toLowerCase().includes(q) ||
            p.exe.toLowerCase().includes(q) ||
            p.publisher.toLowerCase().includes(q)
          : true,
      )
      .sort((a, b) => {
        const dir = sortDesc ? -1 : 1;
        if (sortKey === 'name') return a.name.localeCompare(b.name) * dir;
        return (a[sortKey] - b[sortKey]) * dir;
      });
  }, [category, query, sortDesc, sortKey]);

  const activeRuleCount = useMemo(
    () => SAMPLE_PROCESSES.filter((p) => !p.lockedReason && rules[p.id] !== 'leave').length,
    [rules],
  );

  const plannedActions = useMemo(
    () => SAMPLE_PROCESSES.filter((p) => !p.lockedReason && rules[p.id] !== 'leave'),
    [rules],
  );

  const unlockedVisible = filtered.filter((p) => !p.lockedReason);
  const allUnlockedSelected =
    unlockedVisible.length > 0 && unlockedVisible.every((p) => selectedIds.has(p.id));

  const setSort = (key: SortKey) => {
    if (sortKey === key) setSortDesc((d) => !d);
    else {
      setSortKey(key);
      setSortDesc(key !== 'name');
    }
  };

  const applyRule = (id: string, nextRule: BackgroundRule) => {
    const proc = SAMPLE_PROCESSES.find((p) => p.id === id);
    if (!proc || proc.lockedReason) return;
    const prevRule = rules[id];
    setRules((r) => ({ ...r, [id]: nextRule }));
    setToast({
      message: `${proc.name}: ${RULE_LABELS[nextRule]}`,
      undo: () => {
        setRules((r) => ({ ...r, [id]: prevRule }));
        setToast(null);
      },
    });
  };

  const applyBulkRule = (nextRule: BackgroundRule) => {
    const ids = [...selectedIds];
    if (ids.length === 0) return;
    const snapshot = { ...rules };
    setRules((r) => {
      const next = { ...r };
      for (const id of ids) {
        const proc = SAMPLE_PROCESSES.find((p) => p.id === id);
        if (proc && !proc.lockedReason) next[id] = nextRule;
      }
      return next;
    });
    setSelectedIds(new Set());
    setToast({
      message: `Updated ${ids.length} apps to "${RULE_LABELS[nextRule]}"`,
      undo: () => {
        setRules(snapshot);
        setToast(null);
      },
    });
  };

  const toggleStartup = (id: string) => {
    const item = startupItems.find((s) => s.id === id);
    if (!item || item.lockedReason) return;
    const nextEnabled = !item.enabled;
    setStartupItems((prev) => prev.map((s) => (s.id === id ? { ...s, enabled: nextEnabled } : s)));
    setToast({
      message: `${item.name} ${nextEnabled ? 'enabled' : 'disabled'} at startup`,
      undo: () => {
        setStartupItems((prev) =>
          prev.map((s) => (s.id === id ? { ...s, enabled: !nextEnabled } : s)),
        );
        setToast(null);
      },
    });
  };

  return (
    <PageShell
      fillHeight
      title="Background Manager"
      subtitle="Defaults leave every app alone. Sample data until Phase 2."
      actions={
        <>
          <Chip tone={activeRuleCount > 0 ? 'signal' : 'neutral'}>{activeRuleCount} rules</Chip>
          <Button
            variant="secondary"
            size="sm"
            leadingIcon={<Eye size={14} strokeWidth={1.5} />}
            onClick={() => setShowPlan((v) => !v)}
          >
            What will happen
          </Button>
        </>
      }
      subHeader={
        <div className="flex items-center gap-5" role="tablist" aria-label="Background tabs">
          {(
            [
              ['running', `Running now (${SAMPLE_PROCESSES.length})`],
              ['startup', `Startup apps (${startupItems.length})`],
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
                onClick={() => setTab(id)}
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
          <span>Hover an app name for full path and description. Click a row for details.</span>
          <span className="font-mono-num">{filtered.length} shown</span>
        </div>
      }
    >
      {/* Expandable preview banner */}
      {showPlan && (
        <div className="mb-3 rounded-[6px] border border-[var(--line-strong)] bg-[var(--raised)] px-3.5 py-2.5 text-[12px]">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[var(--text)]">
              Boost action preview ({plannedActions.length} apps)
            </span>
            <button
              type="button"
              onClick={() => setShowPlan(false)}
              className="text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
            >
              Hide
            </button>
          </div>
          {plannedActions.length === 0 ? (
            <p className="mt-1 text-[var(--muted)]">
              No rules set yet. Boost will leave every background app alone.
            </p>
          ) : (
            <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[var(--text-secondary)]">
              {plannedActions.map((p) => (
                <li key={p.id}>
                  <span className="font-medium text-[var(--text)]">{p.name}</span> —{' '}
                  {RULE_LABELS[rules[p.id]]}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* RUNNING TAB */}
      {tab === 'running' && (
        <>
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
                placeholder="Filter app, exe, publisher…"
                className="h-8 w-[196px] rounded-[6px] border border-[var(--line)] bg-[var(--surface)] pl-8 pr-2 text-[12px] text-[var(--text)] placeholder:text-[var(--muted)] focus:border-[var(--signal-border)]"
              />
            </label>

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
          </div>

          {selectedIds.size > 0 && (
            <div className="mt-2.5 flex items-center justify-between gap-3 rounded-[6px] border border-[var(--signal-border)] bg-[var(--signal-soft)] px-3 py-1.5 text-[12px]">
              <span className="font-medium text-[var(--text)]">
                {selectedIds.size} unlocked app{selectedIds.size === 1 ? '' : 's'} selected
              </span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => applyBulkRule('lower_priority')}
                >
                  Lower priority
                </Button>
                <Button size="sm" variant="secondary" onClick={() => applyBulkRule('close_reopen')}>
                  Close & reopen
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setSelectedIds(new Set())}>
                  Clear
                </Button>
              </div>
            </div>
          )}

          {/* Real sticky-header table — App / Process gets maximum width priority */}
          <div className="mt-3 min-h-0 flex-1 overflow-auto rounded-[6px] border border-[var(--line)] bg-[var(--surface)]">
            <table className="w-full min-w-[660px] table-fixed border-collapse text-left text-[13px]">
              <thead className="sticky top-0 z-10 bg-[var(--raised)] text-[12px] font-medium text-[var(--muted)]">
                <tr className="border-b border-[var(--line)]">
                  <th className="w-[36px] px-2.5 py-2">
                    <Checkbox
                      checked={allUnlockedSelected}
                      indeterminate={selectedIds.size > 0 && !allUnlockedSelected}
                      ariaLabel="Select all unlocked processes"
                      onChange={(checked) => {
                        setSelectedIds(
                          checked ? new Set(unlockedVisible.map((p) => p.id)) : new Set(),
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
                  <th className="w-[88px] px-1.5 py-2">Category</th>
                  <th className="w-[78px] px-1.5 py-2 text-right">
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
                  <th className="w-[56px] px-1.5 py-2 text-right">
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
                  <th className="w-[152px] px-2.5 py-2">Rule while gaming</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {filtered.map((proc) => {
                  const locked = Boolean(proc.lockedReason);
                  const expanded = expandedId === proc.id;
                  const selected = selectedIds.has(proc.id);
                  const currentRule = rules[proc.id];
                  const tooltip = `${proc.name} (${proc.exe})\n${proc.publisher} — ${proc.description}\n${proc.pathHint}`;
                  return (
                    <Fragment key={proc.id}>
                      <tr
                        onClick={() => setExpandedId(expanded ? null : proc.id)}
                        className={`transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[var(--signal-soft)]'
                            : locked
                              ? 'bg-[var(--bg)]/45 hover:bg-[var(--hover)]/50'
                              : 'hover:bg-[var(--hover)]'
                        }`}
                      >
                        <td className="px-2.5 py-2">
                          <Checkbox
                            checked={selected}
                            disabled={locked}
                            ariaLabel={
                              locked
                                ? `${proc.name} is locked: ${proc.lockedReason}`
                                : `Select ${proc.name}`
                            }
                            onChange={(checked) => {
                              setSelectedIds((prev) => {
                                const next = new Set(prev);
                                if (checked) next.add(proc.id);
                                else next.delete(proc.id);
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
                                  className={`truncate font-medium ${locked ? 'text-[var(--text-secondary)]' : 'text-[var(--text)]'}`}
                                >
                                  {proc.name}
                                </span>
                                <span className="hidden shrink-0 truncate font-mono-num text-[12px] text-[var(--muted)] min-[1040px]:inline">
                                  {proc.exe}
                                </span>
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
                        <td className="px-2.5 py-2" onClick={(e) => e.stopPropagation()}>
                          {locked ? (
                            <LockBadge reason={proc.lockedReason!} />
                          ) : (
                            <select
                              aria-label={`Rule for ${proc.name}`}
                              value={currentRule}
                              onChange={(e) => applyRule(proc.id, e.target.value as BackgroundRule)}
                              className={`h-7 w-full rounded-[4px] border bg-[var(--bg)] px-2 text-[12px] cursor-pointer ${
                                currentRule !== 'leave'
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
                                  </span>{' '}
                                  · Threads{' '}
                                  <span className="font-mono-num text-[var(--text)]">
                                    {proc.threads}
                                  </span>
                                </div>
                                <div className="text-[var(--text-secondary)]">
                                  {proc.publisher} — {proc.description}
                                </div>
                                <div className="font-mono-num text-[var(--muted)]">
                                  {proc.pathHint}
                                </div>
                              </div>
                              {!locked && currentRule === 'close_reopen' && (
                                <label className="inline-flex items-center gap-2 text-[var(--text-secondary)] cursor-pointer">
                                  <Checkbox
                                    checked={Boolean(forceClose[proc.id])}
                                    ariaLabel={`Allow force close for ${proc.name}`}
                                    onChange={(c) =>
                                      setForceClose((prev) => ({ ...prev, [proc.id]: c }))
                                    }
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
                {filtered.length === 0 && (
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
        <div className="min-h-0 flex-1 overflow-auto rounded-[6px] border border-[var(--line)] bg-[var(--surface)]">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead className="sticky top-0 bg-[var(--raised)] text-[12px] font-medium text-[var(--muted)]">
              <tr className="border-b border-[var(--line)]">
                <th className="px-3 py-2">Startup item</th>
                <th className="px-3 py-2">Source</th>
                <th className="px-3 py-2">Impact</th>
                <th className="px-3 py-2 text-right">Enabled at sign-in</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {startupItems.map((item) => (
                <tr key={item.id} className="hover:bg-[var(--hover)]">
                  <td className="px-3 py-2.5">
                    <div className="font-medium text-[var(--text)]">{item.name}</div>
                    <div className="text-[12px] text-[var(--muted)]">{item.publisher}</div>
                  </td>
                  <td className="px-3 py-2.5 font-mono-num text-[12px] text-[var(--text-secondary)]">
                    {item.source}
                  </td>
                  <td className="px-3 py-2.5">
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
                    {item.lockedReason ? (
                      <LockBadge reason={item.lockedReason} />
                    ) : (
                      <div className="inline-flex justify-end">
                        <Toggle
                          checked={item.enabled}
                          label={`Toggle ${item.name} at startup`}
                          onChange={() => toggleStartup(item.id)}
                        />
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-[var(--line)] px-3 py-2 text-[12px] text-[var(--muted)]">
            Uses Windows StartupApproved keys so changes stay reversible and match Task Manager.
          </p>
        </div>
      )}

      {/* SERVICES TAB (VIEW ONLY) */}
      {tab === 'services' && (
        <div className="min-h-0 flex-1 overflow-auto rounded-[6px] border border-[var(--line)] bg-[var(--surface)]">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead className="sticky top-0 bg-[var(--raised)] text-[12px] font-medium text-[var(--muted)]">
              <tr className="border-b border-[var(--line)]">
                <th className="px-3 py-2">Service</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Startup</th>
                <th className="px-3 py-2">What it does</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {SAMPLE_SERVICES.map((svc) => (
                <tr key={svc.name}>
                  <td className="px-3 py-2.5">
                    <div className="font-medium text-[var(--text)]">{svc.displayName}</div>
                    <div className="font-mono-num text-[12px] text-[var(--muted)]">{svc.name}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    <Chip tone={svc.status === 'Running' ? 'signal' : 'neutral'}>{svc.status}</Chip>
                  </td>
                  <td className="px-3 py-2.5 text-[12px] text-[var(--text-secondary)]">
                    {svc.startup}
                  </td>
                  <td className="px-3 py-2.5 text-[12px] text-[var(--muted)]">{svc.explanation}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-[var(--line)] px-3 py-2 text-[12px] text-[var(--muted)]">
            Read-only in v1. BoostDeck never stops or disables Windows services automatically.
          </p>
        </div>
      )}

      {/* Floating Undo Toast */}
      {toast && (
        <div className="fixed right-5 bottom-5 z-30 max-w-[380px]">
          <Toast
            floating
            message={toast.message}
            onUndo={toast.undo}
            onDismiss={() => setToast(null)}
          />
        </div>
      )}
    </PageShell>
  );
}
