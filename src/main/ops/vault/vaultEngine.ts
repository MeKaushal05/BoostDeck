import crypto from 'node:crypto';
import path from 'node:path';
import {
  createPrivacyGuard,
  getDefaultPrivacyGuard,
  type PrivacyGuard,
  type PrivacyGuardOptions,
} from '../privacyGuard';

export const VAULT_BACKUPS_FOLDER_NAME = 'BoostDeck Backups';

export interface VaultFileRecord {
  relativePath: string;
  size: number;
  sha256: string;
}

export interface VaultManifest {
  schemaVersion: 1;
  backupId: string;
  label: string;
  /** Display hint only — NEVER trusted as a restore target path. */
  sourceHint: string;
  createdAt: string;
  fileCount: number;
  totalBytes: number;
  files: VaultFileRecord[];
}

export interface VaultBackupSummary {
  backupId: string;
  label: string;
  backupDir: string;
  createdAt: string;
  sourceHint: string;
  fileCount: number;
  totalBytes: number;
  inCloudFolder: boolean;
}

export interface VaultStoreFile {
  schemaVersion: 1;
  destinationRoot: string | null;
  savedSources: Array<{ id: string; label: string; sourcePath: string }>;
  backups: VaultBackupSummary[];
}

export interface VaultRestorePreviewItem {
  relativePath: string;
  status: 'new' | 'overwrite' | 'missing-in-backup' | 'checksum-mismatch';
  backupSize: number;
  existingSize?: number;
  sha256: string;
}

export interface VaultRestorePreview {
  backupId: string;
  backupDir: string;
  targetDir: string;
  items: VaultRestorePreviewItem[];
  newCount: number;
  overwriteCount: number;
  invalidCount: number;
  totalBytes: number;
  canRestore: boolean;
  cloudWarning?: string;
}

const CLOUD_PATH_RE = /\\(onedrive|dropbox|google drive|my drive|iclouddrive|proton drive)(\\|$)/i;

export function isInsideCloudFolder(dirPath: string): boolean {
  return CLOUD_PATH_RE.test(path.resolve(dirPath));
}

export function resolveVaultBackupsRoot(pickedDest: string): string {
  const resolved = path.resolve(pickedDest);
  return path.basename(resolved).toLowerCase() === VAULT_BACKUPS_FOLDER_NAME.toLowerCase()
    ? resolved
    : path.join(resolved, VAULT_BACKUPS_FOLDER_NAME);
}

function sanitizeLabel(label: string): string {
  const clean = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return clean || 'backup';
}

const RESERVED_DEVICE_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const RESERVED_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_VAULT_FILE_BYTES = 512 * 1024 * 1024;
const MAX_VAULT_STORE_BYTES = 2 * 1024 * 1024;

function isSafeRelativePath(rel: string): boolean {
  if (!rel || typeof rel !== 'string') return false;
  if (rel.includes('\0') || rel.includes(':') || path.isAbsolute(rel) || /^[a-z]:/i.test(rel)) {
    return false;
  }
  const parts = rel.split(/[\\/]+/);
  return (
    parts.length > 0 &&
    parts.every(
      (p) =>
        p.length > 0 &&
        p !== '.' &&
        p !== '..' &&
        !p.endsWith('.') &&
        !p.endsWith(' ') &&
        !RESERVED_DEVICE_RE.test(p),
    )
  );
}

function isProtectedSystemDir(dirPath: string): boolean {
  const norm = path.resolve(dirPath).toLowerCase();
  const sysRoots = [
    process.env.WINDIR,
    process.env.SystemRoot,
    process.env.PROGRAMFILES,
    process.env['PROGRAMFILES(X86)'],
  ]
    .filter((x): x is string => Boolean(x))
    .map((r) => path.resolve(r).toLowerCase());
  return sysRoots.some(
    (r) => norm === r || norm.startsWith(r.endsWith(path.sep) ? r : `${r}${path.sep}`),
  );
}

async function assertNoJunctionEscape(
  rootDir: string,
  relPath: string,
  guard: PrivacyGuard,
): Promise<boolean> {
  const rootStat = await guard.lstatEntry(rootDir).catch(() => null);
  if (!rootStat || !rootStat.isDirectory || rootStat.isSymbolicLink) return false;
  const parts = relPath.split(/[\\/]+/).filter(Boolean);
  let cursor = path.resolve(rootDir);
  for (const part of parts) {
    cursor = path.join(cursor, part);
    const st = await guard.lstatEntry(cursor).catch(() => null);
    if (!st) break;
    if (st.isSymbolicLink) return false;
    if (!isStrictlyInside(st.fullPath, rootStat.fullPath)) return false;
  }
  return isStrictlyInside(path.resolve(rootDir, ...parts), rootDir);
}

function isStrictlyInside(candidate: string, root: string): boolean {
  const normRoot = path.resolve(root).toLowerCase();
  const normCand = path.resolve(candidate).toLowerCase();
  return normCand.startsWith(normRoot.endsWith(path.sep) ? normRoot : `${normRoot}${path.sep}`);
}

function sha256Hex(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function makeBackupGuard(
  sourceDir: string,
  backupsRoot: string,
  guardEnv?: PrivacyGuardOptions['env'],
): PrivacyGuard {
  return createPrivacyGuard({
    env: guardEnv,
    vaultApprovedSources: [sourceDir],
    vaultApprovedDestinations: [backupsRoot],
  });
}

function makeRestoreGuard(
  backupsRoot: string,
  targetDir: string,
  guardEnv?: PrivacyGuardOptions['env'],
): PrivacyGuard {
  return createPrivacyGuard({
    env: guardEnv,
    vaultApprovedDestinations: [backupsRoot],
    vaultApprovedRestoreTargets: [targetDir],
  });
}

async function collectFilesCopyOnly(
  rootDir: string,
  guard: PrivacyGuard,
): Promise<Array<{ fullPath: string; relativePath: string; size: number }>> {
  const rootStat = await guard.lstatEntry(rootDir);
  if (!rootStat || !rootStat.isDirectory || rootStat.isSymbolicLink) {
    throw new Error('Source folder must be an existing directory (not a symlink or junction).');
  }
  const files: Array<{ fullPath: string; relativePath: string; size: number }> = [];
  const stack = [rootStat.fullPath];
  while (stack.length > 0) {
    const dir = stack.pop()!;
    const children = await guard.listDirEntries(dir);
    for (const child of children) {
      if (child.isSymbolicLink) continue;
      if (child.isDirectory) {
        stack.push(child.fullPath);
      } else if (child.isFile) {
        const rel = path.relative(rootStat.fullPath, child.fullPath).replace(/\\/g, '/');
        if (isSafeRelativePath(rel)) {
          files.push({ fullPath: child.fullPath, relativePath: rel, size: child.size });
        }
      }
    }
  }
  files.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  return files;
}

export async function createVaultBackup(input: {
  label: string;
  sourceDir: string;
  destinationDir: string;
  guardEnv?: PrivacyGuardOptions['env'];
  nowMs?: number;
}): Promise<{ summary: VaultBackupSummary; manifest: VaultManifest; cloudWarning?: string }> {
  const sourceResolved = path.resolve(input.sourceDir);
  const backupsRoot = resolveVaultBackupsRoot(input.destinationDir);
  if (isProtectedSystemDir(backupsRoot)) {
    throw new Error('Vault backups cannot be stored inside Windows or Program Files.');
  }
  const scopedGuard = makeBackupGuard(sourceResolved, backupsRoot, input.guardEnv);

  // Verify both source (copy/list) and destination subfolder (write/list) are allowed (hard-denied secrets stay blocked!).
  await scopedGuard.assertPathAllowed(sourceResolved, 'list');
  await scopedGuard.assertPathAllowed(backupsRoot, 'write');

  const sourceFiles = await collectFilesCopyOnly(sourceResolved, scopedGuard);
  if (sourceFiles.length === 0) {
    throw new Error('Selected source folder contains no regular files to back up.');
  }

  const now = new Date(input.nowMs ?? Date.now());
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const backupId = `${sanitizeLabel(input.label)}-${stamp}`;
  const backupDir = path.join(backupsRoot, backupId);
  const filesDir = path.join(backupDir, 'files');

  const records: VaultFileRecord[] = [];
  let totalBytes = 0;

  for (const file of sourceFiles) {
    if (file.size > MAX_VAULT_FILE_BYTES) {
      throw new Error(
        `File exceeds maximum Vault backup size (${MAX_VAULT_FILE_BYTES / (1024 * 1024)} MB): ${file.relativePath}`,
      );
    }
    const destPath = path.join(filesDir, ...file.relativePath.split('/'));
    if (!isStrictlyInside(destPath, filesDir)) {
      throw new Error(`Unsafe relative path refused: ${file.relativePath}`);
    }
    const buf = await scopedGuard.readFileBuffer(file.fullPath);
    const hash = sha256Hex(buf);
    await scopedGuard.writeFile(destPath, buf, { ensureParentDir: true });
    records.push({ relativePath: file.relativePath, size: buf.length, sha256: hash });
    totalBytes += buf.length;
  }

  const manifest: VaultManifest = {
    schemaVersion: 1,
    backupId,
    label: input.label.trim() || backupId,
    sourceHint: sourceResolved,
    createdAt: now.toISOString(),
    fileCount: records.length,
    totalBytes,
    files: records,
  };
  await scopedGuard.writeFile(
    path.join(backupDir, 'manifest.json'),
    JSON.stringify(manifest, null, 2) + '\n',
    { ensureParentDir: true },
  );

  const inCloudFolder = isInsideCloudFolder(backupsRoot);
  return {
    summary: {
      backupId,
      label: manifest.label,
      backupDir,
      createdAt: manifest.createdAt,
      sourceHint: manifest.sourceHint,
      fileCount: manifest.fileCount,
      totalBytes: manifest.totalBytes,
      inCloudFolder,
    },
    manifest,
    cloudWarning: inCloudFolder
      ? 'This backup sits inside a cloud-sync folder and will sync via your cloud client. BoostDeck itself uploads nothing.'
      : undefined,
  };
}

export async function previewVaultRestore(input: {
  backupDir: string;
  targetDir: string;
  guardEnv?: PrivacyGuardOptions['env'];
}): Promise<VaultRestorePreview> {
  const backupDir = path.resolve(input.backupDir);
  const backupsRoot = path.dirname(backupDir);
  if (path.basename(backupsRoot).toLowerCase() !== VAULT_BACKUPS_FOLDER_NAME.toLowerCase()) {
    throw new Error('Backup folder must be inside a "BoostDeck Backups" directory.');
  }
  const targetDir = path.resolve(input.targetDir);
  if (isProtectedSystemDir(targetDir)) {
    throw new Error('Vault restore cannot target Windows or Program Files.');
  }
  const scopedGuard = makeRestoreGuard(backupsRoot, targetDir, input.guardEnv);

  await scopedGuard.assertPathAllowed(backupDir, 'read');
  await scopedGuard.assertPathAllowed(targetDir, 'write');

  const manifestRaw = await scopedGuard.readFile(path.join(backupDir, 'manifest.json'), 'utf8');
  const manifest = JSON.parse(manifestRaw.replace(/^\uFEFF/, '')) as VaultManifest;
  if (!manifest || manifest.schemaVersion !== 1 || !Array.isArray(manifest.files)) {
    throw new Error('Invalid or unsupported Vault manifest.json.');
  }

  const filesDir = path.join(backupDir, 'files');
  const items: VaultRestorePreviewItem[] = [];
  let newCount = 0;
  let overwriteCount = 0;
  let invalidCount = 0;
  let totalBytes = 0;

  for (const rec of manifest.files) {
    if (!isSafeRelativePath(rec.relativePath)) {
      invalidCount += 1;
      items.push({
        relativePath: rec.relativePath,
        status: 'missing-in-backup',
        backupSize: rec.size,
        sha256: rec.sha256,
      });
      continue;
    }

    const backupFilePath = path.join(filesDir, ...rec.relativePath.split('/'));
    if (!isStrictlyInside(backupFilePath, filesDir)) {
      invalidCount += 1;
      continue;
    }

    let backupBuf: Buffer;
    try {
      backupBuf = await scopedGuard.readFileBuffer(backupFilePath);
    } catch {
      invalidCount += 1;
      items.push({
        relativePath: rec.relativePath,
        status: 'missing-in-backup',
        backupSize: rec.size,
        sha256: rec.sha256,
      });
      continue;
    }

    if (sha256Hex(backupBuf) !== rec.sha256) {
      invalidCount += 1;
      items.push({
        relativePath: rec.relativePath,
        status: 'checksum-mismatch',
        backupSize: backupBuf.length,
        sha256: rec.sha256,
      });
      continue;
    }

    const targetFilePath = path.join(targetDir, ...rec.relativePath.split('/'));
    if (
      !isStrictlyInside(targetFilePath, targetDir) ||
      !(await assertNoJunctionEscape(targetDir, rec.relativePath, scopedGuard))
    ) {
      invalidCount += 1;
      items.push({
        relativePath: rec.relativePath,
        status: 'checksum-mismatch',
        backupSize: backupBuf.length,
        sha256: rec.sha256,
      });
      continue;
    }
    const existing = await scopedGuard.lstatEntry(targetFilePath).catch(() => null);
    if (existing?.isSymbolicLink) {
      invalidCount += 1;
      items.push({
        relativePath: rec.relativePath,
        status: 'checksum-mismatch',
        backupSize: backupBuf.length,
        sha256: rec.sha256,
      });
      continue;
    }

    totalBytes += backupBuf.length;
    if (existing?.isFile) {
      overwriteCount += 1;
      items.push({
        relativePath: rec.relativePath,
        status: 'overwrite',
        backupSize: backupBuf.length,
        existingSize: existing.size,
        sha256: rec.sha256,
      });
    } else {
      newCount += 1;
      items.push({
        relativePath: rec.relativePath,
        status: 'new',
        backupSize: backupBuf.length,
        sha256: rec.sha256,
      });
    }
  }

  return {
    backupId: manifest.backupId,
    backupDir,
    targetDir,
    items,
    newCount,
    overwriteCount,
    invalidCount,
    totalBytes,
    canRestore: invalidCount === 0 && items.length > 0,
    cloudWarning: isInsideCloudFolder(targetDir)
      ? 'Restoring into a cloud-sync folder will update files synced by your cloud client.'
      : undefined,
  };
}

export async function executeVaultRestore(input: {
  backupDir: string;
  targetDir: string;
  confirmed: boolean;
  /** Pre-restore safety copy is ON by default. */
  createSafetyCopy?: boolean;
  guardEnv?: PrivacyGuardOptions['env'];
  nowMs?: number;
}): Promise<{
  restoredCount: number;
  safetyCopyDir: string | null;
  message: string;
}> {
  if (input.confirmed !== true) {
    throw new Error(
      'Restore requires explicit confirmation after reviewing the overwrite preview.',
    );
  }
  const createSafety = input.createSafetyCopy !== false;
  const preview = await previewVaultRestore({
    backupDir: input.backupDir,
    targetDir: input.targetDir,
    guardEnv: input.guardEnv,
  });
  if (!preview.canRestore) {
    throw new Error(
      `Restore refused: ${preview.invalidCount} file(s) failed integrity or path checks.`,
    );
  }

  const backupDir = path.resolve(input.backupDir);
  const backupsRoot = path.dirname(backupDir);
  const targetDir = path.resolve(input.targetDir);
  if (isProtectedSystemDir(targetDir)) {
    throw new Error('Vault restore cannot target Windows or Program Files.');
  }
  const scopedGuard = makeRestoreGuard(backupsRoot, targetDir, input.guardEnv);
  const filesDir = path.join(backupDir, 'files');

  let safetyCopyDir: string | null = null;
  if (createSafety && preview.overwriteCount > 0) {
    const stamp = new Date(input.nowMs ?? Date.now()).toISOString().replace(/[:.]/g, '-');
    safetyCopyDir = path.join(backupsRoot, `pre-restore-${stamp}`);
    const safetyFilesDir = path.join(safetyCopyDir, 'files');
    const safetyRecords: VaultFileRecord[] = [];
    let safetyBytes = 0;

    for (const item of preview.items) {
      if (item.status !== 'overwrite') continue;
      const existingPath = path.join(targetDir, ...item.relativePath.split('/'));
      const buf = await scopedGuard.readFileBuffer(existingPath);
      const outPath = path.join(safetyFilesDir, ...item.relativePath.split('/'));
      await scopedGuard.writeFile(outPath, buf, { ensureParentDir: true });
      safetyRecords.push({
        relativePath: item.relativePath,
        size: buf.length,
        sha256: sha256Hex(buf),
      });
      safetyBytes += buf.length;
    }

    const safetyManifest: VaultManifest = {
      schemaVersion: 1,
      backupId: path.basename(safetyCopyDir),
      label: `Pre-restore safety copy (${preview.backupId})`,
      sourceHint: targetDir,
      createdAt: new Date(input.nowMs ?? Date.now()).toISOString(),
      fileCount: safetyRecords.length,
      totalBytes: safetyBytes,
      files: safetyRecords,
    };
    await scopedGuard.writeFile(
      path.join(safetyCopyDir, 'manifest.json'),
      JSON.stringify(safetyManifest, null, 2) + '\n',
      { ensureParentDir: true },
    );
  }

  let restoredCount = 0;
  for (const item of preview.items) {
    const src = path.join(filesDir, ...item.relativePath.split('/'));
    const dst = path.join(targetDir, ...item.relativePath.split('/'));
    if (
      !isStrictlyInside(src, filesDir) ||
      !isStrictlyInside(dst, targetDir) ||
      !(await assertNoJunctionEscape(filesDir, item.relativePath, scopedGuard)) ||
      !(await assertNoJunctionEscape(targetDir, item.relativePath, scopedGuard))
    ) {
      throw new Error(
        `Unsafe path or symlink/junction refused during restore: ${item.relativePath}`,
      );
    }
    const buf = await scopedGuard.readFileBuffer(src);
    if (sha256Hex(buf) !== item.sha256) {
      throw new Error(`SHA-256 verification failed for ${item.relativePath}`);
    }
    await scopedGuard.writeFile(dst, buf, { ensureParentDir: true });
    restoredCount += 1;
  }

  return {
    restoredCount,
    safetyCopyDir,
    message: safetyCopyDir
      ? `Restored ${restoredCount} file(s). Pre-restore safety copy saved to ${safetyCopyDir}.`
      : `Restored ${restoredCount} file(s).`,
  };
}

export function getDefaultVaultStorePath(): string {
  const appData = process.env.APPDATA;
  if (!appData) {
    throw new Error('APPDATA environment variable is not set.');
  }
  return path.join(appData, 'BoostDeck', 'vault.json');
}

export function createVaultStore(options: { filePath?: string; guard?: PrivacyGuard } = {}) {
  const filePath = options.filePath ?? getDefaultVaultStorePath();
  const guard = options.guard ?? getDefaultPrivacyGuard();

  const load = async (): Promise<VaultStoreFile> => {
    try {
      const st = await guard.lstatEntry(filePath);
      if (!st || !st.isFile || st.isSymbolicLink || st.size > MAX_VAULT_STORE_BYTES) {
        return { schemaVersion: 1, destinationRoot: null, savedSources: [], backups: [] };
      }
      const raw = await guard.readFile(filePath, 'utf8');
      const parsed = JSON.parse(raw.replace(/^\uFEFF/, '')) as Partial<VaultStoreFile>;
      if (parsed && parsed.schemaVersion === 1) {
        const dest =
          typeof parsed.destinationRoot === 'string' &&
          parsed.destinationRoot.trim() &&
          !isProtectedSystemDir(parsed.destinationRoot)
            ? parsed.destinationRoot
            : null;
        const savedSources = Array.isArray(parsed.savedSources)
          ? parsed.savedSources
              .filter(
                (s): s is VaultStoreFile['savedSources'][number] =>
                  Boolean(s) &&
                  typeof s === 'object' &&
                  typeof s.id === 'string' &&
                  !RESERVED_OBJECT_KEYS.has(s.id) &&
                  typeof s.label === 'string' &&
                  typeof s.sourcePath === 'string',
              )
              .slice(0, 200)
          : [];
        const backups = Array.isArray(parsed.backups)
          ? parsed.backups
              .filter(
                (b): b is VaultBackupSummary =>
                  Boolean(b) &&
                  typeof b === 'object' &&
                  typeof b.backupId === 'string' &&
                  typeof b.label === 'string' &&
                  typeof b.backupDir === 'string' &&
                  typeof b.createdAt === 'string' &&
                  typeof b.fileCount === 'number' &&
                  typeof b.totalBytes === 'number',
              )
              .slice(0, 500)
          : [];
        return {
          schemaVersion: 1,
          destinationRoot: dest,
          savedSources,
          backups,
        };
      }
    } catch {
      // Missing file starts clean.
    }
    return { schemaVersion: 1, destinationRoot: null, savedSources: [], backups: [] };
  };

  const save = async (data: VaultStoreFile): Promise<VaultStoreFile> => {
    await guard.writeFile(filePath, JSON.stringify(data, null, 2) + '\n', {
      ensureParentDir: true,
    });
    return data;
  };

  return { filePath, load, save };
}
