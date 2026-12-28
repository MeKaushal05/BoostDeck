import path from 'node:path';
import type { BoostChecklistPrefsDto, BoostSettingsDto } from '@shared/ipc';
import { getDefaultPrivacyGuard, type PrivacyGuard } from './privacyGuard';

export const DEFAULT_CHECKLIST_PREFS: BoostChecklistPrefsDto = {
  powerPlan: true,
  preferredPowerPlanGuid: null,
  gameMode: true,
  pauseNotifications: true,
  trimMemory: false,
  trimMemoryExes: [],
  applyBackgroundRules: true,
};

export const DEFAULT_SETTINGS: BoostSettingsDto = {
  schemaVersion: 1,
  checklist: DEFAULT_CHECKLIST_PREFS,
  autoBoostEnabled: false,
  smartSuggestionsEnabled: false,
  minimizeToTray: true,
};

export function getDefaultSettingsPath(): string {
  const appData = process.env.APPDATA;
  if (!appData) {
    throw new Error('APPDATA environment variable is not set.');
  }
  return path.join(appData, 'BoostDeck', 'settings.json');
}

export interface SettingsStore {
  readonly filePath: string;
  load(): Promise<BoostSettingsDto>;
  update(patch: Partial<Omit<BoostSettingsDto, 'schemaVersion'>>): Promise<BoostSettingsDto>;
  updateChecklist(patch: Partial<BoostChecklistPrefsDto>): Promise<BoostSettingsDto>;
  subscribe(listener: (settings: BoostSettingsDto) => void): () => void;
}

const POWER_GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sanitizeChecklist(
  current: BoostChecklistPrefsDto,
  raw: Partial<BoostChecklistPrefsDto> | undefined,
): BoostChecklistPrefsDto {
  if (!raw || typeof raw !== 'object') return current;
  return {
    powerPlan: typeof raw.powerPlan === 'boolean' ? raw.powerPlan : current.powerPlan,
    preferredPowerPlanGuid:
      raw.preferredPowerPlanGuid === null
        ? null
        : typeof raw.preferredPowerPlanGuid === 'string' &&
            POWER_GUID_RE.test(raw.preferredPowerPlanGuid.trim())
          ? raw.preferredPowerPlanGuid.trim().toLowerCase()
          : current.preferredPowerPlanGuid,
    gameMode: typeof raw.gameMode === 'boolean' ? raw.gameMode : current.gameMode,
    pauseNotifications:
      typeof raw.pauseNotifications === 'boolean'
        ? raw.pauseNotifications
        : current.pauseNotifications,
    trimMemory: typeof raw.trimMemory === 'boolean' ? raw.trimMemory : current.trimMemory,
    trimMemoryExes: Array.isArray(raw.trimMemoryExes)
      ? [
          ...new Set(
            raw.trimMemoryExes
              .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
              .map((x) => x.trim().toLowerCase().slice(0, 80)),
          ),
        ].slice(0, 64)
      : current.trimMemoryExes,
    applyBackgroundRules:
      typeof raw.applyBackgroundRules === 'boolean'
        ? raw.applyBackgroundRules
        : current.applyBackgroundRules,
  };
}

export function createSettingsStore(
  options: { filePath?: string; guard?: PrivacyGuard } = {},
): SettingsStore {
  const filePath = options.filePath ?? getDefaultSettingsPath();
  const guard = options.guard ?? getDefaultPrivacyGuard();
  const listeners = new Set<(settings: BoostSettingsDto) => void>();

  const load = async (): Promise<BoostSettingsDto> => {
    try {
      const raw = await guard.readFile(filePath, 'utf8');
      const parsed = JSON.parse(raw.replace(/^\uFEFF/, '')) as Partial<BoostSettingsDto>;
      const checklist: Partial<BoostChecklistPrefsDto> = parsed.checklist ?? {};
      return {
        schemaVersion: 1,
        checklist: sanitizeChecklist({ ...DEFAULT_CHECKLIST_PREFS, trimMemoryExes: [] }, checklist),
        autoBoostEnabled: parsed.autoBoostEnabled === true,
        smartSuggestionsEnabled: parsed.smartSuggestionsEnabled === true,
        minimizeToTray: parsed.minimizeToTray !== false,
      };
    } catch {
      return {
        ...DEFAULT_SETTINGS,
        checklist: { ...DEFAULT_CHECKLIST_PREFS, trimMemoryExes: [] },
      };
    }
  };

  const save = async (settings: BoostSettingsDto): Promise<BoostSettingsDto> => {
    await guard.writeFile(filePath, JSON.stringify(settings, null, 2) + '\n', {
      ensureParentDir: true,
    });
    for (const listener of listeners) {
      try {
        listener(settings);
      } catch {
        // Ignore listener errors so settings save always succeeds.
      }
    }
    return settings;
  };

  const update: SettingsStore['update'] = async (patch) => {
    const current = await load();
    const raw = (patch ?? {}) as Partial<Omit<BoostSettingsDto, 'schemaVersion'>>;
    return save({
      schemaVersion: 1,
      checklist: sanitizeChecklist(current.checklist, raw.checklist),
      autoBoostEnabled:
        typeof raw.autoBoostEnabled === 'boolean' ? raw.autoBoostEnabled : current.autoBoostEnabled,
      smartSuggestionsEnabled:
        typeof raw.smartSuggestionsEnabled === 'boolean'
          ? raw.smartSuggestionsEnabled
          : current.smartSuggestionsEnabled,
      minimizeToTray:
        typeof raw.minimizeToTray === 'boolean' ? raw.minimizeToTray : current.minimizeToTray,
    });
  };

  const updateChecklist: SettingsStore['updateChecklist'] = async (patch) => {
    const current = await load();
    return save({
      ...current,
      checklist: sanitizeChecklist(current.checklist, patch),
    });
  };

  const subscribe: SettingsStore['subscribe'] = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  return { filePath, load, update, updateChecklist, subscribe };
}
