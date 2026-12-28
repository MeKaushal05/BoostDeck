import path from 'node:path';
import { getDefaultPrivacyGuard, type PrivacyGuard } from '../privacyGuard';
import { validateExeName } from '../registry';
import {
  isAllowedLauncherUri,
  sanitizeLaunchArgs,
  type DetectedGame,
  type GamePriorityLevel,
  type GameProfileRecord,
  type GamesStoreFile,
} from './types';

const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_GAMES_STORE_BYTES = 2 * 1024 * 1024;
const VALID_PRIORITIES = new Set<string>(['normal', 'above-normal', 'high']);

export function getDefaultGamesPath(): string {
  const appData = process.env.APPDATA;
  if (!appData) {
    throw new Error('APPDATA environment variable is not set.');
  }
  return path.join(appData, 'BoostDeck', 'games.json');
}

export interface GamesProfileStore {
  readonly filePath: string;
  load(): Promise<GamesStoreFile>;
  upsertProfile(
    id: string,
    patch: Partial<Omit<GameProfileRecord, 'id'>>,
    fallback?: DetectedGame,
  ): Promise<GameProfileRecord>;
  addManualGame(input: {
    name: string;
    exePath: string;
    priority?: GamePriorityLevel;
    launchArgs?: string;
  }): Promise<GameProfileRecord>;
  removeManualGame(id: string): Promise<boolean>;
  setHidden(id: string, hidden: boolean): Promise<GamesStoreFile>;
  saveOrder(orderedIds: readonly string[]): Promise<GamesStoreFile>;
}

function sanitizeLoadedProfile(key: string, raw: unknown): GameProfileRecord | null {
  if (RESERVED_KEYS.has(key) || !raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.name !== 'string' || !r.name.trim()) return null;
  const priority: GamePriorityLevel =
    typeof r.priority === 'string' && VALID_PRIORITIES.has(r.priority)
      ? (r.priority as GamePriorityLevel)
      : 'normal';
  let launchArgs: string | undefined;
  if (typeof r.launchArgs === 'string') {
    try {
      launchArgs = sanitizeLaunchArgs(r.launchArgs);
    } catch {
      launchArgs = undefined;
    }
  }
  const launchUri =
    typeof r.launchUri === 'string' && isAllowedLauncherUri(r.launchUri) ? r.launchUri : undefined;
  const verifyUri =
    typeof r.verifyUri === 'string' && isAllowedLauncherUri(r.verifyUri) ? r.verifyUri : undefined;
  const exePath =
    typeof r.exePath === 'string' &&
    r.exePath.toLowerCase().endsWith('.exe') &&
    !/["\0\r\n]/.test(r.exePath) &&
    !r.exePath.includes('..')
      ? r.exePath
      : undefined;
  const exeName =
    typeof r.exeName === 'string' && r.exeName.toLowerCase().endsWith('.exe')
      ? r.exeName
      : undefined;

  return {
    id: key,
    name: r.name.trim().slice(0, 120),
    launcher:
      typeof r.launcher === 'string' ? (r.launcher as GameProfileRecord['launcher']) : 'manual',
    launcherAppId: typeof r.launcherAppId === 'string' ? r.launcherAppId.slice(0, 120) : undefined,
    installDir: typeof r.installDir === 'string' ? r.installDir.slice(0, 400) : '',
    exePath,
    exeName,
    launchUri,
    verifyUri,
    launchArgs,
    priority,
    boostOnLaunch: r.boostOnLaunch === true,
    smartBalance: r.smartBalance === true,
    pinned: r.pinned === true,
    sortOrder:
      typeof r.sortOrder === 'number' && Number.isFinite(r.sortOrder)
        ? Math.floor(r.sortOrder)
        : 9999,
    antiCheatHint: r.antiCheatHint === true,
    antiCheatReason:
      typeof r.antiCheatReason === 'string' ? r.antiCheatReason.slice(0, 240) : undefined,
    isManual: r.isManual === true,
  };
}

export function createGamesProfileStore(
  options: { filePath?: string; guard?: PrivacyGuard } = {},
): GamesProfileStore {
  const filePath = options.filePath ?? getDefaultGamesPath();
  const guard = options.guard ?? getDefaultPrivacyGuard();

  const load = async (): Promise<GamesStoreFile> => {
    try {
      const st = await guard.lstatEntry(filePath);
      if (!st || !st.isFile || st.isSymbolicLink || st.size > MAX_GAMES_STORE_BYTES) {
        return { schemaVersion: 1, profiles: {}, hiddenIds: [] };
      }
      const raw = await guard.readFile(filePath, 'utf8');
      const parsed = JSON.parse(raw.replace(/^\uFEFF/, '')) as Partial<GamesStoreFile>;
      if (
        parsed &&
        parsed.schemaVersion === 1 &&
        parsed.profiles &&
        typeof parsed.profiles === 'object' &&
        !Array.isArray(parsed.profiles)
      ) {
        const cleanProfiles: Record<string, GameProfileRecord> = {};
        for (const [k, v] of Object.entries(parsed.profiles).slice(0, 1000)) {
          const clean = sanitizeLoadedProfile(k, v);
          if (clean) cleanProfiles[k] = clean;
        }
        return {
          schemaVersion: 1,
          profiles: cleanProfiles,
          hiddenIds: Array.isArray(parsed.hiddenIds)
            ? parsed.hiddenIds.filter((x): x is string => typeof x === 'string').slice(0, 1000)
            : [],
        };
      }
    } catch {
      // Missing or malformed file initializes empty store cleanly.
    }
    return { schemaVersion: 1, profiles: {}, hiddenIds: [] };
  };

  const save = async (data: GamesStoreFile): Promise<GamesStoreFile> => {
    await guard.writeFile(filePath, JSON.stringify(data, null, 2) + '\n', {
      ensureParentDir: true,
    });
    return data;
  };

  const upsertProfile: GamesProfileStore['upsertProfile'] = async (id, patch, fallback) => {
    const store = await load();
    const existing = store.profiles[id];
    const nextArgs =
      patch.launchArgs !== undefined ? sanitizeLaunchArgs(patch.launchArgs) : existing?.launchArgs;
    const base: GameProfileRecord = existing ?? {
      id,
      name: fallback?.name ?? id,
      launcher: fallback?.launcher ?? 'manual',
      launcherAppId: fallback?.launcherAppId,
      installDir: fallback?.installDir ?? '',
      exePath: fallback?.exePath,
      exeName: fallback?.exeName,
      launchUri: fallback?.launchUri,
      verifyUri: fallback?.verifyUri,
      priority: 'normal',
      boostOnLaunch: false,
      smartBalance: false,
      pinned: false,
      sortOrder: Object.keys(store.profiles).length,
      antiCheatHint: fallback?.antiCheatHint ?? false,
      antiCheatReason: fallback?.antiCheatReason,
      isManual: fallback?.isManual ?? false,
    };

    const merged: GameProfileRecord = {
      ...base,
      ...patch,
      id,
      launchArgs: nextArgs,
    };
    store.profiles[id] = merged;
    await save(store);
    return merged;
  };

  const addManualGame: GamesProfileStore['addManualGame'] = async (input) => {
    const trimmedName = input.name.trim();
    if (!trimmedName) {
      throw new Error('Game name is required.');
    }
    const exePath = path.resolve(input.exePath);
    const safeCheck = await guard.checkPath(exePath, 'read');
    if (!safeCheck.allowed) {
      throw new Error(safeCheck.reason ?? 'Selected executable path is blocked by privacy guard.');
    }
    const exeName = path.basename(exePath);
    validateExeName(exeName);

    const st = await guard.lstatEntry(exePath);
    if (!st || !st.isFile || st.isSymbolicLink) {
      throw new Error('Selected path must be an existing executable file (not a link).');
    }

    const store = await load();
    const id = `manual:${exePath.toLowerCase()}`;
    const record: GameProfileRecord = {
      id,
      name: trimmedName,
      launcher: 'manual',
      installDir: path.dirname(exePath),
      exePath,
      exeName,
      launchArgs: sanitizeLaunchArgs(input.launchArgs),
      priority: input.priority ?? 'normal',
      boostOnLaunch: false,
      smartBalance: false,
      pinned: false,
      sortOrder: Object.keys(store.profiles).length,
      antiCheatHint: false,
      isManual: true,
    };
    store.profiles[id] = record;
    await save(store);
    return record;
  };

  const removeManualGame: GamesProfileStore['removeManualGame'] = async (id) => {
    const store = await load();
    const entry = store.profiles[id];
    if (!entry || !entry.isManual) return false;
    delete store.profiles[id];
    await save(store);
    return true;
  };

  const setHidden: GamesProfileStore['setHidden'] = async (id, hidden) => {
    const store = await load();
    const set = new Set(store.hiddenIds);
    if (hidden) set.add(id);
    else set.delete(id);
    store.hiddenIds = [...set];
    return save(store);
  };

  const saveOrder: GamesProfileStore['saveOrder'] = async (orderedIds) => {
    const store = await load();
    orderedIds.forEach((id, idx) => {
      if (store.profiles[id]) {
        store.profiles[id].sortOrder = idx;
      }
    });
    return save(store);
  };

  return {
    filePath,
    load,
    upsertProfile,
    addManualGame,
    removeManualGame,
    setHidden,
    saveOrder,
  };
}
