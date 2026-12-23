import { useEffect, useRef, useState } from 'react';
import {
  BellOff,
  ChevronsLeftRight,
  Cpu,
  Layers,
  MemoryStick,
  Power,
  RotateCcw,
  Sliders,
} from 'lucide-react';
import { PageShell } from '../components/PageShell';
import { Button, Chip, Toggle } from '../components/Primitives';
import { IS_DEV_UI } from '../utils/devFlags';
import { SAMPLE_BOOST_CHECKLIST, type BoostChecklistItem } from './sampleData';

type BoostMode = 'idle' | 'applying' | 'active';

interface BoostPreviewProps {
  initialState?: BoostMode;
}

const TOTAL_RAM_GB = 16.0;
const BASE_FREE_GB = 6.4;
const BOOSTED_FREE_GB = 8.1;
const BASE_BG_APPS = 13;
const BOOSTED_BG_APPS = 9;

// 12-point realistic sparkline history (non-round)
const CPU_SERIES = [18, 22, 19, 25, 29, 24, 21, 17, 16, 15, 18, 14];
const RAM_SERIES = [60, 60, 59, 61, 60, 60, 54, 51, 50, 49, 49, 49];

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
  const points = values
    .map((v, i) => {
      const x = (i / Math.max(1, values.length - 1)) * width;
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

function formatTimer(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  return [hrs, mins, secs].map((n) => String(n).padStart(2, '0')).join(':');
}

export function BoostPreview({ initialState = 'idle' }: BoostPreviewProps) {
  const [mode, setMode] = useState<BoostMode>(initialState);
  const [checklist, setChecklist] = useState<BoostChecklistItem[]>(SAMPLE_BOOST_CHECKLIST);
  const [holdProgress, setHoldProgress] = useState(initialState === 'active' ? 1 : 0);
  const [sessionSec, setSessionSec] = useState(initialState === 'active' ? 874 : 0);
  const [comparePct, setComparePct] = useState(50);

  const rafRef = useRef<number | null>(null);
  const holdStartRef = useRef<number | null>(null);
  const applyTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    if (mode !== 'active') return;
    const id = window.setInterval(() => {
      setSessionSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [mode]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      if (applyTimeoutRef.current !== null) window.clearTimeout(applyTimeoutRef.current);
    };
  }, []);

  const stopHold = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    holdStartRef.current = null;
    if (mode === 'idle') {
      setHoldProgress(0);
    }
  };

  const startHold = () => {
    if (mode !== 'idle') return;
    holdStartRef.current = performance.now();
    const durationMs = 650;
    const tick = (now: number) => {
      if (holdStartRef.current === null) return;
      const pct = Math.min(1, (now - holdStartRef.current) / durationMs);
      setHoldProgress(pct);
      if (pct >= 1) {
        holdStartRef.current = null;
        setMode('applying');
        applyTimeoutRef.current = window.setTimeout(() => {
          setMode('active');
          setSessionSec(0);
        }, 420);
      } else {
        rafRef.current = requestAnimationFrame(tick);
      }
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  const handleRestore = () => {
    if (applyTimeoutRef.current !== null) window.clearTimeout(applyTimeoutRef.current);
    setMode('idle');
    setHoldProgress(0);
    setSessionSec(0);
  };

  const enabledCount = checklist.filter((i) => i.enabled).length;
  const freeRamGb = mode === 'active' ? BOOSTED_FREE_GB : BASE_FREE_GB;
  const bgApps = mode === 'active' ? BOOSTED_BG_APPS : BASE_BG_APPS;

  // Ring geometry (224px outer SVG balanced with stat tiles and right column)
  const ringRadius = 92;
  const circumference = 2 * Math.PI * ringRadius;
  const ringFill = mode === 'active' ? 1 : mode === 'applying' ? 0.92 : holdProgress;
  const dashOffset = circumference * (1 - ringFill);
  const ticks = Array.from({ length: 36 }, (_, i) => i * 10);

  // Before/After memory breakdown (sums cleanly to 16.0 GB)
  const beforeSegments = { os: 3.6, game: 4.1, bg: 1.9, free: 6.4 };
  const afterSegments = { os: 3.5, game: 4.1, bg: 0.3, free: 8.1 };
  const pct = (gb: number) => (gb / TOTAL_RAM_GB) * 100;

  const iconForItem = (id: string) => {
    if (id === 'power') return <Power size={15} strokeWidth={1.5} />;
    if (id === 'gamemode') return <Sliders size={15} strokeWidth={1.5} />;
    if (id === 'notifications') return <BellOff size={15} strokeWidth={1.5} />;
    if (id === 'standby') return <MemoryStick size={15} strokeWidth={1.5} />;
    return <Layers size={15} strokeWidth={1.5} />;
  };

  return (
    <PageShell
      title="Boost"
      subtitle="Session control using your checklist and saved background rules. Sample data until Phase 3."
      actions={
        IS_DEV_UI ? (
          <div
            className="inline-flex rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-0.5"
            role="group"
            aria-label="Dev state switcher"
          >
            {(['idle', 'applying', 'active'] as BoostMode[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  setMode(s);
                  setHoldProgress(s === 'active' ? 1 : s === 'applying' ? 0.92 : 0);
                  setSessionSec(s === 'active' ? 874 : 0);
                }}
                className={`rounded-[4px] px-2.5 py-1 text-[12px] font-medium capitalize transition-colors cursor-pointer ${
                  mode === s
                    ? 'bg-[var(--raised)] text-[var(--text)]'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        ) : undefined
      }
      footer={
        <p className="text-[12px] text-[var(--muted)]">
          Honest note: FPS gains from closing idle apps are often small. BoostDeck measures free RAM
          and background app counts — never fabricated percentages.
        </p>
      }
    >
      {/* Balanced 2-column grid (no dead vertical stretching) */}
      <div className="grid grid-cols-1 items-start gap-4 min-[900px]:grid-cols-12">
        {/* Left focal instrument bay */}
        <section className="flex flex-col items-center gap-4 rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-4 min-[900px]:col-span-5">
          <div className="flex w-full items-center justify-between text-[12px]">
            <span className="font-display text-[13px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
              Session Ring
            </span>
            <Chip tone={mode === 'active' ? 'signal' : mode === 'applying' ? 'warning' : 'neutral'}>
              {mode === 'active' ? 'Active' : mode === 'applying' ? 'Applying' : 'Idle'}
            </Chip>
          </div>

          <div className="relative flex items-center justify-center py-1">
            <svg
              width="224"
              height="224"
              viewBox="0 0 224 224"
              className={`transition-[filter] duration-200 ${mode === 'active' ? 'boost-ring-active' : ''}`}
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
                stroke={mode === 'applying' ? 'var(--warning)' : 'var(--signal)'}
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
                if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) startHold();
              }}
              onKeyUp={(e) => {
                if (e.key === ' ' || e.key === 'Enter') stopHold();
              }}
              onClick={() => {
                if (mode === 'active') handleRestore();
              }}
              disabled={mode === 'applying' || enabledCount === 0}
              aria-label={
                mode === 'active' ? 'Restore previous settings' : 'Hold to apply boost checklist'
              }
              className="absolute flex h-[156px] w-[156px] flex-col items-center justify-center rounded-full border border-[var(--line)] bg-[var(--bg)] text-center transition-colors hover:bg-[var(--raised)] cursor-pointer select-none disabled:cursor-wait"
            >
              {mode === 'idle' && (
                <>
                  <span className="font-display text-[28px] font-semibold tracking-[0.04em] text-[var(--text)]">
                    BOOST
                  </span>
                  <span className="mt-1 text-[12px] text-[var(--muted)]">
                    {holdProgress > 0 ? 'Keep holding…' : 'Hold to apply'}
                  </span>
                  <span className="mt-2 font-mono-num text-[12px] font-medium text-[var(--signal-text)]">
                    {enabledCount} of {checklist.length} items
                  </span>
                </>
              )}
              {mode === 'applying' && (
                <>
                  <span className="font-display text-[20px] font-semibold tracking-[0.03em] text-[var(--warning)]">
                    APPLYING
                  </span>
                  <span className="mt-1 text-[12px] text-[var(--muted)]">Journaling first…</span>
                </>
              )}
              {mode === 'active' && (
                <>
                  <span className="font-display text-[14px] font-semibold uppercase tracking-[0.08em] text-[var(--signal-text)]">
                    Boost Active
                  </span>
                  <span className="mt-1 font-mono-num text-[24px] font-semibold text-[var(--text)]">
                    {formatTimer(sessionSec)}
                  </span>
                  <span className="mt-1 text-[12px] text-[var(--muted)]">Click to restore</span>
                </>
              )}
            </button>
          </div>

          <div className="w-full space-y-2.5">
            <div className="grid grid-cols-2 divide-x divide-[var(--line)] rounded-[6px] border border-[var(--line)] bg-[var(--bg)]">
              <div className="px-3 py-2.5 text-center">
                <div className="text-[12px] text-[var(--muted)]">Free RAM</div>
                <div className="mt-0.5 flex items-baseline justify-center gap-1.5 font-mono-num">
                  <span className="text-[18px] font-semibold text-[var(--text)]">
                    {freeRamGb.toFixed(1)} GB
                  </span>
                  {mode === 'active' && (
                    <span className="text-[12px] font-medium text-[var(--signal-text)]">+1.7</span>
                  )}
                </div>
              </div>
              <div className="px-3 py-2.5 text-center">
                <div className="text-[12px] text-[var(--muted)]">Background apps</div>
                <div className="mt-0.5 flex items-baseline justify-center gap-1.5 font-mono-num">
                  <span className="text-[18px] font-semibold text-[var(--text)]">{bgApps}</span>
                  {mode === 'active' && (
                    <span className="text-[12px] font-medium text-[var(--signal-text)]">−4</span>
                  )}
                </div>
              </div>
            </div>

            <Button
              variant={mode === 'active' ? 'primary' : 'secondary'}
              size="sm"
              className="w-full"
              leadingIcon={<RotateCcw size={14} strokeWidth={1.5} />}
              onClick={handleRestore}
              disabled={mode === 'idle'}
            >
              Restore everything
            </Button>
          </div>
        </section>

        {/* Right column: memory comparison bar, content-fitted checklist, sparklines */}
        <div className="flex min-w-0 flex-col gap-3 min-[900px]:col-span-7">
          {/* Before / After RAM comparison bar */}
          <section className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-[13px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
                Before / After Memory (16.0 GB)
              </h2>
              <span className="font-mono-num text-[12px] text-[var(--text-secondary)]">
                {BASE_FREE_GB.toFixed(1)} → {BOOSTED_FREE_GB.toFixed(1)} GB free
              </span>
            </div>

            <div className="mt-2 flex items-center justify-between text-[12px] text-[var(--muted)]">
              <span>Before boost</span>
              <span>After boost</span>
            </div>

            <div className="relative mt-1 h-7 overflow-visible select-none">
              <div className="relative h-7 overflow-hidden rounded-[4px] border border-[var(--line)] bg-[var(--bg)]">
                {/* After layer (base) */}
                <div className="absolute inset-0 flex">
                  <div
                    style={{ width: `${pct(afterSegments.os)}%` }}
                    className="h-full bg-[#4B5563]"
                    title="System / other (after: 3.5 GB)"
                  />
                  <div
                    style={{ width: `${pct(afterSegments.game)}%` }}
                    className="h-full bg-[var(--info)]"
                    title="Active game (4.1 GB)"
                  />
                  <div
                    style={{ width: `${pct(afterSegments.bg)}%` }}
                    className="h-full bg-[var(--warning)]"
                    title="Background apps (after: 0.3 GB)"
                  />
                  <div
                    style={{ width: `${pct(afterSegments.free)}%` }}
                    className="h-full bg-[var(--signal)]"
                    title="Free RAM (after: 8.1 GB)"
                  />
                </div>
                {/* Before layer (clipped left of split handle) */}
                <div
                  className="absolute inset-0 flex"
                  style={{ clipPath: `inset(0 ${100 - comparePct}% 0 0)` }}
                >
                  <div
                    style={{ width: `${pct(beforeSegments.os)}%` }}
                    className="h-full bg-[#374151]"
                  />
                  <div
                    style={{ width: `${pct(beforeSegments.game)}%` }}
                    className="h-full bg-[var(--info)]/70"
                  />
                  <div
                    style={{ width: `${pct(beforeSegments.bg)}%` }}
                    className="h-full bg-[var(--warning)]/85"
                  />
                  <div
                    style={{ width: `${pct(beforeSegments.free)}%` }}
                    className="h-full bg-[var(--raised)]"
                  />
                </div>
              </div>

              {/* Tactile split handle */}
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
                <span className="font-mono-num">3.6→3.5</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-[2px] bg-[var(--info)]" /> Game{' '}
                <span className="font-mono-num">4.1</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-[2px] bg-[var(--warning)]" /> BG{' '}
                <span className="font-mono-num">1.9→0.3</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-[2px] bg-[var(--signal)] border border-[var(--line-strong)]" />{' '}
                Free <span className="font-mono-num">6.4→8.1</span>
              </span>
            </div>
          </section>

          {/* Checklist (hugs its 5 rows — zero dead space) */}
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
              {checklist.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-[var(--hover)]/60"
                >
                  <span className="shrink-0 text-[var(--muted)]">{iconForItem(item.id)}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[13px] font-medium leading-snug text-[var(--text)]">
                        {item.label}
                      </span>
                      {item.risk === 'medium' && (
                        <Chip tone="warning" className="h-5 shrink-0 px-1.5">
                          Preview
                        </Chip>
                      )}
                    </div>
                    <div className="truncate text-[12px] leading-snug text-[var(--muted)]">
                      <span className="font-mono-num">
                        {item.before} → {item.after}
                      </span>
                      {item.note && <span> · {item.note}</span>}
                    </div>
                  </div>
                  <Toggle
                    checked={item.enabled}
                    label={item.label}
                    onChange={(next) =>
                      setChecklist((prev) =>
                        prev.map((row) => (row.id === item.id ? { ...row, enabled: next } : row)),
                      )
                    }
                  />
                </li>
              ))}
            </ul>
          </section>

          {/* Compact telemetry strip */}
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] px-3 py-2">
              <div className="flex items-center justify-between text-[12px]">
                <span className="inline-flex items-center gap-1.5 text-[var(--muted)]">
                  <Cpu size={14} strokeWidth={1.5} /> CPU load
                </span>
                <span className="font-mono-num font-medium text-[var(--text)]">
                  {mode === 'active' ? '14.2%' : '21.6%'}
                </span>
              </div>
              <div className="mt-1">
                <Sparkline values={CPU_SERIES} color="var(--info)" max={60} />
              </div>
            </div>
            <div className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] px-3 py-2">
              <div className="flex items-center justify-between text-[12px]">
                <span className="inline-flex items-center gap-1.5 text-[var(--muted)]">
                  <MemoryStick size={14} strokeWidth={1.5} /> RAM used
                </span>
                <span className="font-mono-num font-medium text-[var(--text)]">
                  {mode === 'active' ? '49.4%' : '60.0%'}
                </span>
              </div>
              <div className="mt-1">
                <Sparkline values={RAM_SERIES} color="var(--signal-text)" max={100} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </PageShell>
  );
}
