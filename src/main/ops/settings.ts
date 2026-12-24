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
}

export function createSettingsStore(
  options: { filePath?: string; guard?: PrivacyGuard } = {},
): SettingsStore {
  const filePath = options.filePath ?? getDefaultSettingsPath();
  const guard = options.guard ?? getDefaultPrivacyGuard();

  const load = async (): Promise<BoostSettingsDto> => {
    try {
      const raw = await guard.readFile(filePath, 'utf8');
      const parsed = JSON.parse(raw.replace(/^\uFEFF/, '')) as Partial<BoostSettingsDto>;
      const checklist: Partial<BoostChecklistPrefsDto> = parsed.checklist ?? {};
      return {
        schemaVersion: 1,
        checklist: {
          powerPlan:
            typeof checklist.powerPlan === 'boolean'
              ? checklist.powerPlan
              : DEFAULT_CHECKLIST_PREFS.powerPlan,
          preferredPowerPlanGuid:
            typeof checklist.preferredPowerPlanGuid === 'string'
              ? checklist.preferredPowerPlanGuid
              : null,
          gameMode:
            typeof checklist.gameMode === 'boolean'
              ? checklist.gameMode
              : DEFAULT_CHECKLIST_PREFS.gameMode,
          pauseNotifications:
            typeof checklist.pauseNotifications === 'boolean'
              ? checklist.pauseNotifications
              : DEFAULT_CHECKLIST_PREFS.pauseNotifications,
          trimMemory:
            typeof checklist.trimMemory === 'boolean'
              ? checklist.trimMemory
              : DEFAULT_CHECKLIST_PREFS.trimMemory,
          trimMemoryExes: Array.isArray(checklist.trimMemoryExes)
            ? checklist.trimMemoryExes.filter((x): x is string => typeof x === 'string')
            : [],
          applyBackgroundRules:
            typeof checklist.applyBackgroundRules === 'boolean'
              ? checklist.applyBackgroundRules
              : DEFAULT_CHECKLIST_PREFS.applyBackgroundRules,
        },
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
    return settings;
  };

  const update: SettingsStore['update'] = async (patch) => {
    const current = await load();
    return save({
      ...current,
      ...patch,
      schemaVersion: 1,
      checklist: patch.checklist ? { ...current.checklist, ...patch.checklist } : current.checklist,
    });
  };

  const updateChecklist: SettingsStore['updateChecklist'] = async (patch) => {
    const current = await load();
    return save({
      ...current,
      checklist: {
        ...current.checklist,
        ...patch,
      },
    });
  };

  return { filePath, load, update, updateChecklist };
}
