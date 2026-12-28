import { useEffect, useRef, useState } from 'react';
import type { ArcadeSaveStateDto } from '@shared/ipc';
import { PageShell } from '../components/PageShell';
import { Button, Chip } from '../components/Primitives';

interface RigPart {
  id: string;
  name: string;
  slot: string;
  cost: number;
  ratePerSec: number;
  desc: string;
}

const RIG_PARTS: readonly RigPart[] = [
  {
    id: 'kestrel-b45',
    name: 'Kestrel B45 Board',
    slot: 'Motherboard',
    cost: 15,
    ratePerSec: 1,
    desc: 'Clean VRM traces and steady clocks.',
  },
  {
    id: 'copperline-240',
    name: 'Copperline 240 Loop',
    slot: 'Cooling',
    cost: 45,
    ratePerSec: 3,
    desc: 'Fin-stack radiator tuned for quiet air flow.',
  },
  {
    id: 'quartzcore-s1',
    name: 'QuartzCore S1 Array',
    slot: 'Storage',
    cost: 120,
    ratePerSec: 8,
    desc: 'Low-latency solid-state bench deck.',
  },
  {
    id: 'voltcell-650',
    name: 'VoltCell 650 Unit',
    slot: 'Power',
    cost: 280,
    ratePerSec: 18,
    desc: 'High-efficiency rail stabilizer.',
  },
];

const ACHIEVEMENTS = [
  { id: 'first-tune', label: 'First pass', check: (s: ArcadeSaveStateDto) => s.tuneClicks >= 1 },
  {
    id: 'bench-regular',
    label: '25 bench passes',
    check: (s: ArcadeSaveStateDto) => s.tuneClicks >= 25,
  },
  {
    id: 'first-part',
    label: 'Hardware installed',
    check: (s: ArcadeSaveStateDto) => Object.values(s.parts).some((n) => n > 0),
  },
];

export function ArcadePage() {
  const [state, setState] = useState<ArcadeSaveStateDto | null>(null);

  useEffect(() => {
    let active = true;
    window.boostdeck?.arcade.load().then((s) => {
      if (active && s) setState(s);
    });
    return () => {
      active = false;
    };
  }, []);

  const latestStateRef = useRef<ArcadeSaveStateDto | null>(null);
  const dirtyRef = useRef(false);

  useEffect(() => {
    latestStateRef.current = state;
  }, [state]);

  const passiveRate = state
    ? RIG_PARTS.reduce((sum, p) => sum + (state.parts[p.id] ?? 0) * p.ratePerSec, 0)
    : 0;

  useEffect(() => {
    if (passiveRate <= 0) return;
    const timer = window.setInterval(() => {
      setState((prev) => {
        if (!prev) return prev;
        dirtyRef.current = true;
        return {
          ...prev,
          credits: prev.credits + passiveRate,
          totalEarned: prev.totalEarned + passiveRate,
        };
      });
    }, 1000);
    const saveTimer = window.setInterval(() => {
      if (dirtyRef.current && latestStateRef.current) {
        dirtyRef.current = false;
        void window.boostdeck?.arcade.save(latestStateRef.current);
      }
    }, 10_000);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(saveTimer);
      if (dirtyRef.current && latestStateRef.current) {
        dirtyRef.current = false;
        void window.boostdeck?.arcade.save(latestStateRef.current);
      }
    };
  }, [passiveRate]);

  const persist = (next: ArcadeSaveStateDto) => {
    const unlocked = ACHIEVEMENTS.filter((a) => a.check(next)).map((a) => a.id);
    const merged: ArcadeSaveStateDto = {
      ...next,
      achievements: [...new Set([...next.achievements, ...unlocked])],
    };
    setState(merged);
    void window.boostdeck?.arcade.save(merged);
  };

  if (!state) {
    return (
      <PageShell
        title="Clockwork Bench"
        subtitle="Local-only idle rig builder. No network, no ads, no leaderboard."
      >
        <div className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-6 text-[13px] text-[var(--muted)]">
          Loading local bench progress…
        </div>
      </PageShell>
    );
  }

  const clickGain = 1 + Math.floor(passiveRate * 0.25);

  return (
    <PageShell
      title="Clockwork Bench"
      subtitle="Original local-only idle rig builder. Stored in %APPDATA%/BoostDeck/arcade.json."
    >
      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        {/* Original geometric SVG bench */}
        <section className="flex flex-col items-center rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-5 text-center">
          <svg
            viewBox="0 0 220 140"
            className="h-32 w-52"
            aria-label="Clockwork Bench rig illustration"
          >
            <rect
              x="20"
              y="14"
              width="180"
              height="112"
              rx="8"
              fill="var(--bg)"
              stroke="var(--line-strong)"
              strokeWidth="2"
            />
            <rect
              x="34"
              y="28"
              width="90"
              height="84"
              rx="4"
              fill="var(--raised)"
              stroke="var(--line)"
              strokeWidth="1.5"
            />
            <rect
              x="46"
              y="42"
              width="32"
              height="32"
              rx="3"
              fill="var(--surface)"
              stroke="var(--signal)"
              strokeWidth="1.5"
            />
            <circle
              cx="158"
              cy="52"
              r="20"
              fill="none"
              stroke="var(--line-strong)"
              strokeWidth="2"
            />
            <circle
              cx="158"
              cy="52"
              r="8"
              fill="var(--signal-soft)"
              stroke="var(--signal)"
              strokeWidth="1.5"
            />
            <rect
              x="138"
              y="84"
              width="44"
              height="26"
              rx="3"
              fill="var(--raised)"
              stroke="var(--line-strong)"
              strokeWidth="1.5"
            />
            <line x1="146" y1="97" x2="174" y2="97" stroke="var(--info)" strokeWidth="2" />
          </svg>
          <p className="mt-2 font-mono-num text-[26px] font-semibold text-[var(--text)]">
            {Math.floor(state.credits)}{' '}
            <span className="text-[13px] font-normal text-[var(--muted)]">BC</span>
          </p>
          <p className="font-mono-num text-[12px] text-[var(--muted)]">
            +{passiveRate}/s passive · +{clickGain} per tune pass
          </p>
          <Button
            size="md"
            variant="primary"
            className="mt-4 w-full"
            onClick={() =>
              persist({
                ...state,
                credits: state.credits + clickGain,
                totalEarned: state.totalEarned + clickGain,
                tuneClicks: state.tuneClicks + 1,
                dailyTunes: state.dailyTunes + 1,
              })
            }
          >
            Run tune pass
          </Button>
          <div className="mt-4 w-full border-t border-[var(--line)] pt-3 text-left">
            <p className="text-[12px] font-medium text-[var(--muted)]">
              Daily goal: {Math.min(10, state.dailyTunes)} / 10 tune passes
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {ACHIEVEMENTS.map((a) => (
                <Chip key={a.id} tone={state.achievements.includes(a.id) ? 'signal' : 'neutral'}>
                  {a.label}
                </Chip>
              ))}
            </div>
          </div>
        </section>

        {/* Original parts shop */}
        <section className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <h2 className="text-[14px] font-semibold text-[var(--text)]">Parts rack</h2>
          <ul className="mt-3 divide-y divide-[var(--line)]">
            {RIG_PARTS.map((part) => {
              const owned = state.parts[part.id] ?? 0;
              const cost = Math.round(part.cost * Math.pow(1.25, owned));
              return (
                <li
                  key={part.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-medium text-[var(--text)]">
                        {part.name}
                      </span>
                      <Chip tone="neutral">{part.slot}</Chip>
                      <span className="font-mono-num text-[12px] text-[var(--muted)]">
                        x{owned} · +{part.ratePerSec}/s
                      </span>
                    </div>
                    <p className="mt-0.5 text-[12px] text-[var(--muted)]">{part.desc}</p>
                  </div>
                  <Button
                    size="sm"
                    variant={state.credits >= cost ? 'primary' : 'secondary'}
                    disabled={state.credits < cost}
                    onClick={() =>
                      persist({
                        ...state,
                        credits: state.credits - cost,
                        parts: { ...state.parts, [part.id]: owned + 1 },
                      })
                    }
                  >
                    {cost} BC
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </PageShell>
  );
}
