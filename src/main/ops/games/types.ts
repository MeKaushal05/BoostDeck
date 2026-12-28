export type GameLauncherId =
  'steam' | 'epic' | 'xbox' | 'ea' | 'ubisoft' | 'roblox' | 'gog' | 'manual';

export type GamePriorityLevel = 'normal' | 'above-normal' | 'high';

export type IfeoCpuPriorityDword = 2 | 3 | 6;

export const GAME_PRIORITY_TO_IFEO: Record<GamePriorityLevel, IfeoCpuPriorityDword> = {
  normal: 2,
  high: 3,
  'above-normal': 6,
};

export const IFEO_TO_GAME_PRIORITY: Record<number, GamePriorityLevel> = {
  2: 'normal',
  3: 'high',
  6: 'above-normal',
};

export const GAME_PRIORITY_TO_PS_CLASS: Record<
  GamePriorityLevel,
  'Normal' | 'AboveNormal' | 'High'
> = {
  normal: 'Normal',
  'above-normal': 'AboveNormal',
  high: 'High',
};

export interface DetectedGame {
  id: string;
  name: string;
  launcher: GameLauncherId;
  launcherAppId?: string;
  installDir: string;
  exePath?: string;
  exeName?: string;
  launchUri?: string;
  verifyUri?: string;
  antiCheatHint: boolean;
  antiCheatReason?: string;
  isManual: boolean;
}

export interface LauncherDetectionSummary {
  launcher: GameLauncherId;
  label: string;
  foundCount: number;
  note?: string;
}

export interface GameDetectionReport {
  games: DetectedGame[];
  launchers: LauncherDetectionSummary[];
}

export interface GameProfileRecord {
  id: string;
  name: string;
  launcher: GameLauncherId;
  launcherAppId?: string;
  installDir: string;
  exePath?: string;
  exeName?: string;
  launchUri?: string;
  verifyUri?: string;
  launchArgs?: string;
  priority: GamePriorityLevel;
  boostOnLaunch: boolean;
  smartBalance: boolean;
  pinned: boolean;
  sortOrder: number;
  antiCheatHint: boolean;
  antiCheatReason?: string;
  isManual: boolean;
}

export interface GamesStoreFile {
  schemaVersion: 1;
  profiles: Record<string, GameProfileRecord>;
  hiddenIds: string[];
}

const ANTI_CHEAT_INSTALL_HINTS = [
  { token: 'easyanticheat', label: 'Easy Anti-Cheat' },
  { token: 'battleye', label: 'BattlEye' },
  { token: 'vanguard', label: 'Riot Vanguard' },
  { token: 'eaanticheat', label: 'EA Anti-Cheat' },
  { token: 'ricochet', label: 'Ricochet' },
  { token: 'punkbuster', label: 'PunkBuster' },
];

const IGNORED_EXE_RE =
  /^(unins\d*|setup|install|vcredist|vc_redist|dxsetup|dotnet|directx|crash|unitycrashhandler|ue4prereq|ueprereq|redist|cleanup|touchup|launcher|updater|helper|eac_|easyanticheat|beservice|beclient)/i;

export function detectAntiCheatHintFromNames(names: readonly string[]): {
  antiCheatHint: boolean;
  antiCheatReason?: string;
} {
  const lower = names.map((n) => n.toLowerCase());
  for (const hint of ANTI_CHEAT_INSTALL_HINTS) {
    if (lower.some((n) => n.includes(hint.token))) {
      return {
        antiCheatHint: true,
        antiCheatReason: `Detected ${hint.label} files in the install folder.`,
      };
    }
  }
  return { antiCheatHint: false };
}

export function pickLikelyGameExe(
  candidates: readonly { name: string; fullPath: string; size: number }[],
  gameName: string,
): { exePath: string; exeName: string } | null {
  const filtered = candidates.filter(
    (c) => c.name.toLowerCase().endsWith('.exe') && !IGNORED_EXE_RE.test(c.name),
  );
  if (filtered.length === 0) return null;

  const slug = gameName.toLowerCase().replace(/[^a-z0-9]/g, '');
  const scored = filtered.map((c) => {
    const base = c.name.toLowerCase().replace(/\.exe$/i, '');
    const baseSlug = base.replace(/[^a-z0-9]/g, '');
    let score = 0;
    if (slug && baseSlug === slug) score += 50;
    else if (slug && (baseSlug.includes(slug) || slug.includes(baseSlug))) score += 25;
    if (base.includes('shipping') || base.includes('x64')) score += 15;
    if (c.size > 5 * 1024 * 1024) score += 10;
    // Prefer shallower executables
    const depth = c.fullPath.split(/[\\/]/).length;
    score -= depth;
    return { c, score };
  });
  scored.sort((a, b) => b.score - a.score || b.c.size - a.c.size);
  const top = scored[0].c;
  return { exePath: top.fullPath, exeName: top.name };
}

export const ALLOWED_LAUNCHER_URI_RES: readonly RegExp[] = [
  /^steam:\/\/rungameid\/\d+$/i,
  /^steam:\/\/validate\/\d+$/i,
  /^steam:\/\/uninstall\/\d+$/i,
  /^com\.epicgames\.launcher:\/\/apps\/[A-Za-z0-9._:%-]+(?:\?action=launch&silent=true)?$/i,
  /^shell:AppsFolder\\[A-Za-z0-9._-]+![A-Za-z0-9._-]+$/i,
  /^uplay:\/\/launch\/\d+\/\d+$/i,
  /^origin2:\/\/game\/launch\/\?offerIds=[A-Za-z0-9._,-]+$/i,
  /^goggalaxy:\/\/openGameView\/\d+$/i,
];

export function isAllowedLauncherUri(uri: string): boolean {
  if (typeof uri !== 'string' || uri.length === 0 || uri.length > 300) return false;
  if (/[\0\r\n"'`$|;<>]/.test(uri)) return false;
  return ALLOWED_LAUNCHER_URI_RES.some((re) => re.test(uri));
}

export function sanitizeLaunchArgs(raw?: string): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return undefined;
  if (trimmed.length > 256) {
    throw new Error('Launch arguments are too long (max 256 characters).');
  }
  if (/[;&|`$<>"\r\n\0]/.test(trimmed)) {
    throw new Error('Launch arguments contain disallowed shell characters.');
  }
  return trimmed;
}
