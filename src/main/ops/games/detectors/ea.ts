import path from 'node:path';
import { runExec, type ExecRunner } from '../../exec';
import { getDefaultPrivacyGuard, type PrivacyGuard } from '../../privacyGuard';
import { type DetectedGame, type LauncherDetectionSummary } from '../types';

export function parseRegistrySubkeyBlocks(stdout: string): Array<{
  key: string;
  values: Record<string, string>;
}> {
  const blocks: Array<{ key: string; values: Record<string, string> }> = [];
  let current: { key: string; values: Record<string, string> } | null = null;
  for (const line of stdout.split(/\r?\n/)) {
    if (/^HKEY_/i.test(line.trim())) {
      current = { key: line.trim(), values: {} };
      blocks.push(current);
      continue;
    }
    if (!current) continue;
    const m = line.match(/^\s+(.+?)\s{2,}(REG_[A-Z_]+)\s+(.*)$/i);
    if (m) {
      current.values[m[1].trim().toLowerCase()] = m[3].trim();
    }
  }
  return blocks;
}

export async function detectEaGames(
  options: { guard?: PrivacyGuard; exec?: ExecRunner } = {},
): Promise<{ games: DetectedGame[]; summary: LauncherDetectionSummary }> {
  const guard = options.guard ?? getDefaultPrivacyGuard();
  const exec = options.exec ?? runExec;
  const keys = ['HKLM\\SOFTWARE\\EA Games', 'HKLM\\SOFTWARE\\WOW6432Node\\EA Games'];
  const games: DetectedGame[] = [];
  const seen = new Set<string>();

  for (const rootKey of keys) {
    const res = await exec('reg.exe', ['query', rootKey, '/s'], {
      allowNonZeroExit: true,
    }).catch(() => null);
    if (!res || res.dryRun || res.exitCode !== 0 || !res.stdout) continue;

    for (const block of parseRegistrySubkeyBlocks(res.stdout)) {
      const installDir = block.values['install dir'];
      const displayName = block.values['displayname'] ?? path.basename(block.key);
      if (!installDir || seen.has(displayName.toLowerCase())) continue;
      const check = await guard.checkPath(installDir, 'list');
      if (!check.allowed) continue;
      seen.add(displayName.toLowerCase());

      games.push({
        id: `ea:${displayName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        name: displayName,
        launcher: 'ea',
        installDir: path.normalize(installDir),
        antiCheatHint: false,
        isManual: false,
      });
    }
  }

  return {
    games,
    summary: {
      launcher: 'ea',
      label: 'EA App',
      foundCount: games.length,
      note: games.length === 0 ? 'No EA App games detected.' : undefined,
    },
  };
}
