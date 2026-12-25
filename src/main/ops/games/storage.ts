import path from 'node:path';
import { getDefaultPrivacyGuard, type PrivacyGuard } from '../privacyGuard';
import { isAllowedLauncherUri, type DetectedGame, type GameLauncherId } from './types';

export interface GameStorageEntryDto {
  id: string;
  name: string;
  launcher: GameLauncherId;
  installDir: string;
  sizeBytes: number;
  fileCount: number;
  skippedCount: number;
  lastPlayedIso: string | null;
  uninstallUri: string | null;
  uninstallMethod: 'steam-uri' | 'windows-apps';
}

export function parseSteamLastPlayed(manifestContent: string): string | null {
  const lastPlayed = manifestContent.match(/"LastPlayed"\s+"(\d+)"/i);
  const lastUpdated = manifestContent.match(/"LastUpdated"\s+"(\d+)"/i);
  const epochSec = Number(lastPlayed?.[1] ?? lastUpdated?.[1] ?? 0);
  if (!Number.isFinite(epochSec) || epochSec <= 0) return null;
  return new Date(epochSec * 1000).toISOString();
}

export function buildUninstallAction(game: Pick<DetectedGame, 'launcher' | 'launcherAppId'>): {
  uninstallUri: string | null;
  uninstallMethod: 'steam-uri' | 'windows-apps';
} {
  if (game.launcher === 'steam' && game.launcherAppId && /^\d+$/.test(game.launcherAppId)) {
    const uri = `steam://uninstall/${game.launcherAppId}`;
    if (isAllowedLauncherUri(uri)) {
      return { uninstallUri: uri, uninstallMethod: 'steam-uri' };
    }
  }
  return { uninstallUri: 'ms-settings:appsfeatures', uninstallMethod: 'windows-apps' };
}

export async function measureGameStorage(
  games: readonly DetectedGame[],
  options: { guard?: PrivacyGuard } = {},
): Promise<GameStorageEntryDto[]> {
  const guard = options.guard ?? getDefaultPrivacyGuard();
  const results: GameStorageEntryDto[] = [];

  for (const game of games) {
    let sizeBytes = 0;
    let fileCount = 0;
    let skippedCount = 0;
    let lastPlayedIso: string | null = null;

    const rootCheck = await guard.checkPath(game.installDir, 'list');
    if (!rootCheck.allowed) {
      skippedCount += 1;
    } else {
      const rootStat = await guard.lstatEntry(game.installDir).catch(() => null);
      if (rootStat?.isDirectory && !rootStat.isSymbolicLink) {
        const stack = [rootStat.fullPath];
        while (stack.length > 0) {
          const dir = stack.pop()!;
          let children;
          try {
            children = await guard.listDirEntries(dir);
          } catch {
            skippedCount += 1;
            continue;
          }
          for (const child of children) {
            if (child.isSymbolicLink) {
              skippedCount += 1;
              continue;
            }
            if (child.isDirectory) {
              stack.push(child.fullPath);
            } else if (child.isFile) {
              sizeBytes += child.size;
              fileCount += 1;
            }
          }
        }
      }
    }

    if (game.launcher === 'steam' && game.launcherAppId && /^\d+$/.test(game.launcherAppId)) {
      const steamappsDir = path.dirname(path.dirname(game.installDir));
      const acfPath = path.join(steamappsDir, `appmanifest_${game.launcherAppId}.acf`);
      try {
        const acf = await guard.readFile(acfPath, 'utf8');
        lastPlayedIso = parseSteamLastPlayed(acf);
      } catch {
        lastPlayedIso = null;
      }
    }

    const uninstall = buildUninstallAction(game);
    results.push({
      id: game.id,
      name: game.name,
      launcher: game.launcher,
      installDir: game.installDir,
      sizeBytes,
      fileCount,
      skippedCount,
      lastPlayedIso,
      uninstallUri: uninstall.uninstallUri,
      uninstallMethod: uninstall.uninstallMethod,
    });
  }

  results.sort((a, b) => b.sizeBytes - a.sizeBytes);
  return results;
}
