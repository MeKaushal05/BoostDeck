import si from 'systeminformation';
import { detectActiveGameExes } from '../background/processes';
import type { SettingsStore } from '../settings';

export interface SmartSuggestion {
  title: string;
  body: string;
  ramUsedPct: number;
  gameExe: string;
}

export interface SmartSuggestionsOptions {
  settingsStore: SettingsStore;
  notify: (suggestion: SmartSuggestion) => void;
  thresholdPct?: number;
  cooldownMs?: number;
  intervalMs?: number;
  detectGamesFn?: () => Promise<string[]>;
  getRamUsedPctFn?: () => Promise<number>;
}

export interface SmartSuggestionsWatcher {
  start(): void;
  stop(): void;
  checkOnce(): Promise<SmartSuggestion | null>;
}

/**
 * Sends a gentle notification when RAM usage is high while gaming.
 * Never closes, slows, or modifies anything automatically.
 */
export function createSmartSuggestionsWatcher(
  options: SmartSuggestionsOptions,
): SmartSuggestionsWatcher {
  const thresholdPct = options.thresholdPct ?? 88;
  const cooldownMs = options.cooldownMs ?? 15 * 60 * 1000;
  const intervalMs = options.intervalMs ?? 30_000;
  const detectGames = options.detectGamesFn ?? detectActiveGameExes;
  const getRamUsedPct =
    options.getRamUsedPctFn ??
    (async () => {
      const mem = await si.mem();
      return mem.total > 0 ? ((mem.total - mem.available) / mem.total) * 100 : 0;
    });

  let timer: NodeJS.Timeout | null = null;
  let lastNotifiedAt = 0;

  const checkOnce = async (): Promise<SmartSuggestion | null> => {
    const settings = await options.settingsStore.load();
    if (!settings.smartSuggestionsEnabled) return null;

    const games = await detectGames();
    if (games.length === 0) return null;

    const ramUsedPct = Math.round(await getRamUsedPct());
    if (ramUsedPct < thresholdPct) return null;

    const now = Date.now();
    if (lastNotifiedAt > 0 && now - lastNotifiedAt < cooldownMs) return null;

    lastNotifiedAt = now;
    const suggestion: SmartSuggestion = {
      title: 'High memory usage while gaming',
      body: `RAM is ${ramUsedPct}% used while ${games[0]} is running. Review background apps?`,
      ramUsedPct,
      gameExe: games[0],
    };
    options.notify(suggestion);
    return suggestion;
  };

  const start = () => {
    if (timer) return;
    timer = setInterval(() => {
      void checkOnce();
    }, intervalMs);
  };

  const stop = () => {
    if (!timer) return;
    clearInterval(timer);
    timer = null;
  };

  const unsubscribe = options.settingsStore.subscribe((settings) => {
    if (settings.smartSuggestionsEnabled) {
      start();
    } else {
      stop();
    }
  });

  const initAndStart = () => {
    void options.settingsStore
      .load()
      .then((settings) => {
        if (settings.smartSuggestionsEnabled) start();
      })
      .catch(() => undefined);
  };

  return {
    start: initAndStart,
    stop: () => {
      unsubscribe();
      stop();
    },
    checkOnce,
  };
}
