import crypto from 'node:crypto';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export type JournalEntryKind =
  | 'registry'
  | 'power'
  | 'tweak'
  | 'startup'
  | 'task'
  | 'priority'
  | 'closed-app'
  | 'ifeo'
  | 'compat-fix';
export type JournalEntryStatus = 'pending' | 'reverted' | 'failed' | 'expired';

export const VOLATILE_JOURNAL_KINDS = new Set<JournalEntryKind>(['priority', 'closed-app']);
export const PERSISTENT_JOURNAL_KINDS = new Set<JournalEntryKind>([
  'registry',
  'power',
  'tweak',
  'startup',
  'task',
  'ifeo',
  'compat-fix',
]);

export const BOOT_TIME_DRIFT_TOLERANCE_MS = 120_000;

export function getCurrentBootTimeMs(): number {
  return Math.floor((Date.now() - os.uptime() * 1000) / 1000) * 1000;
}

export interface JournalEntry<TPrevious = unknown, TApplied = unknown> {
  id: string;
  kind: JournalEntryKind;
  subjectId: string;
  label: string;
  timestamp: string;
  bootTimeMs?: number;
  previous: TPrevious;
  applied: TApplied;
  status: JournalEntryStatus;
  revertedAt?: string;
  expiredReason?: string;
  lastError?: string;
}

export interface JournalSnapshot {
  schemaVersion: 1;
  entries: JournalEntry[];
  recoveredFromCorruptFile?: string;
}

export interface JournalStore {
  readonly filePath: string;
  load(): Promise<JournalSnapshot>;
  recordBeforeChange<TPrev, TNext>(input: {
    kind: JournalEntryKind;
    subjectId: string;
    label: string;
    previous: TPrev;
    applied: TNext;
    bootTimeMs?: number;
  }): Promise<JournalEntry<TPrev, TNext>>;
  markReverted(id: string): Promise<void>;
  markFailed(id: string, errorMessage: string): Promise<void>;
  expirePostRebootEntries(currentBootTimeMs?: number): Promise<number>;
  listPending(options?: {
    currentBootTimeMs?: number;
    persistentOnly?: boolean;
  }): Promise<JournalEntry[]>;
  revertEntry(id: string, reverter: (entry: JournalEntry) => Promise<void>): Promise<boolean>;
  revertAll(
    reverter: (entry: JournalEntry) => Promise<void>,
  ): Promise<{ reverted: string[]; failed: Array<{ id: string; error: string }> }>;
}

const VALID_ENTRY_KINDS = new Set<string>([
  'registry',
  'power',
  'tweak',
  'startup',
  'task',
  'priority',
  'closed-app',
  'ifeo',
  'compat-fix',
]);

function isValidEntry(value: unknown): value is JournalEntry {
  if (!value || typeof value !== 'object') return false;
  const e = value as Record<string, unknown>;
  return (
    typeof e.id === 'string' &&
    typeof e.kind === 'string' &&
    VALID_ENTRY_KINDS.has(e.kind) &&
    typeof e.subjectId === 'string' &&
    typeof e.label === 'string' &&
    typeof e.timestamp === 'string' &&
    (e.status === 'pending' ||
      e.status === 'reverted' ||
      e.status === 'failed' ||
      e.status === 'expired')
  );
}

function isValidSnapshot(value: unknown): value is JournalSnapshot {
  if (!value || typeof value !== 'object') return false;
  const s = value as Record<string, unknown>;
  return s.schemaVersion === 1 && Array.isArray(s.entries) && s.entries.every(isValidEntry);
}

async function renameWithRetry(src: string, dst: string, attempts = 4): Promise<void> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      await fs.rename(src, dst);
      return;
    } catch (err: unknown) {
      lastErr = err;
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 25 * (i + 1)));
    }
  }
  throw lastErr;
}

async function writeAtomicJson(filePath: string, data: JournalSnapshot): Promise<void> {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });
  const tmpName = `${path.basename(filePath)}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`;
  const tmpPath = path.join(dir, tmpName);
  const payload = JSON.stringify(data, null, 2) + '\n';

  let handle: fs.FileHandle | null = null;
  try {
    handle = await fs.open(tmpPath, 'w', 0o600);
    await handle.writeFile(payload, 'utf8');
    await handle.sync();
    await handle.close();
    handle = null;
    await renameWithRetry(tmpPath, filePath);
  } catch (err) {
    if (handle) {
      await handle.close().catch(() => undefined);
    }
    await fs.unlink(tmpPath).catch(() => undefined);
    throw err;
  }
}

export function getDefaultJournalPath(): string {
  const appData = process.env.APPDATA;
  if (!appData) {
    throw new Error('APPDATA environment variable is not set.');
  }
  return path.join(appData, 'BoostDeck', 'journal.json');
}

export function createJournalStore(filePath?: string): JournalStore {
  const resolvedPath = filePath ?? getDefaultJournalPath();
  let lastRecoveredCorruptFile: string | undefined;

  const load = async (): Promise<JournalSnapshot> => {
    let raw: string;
    try {
      raw = await fs.readFile(resolvedPath, 'utf8');
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return {
          schemaVersion: 1,
          entries: [],
          ...(lastRecoveredCorruptFile
            ? { recoveredFromCorruptFile: lastRecoveredCorruptFile }
            : {}),
        };
      }
      throw err;
    }

    try {
      const parsed: unknown = JSON.parse(raw.replace(/^\uFEFF/, ''));
      if (isValidSnapshot(parsed)) {
        if (lastRecoveredCorruptFile && !parsed.recoveredFromCorruptFile) {
          return { ...parsed, recoveredFromCorruptFile: lastRecoveredCorruptFile };
        }
        return parsed;
      }
    } catch {
      // Fall through to quarantine recovery below.
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupName = `journal.corrupt.${stamp}.json`;
    const backupPath = path.join(path.dirname(resolvedPath), backupName);
    await renameWithRetry(resolvedPath, backupPath).catch(() => undefined);
    lastRecoveredCorruptFile = backupName;

    const recovered: JournalSnapshot = {
      schemaVersion: 1,
      entries: [],
      recoveredFromCorruptFile: backupName,
    };
    await writeAtomicJson(resolvedPath, recovered);
    return recovered;
  };

  const recordBeforeChange = async <TPrev, TNext>(input: {
    kind: JournalEntryKind;
    subjectId: string;
    label: string;
    previous: TPrev;
    applied: TNext;
    bootTimeMs?: number;
  }): Promise<JournalEntry<TPrev, TNext>> => {
    const snapshot = await load();
    const entry: JournalEntry<TPrev, TNext> = {
      id: crypto.randomUUID(),
      kind: input.kind,
      subjectId: input.subjectId,
      label: input.label,
      timestamp: new Date().toISOString(),
      bootTimeMs: input.bootTimeMs ?? getCurrentBootTimeMs(),
      previous: input.previous,
      applied: input.applied,
      status: 'pending',
    };
    snapshot.entries.push(entry);
    await writeAtomicJson(resolvedPath, snapshot);
    return entry;
  };

  const markReverted = async (id: string): Promise<void> => {
    const snapshot = await load();
    const target = snapshot.entries.find((e) => e.id === id);
    if (!target) return;
    target.status = 'reverted';
    target.revertedAt = new Date().toISOString();
    delete target.lastError;
    await writeAtomicJson(resolvedPath, snapshot);
  };

  const markFailed = async (id: string, errorMessage: string): Promise<void> => {
    const snapshot = await load();
    const target = snapshot.entries.find((e) => e.id === id);
    if (!target) return;
    target.status = 'failed';
    target.lastError = errorMessage;
    await writeAtomicJson(resolvedPath, snapshot);
  };

  const expirePostRebootEntries = async (
    currentBootTimeMs = getCurrentBootTimeMs(),
  ): Promise<number> => {
    const snapshot = await load();
    let expiredCount = 0;
    for (const entry of snapshot.entries) {
      if (
        (entry.status === 'pending' || entry.status === 'failed') &&
        VOLATILE_JOURNAL_KINDS.has(entry.kind) &&
        typeof entry.bootTimeMs === 'number' &&
        Math.abs(currentBootTimeMs - entry.bootTimeMs) > BOOT_TIME_DRIFT_TOLERANCE_MS
      ) {
        entry.status = 'expired';
        entry.expiredReason = 'Expired after reboot (process state no longer applies).';
        delete entry.lastError;
        expiredCount += 1;
      }
    }
    if (expiredCount > 0) {
      await writeAtomicJson(resolvedPath, snapshot);
    }
    return expiredCount;
  };

  const listPending = async (options?: {
    currentBootTimeMs?: number;
    persistentOnly?: boolean;
  }): Promise<JournalEntry[]> => {
    await expirePostRebootEntries(options?.currentBootTimeMs);
    const snapshot = await load();
    return snapshot.entries.filter((e) => {
      if (e.status !== 'pending' && e.status !== 'failed') return false;
      if (options?.persistentOnly && !PERSISTENT_JOURNAL_KINDS.has(e.kind)) return false;
      return true;
    });
  };

  const revertEntry = async (
    id: string,
    reverter: (entry: JournalEntry) => Promise<void>,
  ): Promise<boolean> => {
    const snapshot = await load();
    const entry = snapshot.entries.find((e) => e.id === id);
    if (!entry || entry.status === 'reverted') {
      return false;
    }
    try {
      await reverter(entry);
      await markReverted(id);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await markFailed(id, msg);
      throw err;
    }
  };

  const revertAll = async (
    reverter: (entry: JournalEntry) => Promise<void>,
  ): Promise<{ reverted: string[]; failed: Array<{ id: string; error: string }> }> => {
    const pending = [...(await listPending())].reverse();
    const reverted: string[] = [];
    const failed: Array<{ id: string; error: string }> = [];

    for (const entry of pending) {
      try {
        await reverter(entry);
        await markReverted(entry.id);
        reverted.push(entry.id);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await markFailed(entry.id, msg);
        failed.push({ id: entry.id, error: msg });
      }
    }

    return { reverted, failed };
  };

  return {
    filePath: resolvedPath,
    load,
    recordBeforeChange,
    markReverted,
    markFailed,
    expirePostRebootEntries,
    listPending,
    revertEntry,
    revertAll,
  };
}
