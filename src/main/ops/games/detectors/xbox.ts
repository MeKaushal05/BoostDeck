import path from 'node:path';
import { runInternalPowerShell, type ExecRunner } from '../../exec';
import { getDefaultPrivacyGuard, type PrivacyGuard } from '../../privacyGuard';
import { isAllowedLauncherUri, type DetectedGame, type LauncherDetectionSummary } from '../types';

export interface XboxPackageEntry {
  name: string;
  packageFamilyName: string;
  packageFullName: string;
  installLocation: string;
  publisher?: string;
  isXboxFolder: boolean;
}

const EXCLUDED_NON_GAME_NAMES =
  /^(microsoft\.xbox|microsoft\.gamingapp|microsoft\.gamingservices|microsoft\.store|microsoft\.windows|microsoft\.edge|microsoft\.desktop|microsoft\.heif|microsoft\.vp9|microsoft\.webmedia|microsoft\.webp|microsoft\.av1|microsoft\.raw|microsoft\.paint|microsoft\.screen|microsoft\.notepad|microsoft\.calculator|microsoft\.bing|microsoft\.todos|microsoft\.people|microsoft\.alarms|microsoft\.camera|microsoft\.maps|microsoft\.photos|microsoft\.sound|microsoft\.sticky|microsoft\.yourphone|microsoft\.zune|microsoft\.gethelp|microsoft\.getstarted|microsoft\.feedback|microsoft\.office|microsoft\.outlook|microsoft\.teams|microsoft\.sec|microsoft\.powerautomate|microsoft\.clipchamp|microsoft\.copilot)/i;

export function parseXboxAppxManifest(xml: string): {
  displayName?: string;
  executable?: string;
  appId?: string;
  markedAsGame: boolean;
} {
  const displayMatch = xml.match(/<DisplayName>([^<]+)<\/DisplayName>/i);
  const exeMatch = xml.match(/<Application\b[^>]*\bId="([^"]+)"[^>]*\bExecutable="([^"]+)"/i);
  const exeMatchAlt = xml.match(/<Application\b[^>]*\bExecutable="([^"]+)"[^>]*\bId="([^"]+)"/i);
  const markedAsGame =
    /Category="windows\.game"/i.test(xml) ||
    /Microsoft\.GameConfig/i.test(xml) ||
    /GameRuntime/i.test(xml);

  const rawDisplay = displayMatch?.[1]?.trim();
  const displayName = rawDisplay && !rawDisplay.startsWith('ms-resource:') ? rawDisplay : undefined;
  return {
    displayName,
    appId: exeMatch?.[1] ?? exeMatchAlt?.[2],
    executable: exeMatch?.[2] ?? exeMatchAlt?.[1],
    markedAsGame,
  };
}

export async function detectXboxGames(
  options: {
    guard?: PrivacyGuard;
    exec?: ExecRunner;
    packagesOverride?: readonly XboxPackageEntry[];
  } = {},
): Promise<{ games: DetectedGame[]; summary: LauncherDetectionSummary }> {
  const guard = options.guard ?? getDefaultPrivacyGuard();
  let packages: XboxPackageEntry[] = [];

  if (options.packagesOverride) {
    packages = [...options.packagesOverride];
  } else {
    try {
      const res = await runInternalPowerShell(
        'listXboxPackages',
        { timeoutMs: 12_000, allowNonZeroExit: true },
        options.exec,
      );
      if (!res.dryRun && res.stdout.trim()) {
        const parsed = JSON.parse(res.stdout.trim()) as XboxPackageEntry | XboxPackageEntry[];
        packages = Array.isArray(parsed) ? parsed : [parsed];
      }
    } catch {
      return {
        games: [],
        summary: {
          launcher: 'xbox',
          label: 'Xbox / Store',
          foundCount: 0,
          note: 'Unable to query installed Xbox packages.',
        },
      };
    }
  }

  const games: DetectedGame[] = [];
  for (const pkg of packages) {
    if (!pkg.installLocation || !pkg.packageFamilyName) continue;
    if (EXCLUDED_NON_GAME_NAMES.test(pkg.name)) continue;

    const installCheck = await guard.checkPath(pkg.installLocation, 'list');
    if (!installCheck.allowed) continue;

    const isInXboxFolder = pkg.isXboxFolder || /\\xboxgames\\/i.test(pkg.installLocation);
    let manifestXml = '';
    try {
      manifestXml = await guard.readFile(
        path.join(pkg.installLocation, 'AppxManifest.xml'),
        'utf8',
      );
    } catch {
      // Fallback: check MicrosoftGame.config if inside XboxGames folder
    }

    let hasGameConfig = false;
    if (isInXboxFolder) {
      const st = await guard
        .lstatEntry(path.join(pkg.installLocation, 'MicrosoftGame.config'))
        .catch(() => null);
      hasGameConfig = Boolean(st?.isFile);
    }

    const parsed = parseXboxAppxManifest(manifestXml);
    // Strict Xbox filter: only packages under XboxGames folders OR explicitly marked as games.
    if (!isInXboxFolder && !parsed.markedAsGame && !hasGameConfig) {
      continue;
    }

    const appId = parsed.appId ?? 'App';
    const launchCandidate = `shell:AppsFolder\\${pkg.packageFamilyName}!${appId}`;
    const launchUri = isAllowedLauncherUri(launchCandidate) ? launchCandidate : undefined;
    const installRoot = path.resolve(pkg.installLocation);
    const exeCandidate = parsed.executable
      ? path.resolve(installRoot, parsed.executable)
      : undefined;
    const exePath =
      exeCandidate &&
      exeCandidate.toLowerCase().startsWith(`${installRoot.toLowerCase()}${path.sep}`)
        ? exeCandidate
        : undefined;
    const exeName = exePath ? path.basename(exePath) : undefined;

    games.push({
      id: `xbox:${pkg.packageFamilyName}`,
      name: (parsed.displayName ?? pkg.name.split('.').slice(1).join(' ')) || pkg.name,
      launcher: 'xbox',
      launcherAppId: pkg.packageFamilyName,
      installDir: path.normalize(pkg.installLocation),
      exePath,
      exeName,
      launchUri,
      antiCheatHint: false,
      isManual: false,
    });
  }

  return {
    games,
    summary: {
      launcher: 'xbox',
      label: 'Xbox / Store',
      foundCount: games.length,
      note: games.length === 0 ? 'No Xbox or Microsoft Store games found.' : undefined,
    },
  };
}
