import crypto from 'node:crypto';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runInternalPowerShell } from './exec';

export const MAX_JOURNAL_BYTES = 2 * 1024 * 1024; // 2 MB cap
export const MAX_JOURNAL_ENTRIES = 500;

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

const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_EXE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,63}\.exe$/;
const RESERVED_WIN_NAMES = new Set([
  'con',
  'prn',
  'aux',
  'nul',
  'com1',
  'com2',
  'com3',
  'com4',
  'com5',
  'com6',
  'com7',
  'com8',
  'com9',
  'lpt1',
  'lpt2',
  'lpt3',
  'lpt4',
  'lpt5',
  'lpt6',
  'lpt7',
  'lpt8',
  'lpt9',
]);
const ALLOWED_STARTUP_APPROVED_SUBKEYS = new Set([
  'software\\microsoft\\windows\\currentversion\\explorer\\startupapproved\\run',
  'software\\microsoft\\windows\\currentversion\\explorer\\startupapproved\\run32',
  'software\\microsoft\\windows\\currentversion\\explorer\\startupapproved\\startupfolder',
]);
const ALLOWED_COMPAT_SUBKEYS = new Set([
  'software\\microsoft\\windows nt\\currentversion\\appcompatflags\\layers',
  'software\\microsoft\\directx\\usergpupreferences',
]);
const ALLOWED_PRIORITY_CLASSES = new Set(['Idle', 'BelowNormal', 'Normal', 'AboveNormal', 'High']);
const PROTECTED_TASK_RE =
  /(defender|msmpeng|securityhealth|smartscreen|windowsupdate|vanguard|battleye|easyanticheat|anticheat)/i;

function isSafeDwordIn(val: unknown, allowed: readonly string[]): boolean {
  if (!val || typeof val !== 'object') return false;
  const r = val as Record<string, unknown>;
  if (r.exists === false) return true;
  if (r.exists !== true || r.type !== 'REG_DWORD' || typeof r.data !== 'string') return false;
  const normalized = /^0x[0-9a-f]+$/i.test(r.data.trim())
    ? String(parseInt(r.data.trim(), 16))
    : r.data.trim();
  return allowed.includes(normalized);
}

function isSafeNumericSzIn(val: unknown, min: number, max: number): boolean {
  if (!val || typeof val !== 'object') return false;
  const r = val as Record<string, unknown>;
  if (r.exists === false) return true;
  if (r.exists !== true || r.type !== 'REG_SZ' || typeof r.data !== 'string') return false;
  if (!/^\d{1,3}$/.test(r.data.trim())) return false;
  const n = Number(r.data.trim());
  return Number.isInteger(n) && n >= min && n <= max;
}

function isSafeBinaryHex(val: unknown): boolean {
  if (!val || typeof val !== 'object') return false;
  const r = val as Record<string, unknown>;
  if (r.exists === false) return true;
  return (
    r.exists === true &&
    r.type === 'REG_BINARY' &&
    typeof r.data === 'string' &&
    r.data.length >= 2 &&
    r.data.length <= 64 &&
    r.data.length % 2 === 0 &&
    /^[0-9a-f]+$/i.test(r.data)
  );
}

function isSafeExeNameStrict(raw: unknown): raw is string {
  if (typeof raw !== 'string' || !SAFE_EXE_NAME_RE.test(raw) || raw.includes('..')) return false;
  const stem = raw.slice(0, -4).split('.')[0].trim().toLowerCase();
  return !RESERVED_WIN_NAMES.has(stem);
}

function isSafePowerState(val: unknown): boolean {
  if (!val || typeof val !== 'object') return false;
  const p = val as Record<string, unknown>;
  return typeof p.guid === 'string' && GUID_RE.test(p.guid) && typeof p.name === 'string';
}

export function validateJournalEntryPayload(entry: JournalEntry): {
  valid: boolean;
  reason?: string;
} {
  if (entry.kind === 'tweak') {
    const prev = entry.previous;
    const app = entry.applied;
    if (!prev || typeof prev !== 'object' || !app || typeof app !== 'object') {
      return { valid: false, reason: 'Tweak snapshot must be an object.' };
    }
    const p = prev as Record<string, unknown>;
    const a = app as Record<string, unknown>;
    switch (entry.subjectId) {
      case 'game-mode':
        return isSafeDwordIn(p.autoGameModeEnabled, ['0', '1']) &&
          isSafeDwordIn(a.autoGameModeEnabled, ['0', '1'])
          ? { valid: true }
          : { valid: false, reason: 'Game Mode value must be absent or REG_DWORD 0 or 1.' };
      case 'pause-notifications':
        return isSafeDwordIn(p.toastsEnabled, ['0', '1']) &&
          isSafeDwordIn(a.toastsEnabled, ['0', '1'])
          ? { valid: true }
          : {
              valid: false,
              reason: 'Notification toast value must be absent or REG_DWORD 0 or 1.',
            };
      case 'game-dvr':
        return isSafeDwordIn(p.gameDvrEnabled, ['0', '1']) &&
          isSafeDwordIn(p.appCaptureEnabled, ['0', '1']) &&
          isSafeDwordIn(a.gameDvrEnabled, ['0', '1']) &&
          isSafeDwordIn(a.appCaptureEnabled, ['0', '1'])
          ? { valid: true }
          : { valid: false, reason: 'GameDVR values must be absent or REG_DWORD 0 or 1.' };
      case 'game-bar-shortcut':
        return isSafeDwordIn(p.useNexus, ['0', '1']) && isSafeDwordIn(a.useNexus, ['0', '1'])
          ? { valid: true }
          : { valid: false, reason: 'Game Bar shortcut value must be absent or REG_DWORD 0 or 1.' };
      case 'hags':
        return isSafeDwordIn(p.hwSchMode, ['1', '2']) && isSafeDwordIn(a.hwSchMode, ['1', '2'])
          ? { valid: true }
          : { valid: false, reason: 'HAGS HwSchMode must be absent or REG_DWORD 1 or 2.' };
      case 'pointer-precision':
        return isSafeNumericSzIn(p.mouseSpeed, 0, 2) &&
          isSafeNumericSzIn(p.mouseThreshold1, 0, 100) &&
          isSafeNumericSzIn(p.mouseThreshold2, 0, 100) &&
          isSafeNumericSzIn(a.mouseSpeed, 0, 2) &&
          isSafeNumericSzIn(a.mouseThreshold1, 0, 100) &&
          isSafeNumericSzIn(a.mouseThreshold2, 0, 100)
          ? { valid: true }
          : {
              valid: false,
              reason:
                'Mouse values must be absent or numeric REG_SZ strings in range (speed 0-2, thresholds 0-100).',
            };
      case 'power-plan':
        return isSafePowerState(p) && isSafePowerState(a)
          ? { valid: true }
          : { valid: false, reason: 'Power plan tweak requires valid UUID GUIDs.' };
      default:
        return { valid: false, reason: `Unknown tweak subjectId: ${entry.subjectId}` };
    }
  }

  if (entry.kind === 'power') {
    return isSafePowerState(entry.previous) &&
      (entry.applied === undefined || isSafePowerState(entry.applied))
      ? { valid: true }
      : { valid: false, reason: 'Power journal entry requires valid UUID GUIDs.' };
  }

  if (entry.kind === 'ifeo') {
    const p = entry.previous as Record<string, unknown> | null;
    const a = entry.applied as Record<string, unknown> | null;
    if (!p || typeof p !== 'object' || !a || typeof a !== 'object') {
      return { valid: false, reason: 'IFEO journal snapshot must be an object.' };
    }
    if (!isSafeExeNameStrict(p.exeName) || !isSafeExeNameStrict(a.exeName)) {
      return { valid: false, reason: 'IFEO journal entry has an invalid executable name.' };
    }
    if (
      !isSafeDwordIn(p.previousValue, ['2', '3', '6']) ||
      !isSafeDwordIn(a.value, ['2', '3', '6'])
    ) {
      return {
        valid: false,
        reason: 'IFEO CpuPriorityClass must be absent or REG_DWORD 2, 3, or 6.',
      };
    }
    return { valid: true };
  }

  if (entry.kind === 'startup') {
    const p = entry.previous as Record<string, unknown> | null;
    if (!p || typeof p !== 'object') {
      return { valid: false, reason: 'Startup journal snapshot must be an object.' };
    }
    if (p.kind !== 'registry' && p.kind !== 'folder') {
      return { valid: false, reason: 'Invalid startup entry kind.' };
    }
    if (p.hive !== 'HKCU' && p.hive !== 'HKLM') {
      return { valid: false, reason: 'Invalid startup hive.' };
    }
    if (
      typeof p.approvedSubKey !== 'string' ||
      !ALLOWED_STARTUP_APPROVED_SUBKEYS.has(p.approvedSubKey.toLowerCase())
    ) {
      return { valid: false, reason: 'Startup subKey is outside StartupApproved allowlist.' };
    }
    if (
      typeof p.valueName !== 'string' ||
      !p.valueName ||
      /[\0\r\n]/.test(p.valueName) ||
      p.valueName.startsWith('/') ||
      p.valueName.startsWith('-')
    ) {
      return { valid: false, reason: 'Invalid startup valueName.' };
    }
    if (!isSafeBinaryHex(p.previous)) {
      return {
        valid: false,
        reason: 'StartupApproved value must be absent or even-length REG_BINARY hex.',
      };
    }
    return { valid: true };
  }

  if (entry.kind === 'task') {
    const p = entry.previous as Record<string, unknown> | null;
    if (!p || typeof p !== 'object') {
      return { valid: false, reason: 'Task journal snapshot must be an object.' };
    }
    if (
      typeof p.taskPath !== 'string' ||
      !p.taskPath.startsWith('\\') ||
      !p.taskPath.endsWith('\\') ||
      p.taskPath.includes('..') ||
      /[\0\r\n]/.test(p.taskPath) ||
      p.taskPath.toLowerCase().startsWith('\\microsoft\\windows\\')
    ) {
      return { valid: false, reason: 'Protected or invalid scheduled task path.' };
    }
    if (
      typeof p.taskName !== 'string' ||
      !p.taskName ||
      /[\0\r\n]/.test(p.taskName) ||
      PROTECTED_TASK_RE.test(p.taskName)
    ) {
      return { valid: false, reason: 'Protected or invalid scheduled task name.' };
    }
    if (typeof p.enabled !== 'boolean') {
      return { valid: false, reason: 'Task enabled state must be boolean.' };
    }
    return { valid: true };
  }

  if (entry.kind === 'compat-fix') {
    const p = entry.previous as Record<string, unknown> | null;
    const a = entry.applied as Record<string, unknown> | null;
    if (!p || typeof p !== 'object' || !a || typeof a !== 'object') {
      return { valid: false, reason: 'Compat-fix journal snapshot must be an object.' };
    }
    const checkSide = (side: Record<string, unknown>) => {
      if (side.hive !== 'HKCU') return false;
      if (
        typeof side.subKey !== 'string' ||
        !ALLOWED_COMPAT_SUBKEYS.has(side.subKey.toLowerCase())
      ) {
        return false;
      }
      if (
        typeof side.valueName !== 'string' ||
        !/\.exe$/i.test(side.valueName) ||
        /[\0\r\n]/.test(side.valueName) ||
        side.valueName.startsWith('/') ||
        side.valueName.startsWith('-')
      ) {
        return false;
      }
      const val = side.value as Record<string, unknown> | undefined;
      if (!val || typeof val !== 'object') return false;
      if (val.exists === false) return true;
      const isLayers = side.subKey.toLowerCase().endsWith('\\appcompatflags\\layers');
      const re = isLayers ? /^[~ A-Za-z0-9_.-]{1,256}$/ : /^[A-Za-z0-9_=;.: -]{1,256}$/;
      return (
        val.exists === true &&
        val.type === 'REG_SZ' &&
        typeof val.data === 'string' &&
        re.test(val.data)
      );
    };
    return checkSide(p) && checkSide(a)
      ? { valid: true }
      : {
          valid: false,
          reason:
            'Compat-fix entry must target HKCU AppCompatFlags/UserGpuPreferences with safe REG_SZ.',
        };
  }

  if (entry.kind === 'priority') {
    const p = entry.previous as Record<string, unknown> | null;
    if (!p || typeof p !== 'object') {
      return { valid: false, reason: 'Priority snapshot must be an object.' };
    }
    if (typeof p.pid !== 'number' || !Number.isInteger(p.pid) || p.pid <= 0) {
      return { valid: false, reason: 'Priority PID must be a positive integer.' };
    }
    if (!isSafeExeNameStrict(p.exe)) {
      return { valid: false, reason: 'Priority exe name is invalid.' };
    }
    if (typeof p.priorityClass !== 'string' || !ALLOWED_PRIORITY_CLASSES.has(p.priorityClass)) {
      return { valid: false, reason: 'Priority class is disallowed (Realtime is forbidden).' };
    }
    return { valid: true };
  }

  if (entry.kind === 'closed-app') {
    const p = entry.previous as Record<string, unknown> | null;
    if (!p || typeof p !== 'object') {
      return { valid: false, reason: 'Closed-app snapshot must be an object.' };
    }
    if (!isSafeExeNameStrict(p.exe)) {
      return { valid: false, reason: 'Closed-app exe name is invalid.' };
    }
    if (p.executablePath !== null && p.executablePath !== undefined) {
      if (
        typeof p.executablePath !== 'string' ||
        !p.executablePath.toLowerCase().endsWith('.exe') ||
        /["\0\r\n]/.test(p.executablePath) ||
        p.executablePath.includes('..')
      ) {
        return { valid: false, reason: 'Closed-app executablePath is invalid.' };
      }
    }
    return { valid: true };
  }

  return { valid: false, reason: `Unsupported journal entry kind: ${entry.kind}` };
}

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
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const e = value as Record<string, unknown>;
  const shapeOk =
    typeof e.id === 'string' &&
    e.id.length > 0 &&
    e.id.length <= 128 &&
    typeof e.kind === 'string' &&
    VALID_ENTRY_KINDS.has(e.kind) &&
    typeof e.subjectId === 'string' &&
    e.subjectId.length <= 320 &&
    typeof e.label === 'string' &&
    e.label.length <= 240 &&
    typeof e.timestamp === 'string' &&
    e.timestamp.length <= 64 &&
    (e.status === 'pending' ||
      e.status === 'reverted' ||
      e.status === 'failed' ||
      e.status === 'expired');
  if (!shapeOk) return false;
  return validateJournalEntryPayload(e as unknown as JournalEntry).valid;
}

function isValidSnapshot(value: unknown): value is JournalSnapshot {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const s = value as Record<string, unknown>;
  return (
    s.schemaVersion === 1 &&
    Array.isArray(s.entries) &&
    s.entries.length <= MAX_JOURNAL_ENTRIES &&
    s.entries.every(isValidEntry)
  );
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

let aclEnsuredOnce = false;

async function ensureDirSafeAndAcl(filePath: string): Promise<void> {
  const dir = path.dirname(filePath);
  try {
    const dirStat = await fs.lstat(dir);
    if (dirStat.isSymbolicLink()) {
      throw new Error(`Refusing journal operation: directory "${dir}" is a symlink or junction.`);
    }
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw err;
    }
    await fs.mkdir(dir, { recursive: true });
  }

  const programData = process.env.ProgramData || process.env.PROGRAMDATA;
  if (
    !aclEnsuredOnce &&
    process.platform === 'win32' &&
    process.env.BOOSTDECK_DRY_RUN !== '1' &&
    programData &&
    path.resolve(dir).toLowerCase() ===
      path.resolve(path.join(programData, 'BoostDeck')).toLowerCase()
  ) {
    aclEnsuredOnce = true;
    await runInternalPowerShell('ensureAdminStateDirAcl', { timeoutMs: 8000 }).catch(() => {
      // Non-admin dev sessions may not be allowed to modify ProgramData ACLs.
    });
  }
}

async function assertNotSymlinkFile(filePath: string): Promise<number | null> {
  const dir = path.dirname(filePath);
  try {
    const dirStat = await fs.lstat(dir);
    if (dirStat.isSymbolicLink()) {
      throw new Error(`Refusing symlinked journal directory: ${dir}`);
    }
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
  try {
    const st = await fs.lstat(filePath);
    if (st.isSymbolicLink() || !st.isFile()) {
      throw new Error(`Refusing symlinked or non-regular journal file: ${filePath}`);
    }
    return st.size;
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

async function writeAtomicJson(filePath: string, data: JournalSnapshot): Promise<void> {
  await ensureDirSafeAndAcl(filePath);
  await assertNotSymlinkFile(filePath);

  const dir = path.dirname(filePath);
  const tmpName = `${path.basename(filePath)}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`;
  const tmpPath = path.join(dir, tmpName);
  const payload = JSON.stringify(data, null, 2) + '\n';
  if (Buffer.byteLength(payload, 'utf8') > MAX_JOURNAL_BYTES) {
    throw new Error(`Journal exceeds maximum allowed size (${MAX_JOURNAL_BYTES} bytes).`);
  }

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

export function getDefaultPrivilegedStateDir(): string {
  if (process.env.BOOSTDECK_DRY_RUN === '1') {
    const appData = process.env.APPDATA || os.tmpdir();
    return path.join(appData, 'BoostDeck');
  }
  const programData = process.env.ProgramData || process.env.PROGRAMDATA;
  if (process.platform === 'win32' && programData) {
    return path.join(programData, 'BoostDeck');
  }
  const appData = process.env.APPDATA;
  if (!appData) {
    throw new Error('PROGRAMDATA/APPDATA environment variable is not set.');
  }
  return path.join(appData, 'BoostDeck');
}

export function getDefaultJournalPath(): string {
  return path.join(getDefaultPrivilegedStateDir(), 'journal.json');
}

export interface LegacyMigrationResult {
  migratedCount: number;
  droppedCount: number;
  backupFile?: string;
}

/**
 * Safely migrates a legacy `%APPDATA%\BoostDeck\journal.json` into the target
 * (admin-ACL `%PROGRAMDATA%\BoostDeck\journal.json`) store. Refuses symlinks
 * and oversized files, keeps ONLY entries passing strict payload validation,
 * drops invalid entries, deduplicates by ID, and archives the legacy file.
 */
export async function migrateLegacyJournal(
  legacyPath: string,
  targetStore: JournalStore,
): Promise<LegacyMigrationResult> {
  if (path.resolve(legacyPath).toLowerCase() === path.resolve(targetStore.filePath).toLowerCase()) {
    return { migratedCount: 0, droppedCount: 0 };
  }
  let fileSize: number | null;
  try {
    fileSize = await assertNotSymlinkFile(legacyPath);
  } catch {
    return { migratedCount: 0, droppedCount: 0 };
  }
  if (fileSize === null || fileSize === 0) {
    return { migratedCount: 0, droppedCount: 0 };
  }
  if (fileSize > MAX_JOURNAL_BYTES) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupFile = `journal.legacy-oversized.${stamp}.json`;
    await renameWithRetry(legacyPath, path.join(path.dirname(legacyPath), backupFile)).catch(
      () => undefined,
    );
    return { migratedCount: 0, droppedCount: 1, backupFile };
  }

  let parsed: unknown;
  try {
    const raw = await fs.readFile(legacyPath, 'utf8');
    parsed = JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupFile = `journal.legacy-corrupt.${stamp}.json`;
    await renameWithRetry(legacyPath, path.join(path.dirname(legacyPath), backupFile)).catch(
      () => undefined,
    );
    return { migratedCount: 0, droppedCount: 1, backupFile };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { migratedCount: 0, droppedCount: 1 };
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.schemaVersion !== 1 || !Array.isArray(obj.entries)) {
    return { migratedCount: 0, droppedCount: 1 };
  }

  const validEntries: JournalEntry[] = [];
  let droppedCount = 0;
  for (const item of obj.entries.slice(0, MAX_JOURNAL_ENTRIES)) {
    if (isValidEntry(item)) {
      validEntries.push(item);
    } else {
      droppedCount += 1;
    }
  }
  if (obj.entries.length > MAX_JOURNAL_ENTRIES) {
    droppedCount += obj.entries.length - MAX_JOURNAL_ENTRIES;
  }

  const current = await targetStore.load();
  const seenIds = new Set(current.entries.map((e) => e.id));
  let migratedCount = 0;
  for (const entry of validEntries) {
    if (seenIds.has(entry.id)) continue;
    if (current.entries.length >= MAX_JOURNAL_ENTRIES) {
      droppedCount += 1;
      continue;
    }
    current.entries.push(entry);
    seenIds.add(entry.id);
    migratedCount += 1;
  }
  if (migratedCount > 0) {
    await writeAtomicJson(targetStore.filePath, current);
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = `journal.migrated.${stamp}.json`;
  await renameWithRetry(legacyPath, path.join(path.dirname(legacyPath), backupFile)).catch(
    () => undefined,
  );
  return { migratedCount, droppedCount, backupFile };
}

export function createJournalStore(filePath?: string): JournalStore {
  const resolvedPath = filePath ?? getDefaultJournalPath();
  let lastRecoveredCorruptFile: string | undefined;

  const quarantineAndReset = async (): Promise<JournalSnapshot> => {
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

  const load = async (): Promise<JournalSnapshot> => {
    const fileSize = await assertNotSymlinkFile(resolvedPath);
    if (fileSize === null) {
      return {
        schemaVersion: 1,
        entries: [],
        ...(lastRecoveredCorruptFile ? { recoveredFromCorruptFile: lastRecoveredCorruptFile } : {}),
      };
    }

    if (fileSize > MAX_JOURNAL_BYTES) {
      return quarantineAndReset();
    }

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

    return quarantineAndReset();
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
    const check = validateJournalEntryPayload(entry);
    if (!check.valid) {
      throw new Error(`Refused to record invalid journal entry: ${check.reason}`);
    }
    if (snapshot.entries.length >= MAX_JOURNAL_ENTRIES) {
      const dropIdx = snapshot.entries.findIndex(
        (e) => e.status === 'reverted' || e.status === 'expired',
      );
      if (dropIdx >= 0) {
        snapshot.entries.splice(dropIdx, 1);
      } else {
        throw new Error(
          `Journal reached maximum capacity (${MAX_JOURNAL_ENTRIES} active entries).`,
        );
      }
    }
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
