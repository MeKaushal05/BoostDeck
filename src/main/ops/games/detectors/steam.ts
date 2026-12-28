import path from 'node:path';
import type { ExecRunner } from '../../exec';
import { getDefaultPrivacyGuard, type PrivacyGuard } from '../../privacyGuard';
import { readRegistryValue } from '../../registry';
import {
  detectAntiCheatHintFromNames,
  pickLikelyGameExe,
  type DetectedGame,
  type LauncherDetectionSummary,
} from '../types';

const STEAM_KEY = {
  hive: 'HKCU' as const,
  subKey: 'Software\\Valve\\Steam',
  valueName: 'SteamPath',
};

const IGNORED_APP_NAMES = /^(steamworks common redistributables|proton|steam linux runtime)/i;

export function parseLibraryFoldersVdf(content: string): string[] {
  const dirs = new Set<string>();
  const pathRe = /"path"\s+"([^"]+)"/gi;
  let match: RegExpExecArray | null;
  while ((match = pathRe.exec(content)) !== null) {
    const raw = match[1].replace(/\\\\/g, '\\').trim();
    if (raw) dirs.add(path.normalize(raw));
  }
  return [...dirs];
}

export function parseAppManifestAcf(content: string): {
  appId: string;
  name: string;
  installDirName: string;
} | null {
  const appIdMatch = content.match(/"appid"\s+"(\d+)"/i);
  const nameMatch = content.match(/"name"\s+"([^"]+)"/i);
  const dirMatch = content.match(/"installdir"\s+"([^"]+)"/i);
  if (!appIdMatch || !nameMatch || !dirMatch) return null;
  return {
    appId: appIdMatch[1],
    name: nameMatch[1].trim(),
    installDirName: dirMatch[1].trim(),
  };
}

async function scanShallowExeAndHints(
  installDir: string,
  guard: PrivacyGuard,
): Promise<{
  exePath?: string;
  exeName?: string;
  antiCheatHint: boolean;
  antiCheatReason?: string;
}> {
  const candidates: Array<{ name: string; fullPath: string; size: number }> = [];
  const allNames: string[] = [];
  const queue: Array<{ dir: string; depth: number }> = [{ dir: installDir, depth: 0 }];
  let visitedDirs = 0;

  while (queue.length > 0 && visitedDirs < 40) {
    const current = queue.shift()!;
    visitedDirs += 1;
    let entries;
    try {
      entries = await guard.listDirEntries(current.dir);
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (ent.isSymbolicLink) continue;
      allNames.push(ent.name);
      if (ent.isFile && ent.name.toLowerCase().endsWith('.exe')) {
        candidates.push({ name: ent.name, fullPath: ent.fullPath, size: ent.size });
      } else if (ent.isDirectory && current.depth < 2) {
        queue.push({ dir: ent.fullPath, depth: current.depth + 1 });
      }
    }
  }

  const hint = detectAntiCheatHintFromNames(allNames);
  return {
    ...pickLikelyGameExe(candidates, path.basename(installDir)),
    ...hint,
  };
}

export async function detectSteamGames(
  options: {
    guard?: PrivacyGuard;
    exec?: ExecRunner;
    steamPathOverride?: string | null;
  } = {},
): Promise<{ games: DetectedGame[]; summary: LauncherDetectionSummary }> {
  const guard = options.guard ?? getDefaultPrivacyGuard();
  let steamPath = options.steamPathOverride ?? null;

  if (steamPath === null && options.steamPathOverride === undefined) {
    const reg = await readRegistryValue(STEAM_KEY, options.exec).catch(() => null);
    if (reg?.exists && reg.data) {
      steamPath = path.normalize(reg.data);
    }
  }

  if (!steamPath) {
    return {
      games: [],
      summary: { launcher: 'steam', label: 'Steam', foundCount: 0, note: 'Steam not detected.' },
    };
  }

  const rootCheck = await guard.checkPath(steamPath, 'list');
  if (!rootCheck.allowed) {
    return {
      games: [],
      summary: {
        launcher: 'steam',
        label: 'Steam',
        foundCount: 0,
        note: 'Skipped: Steam path is blocked by privacy guard.',
      },
    };
  }

  const libraryRoots = new Set<string>([path.normalize(steamPath)]);
  const vdfPath = path.join(steamPath, 'steamapps', 'libraryfolders.vdf');
  try {
    const vdfContent = await guard.readFile(vdfPath, 'utf8');
    for (const dir of parseLibraryFoldersVdf(vdfContent)) {
      libraryRoots.add(dir);
    }
  } catch {
    // Primary Steam folder may still contain appmanifests.
  }

  const games: DetectedGame[] = [];
  const seenAppIds = new Set<string>();

  for (const libRoot of libraryRoots) {
    const libCheck = await guard.checkPath(libRoot, 'list');
    if (!libCheck.allowed) continue;

    const steamappsDir = path.join(libRoot, 'steamapps');
    let files: string[];
    try {
      files = await guard.listDir(steamappsDir);
    } catch {
      continue;
    }

    for (const name of files) {
      if (!/^appmanifest_\d+\.acf$/i.test(name)) continue;
      let content: string;
      try {
        content = await guard.readFile(path.join(steamappsDir, name), 'utf8');
      } catch {
        continue;
      }
      const manifest = parseAppManifestAcf(content);
      if (!manifest || seenAppIds.has(manifest.appId)) continue;
      if (IGNORED_APP_NAMES.test(manifest.name)) continue;
      seenAppIds.add(manifest.appId);

      const commonRoot = path.resolve(steamappsDir, 'common');
      const installDir = path.resolve(commonRoot, manifest.installDirName);
      if (!installDir.toLowerCase().startsWith(`${commonRoot.toLowerCase()}${path.sep}`)) continue;
      const installCheck = await guard.checkPath(installDir, 'list');
      if (!installCheck.allowed) continue;

      const scan = await scanShallowExeAndHints(installDir, guard);
      games.push({
        id: `steam:${manifest.appId}`,
        name: manifest.name,
        launcher: 'steam',
        launcherAppId: manifest.appId,
        installDir,
        exePath: scan.exePath,
        exeName: scan.exeName,
        launchUri: `steam://rungameid/${manifest.appId}`,
        verifyUri: `steam://validate/${manifest.appId}`,
        antiCheatHint: scan.antiCheatHint,
        antiCheatReason: scan.antiCheatReason,
        isManual: false,
      });
    }
  }

  return {
    games,
    summary: {
      launcher: 'steam',
      label: 'Steam',
      foundCount: games.length,
      note: games.length === 0 ? 'No games installed in Steam libraries.' : undefined,
    },
  };
}
