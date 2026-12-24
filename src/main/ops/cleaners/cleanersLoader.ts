import path from 'node:path';
import cleanersManifest from '../../../../resources/cleaners.json';
import type { ExecRunner } from '../exec';
import { getDefaultPrivacyGuard, type PrivacyGuard } from '../privacyGuard';
import { readRegistryValue } from '../registry';

export interface CleanerDefinition {
  id: string;
  name: string;
  group: 'Windows' | 'GPU Shader' | 'Launcher' | 'Gaming App';
  description: string;
  roots: readonly string[];
  patterns: readonly string[];
  minAgeDays: number;
  blockedWhileRunning: readonly string[];
  blockedWhileAnyGameRunning: boolean;
  verifiedOnMachine: boolean;
  risk: 'low' | 'medium' | 'high';
  rebuildNote: string;
}

export interface SkippedMixedFolder {
  path: string;
  reason: string;
}

export interface CleanersManifest {
  schemaVersion: 1;
  cleaners: readonly CleanerDefinition[];
  skippedMixedFolders: readonly SkippedMixedFolder[];
}

export interface ResolvedRootInfo {
  template: string;
  resolvedPath: string | null;
  skipReason?: string;
}

export interface ResolvedCleaner {
  def: CleanerDefinition;
  roots: ResolvedRootInfo[];
}

export interface CleanerEnv {
  LOCALAPPDATA?: string;
  APPDATA?: string;
  PROGRAMDATA?: string;
  'PROGRAMFILES(X86)'?: string;
  TEMP?: string;
  WINDIR?: string;
  STEAMPATH?: string;
}

const ALLOWED_TOKENS = new Set([
  'LOCALAPPDATA',
  'APPDATA',
  'PROGRAMDATA',
  'PROGRAMFILES(X86)',
  'TEMP',
  'WINDIR',
  'STEAMPATH',
]);

const TOKEN_RE = /%([A-Z0-9()_]+)%/gi;

export function getBundledCleanersManifest(): CleanersManifest {
  return cleanersManifest as CleanersManifest;
}

export async function resolveValidatedSteamPath(options: {
  guard?: PrivacyGuard;
  exec?: ExecRunner;
  overridePath?: string | null;
}): Promise<{ path: string | null; skipReason?: string }> {
  const guard = options.guard ?? getDefaultPrivacyGuard();
  let candidate = options.overridePath ?? null;

  if (candidate === null) {
    if (process.platform !== 'win32' && !options.exec) {
      return { path: null, skipReason: 'Steam registry path unavailable on non-Windows OS.' };
    }
    try {
      const val = await readRegistryValue(
        { hive: 'HKCU', subKey: 'Software\\Valve\\Steam', valueName: 'SteamPath' },
        options.exec,
      );
      if (!val.exists || !val.data) {
        return { path: null, skipReason: 'Steam is not installed (SteamPath key not found).' };
      }
      candidate = val.data;
    } catch {
      return { path: null, skipReason: 'Unable to read SteamPath from registry.' };
    }
  }

  const normalized = path.resolve(candidate.replace(/\//g, '\\'));
  const check = await guard.checkPath(normalized, 'list');
  if (!check.allowed) {
    return {
      path: null,
      skipReason: `SteamPath blocked by privacy guard: ${check.reason ?? 'protected path'}`,
    };
  }

  try {
    const steamExe = path.join(normalized, 'steam.exe');
    const st = await guard.lstatEntry(steamExe);
    if (!st || !st.isFile || st.isSymbolicLink) {
      return {
        path: null,
        skipReason:
          'SteamPath skipped because steam.exe was not found as a regular file inside it.',
      };
    }
  } catch {
    return {
      path: null,
      skipReason: 'SteamPath skipped because steam.exe could not be verified.',
    };
  }

  return { path: normalized };
}

export async function resolveCleanerRoots(
  manifest: CleanersManifest = getBundledCleanersManifest(),
  options: {
    guard?: PrivacyGuard;
    exec?: ExecRunner;
    env?: CleanerEnv;
    steamPathOverride?: string | null;
  } = {},
): Promise<{
  cleaners: ResolvedCleaner[];
  skippedMixedFolders: readonly SkippedMixedFolder[];
  steamSkipReason?: string;
}> {
  const guard = options.guard ?? getDefaultPrivacyGuard();
  const baseEnv: CleanerEnv = {
    LOCALAPPDATA: options.env?.LOCALAPPDATA ?? process.env.LOCALAPPDATA,
    APPDATA: options.env?.APPDATA ?? process.env.APPDATA,
    PROGRAMDATA: options.env?.PROGRAMDATA ?? process.env.ProgramData ?? process.env.PROGRAMDATA,
    'PROGRAMFILES(X86)': options.env?.['PROGRAMFILES(X86)'] ?? process.env['ProgramFiles(x86)'],
    TEMP: options.env?.TEMP ?? process.env.TEMP,
    WINDIR: options.env?.WINDIR ?? process.env.WINDIR ?? 'C:\\Windows',
  };

  const usesSteam = manifest.cleaners.some((c) => c.roots.some((r) => /%STEAMPATH%/i.test(r)));
  let steamInfo: { path: string | null; skipReason?: string } = { path: null };
  if (usesSteam) {
    steamInfo =
      options.env?.STEAMPATH !== undefined
        ? await resolveValidatedSteamPath({
            guard,
            overridePath: options.env.STEAMPATH,
          })
        : await resolveValidatedSteamPath({
            guard,
            exec: options.exec,
            overridePath: options.steamPathOverride,
          });
  }

  const expandTemplate = async (template: string): Promise<ResolvedRootInfo> => {
    if (template.split(/[\\/]+/).some((seg) => seg === '..')) {
      return {
        template,
        resolvedPath: null,
        skipReason: 'Path traversal segments (..) are refused.',
      };
    }

    let invalidToken: string | null = null;
    let missingReason: string | null = null;
    const expanded = template.replace(TOKEN_RE, (_full, rawName: string) => {
      const upper = rawName.toUpperCase();
      if (!ALLOWED_TOKENS.has(upper)) {
        invalidToken = rawName;
        return '';
      }
      if (upper === 'STEAMPATH') {
        if (!steamInfo.path) {
          missingReason = steamInfo.skipReason ?? 'SteamPath is unavailable.';
          return '';
        }
        return steamInfo.path;
      }
      const value = baseEnv[upper as keyof CleanerEnv];
      if (!value) {
        missingReason = `Environment variable %${upper}% is not set.`;
        return '';
      }
      return value;
    });

    if (invalidToken) {
      return {
        template,
        resolvedPath: null,
        skipReason: `Disallowed path token %${invalidToken}% rejected.`,
      };
    }
    if (missingReason) {
      return {
        template,
        resolvedPath: null,
        skipReason: missingReason,
      };
    }

    const resolvedPath = path.resolve(expanded.replace(/\//g, '\\'));
    const check = await guard.checkPath(resolvedPath, 'delete');
    if (!check.allowed) {
      return {
        template,
        resolvedPath: null,
        skipReason: check.reason ?? 'Blocked by privacy guard.',
      };
    }

    return { template, resolvedPath };
  };

  const cleaners: ResolvedCleaner[] = [];
  for (const def of manifest.cleaners) {
    const roots: ResolvedRootInfo[] = [];
    for (const template of def.roots) {
      roots.push(await expandTemplate(template));
    }
    cleaners.push({ def, roots });
  }

  return {
    cleaners,
    skippedMixedFolders: manifest.skippedMixedFolders,
    steamSkipReason: steamInfo.skipReason,
  };
}
