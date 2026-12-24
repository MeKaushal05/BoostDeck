import { detectActiveGameExes } from '../background/processes';
import type { SettingsStore } from '../settings';
import type { BoostEngine } from './boostEngine';

export interface AutoBoostWatcherOptions {
  engine: BoostEngine;
  settingsStore: SettingsStore;
  intervalMs?: number;
  detectGamesFn?: () => Promise<string[]>;
  onEvent?: (event: { type: 'auto-boosted' | 'auto-restored'; gameExe: string }) => void;
}

export interface AutoBoostWatcher {
  start(): void;
  stop(): void;
  pollOnce(): Promise<void>;
}

/**
 * Optional interval-based game detector using process-list polling only.
 * Never injects into, hooks, or inspects game process memory.
 */
export function createAutoBoostWatcher(options: AutoBoostWatcherOptions): AutoBoostWatcher {
  const intervalMs = options.intervalMs ?? 5000;
  const detectGames = options.detectGamesFn ?? detectActiveGameExes;
  let timer: NodeJS.Timeout | null = null;
  let activeAutoGame: string | null = null;
  let polling = false;

  const pollOnce = async (): Promise<void> => {
    if (polling) return;
    polling = true;
    try {
      const settings = await options.settingsStore.load();
      if (!settings.autoBoostEnabled) {
        activeAutoGame = null;
        return;
      }

      const games = await detectGames();
      const session = await options.engine.getActiveSession();

      if (games.length > 0 && !session?.active) {
        const gameExe = games[0];
        const res = await options.engine.applyBoost('auto-game', gameExe);
        if (res.status === 'active') {
          activeAutoGame = gameExe;
          options.onEvent?.({ type: 'auto-boosted', gameExe });
        }
      } else if (games.length === 0 && session?.active && session.trigger === 'auto-game') {
        const lastGame = activeAutoGame ?? session.triggerGameExe ?? 'game';
        const res = await options.engine.restoreEverything();
        if (res.status === 'restored') {
          activeAutoGame = null;
          options.onEvent?.({ type: 'auto-restored', gameExe: lastGame });
        }
      }
    } finally {
      polling = false;
    }
  };

  const start = () => {
    if (timer) return;
    timer = setInterval(() => {
      void pollOnce();
    }, intervalMs);
  };

  const stop = () => {
    if (!timer) return;
    clearInterval(timer);
    timer = null;
  };

  return { start, stop, pollOnce };
}
