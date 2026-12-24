import path from 'node:path';
import { getDefaultPrivacyGuard, type PrivacyGuard } from '../../privacyGuard';
import { type DetectedGame, type LauncherDetectionSummary } from '../types';

export async function detectRobloxGames(
  options: { guard?: PrivacyGuard; localAppDataOverride?: string } = {},
): Promise<{ games: DetectedGame[]; summary: LauncherDetectionSummary }> {
  const guard = options.guard ?? getDefaultPrivacyGuard();
  const localAppData = options.localAppDataOverride ?? process.env.LOCALAPPDATA;
  if (!localAppData) {
    return {
      games: [],
      summary: { launcher: 'roblox', label: 'Roblox', foundCount: 0, note: 'Not detected.' },
    };
  }

  const versionsDir = path.join(localAppData, 'Roblox', 'Versions');
  let entries;
  try {
    entries = await guard.listDirEntries(versionsDir);
  } catch {
    return {
      games: [],
      summary: {
        launcher: 'roblox',
        label: 'Roblox',
        foundCount: 0,
        note: 'Roblox client not found.',
      },
    };
  }

  const games: DetectedGame[] = [];
  for (const ent of entries) {
    if (!ent.isDirectory || !ent.name.toLowerCase().startsWith('version-')) continue;
    const exePath = path.join(ent.fullPath, 'RobloxPlayerBeta.exe');
    const st = await guard.lstatEntry(exePath).catch(() => null);
    if (st?.isFile && !st.isSymbolicLink) {
      games.push({
        id: 'roblox:player',
        name: 'Roblox Player',
        launcher: 'roblox',
        installDir: ent.fullPath,
        exePath,
        exeName: 'RobloxPlayerBeta.exe',
        antiCheatHint: true,
        antiCheatReason:
          'Roblox includes Hyperion anti-tamper; use Launch with priority instead of IFEO.',
        isManual: false,
      });
      break;
    }
  }

  return {
    games,
    summary: {
      launcher: 'roblox',
      label: 'Roblox',
      foundCount: games.length,
      note: games.length === 0 ? 'Roblox Player not found.' : undefined,
    },
  };
}
