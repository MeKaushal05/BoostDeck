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

export function createArcadeStore(options: { filePath?: string; guard?: PrivacyGuard } = {}) {
  const filePath = options.filePath ?? getDefaultArcadePath();
  const guard = options.guard ?? getDefaultPrivacyGuard();

  return {
    async load(): Promise<ArcadeSaveState> {
      try {
        const raw = await guard.readFile(filePath, 'utf8');
        const parsed = JSON.parse(raw.replace(/^\uFEFF/, '')) as Partial<ArcadeSaveState>;
        if (parsed && parsed.schemaVersion === 1 && typeof parsed.credits === 'number') {
          const today = new Date().toISOString().slice(0, 10);
          const sameDay = parsed.dailyDate === today;
          return {
            schemaVersion: 1,
            credits: Math.max(0, parsed.credits),
            totalEarned: Math.max(0, Number(parsed.totalEarned ?? 0)),
            tuneClicks: Math.max(0, Math.floor(Number(parsed.tuneClicks ?? 0))),
            parts: parsed.parts && typeof parsed.parts === 'object' ? parsed.parts : {},
            dailyDate: today,
            dailyTunes: sameDay ? Math.max(0, Math.floor(Number(parsed.dailyTunes ?? 0))) : 0,
            achievements: Array.isArray(parsed.achievements)
              ? parsed.achievements.filter((x): x is string => typeof x === 'string')
              : [],
          };
        }
      } catch {
        // Fresh local save
      }
      return createEmptyArcadeState();
    },
    async save(state: ArcadeSaveState): Promise<ArcadeSaveState> {
      await guard.writeFile(filePath, JSON.stringify(state, null, 2) + '\n', {
        ensureParentDir: true,
      });
      return state;
    },
  };
}
