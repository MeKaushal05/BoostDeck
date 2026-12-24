import type { ExecRunner } from '../../exec';
import type { PrivacyGuard } from '../../privacyGuard';
import type { DetectedGame, GameDetectionReport } from '../types';
import { detectEaGames } from './ea';
import { detectEpicGames } from './epic';
import { detectGogGames } from './gog';
import { detectRobloxGames } from './roblox';
import { detectSteamGames } from './steam';
import { detectUbisoftGames } from './ubisoft';
import { detectXboxGames } from './xbox';

export async function detectAllGames(
  options: { guard?: PrivacyGuard; exec?: ExecRunner } = {},
): Promise<GameDetectionReport> {
  const [steam, epic, xbox, ea, ubisoft, roblox, gog] = await Promise.all([
    detectSteamGames({ guard: options.guard, exec: options.exec }),
    detectEpicGames({ guard: options.guard }),
    detectXboxGames({ guard: options.guard, exec: options.exec }),
    detectEaGames({ guard: options.guard, exec: options.exec }),
    detectUbisoftGames({ guard: options.guard, exec: options.exec }),
    detectRobloxGames({ guard: options.guard }),
    detectGogGames({ guard: options.guard, exec: options.exec }),
  ]);

  const seen = new Set<string>();
  const games: DetectedGame[] = [];
  for (const list of [steam, epic, xbox, ea, ubisoft, roblox, gog]) {
    for (const g of list.games) {
      if (seen.has(g.id)) continue;
      seen.add(g.id);
      games.push(g);
    }
  }
  games.sort((a, b) => a.name.localeCompare(b.name));

  return {
    games,
    launchers: [
      steam.summary,
      epic.summary,
      xbox.summary,
      ea.summary,
      ubisoft.summary,
      roblox.summary,
      gog.summary,
    ],
  };
}
