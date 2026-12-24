import path from 'node:path';
import { runExec, type ExecRunner } from '../../exec';
import { getDefaultPrivacyGuard, type PrivacyGuard } from '../../privacyGuard';
import { isAllowedLauncherUri, type DetectedGame, type LauncherDetectionSummary } from '../types';
import { parseRegistrySubkeyBlocks } from './ea';

export async function detectGogGames(
  options: { guard?: PrivacyGuard; exec?: ExecRunner } = {},
): Promise<{ games: DetectedGame[]; summary: LauncherDetectionSummary }> {
  const guard = options.guard ?? getDefaultPrivacyGuard();
  const exec = options.exec ?? runExec;
  const res = await exec(
    'reg.exe',
    ['query', 'HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\Games', '/s'],
    { allowNonZeroExit: true },
  ).catch(() => null);

  if (!res || res.dryRun || res.exitCode !== 0 || !res.stdout) {
    return {
      games: [],
      summary: {
        launcher: 'gog',
        label: 'GOG Galaxy',
        foundCount: 0,
        note: 'No GOG Galaxy games detected.',
      },
    };
  }

  const games: DetectedGame[] = [];
  for (const block of parseRegistrySubkeyBlocks(res.stdout)) {
    const id = path.basename(block.key);
    const name = block.values['gamename'] ?? block.values['gameid'];
    const installDir = block.values['path'];
    const exePath = block.values['exe'];
    if (!name || !installDir) continue;

    const check = await guard.checkPath(installDir, 'list');
    if (!check.allowed) continue;

    const uri = /^\d+$/.test(id) ? `goggalaxy://openGameView/${id}` : undefined;
    games.push({
      id: `gog:${id}`,
      name,
      launcher: 'gog',
      launcherAppId: id,
      installDir: path.normalize(installDir),
      exePath: exePath ? path.normalize(exePath) : undefined,
      exeName: exePath ? path.basename(exePath) : undefined,
      launchUri: uri && isAllowedLauncherUri(uri) ? uri : undefined,
      antiCheatHint: false,
      isManual: false,
    });
  }

  return {
    games,
    summary: {
      launcher: 'gog',
      label: 'GOG Galaxy',
      foundCount: games.length,
      note: games.length === 0 ? 'No GOG Galaxy games detected.' : undefined,
    },
  };
}
