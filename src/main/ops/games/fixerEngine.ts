import path from 'node:path';
import { checkAccountContext } from '../accountCheck';
import { executeClean } from '../cleaners/cleaner';
import { scanCleaners } from '../cleaners/scanner';
import type { ExecRunner } from '../exec';
import { createJournalStore, type JournalEntry, type JournalStore } from '../journal';
import { getDefaultPrivacyGuard, type PrivacyGuard } from '../privacyGuard';
import {
  readRegistryValue,
  regValuesEqual,
  restoreRegistryValue,
  writeRegistryValue,
  type RegKeyTarget,
  type RegValue,
} from '../registry';
import {
  ALLOWED_COMPAT_FLAGS,
  ALLOWED_GPU_PREFERENCES,
  ALLOWED_SETTINGS_URIS,
  type FixRecipe,
  type FixRecipeAction,
} from './fixerLoader';

export const APP_COMPAT_LAYERS_SUBKEY =
  'Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Layers';
export const GPU_PREFERENCES_SUBKEY = 'Software\\Microsoft\\DirectX\\UserGpuPreferences';

export interface CompatFixJournalData {
  hive: 'HKCU';
  subKey: string;
  valueName: string;
  value: RegValue;
}

/**
 * Merges an allowlisted AppCompat flag while preserving the leading `~` marker
 * and every other flag already set for that executable.
 */
export function mergeCompatFlag(existingData: string | undefined, flag: string): string {
  if (!ALLOWED_COMPAT_FLAGS.has(flag)) {
    throw new Error(`Disallowed compat flag: ${flag}`);
  }
  const raw = (existingData ?? '').trim();
  if (!raw) {
    return `~ ${flag}`;
  }
  const hasTilde = raw.startsWith('~');
  const body = hasTilde ? raw.slice(1).trim() : raw;
  const tokens = body ? body.split(/\s+/).filter(Boolean) : [];
  if (!tokens.some((t) => t.toUpperCase() === flag.toUpperCase())) {
    tokens.push(flag);
  }
  return `${hasTilde ? '~ ' : ''}${tokens.join(' ')}`;
}

export interface FixStepLogEntry {
  actionId: string;
  type: FixRecipeAction['type'];
  label: string;
  status: 'applied' | 'skipped' | 'needs-confirmation' | 'blocked-running' | 'opened' | 'error';
  message: string;
  entryId?: string;
  previewFiles?: number;
  previewBytes?: number;
}

export interface RunFixRecipeResult {
  recipeId: string;
  steps: FixStepLogEntry[];
  pendingCacheConfirmation: boolean;
}

export async function runFixRecipe(
  recipe: FixRecipe,
  options: {
    exePath?: string;
    confirmCacheDelete?: boolean;
    journal?: JournalStore;
    exec?: ExecRunner;
    guard?: PrivacyGuard;
    openExternalFn?: (uri: string) => Promise<void>;
    runningExesFn?: () => Promise<ReadonlySet<string>>;
    skipAccountCheck?: boolean;
  } = {},
): Promise<RunFixRecipeResult> {
  const guard = options.guard ?? getDefaultPrivacyGuard();
  const journal = options.journal ?? createJournalStore();
  const steps: FixStepLogEntry[] = [];
  let pendingCacheConfirmation = false;

  if (!options.skipAccountCheck) {
    const account = await checkAccountContext(options.exec);
    if (account.mismatch) {
      return {
        recipeId: recipe.id,
        pendingCacheConfirmation: false,
        steps: [
          {
            actionId: 'account-check',
            type: 'open-settings-page',
            label: 'Account check',
            status: 'error',
            message: account.reason ?? 'Account mismatch detected.',
          },
        ],
      };
    }
  }

  let validatedExePath: string | null = null;
  if (options.exePath) {
    const resolved = path.resolve(options.exePath);
    const check = await guard.checkPath(resolved, 'read');
    if (!check.allowed) {
      return {
        recipeId: recipe.id,
        pendingCacheConfirmation: false,
        steps: [
          {
            actionId: 'privacy-check',
            type: 'set-compat-flag',
            label: 'Executable validation',
            status: 'error',
            message: check.reason ?? 'Executable path blocked by privacy guard.',
          },
        ],
      };
    }
    if (!resolved.toLowerCase().endsWith('.exe')) {
      return {
        recipeId: recipe.id,
        pendingCacheConfirmation: false,
        steps: [
          {
            actionId: 'exe-check',
            type: 'set-compat-flag',
            label: 'Executable validation',
            status: 'error',
            message: 'Target must be an .exe file.',
          },
        ],
      };
    }
    validatedExePath = resolved;
  }

  for (const action of recipe.actions) {
    if (action.type === 'set-compat-flag') {
      if (!validatedExePath) {
        steps.push({
          actionId: action.id,
          type: action.type,
          label: action.label,
          status: 'skipped',
          message: 'No target executable selected for compatibility flag.',
        });
        continue;
      }
      const target: RegKeyTarget = {
        hive: 'HKCU',
        subKey: APP_COMPAT_LAYERS_SUBKEY,
        valueName: validatedExePath,
      };
      const prev = await readRegistryValue(target, options.exec);
      const merged = mergeCompatFlag(prev.exists ? prev.data : undefined, action.flag);
      const nextVal: RegValue = { exists: true, type: 'REG_SZ', data: merged };
      if (prev.exists && regValuesEqual(prev, nextVal)) {
        steps.push({
          actionId: action.id,
          type: action.type,
          label: action.label,
          status: 'skipped',
          message: `Already set (${merged}).`,
        });
        continue;
      }
      const entry = await journal.recordBeforeChange<CompatFixJournalData, CompatFixJournalData>({
        kind: 'compat-fix',
        subjectId: `compat:${validatedExePath.toLowerCase()}:${action.flag.toLowerCase()}`,
        label: `${action.label} (${path.basename(validatedExePath)})`,
        previous: {
          hive: 'HKCU',
          subKey: APP_COMPAT_LAYERS_SUBKEY,
          valueName: validatedExePath,
          value: prev,
        },
        applied: {
          hive: 'HKCU',
          subKey: APP_COMPAT_LAYERS_SUBKEY,
          valueName: validatedExePath,
          value: nextVal,
        },
      });
      try {
        await writeRegistryValue(target, 'REG_SZ', merged, options.exec);
        steps.push({
          actionId: action.id,
          type: action.type,
          label: action.label,
          status: 'applied',
          entryId: entry.id,
          message: `Set "${merged}" (previous: ${prev.exists ? `"${prev.data}"` : 'unset'}).`,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await journal.markFailed(entry.id, msg);
        steps.push({
          actionId: action.id,
          type: action.type,
          label: action.label,
          status: 'error',
          message: msg,
        });
      }
      continue;
    }

    if (action.type === 'set-gpu-preference') {
      if (!validatedExePath) {
        steps.push({
          actionId: action.id,
          type: action.type,
          label: action.label,
          status: 'skipped',
          message: 'No target executable selected for GPU preference.',
        });
        continue;
      }
      const rawData = ALLOWED_GPU_PREFERENCES[action.preference];
      const target: RegKeyTarget = {
        hive: 'HKCU',
        subKey: GPU_PREFERENCES_SUBKEY,
        valueName: validatedExePath,
      };
      const prev = await readRegistryValue(target, options.exec);
      const nextVal: RegValue = { exists: true, type: 'REG_SZ', data: rawData };
      if (prev.exists && regValuesEqual(prev, nextVal)) {
        steps.push({
          actionId: action.id,
          type: action.type,
          label: action.label,
          status: 'skipped',
          message: `Already set (${rawData}).`,
        });
        continue;
      }
      const entry = await journal.recordBeforeChange<CompatFixJournalData, CompatFixJournalData>({
        kind: 'compat-fix',
        subjectId: `gpu:${validatedExePath.toLowerCase()}`,
        label: `${action.label} (${path.basename(validatedExePath)})`,
        previous: {
          hive: 'HKCU',
          subKey: GPU_PREFERENCES_SUBKEY,
          valueName: validatedExePath,
          value: prev,
        },
        applied: {
          hive: 'HKCU',
          subKey: GPU_PREFERENCES_SUBKEY,
          valueName: validatedExePath,
          value: nextVal,
        },
      });
      try {
        await writeRegistryValue(target, 'REG_SZ', rawData, options.exec);
        steps.push({
          actionId: action.id,
          type: action.type,
          label: action.label,
          status: 'applied',
          entryId: entry.id,
          message: `Set "${rawData}" (previous: ${prev.exists ? `"${prev.data}"` : 'unset'}).`,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await journal.markFailed(entry.id, msg);
        steps.push({
          actionId: action.id,
          type: action.type,
          label: action.label,
          status: 'error',
          message: msg,
        });
      }
      continue;
    }

    if (action.type === 'clear-cache-folder') {
      const scan = await scanCleaners({
        guard,
        exec: options.exec,
        runningExesFn: options.runningExesFn,
      });
      const entry = scan.byId.get(action.cleanerId);
      if (!entry) {
        steps.push({
          actionId: action.id,
          type: action.type,
          label: action.label,
          status: 'error',
          message: `Unknown cleanerId: ${action.cleanerId}`,
        });
        continue;
      }
      if (entry.dto.status === 'blocked-running') {
        steps.push({
          actionId: action.id,
          type: action.type,
          label: action.label,
          status: 'blocked-running',
          message: `Close ${entry.dto.blockedByProcess} to clean this.`,
          previewFiles: entry.dto.eligibleFileCount,
          previewBytes: entry.dto.eligibleBytes,
        });
        continue;
      }
      if (entry.dto.eligibleFileCount === 0) {
        steps.push({
          actionId: action.id,
          type: action.type,
          label: action.label,
          status: 'skipped',
          message: 'Cache is already empty or unavailable on this PC.',
        });
        continue;
      }
      if (options.confirmCacheDelete !== true) {
        pendingCacheConfirmation = true;
        steps.push({
          actionId: action.id,
          type: action.type,
          label: action.label,
          status: 'needs-confirmation',
          message: `Preview: ${entry.dto.eligibleFileCount} file(s), ${(entry.dto.eligibleBytes / (1024 * 1024)).toFixed(2)} MB. Confirm permanent deletion to proceed.`,
          previewFiles: entry.dto.eligibleFileCount,
          previewBytes: entry.dto.eligibleBytes,
        });
        continue;
      }
      const cleanRes = await executeClean({
        cleanerIds: [action.cleanerId],
        confirmed: true,
        snapshot: scan,
        guard,
        runningExesFn: options.runningExesFn,
      });
      if (cleanRes.status === 'completed') {
        steps.push({
          actionId: action.id,
          type: action.type,
          label: action.label,
          status: 'applied',
          message: `Deleted ${cleanRes.log.totalDeletedCount} file(s), freed ${(cleanRes.log.totalFreedBytes / (1024 * 1024)).toFixed(2)} MB (skipped ${cleanRes.log.totalSkippedCount}).`,
        });
      } else {
        steps.push({
          actionId: action.id,
          type: action.type,
          label: action.label,
          status: 'error',
          message: cleanRes.message,
        });
      }
      continue;
    }

    if (action.type === 'open-settings-page') {
      if (!ALLOWED_SETTINGS_URIS.has(action.uri)) {
        steps.push({
          actionId: action.id,
          type: action.type,
          label: action.label,
          status: 'error',
          message: `Disallowed settings URI: ${action.uri}`,
        });
        continue;
      }
      if (options.openExternalFn) {
        await options.openExternalFn(action.uri);
        steps.push({
          actionId: action.id,
          type: action.type,
          label: action.label,
          status: 'opened',
          message: `Opened ${action.uri}.`,
        });
      } else {
        steps.push({
          actionId: action.id,
          type: action.type,
          label: action.label,
          status: 'skipped',
          message: `Settings page link ready (${action.uri}).`,
        });
      }
    }
  }

  return { recipeId: recipe.id, steps, pendingCacheConfirmation };
}

const ALLOWED_COMPAT_SUBKEYS = new Set([
  APP_COMPAT_LAYERS_SUBKEY.toLowerCase(),
  GPU_PREFERENCES_SUBKEY.toLowerCase(),
]);

export async function revertCompatFixJournalEntry(
  entry: JournalEntry,
  options: { exec?: ExecRunner; force?: boolean } = {},
): Promise<{ status: 'reverted' | 'conflict'; note?: string }> {
  const prev = entry.previous as CompatFixJournalData;
  const applied = entry.applied as CompatFixJournalData;
  if (
    prev?.hive !== 'HKCU' ||
    typeof prev.subKey !== 'string' ||
    !ALLOWED_COMPAT_SUBKEYS.has(prev.subKey.toLowerCase()) ||
    typeof prev.valueName !== 'string' ||
    !/\.exe$/i.test(prev.valueName) ||
    prev.valueName.startsWith('/') ||
    prev.valueName.startsWith('-')
  ) {
    throw new Error('Rejected compat-fix journal entry outside HKCU allowlisted keys.');
  }
  const target: RegKeyTarget = {
    hive: 'HKCU',
    subKey: prev.subKey,
    valueName: prev.valueName,
  };
  const live = await readRegistryValue(target, options.exec);
  if (!options.force && !regValuesEqual(live, prev.value) && !regValuesEqual(live, applied.value)) {
    return {
      status: 'conflict',
      note: `${entry.label} was modified outside BoostDeck (${live.data ?? 'unset'}).`,
    };
  }
  await restoreRegistryValue(target, prev.value, options.exec);
  return { status: 'reverted', note: `Restored ${entry.label}.` };
}
