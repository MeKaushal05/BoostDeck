import path from 'node:path';
import { getDefaultPrivacyGuard, type PrivacyGuard } from './privacyGuard';

export interface ArcadeSaveState {
  schemaVersion: 1;
  credits: number;
  totalEarned: number;
  tuneClicks: number;
  parts: Record<string, number>;
  dailyDate: string;
  dailyTunes: number;
  achievements: string[];
}

export function getDefaultArcadePath(): string {
  const appData = process.env.APPDATA;
  if (!appData) {
    throw new Error('APPDATA environment variable is not set.');
  }
  return path.join(appData, 'BoostDeck', 'arcade.json');
}

export function createEmptyArcadeState(
  todayIso = new Date().toISOString().slice(0, 10),
): ArcadeSaveState {
  return {
    schemaVersion: 1,
    credits: 0,
    totalEarned: 0,
    tuneClicks: 0,
    parts: {},
    dailyDate: todayIso,
    dailyTunes: 0,
    achievements: [],
  };
}

function clampCount(raw: unknown, max = 1_000_000_000): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(max, Math.floor(n));
}

function sanitizeArcadeState(raw: unknown, todayIso: string): ArcadeSaveState {
  if (!raw || typeof raw !== 'object') {
    return createEmptyArcadeState(todayIso);
  }
  const parsed = raw as Partial<ArcadeSaveState>;
  const parts: Record<string, number> = {};
  if (parsed.parts && typeof parsed.parts === 'object' && !Array.isArray(parsed.parts)) {
    for (const [key, val] of Object.entries(parsed.parts).slice(0, 32)) {
      if (typeof key === 'string' && /^[a-z0-9-]{1,48}$/.test(key)) {
        parts[key] = clampCount(val, 10_000);
      }
    }
  }
  const dailyDate =
    typeof parsed.dailyDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.dailyDate)
      ? parsed.dailyDate
      : todayIso;
  const sameDay = dailyDate === todayIso;
  const achievements = Array.isArray(parsed.achievements)
    ? [
        ...new Set(
          parsed.achievements
            .filter((x): x is string => typeof x === 'string' && /^[a-z0-9-]{1,48}$/.test(x))
            .slice(0, 32),
        ),
      ]
    : [];
  return {
    schemaVersion: 1,
    credits: clampCount(parsed.credits),
    totalEarned: clampCount(parsed.totalEarned),
    tuneClicks: clampCount(parsed.tuneClicks),
    parts,
    dailyDate: todayIso,
    dailyTunes: sameDay ? clampCount(parsed.dailyTunes) : 0,
    achievements,
  };
}

export function createArcadeStore(options: { filePath?: string; guard?: PrivacyGuard } = {}) {
  const filePath = options.filePath ?? getDefaultArcadePath();
  const guard = options.guard ?? getDefaultPrivacyGuard();

  return {
    async load(): Promise<ArcadeSaveState> {
      const today = new Date().toISOString().slice(0, 10);
      try {
        const raw = await guard.readFile(filePath, 'utf8');
        const parsed = JSON.parse(raw.replace(/^\uFEFF/, '')) as Partial<ArcadeSaveState>;
        if (parsed && parsed.schemaVersion === 1 && typeof parsed.credits === 'number') {
          return sanitizeArcadeState(parsed, today);
        }
      } catch {
        // Fresh local save
      }
      return createEmptyArcadeState(today);
    },
    async save(state: ArcadeSaveState): Promise<ArcadeSaveState> {
      const today = new Date().toISOString().slice(0, 10);
      const safe = sanitizeArcadeState(state, today);
      await guard.writeFile(filePath, JSON.stringify(safe, null, 2) + '\n', {
        ensureParentDir: true,
      });
      return safe;
    },
  };
}
