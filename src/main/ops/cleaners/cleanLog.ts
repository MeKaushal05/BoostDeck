import path from 'node:path';
import type { CleanRunLogDto } from '@shared/ipc';
import { getDefaultPrivacyGuard, type PrivacyGuard } from '../privacyGuard';

export function getDefaultCleanLogPath(): string {
  const appData = process.env.APPDATA;
  if (!appData) {
    throw new Error('APPDATA environment variable is not set.');
  }
  return path.join(appData, 'BoostDeck', 'clean-log.json');
}

export interface CleanLogStore {
  readonly filePath: string;
  load(): Promise<CleanRunLogDto | null>;
  save(entry: CleanRunLogDto): Promise<void>;
}

/**
 * Local-only record of the most recent clean run (no network, no telemetry).
 */
export function createCleanLogStore(
  options: { filePath?: string; guard?: PrivacyGuard } = {},
): CleanLogStore {
  const filePath = options.filePath ?? getDefaultCleanLogPath();
  const guard = options.guard ?? getDefaultPrivacyGuard();

  return {
    filePath,
    async load() {
      try {
        const raw = await guard.readFile(filePath, 'utf8');
        const parsed = JSON.parse(raw.replace(/^\uFEFF/, '')) as CleanRunLogDto;
        if (parsed && typeof parsed.timestamp === 'string' && Array.isArray(parsed.cleaners)) {
          return parsed;
        }
        return null;
      } catch {
        return null;
      }
    },
    async save(entry) {
      await guard.writeFile(filePath, JSON.stringify(entry, null, 2) + '\n', {
        ensureParentDir: true,
      });
    },
  };
}
