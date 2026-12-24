import path from 'node:path';
import { runExec, type ExecRunner } from '../../exec';
import { getDefaultPrivacyGuard, type PrivacyGuard } from '../../privacyGuard';
import { isAllowedLauncherUri, type DetectedGame, type LauncherDetectionSummary } from '../types';
import { parseRegistrySubkeyBlocks } from './ea';

export async function detectUbisoftGames(
  options: { guard?: PrivacyGuard; exec?: ExecRunner } = {},
): Promise<{ games: DetectedGame[]; summary: LauncherDetectionSummary }> {
  const guard = options.guard ?? getDefaultPrivacyGuard();
  const exec = options.exec ?? runExec;
  const res = await exec(
    'reg.exe',
    ['query', 'HKLM\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs', '/s'],
    { allowNonZeroExit: true },
  ).catch(() => null);

  if (!res || res.dryRun || res.exitCode !== 0 || !res.stdout) {
    return {
      games: [],
      summary: {
        launcher: 'ubisoft',
        label: 'Ubisoft Connect',
        foundCount: 0,
        note: 'No Ubisoft Connect games detected.',
      },
    };
  }

  const games: DetectedGame[] = [];
  for (const block of parseRegistrySubkeyBlocks(res.stdout)) {
    const id = path.basename(block.key);
    const installDir = block.values['installdir'];
    if (!/^\d+$/.test(id) || !installDir) continue;

    const normalizedDir = path.normalize(installDir.replace(/\//g, '\\'));
    const check = await guard.checkPath(normalizedDir, 'list');
    if (!check.allowed) continue;

    const uri = `uplay://launch/${id}/0`;
    games.push({
      id: `ubisoft:${id}`,
      name: path.basename(normalizedDir) || `Ubisoft Game ${id}`,
      launcher: 'ubisoft',
      launcherAppId: id,
      installDir: normalizedDir,
      launchUri: isAllowedLauncherUri(uri) ? uri : undefined,
      antiCheatHint: false,
      isManual: false,
    });
  }

  return {
    games,
    summary: {
      launcher: 'ubisoft',
      label: 'Ubisoft Connect',
      foundCount: games.length,
      note: games.length === 0 ? 'No Ubisoft Connect games detected.' : undefined,
    },
  };
}
