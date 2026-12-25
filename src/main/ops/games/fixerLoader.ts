import path from 'node:path';
import customGameRecipe from '../../../../resources/fixes/custom-game.json';
import genericGameRecipe from '../../../../resources/fixes/generic-game.json';
import nvidiaOverlayRecipe from '../../../../resources/fixes/nvidia-overlay.json';
import steamClientRecipe from '../../../../resources/fixes/steam-client.json';
import { getBundledCleanersManifest, type CleanersManifest } from '../cleaners/cleanersLoader';
import { getDefaultPrivacyGuard, type PrivacyGuard } from '../privacyGuard';

const BUNDLED_FIX_RECIPES_RAW: readonly unknown[] = [
  genericGameRecipe,
  steamClientRecipe,
  nvidiaOverlayRecipe,
  customGameRecipe,
];

/**
 * Strictly allowlisted compat flags (RUNASADMIN intentionally forbidden).
 */
export const ALLOWED_COMPAT_FLAGS: ReadonlySet<string> = new Set([
  'DISABLEDXMAXIMIZEDWINDOWEDMODE',
  'HIGHDPIAWARE',
]);

export const ALLOWED_GPU_PREFERENCES: Readonly<Record<string, string>> = {
  'high-performance': 'GpuPreference=2;',
  'power-saving': 'GpuPreference=1;',
  default: 'GpuPreference=0;',
};

export const ALLOWED_SETTINGS_URIS: ReadonlySet<string> = new Set([
  'ms-settings:display-advancedgraphics',
  'ms-settings:gaming-gamemode',
  'ms-settings:gaming-gamebar',
  'ms-settings:network-status',
  'ms-settings:appsfeatures',
]);

export type FixActionCompat = {
  id: string;
  type: 'set-compat-flag';
  label: string;
  description: string;
  flag: 'DISABLEDXMAXIMIZEDWINDOWEDMODE' | 'HIGHDPIAWARE';
};

export type FixActionGpu = {
  id: string;
  type: 'set-gpu-preference';
  label: string;
  description: string;
  preference: 'high-performance' | 'power-saving' | 'default';
};

export type FixActionClearCache = {
  id: string;
  type: 'clear-cache-folder';
  label: string;
  description: string;
  cleanerId: string;
};

export type FixActionOpenSettings = {
  id: string;
  type: 'open-settings-page';
  label: string;
  description: string;
  uri: string;
};

export type FixRecipeAction =
  FixActionCompat | FixActionGpu | FixActionClearCache | FixActionOpenSettings;

export interface FixRecipe {
  schemaVersion: 1;
  id: string;
  name: string;
  targetType: 'game' | 'launcher' | 'app';
  description: string;
  actions: FixRecipeAction[];
}

export class FixRecipeValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FixRecipeValidationError';
  }
}

export async function validateFixRecipe(
  raw: unknown,
  options: { cleanersManifest?: CleanersManifest; guard?: PrivacyGuard } = {},
): Promise<FixRecipe> {
  if (!raw || typeof raw !== 'object') {
    throw new FixRecipeValidationError('Fix recipe must be a JSON object.');
  }
  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== 1) {
    throw new FixRecipeValidationError(
      `Unsupported fix recipe schemaVersion: ${String(obj.schemaVersion)}`,
    );
  }
  if (typeof obj.id !== 'string' || !/^[a-z0-9-]+$/.test(obj.id)) {
    throw new FixRecipeValidationError(`Invalid recipe id: ${String(obj.id)}`);
  }
  if (typeof obj.name !== 'string' || !obj.name.trim()) {
    throw new FixRecipeValidationError(`Recipe ${obj.id} is missing a name.`);
  }
  if (obj.targetType !== 'game' && obj.targetType !== 'launcher' && obj.targetType !== 'app') {
    throw new FixRecipeValidationError(`Recipe ${obj.id} has invalid targetType.`);
  }
  if (!Array.isArray(obj.actions) || obj.actions.length === 0) {
    throw new FixRecipeValidationError(`Recipe ${obj.id} must define at least one action.`);
  }

  const cleaners = options.cleanersManifest ?? getBundledCleanersManifest();
  const validCleanerIds = new Set(cleaners.cleaners.map((c) => c.id));
  const guard = options.guard ?? getDefaultPrivacyGuard();
  const actions: FixRecipeAction[] = [];

  for (const act of obj.actions) {
    if (!act || typeof act !== 'object') {
      throw new FixRecipeValidationError(`Recipe ${obj.id} has a non-object action.`);
    }
    const a = act as Record<string, unknown>;
    if (typeof a.id !== 'string' || !/^[a-z0-9-]+$/.test(a.id)) {
      throw new FixRecipeValidationError(`Recipe ${obj.id} has invalid action id: ${String(a.id)}`);
    }
    const label = typeof a.label === 'string' ? a.label : a.id;
    const description = typeof a.description === 'string' ? a.description : '';

    switch (a.type) {
      case 'set-compat-flag': {
        if (typeof a.flag !== 'string' || !ALLOWED_COMPAT_FLAGS.has(a.flag)) {
          throw new FixRecipeValidationError(
            `Recipe ${obj.id}/${a.id}: disallowed compat flag "${String(a.flag)}". Only DISABLEDXMAXIMIZEDWINDOWEDMODE and HIGHDPIAWARE are allowed.`,
          );
        }
        actions.push({
          id: a.id,
          type: 'set-compat-flag',
          label,
          description,
          flag: a.flag as FixActionCompat['flag'],
        });
        break;
      }
      case 'set-gpu-preference': {
        if (typeof a.preference !== 'string' || !(a.preference in ALLOWED_GPU_PREFERENCES)) {
          throw new FixRecipeValidationError(
            `Recipe ${obj.id}/${a.id}: invalid GPU preference "${String(a.preference)}".`,
          );
        }
        actions.push({
          id: a.id,
          type: 'set-gpu-preference',
          label,
          description,
          preference: a.preference as FixActionGpu['preference'],
        });
        break;
      }
      case 'clear-cache-folder': {
        if (typeof a.path === 'string') {
          const check = await guard.checkPath(a.path, 'delete');
          if (!check.allowed) {
            throw new FixRecipeValidationError(
              `Recipe ${obj.id}/${a.id}: cache path denied by privacy guard (${a.path}).`,
            );
          }
          throw new FixRecipeValidationError(
            `Recipe ${obj.id}/${a.id}: direct arbitrary cache paths are disallowed; reference an allowlisted cleanerId from cleaners.json.`,
          );
        }
        if (typeof a.cleanerId !== 'string' || !validCleanerIds.has(a.cleanerId)) {
          throw new FixRecipeValidationError(
            `Recipe ${obj.id}/${a.id}: unknown cleanerId "${String(a.cleanerId)}".`,
          );
        }
        actions.push({
          id: a.id,
          type: 'clear-cache-folder',
          label,
          description,
          cleanerId: a.cleanerId,
        });
        break;
      }
      case 'open-settings-page': {
        if (typeof a.uri !== 'string' || !ALLOWED_SETTINGS_URIS.has(a.uri)) {
          throw new FixRecipeValidationError(
            `Recipe ${obj.id}/${a.id}: disallowed settings URI "${String(a.uri)}".`,
          );
        }
        actions.push({
          id: a.id,
          type: 'open-settings-page',
          label,
          description,
          uri: a.uri,
        });
        break;
      }
      default:
        throw new FixRecipeValidationError(
          `Recipe ${obj.id}/${a.id}: unknown action type "${String(a.type)}".`,
        );
    }
  }

  return {
    schemaVersion: 1,
    id: obj.id,
    name: obj.name.trim(),
    targetType: obj.targetType,
    description: typeof obj.description === 'string' ? obj.description : '',
    actions,
  };
}

export async function loadBundledFixRecipes(
  options: { dirPath?: string; guard?: PrivacyGuard; cleanersManifest?: CleanersManifest } = {},
): Promise<FixRecipe[]> {
  const guard = options.guard ?? getDefaultPrivacyGuard();
  if (options.dirPath) {
    let names: string[];
    try {
      names = await guard.listDir(options.dirPath);
    } catch {
      return [];
    }
    const recipes: FixRecipe[] = [];
    for (const name of names.sort()) {
      if (!name.toLowerCase().endsWith('.json')) continue;
      const raw = await guard.readFile(path.join(options.dirPath, name), 'utf8');
      const parsed: unknown = JSON.parse(raw.replace(/^\uFEFF/, ''));
      recipes.push(
        await validateFixRecipe(parsed, {
          cleanersManifest: options.cleanersManifest,
          guard,
        }),
      );
    }
    return recipes;
  }

  const recipes: FixRecipe[] = [];
  for (const raw of BUNDLED_FIX_RECIPES_RAW) {
    recipes.push(
      await validateFixRecipe(raw, {
        cleanersManifest: options.cleanersManifest,
        guard,
      }),
    );
  }
  return recipes;
}
