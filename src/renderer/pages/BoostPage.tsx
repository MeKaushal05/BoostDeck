import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BellOff,
  ChevronsLeftRight,
  ChevronDown,
  Cpu,
  Layers,
  MemoryStick,
  Power,
  RotateCcw,
  Sliders,
} from 'lucide-react';
import type { BoostChecklistItemDto, BoostStatusDto } from '@shared/ipc';
import { PageShell } from '../components/PageShell';
import { Button, Checkbox, Chip, Toggle } from '../components/Primitives';

interface BoostPageProps {
  onJournalChanged?: () => void;
}

function formatTimer(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return [hrs, mins, secs].map((n) => String(n).padStart(2, '0')).join(':');
}

function useAnimatedNumber(target: number, enabled: boolean, durationMs = 360): number {
  const [display, setDisplay] = useState(target);
  const currentRef = useRef(target);
  const initializedRef = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!initializedRef.current || prefersReduced || Math.abs(currentRef.current - target) < 0.01) {
      initializedRef.current = true;
      currentRef.current = target;
      const id = window.requestAnimationFrame(() => setDisplay(target));
      return () => window.cancelAnimationFrame(id);
    }

    const from = currentRef.current;
    const start = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      const eased = 1 - (1 - t) ** 3;
      const next = from + (target - from) * eased;
      currentRef.current = next;
      setDisplay(next);
      if (t < 1) {
        raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [durationMs, enabled, target]);

  return display;
}

function Sparkline({
  values,
  color,
  max = 100,
}: {
  values: number[];
  color: string;
  max?: number;
}) {
  const width = 168;
  const height = 26;
  const series = values.length >= 2 ? values : [values[0] ?? 0, values[0] ?? 0];
  const points = series
    .map((v, i) => {
      const x = (i / Math.max(1, series.length - 1)) * width;
      const y = height - (Math.min(max, Math.max(0, v)) / max) * (height - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="w-full">
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

export function BoostPage({ onJournalChanged }: BoostPageProps) {
  const [status, setStatus] = useState<BoostStatusDto | null>(null);
  const [busyMode, setBusyMode] = useState<'idle' | 'applying' | 'restoring'>('idle');
  const [holdProgress, setHoldProgress] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [comparePct, setComparePct] = useState(50);
  const [cpuSeries, setCpuSeries] = useState<number[]>([]);
  const [ramSeries, setRamSeries] = useState<number[]>([]);
  const [showTrimPicker, setShowTrimPicker] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const rafRef = useRef<number | null>(null);
  const holdStartRef = useRef<number | null>(null);

  const refreshStatus = useCallback(async () => {
    const bridge = window.boostdeck;
    if (!bridge) return;
    try {
      const next = await bridge.boost.getStatus();
      setStatus(next);
      onJournalChanged?.();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to read Boost status.');
    }
  }, [onJournalChanged]);

  // Initial load (setState strictly inside async callback).
  useEffect(() => {
    let active = true;
    const bridge = window.boostdeck;
    if (!bridge) return;
    bridge.boost
      .getStatus()
      .then((next) => {
        if (!active) return;
        setStatus(next);
        const total = Math.max(0.01, next.current.memory.totalGb);
        const usedPct = ((total - next.current.memory.freeGb) / total) * 100;
        setCpuSeries([next.current.cpuPct]);
        setRamSeries([Number(usedPct.toFixed(1))]);
      })
      .catch((err) => {
        if (!active) return;
        setErrorBanner(err instanceof Error ? err.message : 'Unable to load live system data.');
      });
    return () => {
      active = false;
    };
  }, []);

  // Poll lightweight CPU/RAM sparklines every 2 seconds only while window is visible.
  useEffect(() => {
    const bridge = window.boostdeck;
    if (!bridge) return;
    let visible = !document.hidden;
    let timer: number | null = null;
    const poll = () => {
      bridge.boost
        .getTelemetry()
        .then((sample) => {
          setCpuSeries((prev) => [...prev.slice(-17), sample.cpuPct]);
          setRamSeries((prev) => [...prev.slice(-17), sample.ramUsedPct]);
        })
        .catch(() => undefined);
    };
    const startTimer = () => {
      if (timer !== null || !visible) return;
      timer = window.setInterval(poll, 2000);
    };
    const stopTimer = () => {
      if (timer !== null) {
        window.clearInterval(timer);
        timer = null;
      }
    };
    const handleVisibility = (nextVisible: boolean) => {
      visible = nextVisible && !document.hidden;
      if (visible) {
        poll();
        startTimer();
      } else {
        stopTimer();
      }
    };
    const onDocVisibility = () => handleVisibility(!document.hidden);
    document.addEventListener('visibilitychange', onDocVisibility);
    const unsubWin = bridge.window.onVisibilityChanged(handleVisibility);
    startTimer();
    return () => {
      stopTimer();
      document.removeEventListener('visibilitychange', onDocVisibility);
      unsubWin();
    };
  }, []);

  // Session elapsed timer synced to persisted startedAt timestamp.
  useEffect(() => {
    if (status?.mode !== 'active') return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [status?.mode]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const stopHold = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    holdStartRef.current = null;
    setHoldProgress(0);
  };

  const handleApplyBoost = useCallback(async () => {
    const bridge = window.boostdeck;
    if (!bridge) return;
    setBusyMode('applying');
    setErrorBanner(null);
    setNotice(null);
    try {
      const res = await bridge.boost.apply();
      if (res.status === 'active') {
        setStatus(res.boost);
        setNowMs(Date.now());
        if (res.errors.length > 0) {
          setErrorBanner(res.errors.join(' '));
        }
        setNotice(res.notes.slice(0, 3).join(' '));
        onJournalChanged?.();
      } else {
        setErrorBanner(res.message);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to apply Boost.');
    } finally {
      setBusyMode('idle');
      setHoldProgress(0);
    }
  }, [onJournalChanged]);

  const handleRestore = useCallback(async () => {
    const bridge = window.boostdeck;
    if (!bridge) return;
    setBusyMode('restoring');
    setErrorBanner(null);
    try {
      const res = await bridge.boost.restore();
      if (res.status === 'restored') {
        setStatus(res.boost);
        setNotice(
          res.revertedCount > 0
            ? `Restored ${res.revertedCount} journaled change${res.revertedCount === 1 ? '' : 's'}.`
            : 'Session ended; system already matches saved values.',
        );
        if (res.errors.length > 0) {
          setErrorBanner(res.errors.join(' '));
        }
        onJournalChanged?.();
      } else {
        setErrorBanner(res.message);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to restore settings.');
    } finally {
      setBusyMode('idle');
    }
  }, [onJournalChanged]);

  const effectiveMode: 'idle' | 'applying' | 'active' =
    busyMode === 'applying' ? 'applying' : (status?.mode ?? 'idle');

  const enabledCount = status ? status.checklist.filter((i) => i.enabled).length : 0;

  const startHold = () => {
    if (effectiveMode !== 'idle' || busyMode !== 'idle' || enabledCount === 0) return;
    holdStartRef.current = performance.now();
    const durationMs = 650;
    const tick = (now: number) => {
      if (holdStartRef.current === null) return;
      const pct = Math.min(1, (now - holdStartRef.current) / durationMs);
      setHoldProgress(pct);
      if (pct >= 1) {
        holdStartRef.current = null;
        void handleApplyBoost();
      } else {
        rafRef.current = requestAnimationFrame(tick);
      }
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  const handleToggleChecklist = async (id: BoostChecklistItemDto['id'], checked: boolean) => {
    const bridge = window.boostdeck;
    if (!bridge) return;
    const patch =
      id === 'power'
        ? { powerPlan: checked }
        : id === 'gamemode'
          ? { gameMode: checked }
          : id === 'notifications'
            ? { pauseNotifications: checked }
            : id === 'memory'
              ? { trimMemory: checked }
              : { applyBackgroundRules: checked };
    const next = await bridge.boost.updateChecklist(patch);
    setStatus(next);
  };

  const handleSelectPowerPlan = async (guid: string) => {
    const bridge = window.boostdeck;
    if (!bridge) return;
    const next = await bridge.boost.updateChecklist({ preferredPowerPlanGuid: guid || null });
    setStatus(next);
  };

  const handleToggleTrimApp = async (exe: string, checked: boolean) => {
    const bridge = window.boostdeck;
    if (!bridge || !status) return;
    const prev = status.settings.checklist.trimMemoryExes;
    const nextExes = checked ? [...new Set([...prev, exe])] : prev.filter((x) => x !== exe);
    const next = await bridge.boost.updateChecklist({ trimMemoryExes: nextExes });
    setStatus(next);
  };

  const handleToggleSetting = async (
    key: 'autoBoostEnabled' | 'smartSuggestionsEnabled',
    checked: boolean,
  ) => {
    const bridge = window.boostdeck;
    if (!bridge) return;
    const next = await bridge.boost.updateSettings({ [key]: checked });
    setStatus(next);
  };

  const beforeMem = status?.before.memory ?? {
    totalGb: 16,
    freeGb: 0,
    osGb: 0,
    gameGb: 0,
    bgGb: 0,
  };
  const afterMem = status?.after?.memory ?? status?.current.memory ?? beforeMem;
  const totalGb = Math.max(0.1, beforeMem.totalGb);
  const pct = (gb: number) => Math.max(0, Math.min(100, (gb / totalGb) * 100));

  const animatedFreeGb = useAnimatedNumber(afterMem.freeGb, Boolean(status));
  const animatedBgApps = useAnimatedNumber(status?.current.bgAppCount ?? 0, Boolean(status), 260);
  const shownFreeGb = animatedFreeGb > 0 ? animatedFreeGb : afterMem.freeGb;
  const shownBgApps =
    animatedBgApps > 0 ? Math.round(animatedBgApps) : (status?.current.bgAppCount ?? 0);
  const freeDelta = Number((afterMem.freeGb - beforeMem.freeGb).toFixed(1));
  const bgDelta = (status?.current.bgAppCount ?? 0) - (status?.before.bgAppCount ?? 0);

  const startedMs = status?.startedAt ? Date.parse(status.startedAt) : null;
  const elapsedSec =
    effectiveMode === 'active' && startedMs && Number.isFinite(startedMs)
      ? Math.max(0, (nowMs - startedMs) / 1000)
      : 0;

  const ringRadius = 92;
  const circumference = 2 * Math.PI * ringRadius;
  const ringFill =
    effectiveMode === 'active' ? 1 : effectiveMode === 'applying' ? 0.92 : holdProgress;
  const dashOffset = circumference * (1 - ringFill);
  const ticks = Array.from({ length: 36 }, (_, i) => i * 10);

  const latestCpu = cpuSeries.at(-1) ?? (status ? status.current.cpuPct : null);
  const latestRamPct =
    ramSeries.at(-1) ??
    (status ? Number((((totalGb - afterMem.freeGb) / totalGb) * 100).toFixed(1)) : null);

  const iconForItem = (id: BoostChecklistItemDto['id']) => {
    if (id === 'power') return <Power size={15} strokeWidth={1.5} />;
    if (id === 'gamemode') return <Sliders size={15} strokeWidth={1.5} />;
    if (id === 'notifications') return <BellOff size={15} strokeWidth={1.5} />;
    if (id === 'memory') return <MemoryStick size={15} strokeWidth={1.5} />;
    return <Layers size={15} strokeWidth={1.5} />;
  };

  return (
    <PageShell
      title="Boost"
      subtitle="Reversible gaming session control using your live checklist and background rules."
      actions={
        <Button
          size="sm"
          variant="secondary"
          onClick={() => void refreshStatus()}
          disabled={busyMode !== 'idle'}
        >
          Refresh
        </Button>
      }
      footer={
        <p className="text-[12px] text-[var(--muted)]">
          Honest note: FPS gains from closing idle apps are often small. BoostDeck reports only
          measured free RAM and background app counts.
        </p>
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

      {notice && (
        <div
          role="status"
          className="mb-3 rounded-[6px] border border-[var(--signal-border)] bg-[var(--signal-soft)] px-3.5 py-2 text-[12px] text-[var(--text)]"
        >
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-4 min-[900px]:grid-cols-12 min-[1060px]:items-stretch">
        {/* Left focal instrument bay */}
        <section className="flex flex-col items-center justify-start gap-3 rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-3.5 min-[900px]:col-span-5 min-[1060px]:justify-between min-[1060px]:gap-4 min-[1060px]:p-4">
          <div className="flex w-full items-center justify-between text-[12px]">
            <span className="font-display text-[13px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
              Session Ring
            </span>
            <Chip
              tone={
                effectiveMode === 'active'
                  ? 'signal'
                  : effectiveMode === 'applying'
                    ? 'warning'
                    : 'neutral'
              }
            >
              {effectiveMode === 'active'
                ? 'Active'
                : effectiveMode === 'applying'
                  ? 'Applying'
                  : 'Idle'}
            </Chip>
          </div>

          <div className="relative flex items-center justify-center py-0 min-[1060px]:py-1">
            <svg
              width="224"
              height="224"
              viewBox="0 0 224 224"
              className={`h-[188px] w-[188px] transition-[filter] duration-200 min-[1060px]:h-[224px] min-[1060px]:w-[224px] ${
                effectiveMode === 'active' ? 'boost-ring-active' : ''
              }`}
              aria-hidden="true"
            >
              {ticks.map((deg) => (
                <line
                  key={deg}
                  x1="112"
                  y1="7"
                  x2="112"
                  y2={deg % 30 === 0 ? '14' : '11'}
                  stroke="var(--line-strong)"
                  strokeWidth={deg % 30 === 0 ? '1.5' : '1'}
                  transform={`rotate(${deg} 112 112)`}
                />
              ))}
              <circle
                cx="112"
                cy="112"
                r={ringRadius}
                fill="none"
                stroke="var(--ring-track)"
                strokeWidth="8"
              />
              <circle
                cx="112"
                cy="112"
                r={ringRadius}
                fill="none"
                stroke={effectiveMode === 'applying' ? 'var(--warning)' : 'var(--signal)'}
                strokeWidth="8"
                strokeLinecap="butt"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                transform="rotate(-90 112 112)"
              />
            </svg>

            <button
              type="button"
              onPointerDown={startHold}
              onPointerUp={stopHold}
              onPointerLeave={stopHold}
              onKeyDown={(e) => {
                if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
                  if (effectiveMode === 'idle') startHold();
                }
              }}
              onKeyUp={(e) => {
                if (e.key === ' ' || e.key === 'Enter') stopHold();
              }}
              onClick={() => {
                if (effectiveMode === 'active' && busyMode === 'idle') {
                  void handleRestore();
                }
              }}
              disabled={
                !status || busyMode !== 'idle' || (effectiveMode === 'idle' && enabledCount === 0)
              }
              aria-label={
                effectiveMode === 'active'
                  ? 'Restore previous settings'
                  : 'Hold to apply boost checklist'
              }
              className="absolute flex h-[132px] w-[132px] flex-col items-center justify-center rounded-full border border-[var(--line)] bg-[var(--bg)] text-center transition-colors hover:bg-[var(--raised)] cursor-pointer select-none disabled:cursor-wait min-[1060px]:h-[156px] min-[1060px]:w-[156px]"
            >
              {effectiveMode === 'idle' && (
                <>
                  <span className="font-display text-[24px] font-semibold tracking-[0.04em] text-[var(--text)] min-[1060px]:text-[28px]">
                    BOOST
                  </span>
                  <span className="mt-0.5 text-[12px] text-[var(--muted)] min-[1060px]:mt-1">
                    {holdProgress > 0 ? 'Keep holding…' : 'Hold to apply'}
                  </span>
                  <span className="mt-1 font-mono-num text-[12px] font-medium text-[var(--signal-text)] min-[1060px]:mt-2">
                    {status ? `${enabledCount} of ${status.checklist.length} items` : 'Loading…'}
                  </span>
                </>
              )}
              {effectiveMode === 'applying' && (
                <>
                  <span className="font-display text-[20px] font-semibold tracking-[0.03em] text-[var(--warning)]">
                    APPLYING
                  </span>
                  <span className="mt-1 text-[12px] text-[var(--muted)]">Journaling first…</span>
                </>
              )}
              {effectiveMode === 'active' && (
                <>
                  <span className="font-display text-[14px] font-semibold uppercase tracking-[0.08em] text-[var(--signal-text)]">
                    Boost Active
                  </span>
                  <span className="mt-1 font-mono-num text-[24px] font-semibold text-[var(--text)]">
                    {formatTimer(elapsedSec)}
                  </span>
                  <span className="mt-1 text-[12px] text-[var(--muted)]">Click to restore</span>
                </>
              )}
            </button>
          </div>

          <div className="w-full space-y-2 min-[1060px]:space-y-2.5">
            <div className="grid grid-cols-2 divide-x divide-[var(--line)] rounded-[6px] border border-[var(--line)] bg-[var(--bg)]">
              <div className="px-3 py-2 text-center min-[1060px]:py-2.5">
                <div className="text-[12px] text-[var(--muted)]">Available RAM</div>
                <div className="mt-0.5 flex items-baseline justify-center gap-1.5 font-mono-num">
                  <span className="text-[18px] font-semibold text-[var(--text)]">
                    {status ? `${shownFreeGb.toFixed(1)} GB` : '—'}
                  </span>
                  {effectiveMode === 'active' && freeDelta !== 0 && (
                    <span className="text-[12px] font-medium text-[var(--signal-text)]">
                      {freeDelta > 0 ? `+${freeDelta.toFixed(1)}` : freeDelta.toFixed(1)}
                    </span>
                  )}
                </div>
              </div>
              <div className="px-3 py-2 text-center min-[1060px]:py-2.5">
                <div className="text-[12px] text-[var(--muted)]">Background apps</div>
                <div className="mt-0.5 flex items-baseline justify-center gap-1.5 font-mono-num">
                  <span className="text-[18px] font-semibold text-[var(--text)]">
                    {status ? shownBgApps : '—'}
                  </span>
                  {effectiveMode === 'active' && bgDelta !== 0 && (
                    <span className="text-[12px] font-medium text-[var(--signal-text)]">
                      {bgDelta > 0 ? `+${bgDelta}` : bgDelta}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <Button
              variant={
                effectiveMode === 'active' || (status?.pendingJournalCount ?? 0) > 0
                  ? 'primary'
                  : 'secondary'
              }
              size="sm"
              className="w-full"
              leadingIcon={<RotateCcw size={14} strokeWidth={1.5} />}
              onClick={() => void handleRestore()}
              disabled={
                !status ||
                busyMode !== 'idle' ||
                (effectiveMode === 'idle' && status.pendingJournalCount === 0)
              }
            >
              Restore everything
              {status && status.pendingJournalCount > 0 ? ` (${status.pendingJournalCount})` : ''}
            </Button>
          </div>
        </section>

        {/* Right column: memory split bar, live checklist, automation toggles, sparklines */}
        <div className="flex min-w-0 flex-col gap-3 min-[900px]:col-span-7">
          {/* Before / After RAM comparison bar */}
          <section className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-[13px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
                Before / After Memory ({totalGb.toFixed(1)} GB)
              </h2>
              <span className="font-mono-num text-[12px] text-[var(--text-secondary)]">
                {beforeMem.freeGb.toFixed(1)} → {afterMem.freeGb.toFixed(1)} GB free
              </span>
            </div>

            <div className="mt-2 flex items-center justify-between text-[12px] text-[var(--muted)]">
              <span>{effectiveMode === 'active' ? 'Before boost' : 'Current snapshot'}</span>
              <span>{effectiveMode === 'active' ? 'After boost' : 'Current live'}</span>
            </div>

            <div className="relative mt-1 h-7 overflow-visible select-none">
              <div className="relative h-7 overflow-hidden rounded-[4px] border border-[var(--line)] bg-[var(--bg)]">
                <div className="absolute inset-0 flex">
                  <div
                    style={{ width: `${pct(afterMem.osGb)}%` }}
                    className="h-full bg-[#4B5563]"
                    title={`System / other: ${afterMem.osGb.toFixed(1)} GB`}
                  />
                  <div
                    style={{ width: `${pct(afterMem.gameGb)}%` }}
                    className="h-full bg-[var(--info)]"
                    title={`Active game: ${afterMem.gameGb.toFixed(1)} GB`}
                  />
                  <div
                    style={{ width: `${pct(afterMem.bgGb)}%` }}
                    className="h-full bg-[var(--warning)]"
                    title={`Background apps: ${afterMem.bgGb.toFixed(1)} GB`}
                  />
                  <div
                    style={{ width: `${pct(afterMem.freeGb)}%` }}
                    className="h-full bg-[var(--signal)]"
                    title={`Available RAM: ${afterMem.freeGb.toFixed(1)} GB`}
                  />
                </div>
                <div
                  className="absolute inset-0 flex"
                  style={{ clipPath: `inset(0 ${100 - comparePct}% 0 0)` }}
                >
                  <div
                    style={{ width: `${pct(beforeMem.osGb)}%` }}
                    className="h-full bg-[#374151]"
                  />
                  <div
                    style={{ width: `${pct(beforeMem.gameGb)}%` }}
                    className="h-full bg-[var(--info)]/70"
                  />
                  <div
                    style={{ width: `${pct(beforeMem.bgGb)}%` }}
                    className="h-full bg-[var(--warning)]/85"
                  />
                  <div
                    style={{ width: `${pct(beforeMem.freeGb)}%` }}
                    className="h-full bg-[var(--raised)]"
                  />
                </div>
              </div>

              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-0 bottom-0 flex w-0 flex-col items-center justify-center"
                style={{ left: `${comparePct}%` }}
              >
                <div className="absolute inset-y-0 w-[2px] bg-[var(--text)]" />
                <div className="relative flex h-6 w-5 items-center justify-center rounded-[3px] border border-[var(--line-strong)] bg-[var(--surface)] text-[var(--text)]">
                  <ChevronsLeftRight size={12} strokeWidth={1.75} />
                </div>
              </div>

              <input
                type="range"
                min={5}
                max={95}
                value={comparePct}
                onChange={(e) => setComparePct(Number(e.target.value))}
                aria-label="Drag divider to compare memory before and after boost"
                className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
              />
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[var(--muted)]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-[2px] bg-[#4B5563]" /> System/other{' '}
                <span className="font-mono-num">
                  {beforeMem.osGb.toFixed(1)}→{afterMem.osGb.toFixed(1)}
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-[2px] bg-[var(--info)]" /> Game{' '}
                <span className="font-mono-num">{afterMem.gameGb.toFixed(1)}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-[2px] bg-[var(--warning)]" /> BG{' '}
                <span className="font-mono-num">
                  {beforeMem.bgGb.toFixed(1)}→{afterMem.bgGb.toFixed(1)}
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-[2px] border border-[var(--line-strong)] bg-[var(--signal)]" />{' '}
                Free{' '}
                <span className="font-mono-num">
                  {beforeMem.freeGb.toFixed(1)}→{afterMem.freeGb.toFixed(1)}
                </span>
              </span>
            </div>
          </section>

          {/* Checklist */}
          <section className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)]">
            <div className="flex items-center justify-between border-b border-[var(--line)] px-3.5 py-2">
              <h2 className="font-display text-[13px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
                Boost Checklist
              </h2>
              <span className="font-mono-num text-[12px] text-[var(--muted)]">
                {enabledCount} enabled · reversible
              </span>
            </div>

            <ul className="divide-y divide-[var(--line)]">
              {(status?.checklist ?? []).map((item) => (
                <li
                  key={item.id}
                  className="px-3.5 py-2 transition-colors hover:bg-[var(--hover)]/60"
                >
                  <div className="flex items-center gap-3">
                    <span className="shrink-0 text-[var(--muted)]">{iconForItem(item.id)}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-[13px] font-medium leading-snug text-[var(--text)]">
                          {item.label}
                        </span>
                        {item.id === 'memory' && (
                          <button
                            type="button"
                            onClick={() => setShowTrimPicker((v) => !v)}
                            className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg)] px-1.5 py-0.5 text-[12px] text-[var(--text-secondary)] hover:bg-[var(--raised)] cursor-pointer"
                          >
                            Choose apps
                            <ChevronDown
                              size={12}
                              className={`transition-transform ${showTrimPicker ? 'rotate-180' : ''}`}
                            />
                          </button>
                        )}
                      </div>
                      <div className="text-[12px] leading-snug text-[var(--muted)] break-words">
                        <span className="font-mono-num">
                          {item.before} → {item.after}
                        </span>
                        {item.note && <span> · {item.note}</span>}
                      </div>
                    </div>

                    {item.id === 'power' && status && status.powerPlans.length > 1 && (
                      <select
                        aria-label="Target power plan"
                        value={status.settings.checklist.preferredPowerPlanGuid ?? ''}
                        onChange={(e) => void handleSelectPowerPlan(e.target.value)}
                        className="h-7 max-w-[185px] shrink-0 rounded-[4px] border border-[var(--line-strong)] bg-[var(--bg)] px-2 text-[12px] text-[var(--text-secondary)] cursor-pointer"
                      >
                        <option value="" className="bg-[var(--surface)] text-[var(--text)]">
                          Built-in High/Ultimate
                        </option>
                        {status.powerPlans.map((plan) => (
                          <option
                            key={plan.guid}
                            value={plan.guid}
                            className="bg-[var(--surface)] text-[var(--text)]"
                          >
                            {plan.name}
                          </option>
                        ))}
                      </select>
                    )}

                    <Toggle
                      checked={item.enabled}
                      label={item.label}
                      disabled={effectiveMode === 'active' || busyMode !== 'idle'}
                      onChange={(next) => void handleToggleChecklist(item.id, next)}
                    />
                  </div>

                  {item.id === 'memory' && showTrimPicker && status && (
                    <div className="mt-2 rounded-[4px] border border-[var(--line)] bg-[var(--bg)] p-2">
                      <p className="mb-1.5 text-[12px] text-[var(--muted)]">
                        Only unlocked background apps you tick here are trimmed. Windows may page
                        memory back whenever you switch to them.
                      </p>
                      <div className="max-h-[120px] space-y-1 overflow-y-auto pr-1">
                        {status.trimCandidates.map((cand) => (
                          <label
                            key={cand.exe}
                            className="flex items-center justify-between gap-2 rounded-[4px] px-1.5 py-1 text-[12px] hover:bg-[var(--hover)] cursor-pointer"
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <Checkbox
                                checked={cand.ticked}
                                ariaLabel={`Trim working set for ${cand.name}`}
                                onChange={(c) => void handleToggleTrimApp(cand.exe, c)}
                              />
                              <span className="truncate text-[var(--text)]">{cand.name}</span>
                              <span className="truncate font-mono-num text-[var(--muted)]">
                                {cand.exe}
                              </span>
                            </span>
                            <span className="shrink-0 font-mono-num text-[var(--muted)]">
                              {cand.memoryMb.toLocaleString()} MB
                            </span>
                          </label>
                        ))}
                        {status.trimCandidates.length === 0 && (
                          <p className="text-[12px] text-[var(--muted)]">
                            No unlocked background apps detected.
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              ))}
              {!status && (
                <li className="px-3.5 py-5 text-[12px] text-[var(--muted)]">
                  Detecting power plans, Game Mode, notifications, and live memory…
                </li>
              )}
            </ul>
          </section>

          {/* Optional automation toggles (polling only, notify only) */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex items-center justify-between gap-3 rounded-[6px] border border-[var(--line)] bg-[var(--surface)] px-3 py-2">
              <div className="min-w-0">
                <div className="truncate text-[12px] font-medium text-[var(--text)]">
                  Auto-boost
                </div>
                <div className="truncate text-[12px] text-[var(--muted)]">
                  Polling only; auto-restore
                </div>
              </div>
              <Toggle
                checked={Boolean(status?.settings.autoBoostEnabled)}
                label="Auto-boost on game start"
                onChange={(c) => void handleToggleSetting('autoBoostEnabled', c)}
              />
            </div>

            <div className="flex items-center justify-between gap-3 rounded-[6px] border border-[var(--line)] bg-[var(--surface)] px-3 py-2">
              <div className="min-w-0">
                <div className="truncate text-[12px] font-medium text-[var(--text)]">
                  Smart suggestions
                </div>
                <div className="truncate text-[12px] text-[var(--muted)]">
                  Notify only; never acts
                </div>
              </div>
              <Toggle
                checked={Boolean(status?.settings.smartSuggestionsEnabled)}
                label="Smart suggestions"
                onChange={(c) => void handleToggleSetting('smartSuggestionsEnabled', c)}
              />
            </div>
          </div>

          {/* Live CPU & RAM sparklines */}
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] px-3 py-2">
              <div className="flex items-center justify-between text-[12px]">
                <span className="inline-flex items-center gap-1.5 text-[var(--muted)]">
                  <Cpu size={14} strokeWidth={1.5} /> CPU load
                </span>
                <span className="font-mono-num font-medium text-[var(--text)]">
                  {latestCpu !== null ? `${latestCpu.toFixed(1)}%` : '—'}
                </span>
              </div>
              <div className="mt-1">
                <Sparkline values={cpuSeries} color="var(--info)" max={100} />
              </div>
            </div>
            <div className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] px-3 py-2">
              <div className="flex items-center justify-between text-[12px]">
                <span className="inline-flex items-center gap-1.5 text-[var(--muted)]">
                  <MemoryStick size={14} strokeWidth={1.5} /> RAM used
                </span>
                <span className="font-mono-num font-medium text-[var(--text)]">
                  {latestRamPct !== null ? `${latestRamPct.toFixed(1)}%` : '—'}
                </span>
              </div>
              <div className="mt-1">
                <Sparkline values={ramSeries} color="var(--signal-text)" max={100} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </PageShell>
  );
}
