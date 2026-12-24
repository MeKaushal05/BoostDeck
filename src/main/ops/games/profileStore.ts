import path from 'node:path';
import { getDefaultPrivacyGuard, type PrivacyGuard } from '../privacyGuard';
import { validateExeName } from '../registry';
import {
  sanitizeLaunchArgs,
  type DetectedGame,
  type GamePriorityLevel,
  type GameProfileRecord,
  type GamesStoreFile,
} from './types';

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

export function createGamesProfileStore(
  options: { filePath?: string; guard?: PrivacyGuard } = {},
): GamesProfileStore {
  const filePath = options.filePath ?? getDefaultGamesPath();
  const guard = options.guard ?? getDefaultPrivacyGuard();

  const load = async (): Promise<GamesStoreFile> => {
    try {
      const raw = await guard.readFile(filePath, 'utf8');
      const parsed = JSON.parse(raw.replace(/^\uFEFF/, '')) as Partial<GamesStoreFile>;
      if (
        parsed &&
        parsed.schemaVersion === 1 &&
        parsed.profiles &&
        typeof parsed.profiles === 'object'
      ) {
        return {
          schemaVersion: 1,
          profiles: parsed.profiles as Record<string, GameProfileRecord>,
          hiddenIds: Array.isArray(parsed.hiddenIds)
            ? parsed.hiddenIds.filter((x): x is string => typeof x === 'string')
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
