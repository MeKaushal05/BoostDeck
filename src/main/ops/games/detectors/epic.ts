import path from 'node:path';
import { getDefaultPrivacyGuard, type PrivacyGuard } from '../../privacyGuard';
import {
  detectAntiCheatHintFromNames,
  isAllowedLauncherUri,
  type DetectedGame,
  type LauncherDetectionSummary,
} from '../types';

export interface EpicManifestJson {
  DisplayName?: string;
  InstallLocation?: string;
  LaunchExecutable?: string;
  CatalogNamespace?: string;
  CatalogItemId?: string;
  AppName?: string;
  bIsIncompleteInstall?: boolean;
}

export function parseEpicManifest(raw: string): EpicManifestJson | null {
  try {
    const parsed = JSON.parse(raw.replace(/^\uFEFF/, '')) as EpicManifestJson;
    if (!parsed || typeof parsed !== 'object') return null;
    if (!parsed.DisplayName || !parsed.InstallLocation || parsed.bIsIncompleteInstall) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function detectEpicGames(
  options: {
    guard?: PrivacyGuard;
    programDataOverride?: string;
  } = {},
): Promise<{ games: DetectedGame[]; summary: LauncherDetectionSummary }> {
  const guard = options.guard ?? getDefaultPrivacyGuard();
  const programData = options.programDataOverride ?? process.env.PROGRAMDATA;
  if (!programData) {
    return {
      games: [],
      summary: { launcher: 'epic', label: 'Epic Games', foundCount: 0, note: 'Not detected.' },
    };
  }

  const manifestsDir = path.join(programData, 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
  let names: string[];
  try {
    names = await guard.listDir(manifestsDir);
  } catch {
    return {
      games: [],
      summary: {
        launcher: 'epic',
        label: 'Epic Games',
        foundCount: 0,
        note: 'Epic Games Launcher manifests not found.',
      },
    };
  }

  const games: DetectedGame[] = [];
  for (const name of names) {
    if (!name.toLowerCase().endsWith('.item')) continue;
    let raw: string;
    try {
      raw = await guard.readFile(path.join(manifestsDir, name), 'utf8');
    } catch {
      continue;
    }
    const item = parseEpicManifest(raw);
    if (!item || !item.DisplayName || !item.InstallLocation) continue;

    const installCheck = await guard.checkPath(item.InstallLocation, 'list');
    if (!installCheck.allowed) continue;

    const installRoot = path.resolve(item.InstallLocation);
    const exeCandidate = item.LaunchExecutable
      ? path.resolve(installRoot, item.LaunchExecutable)
      : undefined;
    const exePath =
      exeCandidate &&
      exeCandidate.toLowerCase().startsWith(`${installRoot.toLowerCase()}${path.sep}`)
        ? exeCandidate
        : undefined;
    const exeName = exePath ? path.basename(exePath) : undefined;
    const appId = item.AppName ?? item.CatalogItemId ?? name.replace(/\.item$/i, '');

    let launchUri: string | undefined;
    if (item.CatalogNamespace && item.CatalogItemId && item.AppName) {
      const candidate = `com.epicgames.launcher://apps/${encodeURIComponent(item.CatalogNamespace)}%3A${encodeURIComponent(item.CatalogItemId)}%3A${encodeURIComponent(item.AppName)}?action=launch&silent=true`;
      if (isAllowedLauncherUri(candidate)) {
        launchUri = candidate;
      }
    }

    let hint = { antiCheatHint: false } as { antiCheatHint: boolean; antiCheatReason?: string };
    try {
      const top = await guard.listDir(item.InstallLocation);
      hint = detectAntiCheatHintFromNames(top);
    } catch {
      // Folder may not be readable.
    }

    games.push({
      id: `epic:${appId}`,
      name: item.DisplayName.trim(),
      launcher: 'epic',
      launcherAppId: appId,
      installDir: path.normalize(item.InstallLocation),
      exePath,
      exeName,
      launchUri,
      antiCheatHint: hint.antiCheatHint,
      antiCheatReason: hint.antiCheatReason,
      isManual: false,
    });
  }

  return {
    games,
    summary: {
      launcher: 'epic',
      label: 'Epic Games',
      foundCount: games.length,
      note: games.length === 0 ? 'No Epic Games manifests found.' : undefined,
    },
  };
}
