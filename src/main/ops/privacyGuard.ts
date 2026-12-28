import * as fsCallback from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';

export type PrivacyAction = 'read' | 'list' | 'copy' | 'move' | 'write' | 'delete';

export interface PrivacyGuardOptions {
  env?: Partial<Record<'USERPROFILE' | 'LOCALAPPDATA' | 'APPDATA' | 'HOME' | 'PUBLIC', string>>;
  extraDeniedRoots?: readonly string[];
  /** Vault-only exception: exact source folders explicitly chosen by the user (list/read/copy only, never delete). */
  vaultApprovedSources?: readonly string[];
  /** Vault-only exception: user-picked backup destinations; access is strictly scoped to `<dest>/BoostDeck Backups`. */
  vaultApprovedDestinations?: readonly string[];
  /** Vault-only exception: explicit user-picked restore destination (list/read/write only, never delete). */
  vaultApprovedRestoreTargets?: readonly string[];
  /** Optional realpath override for deterministic unit testing. */
  realpathFn?: (targetPath: string) => Promise<string>;
}

export interface PrivacyCheckResult {
  allowed: boolean;
  inputPath: string;
  resolvedPath: string;
  reason?: string;
  matchedRule?: string;
}

export class PrivacyViolationError extends Error {
  readonly inputPath: string;
  readonly resolvedPath: string;
  readonly action: PrivacyAction;
  readonly matchedRule: string;

  constructor(
    message: string,
    info: {
      inputPath: string;
      resolvedPath: string;
      action: PrivacyAction;
      matchedRule: string;
    },
  ) {
    super(message);
    this.name = 'PrivacyViolationError';
    this.inputPath = info.inputPath;
    this.resolvedPath = info.resolvedPath;
    this.action = info.action;
    this.matchedRule = info.matchedRule;
  }
}

export interface GuardedDirEntry {
  name: string;
  fullPath: string;
  isFile: boolean;
  isDirectory: boolean;
  isSymbolicLink: boolean;
  size: number;
  mtimeMs: number;
  ctimeMs: number;
  birthtimeMs: number;
}

export interface GuardedDeleteResult {
  deleted: boolean;
  path: string;
  reason?: string;
  code?:
    'privacy-denied' | 'outside-root' | 'symlink' | 'not-file' | 'in-use' | 'not-found' | 'error';
}

export interface PrivacyGuard {
  checkPath(targetPath: string, action: PrivacyAction): Promise<PrivacyCheckResult>;
  assertPathAllowed(targetPath: string, action: PrivacyAction): Promise<string>;
  readFile(targetPath: string, encoding: BufferEncoding): Promise<string>;
  readFileBuffer(targetPath: string): Promise<Buffer>;
  listDir(targetPath: string): Promise<string[]>;
  lstatEntry(targetPath: string): Promise<GuardedDirEntry | null>;
  listDirEntries(targetPath: string): Promise<GuardedDirEntry[]>;
  copyFile(sourcePath: string, destPath: string): Promise<void>;
  writeFile(
    targetPath: string,
    data: string | Uint8Array,
    options?: { ensureParentDir?: boolean },
  ): Promise<void>;
  deletePath(targetPath: string, options?: { recursive?: boolean }): Promise<void>;
  deleteFileUnderRoot(filePath: string, allowedRoot: string): Promise<GuardedDeleteResult>;
}

interface DenyRule {
  id: string;
  label: string;
  root: string;
}

const PERSONAL_FOLDERS = ['Documents', 'Desktop', 'Pictures', 'Videos', 'Music', 'Downloads'];

const CLOUD_SYNC_FOLDERS = [
  'OneDrive',
  'Dropbox',
  'Google Drive',
  'My Drive',
  'iCloudDrive',
  'iCloud',
  'Box',
  'Nextcloud',
  'Proton Drive',
];

const SENSITIVE_DOT_FOLDERS = ['.ssh', '.gnupg', '.1password'];

const BROWSER_LOCAL_PATHS = [
  ['Google', 'Chrome', 'User Data'],
  ['Microsoft', 'Edge', 'User Data'],
  ['BraveSoftware', 'Brave-Browser', 'User Data'],
  ['Vivaldi', 'User Data'],
  ['Chromium', 'User Data'],
  ['Arc', 'User Data'],
  ['Opera Software', 'Opera Stable'],
  ['Opera Software', 'Opera GX Stable'],
  ['Mozilla', 'Firefox', 'Profiles'],
  ['Waterfox', 'Profiles'],
  ['LibreWolf', 'Profiles'],
  ['Floorp', 'Profiles'],
];

const BROWSER_ROAMING_PATHS = [
  ['Mozilla', 'Firefox', 'Profiles'],
  ['Opera Software', 'Opera Stable'],
  ['Opera Software', 'Opera GX Stable'],
  ['Waterfox', 'Profiles'],
  ['LibreWolf', 'Profiles'],
  ['Floorp', 'Profiles'],
];

const MESSAGING_ROAMING_PATHS = [
  ['discord'],
  ['discordcanary'],
  ['discordptb'],
  ['Slack'],
  ['Telegram Desktop'],
  ['Signal'],
  ['Thunderbird'],
  ['Microsoft', 'Teams'],
];

const MESSAGING_LOCAL_PATHS = [
  ['WhatsApp'],
  ['Microsoft', 'Outlook'],
  ['Microsoft', 'Teams'],
  ['Packages', '5319275A.WhatsAppDesktop_cv1g1gvanyjgm'],
];

const CREDENTIAL_AND_PASSWORD_PATHS: Array<{
  base: 'local' | 'roaming';
  segments: string[];
  label: string;
}> = [
  {
    base: 'roaming',
    segments: ['Microsoft', 'Credentials'],
    label: 'Windows Credentials (Roaming)',
  },
  { base: 'local', segments: ['Microsoft', 'Credentials'], label: 'Windows Credentials (Local)' },
  { base: 'roaming', segments: ['Microsoft', 'Protect'], label: 'Windows DPAPI Protect store' },
  { base: 'local', segments: ['Microsoft', 'Vault'], label: 'Windows Vault' },
  { base: 'local', segments: ['1Password'], label: '1Password data' },
  { base: 'roaming', segments: ['1Password'], label: '1Password data' },
  { base: 'local', segments: ['Bitwarden'], label: 'Bitwarden data' },
  { base: 'roaming', segments: ['Bitwarden'], label: 'Bitwarden data' },
  { base: 'local', segments: ['KeePass'], label: 'KeePass data' },
  { base: 'roaming', segments: ['KeePass'], label: 'KeePass data' },
];

// Matches common Windows 8.3 short aliases when a path does not exist on disk yet.
const SHORT_NAME_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /^docume~\d+$/i, label: 'Personal Documents folder (8.3 alias)' },
  { re: /^downlo~\d+$/i, label: 'Personal Downloads folder (8.3 alias)' },
  { re: /^deskto~\d+$/i, label: 'Personal Desktop folder (8.3 alias)' },
  { re: /^pictur~\d+$/i, label: 'Personal Pictures folder (8.3 alias)' },
  { re: /^onedri~\d+$/i, label: 'Cloud sync OneDrive folder (8.3 alias)' },
  { re: /^dropbo~\d+$/i, label: 'Cloud sync Dropbox folder (8.3 alias)' },
  { re: /^google~\d+$/i, label: 'Cloud sync Google folder (8.3 alias)' },
  { re: /^icloud~\d+$/i, label: 'Cloud sync iCloud folder (8.3 alias)' },
  { re: /^1passw~\d+$/i, label: '1Password folder (8.3 alias)' },
  { re: /^bitwar~\d+$/i, label: 'Bitwarden folder (8.3 alias)' },
  { re: /^keepas~\d+$/i, label: 'KeePass folder (8.3 alias)' },
  { re: /^creden~\d+$/i, label: 'Windows Credentials folder (8.3 alias)' },
];

const RESERVED_DEVICE_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

function stripExtendedPrefix(p: string): string {
  if (p.startsWith('\\\\?\\UNC\\') || p.startsWith('//?/UNC/')) {
    return `\\\\${p.slice(8)}`;
  }
  if (p.startsWith('\\\\?\\') || p.startsWith('//?/')) {
    return p.slice(4);
  }
  if (p.startsWith('\\\\.\\') || p.startsWith('//./')) {
    return p.slice(4);
  }
  return p;
}

function isBlockedDeviceOrUncAdminPath(rawPath: string): string | null {
  const trimmed = rawPath.trim();
  if (/^(?:\\\\\?\\unc\\|\/\/\?\/unc\/|\\\\\.\\|\/\/\.\/)/i.test(trimmed)) {
    return 'Extended UNC or device namespace path is blocked.';
  }
  const stripped = stripExtendedPrefix(trimmed);
  const segs = stripped.split(/[\\/]+/).filter(Boolean);
  for (const seg of segs) {
    if (RESERVED_DEVICE_RE.test(seg.replace(/[. ]+$/, ''))) {
      return `Reserved Windows device name (${seg}) is blocked.`;
    }
  }
  return null;
}

function hasAlternateDataStream(rawPath: string): boolean {
  const cleaned = stripExtendedPrefix(rawPath.trim());
  // Allow a single colon only as the Windows drive prefix (e.g., C:\...).
  const withoutDrive = /^[a-zA-Z]:/.test(cleaned) ? cleaned.slice(2) : cleaned;
  return withoutDrive.includes(':');
}

function normalizeForCompare(p: string): string {
  const stripped = stripExtendedPrefix(path.resolve(p)).normalize('NFKC');
  const unified = stripped.replace(/\\/g, '/').replace(/\/+$/, '');
  const segs = unified
    .split('/')
    .map((seg) => (/^[a-z]:$/i.test(seg) ? seg : seg.replace(/[. ]+$/, '')));
  return segs.join('/').toLowerCase();
}

function isSameOrInside(candidateNorm: string, rootNorm: string): boolean {
  if (!rootNorm) return false;
  return candidateNorm === rootNorm || candidateNorm.startsWith(`${rootNorm}/`);
}

function splitSegments(normPath: string): string[] {
  return normPath.split('/').filter((s) => s.length > 0);
}

async function resolveWithAncestors(
  targetPath: string,
  realpathFn: (p: string) => Promise<string>,
): Promise<string> {
  const absolute = path.resolve(stripExtendedPrefix(targetPath));
  const tail: string[] = [];
  let cursor = absolute;

  while (true) {
    try {
      const real = await realpathFn(cursor);
      const joined = tail.length > 0 ? path.join(real, ...tail.reverse()) : real;
      return stripExtendedPrefix(joined);
    } catch {
      const parent = path.dirname(cursor);
      if (parent === cursor) {
        return absolute;
      }
      tail.push(path.basename(cursor));
      cursor = parent;
    }
  }
}

export function createPrivacyGuard(options: PrivacyGuardOptions = {}): PrivacyGuard {
  const env = {
    USERPROFILE: options.env?.USERPROFILE ?? process.env.USERPROFILE ?? '',
    HOME: options.env?.HOME ?? process.env.HOME ?? '',
    LOCALAPPDATA: options.env?.LOCALAPPDATA ?? process.env.LOCALAPPDATA ?? '',
    APPDATA: options.env?.APPDATA ?? process.env.APPDATA ?? '',
    PUBLIC: options.env?.PUBLIC ?? process.env.PUBLIC ?? '',
  };

  const userHome = env.USERPROFILE || env.HOME;
  const localAppData =
    env.LOCALAPPDATA || (userHome ? path.join(userHome, 'AppData', 'Local') : '');
  const roamingAppData = env.APPDATA || (userHome ? path.join(userHome, 'AppData', 'Roaming') : '');
  const defaultRealpath = (p: string): Promise<string> =>
    new Promise((resolve, reject) => {
      fsCallback.realpath.native(p, (err, resolved) => {
        if (err) reject(err);
        else resolve(resolved);
      });
    });
  const realpathFn = options.realpathFn ?? defaultRealpath;

  const denyRules: DenyRule[] = [];
  const addRule = (id: string, label: string, root: string) => {
    if (!root) return;
    denyRules.push({ id, label, root: normalizeForCompare(root) });
  };

  if (userHome) {
    for (const name of PERSONAL_FOLDERS) {
      addRule(
        `personal:${name.toLowerCase()}`,
        `Personal folder (${name})`,
        path.join(userHome, name),
      );
    }
    for (const name of CLOUD_SYNC_FOLDERS) {
      addRule(
        `cloud:${name.toLowerCase()}`,
        `Cloud-sync folder (${name})`,
        path.join(userHome, name),
      );
    }
    for (const dot of SENSITIVE_DOT_FOLDERS) {
      addRule(`sensitive:${dot}`, `Sensitive key/secret folder (${dot})`, path.join(userHome, dot));
    }
  }

  if (env.PUBLIC) {
    for (const name of PERSONAL_FOLDERS) {
      addRule(
        `public:${name.toLowerCase()}`,
        `Public personal folder (${name})`,
        path.join(env.PUBLIC, name),
      );
    }
  }

  if (localAppData) {
    for (const segs of BROWSER_LOCAL_PATHS) {
      addRule(
        'browser-data',
        `Browser profile or cache (${segs[0]})`,
        path.join(localAppData, ...segs),
      );
    }
    for (const segs of MESSAGING_LOCAL_PATHS) {
      addRule(
        'messaging-data',
        `Messaging or email data (${segs[0]})`,
        path.join(localAppData, ...segs),
      );
    }
  }

  if (roamingAppData) {
    for (const segs of BROWSER_ROAMING_PATHS) {
      addRule(
        'browser-data',
        `Browser profile or cache (${segs[0]})`,
        path.join(roamingAppData, ...segs),
      );
    }
    for (const segs of MESSAGING_ROAMING_PATHS) {
      addRule(
        'messaging-data',
        `Messaging or email data (${segs[0]})`,
        path.join(roamingAppData, ...segs),
      );
    }
  }

  for (const item of CREDENTIAL_AND_PASSWORD_PATHS) {
    const base = item.base === 'local' ? localAppData : roamingAppData;
    if (base) {
      addRule('credentials', item.label, path.join(base, ...item.segments));
    }
  }

  for (const extra of options.extraDeniedRoots ?? []) {
    addRule('custom-denied', `Denied folder (${extra})`, extra);
  }

  const usersRootLexical = userHome ? normalizeForCompare(path.dirname(userHome)) : '';
  const currentUserLexical = userHome ? normalizeForCompare(userHome) : '';
  const vaultAllowedLexical = (options.vaultApprovedSources ?? []).map((p) =>
    normalizeForCompare(p),
  );
  const vaultDestLexical = (options.vaultApprovedDestinations ?? []).map((p) => {
    const resolved = path.resolve(p);
    const tail = path.basename(resolved).toLowerCase();
    const scoped =
      tail === 'boostdeck backups' ? resolved : path.join(resolved, 'BoostDeck Backups');
    return normalizeForCompare(scoped);
  });
  const vaultRestoreLexical = (options.vaultApprovedRestoreTargets ?? []).map((p) =>
    normalizeForCompare(p),
  );

  // Canonicalize configured roots once via native realpath so Windows 8.3 short paths
  // (e.g., C:\Users\RUNNER~1 vs C:\Users\runneradmin) match resolved junction/symlink targets.
  let canonicalReady: Promise<{
    rules: DenyRule[];
    usersRoots: string[];
    currentUsers: string[];
    vaultAllowed: string[];
    vaultDests: string[];
    vaultRestores: string[];
  }> | null = null;

  const getCanonical = () => {
    if (!canonicalReady) {
      canonicalReady = (async () => {
        const extraRules: DenyRule[] = [];
        for (const rule of denyRules) {
          const canon = normalizeForCompare(await resolveWithAncestors(rule.root, realpathFn));
          if (canon !== rule.root) {
            extraRules.push({ id: rule.id, label: rule.label, root: canon });
          }
        }
        const usersRoots = [usersRootLexical].filter(Boolean);
        if (usersRootLexical) {
          const canonUsers = normalizeForCompare(
            await resolveWithAncestors(usersRootLexical, realpathFn),
          );
          if (canonUsers !== usersRootLexical) usersRoots.push(canonUsers);
        }
        const currentUsers = [currentUserLexical].filter(Boolean);
        if (currentUserLexical) {
          const canonCurrent = normalizeForCompare(
            await resolveWithAncestors(currentUserLexical, realpathFn),
          );
          if (canonCurrent !== currentUserLexical) currentUsers.push(canonCurrent);
        }
        const vaultSet = new Set<string>(vaultAllowedLexical);
        for (const v of vaultAllowedLexical) {
          vaultSet.add(normalizeForCompare(await resolveWithAncestors(v, realpathFn)));
        }
        const destSet = new Set<string>(vaultDestLexical);
        for (const d of vaultDestLexical) {
          destSet.add(normalizeForCompare(await resolveWithAncestors(d, realpathFn)));
        }
        const restoreSet = new Set<string>(vaultRestoreLexical);
        for (const r of vaultRestoreLexical) {
          restoreSet.add(normalizeForCompare(await resolveWithAncestors(r, realpathFn)));
        }
        return {
          rules: [...denyRules, ...extraRules],
          usersRoots,
          currentUsers,
          vaultAllowed: [...vaultSet],
          vaultDests: [...destSet],
          vaultRestores: [...restoreSet],
        };
      })();
    }
    return canonicalReady;
  };

  const checkResolved = (
    inputPath: string,
    resolvedPath: string,
    action: PrivacyAction,
    canonical: {
      rules: DenyRule[];
      usersRoots: string[];
      currentUsers: string[];
      vaultAllowed: string[];
      vaultDests: string[];
      vaultRestores: string[];
    },
    checkOtherUsers: boolean,
  ): PrivacyCheckResult => {
    const norm = normalizeForCompare(resolvedPath);
    const segments = splitSegments(norm);

    // Block KeePass database files anywhere (cannot be overridden by Vault).
    if (norm.endsWith('.kdbx')) {
      return {
        allowed: false,
        inputPath,
        resolvedPath,
        matchedRule: 'password-database',
        reason: 'KeePass password database files are blocked.',
      };
    }

    // Block other users' profiles (cannot be overridden by Vault).
    if (checkOtherUsers) {
      for (const usersRootNorm of canonical.usersRoots) {
        if (segments.length > 0 && isSameOrInside(norm, usersRootNorm)) {
          const rootSegCount = splitSegments(usersRootNorm).length;
          if (segments.length > rootSegCount) {
            const userEntry = [...segments.slice(0, rootSegCount + 1)].join('/');
            const fullPrefix = /^[a-z]:/i.test(usersRootNorm) ? userEntry : `/${userEntry}`;
            if (!canonical.currentUsers.includes(fullPrefix)) {
              return {
                allowed: false,
                inputPath,
                resolvedPath,
                matchedRule: 'other-user-profile',
                reason: "Access to another Windows user's profile folder is blocked.",
              };
            }
          }
        }
      }
    }

    // Hard-denied sensitive segments (cannot be overridden by Vault).
    for (const seg of segments) {
      if (seg === '.ssh' || seg === '.gnupg' || seg === '.1password') {
        return {
          allowed: false,
          inputPath,
          resolvedPath,
          matchedRule: `sensitive:${seg}`,
          reason: `Sensitive folder (${seg}) is protected and cannot be accessed.`,
        };
      }
    }

    // Hard-denied credential, browser, messaging, and secret rules (cannot be overridden by Vault).
    for (const rule of canonical.rules) {
      if (
        (rule.id === 'credentials' ||
          rule.id === 'browser-data' ||
          rule.id === 'messaging-data' ||
          rule.id.startsWith('sensitive:')) &&
        isSameOrInside(norm, rule.root)
      ) {
        return {
          allowed: false,
          inputPath,
          resolvedPath,
          matchedRule: rule.id,
          reason: `${rule.label} is protected and cannot be accessed.`,
        };
      }
    }

    // Vault copy/list/read-only exception for exact user-approved source folders.
    if (
      (action === 'copy' || action === 'read' || action === 'list') &&
      canonical.vaultAllowed.some((root) => isSameOrInside(norm, root))
    ) {
      return { allowed: true, inputPath, resolvedPath };
    }

    // Vault backup destination exception strictly scoped inside `<dest>/BoostDeck Backups`.
    if (
      (action === 'write' || action === 'read' || action === 'list' || action === 'copy') &&
      canonical.vaultDests.some((root) => isSameOrInside(norm, root))
    ) {
      return { allowed: true, inputPath, resolvedPath };
    }

    // Vault restore target exception (write/read/list only — never delete).
    if (
      (action === 'write' || action === 'read' || action === 'list') &&
      canonical.vaultRestores.some((root) => isSameOrInside(norm, root))
    ) {
      return { allowed: true, inputPath, resolvedPath };
    }

    // Direct denylist roots (personal folders, cloud-sync, custom denied).
    for (const rule of canonical.rules) {
      if (isSameOrInside(norm, rule.root)) {
        return {
          allowed: false,
          inputPath,
          resolvedPath,
          matchedRule: rule.id,
          reason: `${rule.label} is protected and cannot be accessed.`,
        };
      }
    }

    // Segment-level guards (OneDrive - OrgName, cloud roots, 8.3 aliases).
    for (const seg of segments) {
      if (
        seg === 'onedrive' ||
        seg.startsWith('onedrive - ') ||
        seg === 'dropbox' ||
        seg === 'google drive' ||
        seg === 'iclouddrive' ||
        seg === 'proton drive'
      ) {
        return {
          allowed: false,
          inputPath,
          resolvedPath,
          matchedRule: 'cloud-sync-segment',
          reason: 'Cloud-sync folders are protected and cannot be accessed.',
        };
      }
      for (const shortRule of SHORT_NAME_PATTERNS) {
        if (shortRule.re.test(seg)) {
          return {
            allowed: false,
            inputPath,
            resolvedPath,
            matchedRule: 'short-name-alias',
            reason: `${shortRule.label} is protected and cannot be accessed.`,
          };
        }
      }
    }

    return { allowed: true, inputPath, resolvedPath };
  };

  const checkPath = async (
    targetPath: string,
    action: PrivacyAction,
  ): Promise<PrivacyCheckResult> => {
    if (typeof targetPath !== 'string' || targetPath.trim().length === 0) {
      return {
        allowed: false,
        inputPath: String(targetPath),
        resolvedPath: '',
        matchedRule: 'invalid-path',
        reason: 'Path must be a non-empty string.',
      };
    }
    if (targetPath.includes('\0')) {
      return {
        allowed: false,
        inputPath: targetPath,
        resolvedPath: '',
        matchedRule: 'nul-byte',
        reason: 'Path contains an invalid NUL byte.',
      };
    }
    if (hasAlternateDataStream(targetPath)) {
      return {
        allowed: false,
        inputPath: targetPath,
        resolvedPath: targetPath,
        matchedRule: 'alternate-data-stream',
        reason: 'NTFS alternate data stream paths are blocked.',
      };
    }
    const devReason = isBlockedDeviceOrUncAdminPath(targetPath);
    if (devReason) {
      return {
        allowed: false,
        inputPath: targetPath,
        resolvedPath: targetPath,
        matchedRule: 'device-or-unc-path',
        reason: devReason,
      };
    }

    // Canonicalize configured roots once (handles 8.3 short paths in USERPROFILE/TEMP).
    const canonical = await getCanonical();

    // Check raw normalized path first (catches traversal/aliases before realpath),
    // then resolve symlinks/junctions/8.3 short names via native realpath and re-check.
    const lexicalPath = path.resolve(stripExtendedPrefix(targetPath));
    const lexicalCheck = checkResolved(targetPath, lexicalPath, action, canonical, false);
    if (!lexicalCheck.allowed) {
      return lexicalCheck;
    }

    const resolvedPath = await resolveWithAncestors(lexicalPath, realpathFn);
    return checkResolved(targetPath, resolvedPath, action, canonical, true);
  };

  const assertPathAllowed = async (targetPath: string, action: PrivacyAction): Promise<string> => {
    const result = await checkPath(targetPath, action);
    if (!result.allowed) {
      throw new PrivacyViolationError(
        result.reason ?? `Blocked ${action} on protected path: ${targetPath}`,
        {
          inputPath: result.inputPath,
          resolvedPath: result.resolvedPath,
          action,
          matchedRule: result.matchedRule ?? 'denied',
        },
      );
    }
    return result.resolvedPath;
  };

  const isStrictlyInside = (candidateNorm: string, rootNorm: string): boolean => {
    if (!rootNorm || candidateNorm === rootNorm) return false;
    return candidateNorm.startsWith(`${rootNorm}/`);
  };

  const hasTraversalSegment = (raw: string): boolean => {
    return raw.split(/[\\/]+/).some((seg) => seg === '..');
  };

  const checkIntermediateSymlinks = async (
    rootAbs: string,
    targetAbs: string,
  ): Promise<string | null> => {
    const rel = path.relative(rootAbs, targetAbs);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      return 'Path escapes the allowlisted root directory.';
    }
    let cursor = rootAbs;
    try {
      const rootStat = await fs.lstat(cursor);
      if (rootStat.isSymbolicLink()) {
        return 'Allowlisted root is a symbolic link or junction.';
      }
    } catch {
      return null;
    }
    const parts = rel.split(path.sep).filter((p) => p.length > 0);
    for (const part of parts) {
      cursor = path.join(cursor, part);
      const st = await fs.lstat(cursor);
      if (st.isSymbolicLink()) {
        return `Refused symbolic link or junction inside root: ${cursor}`;
      }
    }
    return null;
  };

  return {
    checkPath,
    assertPathAllowed,
    async readFile(targetPath: string, encoding: BufferEncoding) {
      const safe = await assertPathAllowed(targetPath, 'read');
      const st = await fs.lstat(safe);
      if (st.isSymbolicLink() || (st.isFile() && st.nlink > 1)) {
        throw new PrivacyViolationError('Refused to read a symlink or hardlinked file.', {
          inputPath: targetPath,
          resolvedPath: safe,
          action: 'read',
          matchedRule: 'hardlink-or-symlink',
        });
      }
      // Accepted Windows limitation (CodeQL js/file-system-race): Node.js on Windows lacks
      // FD-relative openat/O_NOFOLLOW semantics, so lstat precedes readFile on the canonical path.
      return fs.readFile(safe, { encoding });
    },
    async readFileBuffer(targetPath: string) {
      const safe = await assertPathAllowed(targetPath, 'read');
      const st = await fs.lstat(safe);
      if (st.isSymbolicLink() || (st.isFile() && st.nlink > 1)) {
        throw new PrivacyViolationError('Refused to read a symlink or hardlinked file.', {
          inputPath: targetPath,
          resolvedPath: safe,
          action: 'read',
          matchedRule: 'hardlink-or-symlink',
        });
      }
      // Accepted Windows limitation (CodeQL js/file-system-race): Node.js on Windows lacks
      // FD-relative openat/O_NOFOLLOW semantics, so lstat precedes readFile on the canonical path.
      return fs.readFile(safe);
    },
    async listDir(targetPath: string) {
      const safe = await assertPathAllowed(targetPath, 'list');
      return fs.readdir(safe);
    },
    async lstatEntry(targetPath: string): Promise<GuardedDirEntry | null> {
      const safe = await assertPathAllowed(targetPath, 'list');
      const raw = path.resolve(stripExtendedPrefix(targetPath));
      try {
        // Check the original (un-resolved) entry too so a junction/symlink root is still flagged
        // even when its target passes privacyGuard, without misflagging 8.3 short directory names.
        let rawIsSymlink = false;
        try {
          const rawStat = await fs.lstat(raw);
          rawIsSymlink = rawStat.isSymbolicLink();
        } catch {
          rawIsSymlink = false;
        }
        const st = await fs.lstat(safe);
        return {
          name: path.basename(safe),
          fullPath: safe,
          isFile: st.isFile(),
          isDirectory: st.isDirectory(),
          isSymbolicLink: rawIsSymlink || st.isSymbolicLink(),
          size: st.size,
          mtimeMs: st.mtimeMs,
          ctimeMs: st.ctimeMs,
          birthtimeMs: st.birthtimeMs,
        };
      } catch (err: unknown) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === 'ENOENT' || code === 'ENOTDIR') return null;
        throw err;
      }
    },
    async listDirEntries(targetPath: string): Promise<GuardedDirEntry[]> {
      const safe = await assertPathAllowed(targetPath, 'list');
      const names = await fs.readdir(safe);
      const entries: GuardedDirEntry[] = [];
      for (const name of names) {
        const full = path.join(safe, name);
        try {
          const st = await fs.lstat(full);
          entries.push({
            name,
            fullPath: full,
            isFile: st.isFile(),
            isDirectory: st.isDirectory(),
            isSymbolicLink: st.isSymbolicLink(),
            size: st.size,
            mtimeMs: st.mtimeMs,
            ctimeMs: st.ctimeMs,
            birthtimeMs: st.birthtimeMs,
          });
        } catch {
          // Skip unreadable or vanished entries safely.
        }
      }
      return entries;
    },
    async copyFile(sourcePath: string, destPath: string) {
      const safeSrc = await assertPathAllowed(sourcePath, 'copy');
      const srcStat = await fs.lstat(safeSrc);
      if (srcStat.isSymbolicLink() || (srcStat.isFile() && srcStat.nlink > 1)) {
        throw new PrivacyViolationError('Refused to copy a symlink or hardlinked file.', {
          inputPath: sourcePath,
          resolvedPath: safeSrc,
          action: 'copy',
          matchedRule: 'hardlink-or-symlink',
        });
      }
      const safeDst = await assertPathAllowed(destPath, 'write');
      await fs.copyFile(safeSrc, safeDst);
    },
    async writeFile(targetPath: string, data: string | Uint8Array, writeOpts) {
      const safe = await assertPathAllowed(targetPath, 'write');
      if (writeOpts?.ensureParentDir) {
        await fs.mkdir(path.dirname(safe), { recursive: true });
      }
      // Accepted limitation (CodeQL js/insecure-temporary-file): central guarded writer;
      // callers pass explicit paths validated by assertPathAllowed, never unvalidated temp names.
      await fs.writeFile(safe, data);
    },
    async deletePath(targetPath: string, deleteOpts) {
      const safe = await assertPathAllowed(targetPath, 'delete');
      await fs.rm(safe, { recursive: deleteOpts?.recursive ?? false, force: false });
    },
    async deleteFileUnderRoot(filePath: string, allowedRoot: string): Promise<GuardedDeleteResult> {
      if (
        typeof filePath !== 'string' ||
        typeof allowedRoot !== 'string' ||
        filePath.trim().length === 0 ||
        allowedRoot.trim().length === 0
      ) {
        return {
          deleted: false,
          path: String(filePath),
          code: 'outside-root',
          reason: 'Invalid file or allowlisted root path.',
        };
      }
      if (hasTraversalSegment(filePath) || hasTraversalSegment(allowedRoot)) {
        return {
          deleted: false,
          path: filePath,
          code: 'outside-root',
          reason: 'Path traversal segments (..) are refused.',
        };
      }

      const rootCheck = await checkPath(allowedRoot, 'delete');
      if (!rootCheck.allowed) {
        return {
          deleted: false,
          path: filePath,
          code: 'privacy-denied',
          reason: rootCheck.reason ?? 'Allowlisted root is denied by privacy guard.',
        };
      }

      const fileCheck = await checkPath(filePath, 'delete');
      if (!fileCheck.allowed) {
        return {
          deleted: false,
          path: filePath,
          code: 'privacy-denied',
          reason: fileCheck.reason ?? 'Target path is denied by privacy guard.',
        };
      }

      const rootAbs = path.resolve(stripExtendedPrefix(allowedRoot));
      const targetAbs = path.resolve(stripExtendedPrefix(filePath));

      // Verify raw lexical confinement first (prevents sibling-prefix tricks like Cache2 vs Cache).
      if (!isStrictlyInside(normalizeForCompare(targetAbs), normalizeForCompare(rootAbs))) {
        return {
          deleted: false,
          path: filePath,
          code: 'outside-root',
          reason: 'Target path is outside the allowlisted cache root.',
        };
      }

      // Refuse symlinks/junctions anywhere from allowedRoot down to targetAbs.
      try {
        const linkErr = await checkIntermediateSymlinks(rootAbs, targetAbs);
        if (linkErr) {
          return {
            deleted: false,
            path: filePath,
            code: 'symlink',
            reason: linkErr,
          };
        }
      } catch (err: unknown) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === 'ENOENT') {
          return {
            deleted: false,
            path: filePath,
            code: 'not-found',
            reason: 'File no longer exists.',
          };
        }
        return {
          deleted: false,
          path: filePath,
          code: 'in-use',
          reason: 'In use or inaccessible.',
        };
      }

      // Double-check target is a regular file (never unlink directories or links).
      let targetStat: fsCallback.Stats;
      try {
        targetStat = await fs.lstat(targetAbs);
      } catch (err: unknown) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === 'ENOENT') {
          return {
            deleted: false,
            path: filePath,
            code: 'not-found',
            reason: 'File no longer exists.',
          };
        }
        return {
          deleted: false,
          path: filePath,
          code: 'in-use',
          reason: 'In use or inaccessible.',
        };
      }
      if (targetStat.isSymbolicLink()) {
        return {
          deleted: false,
          path: filePath,
          code: 'symlink',
          reason: 'Refused to delete a symbolic link or junction.',
        };
      }
      if (!targetStat.isFile()) {
        return {
          deleted: false,
          path: filePath,
          code: 'not-file',
          reason: 'Target is not a regular file.',
        };
      }
      if (targetStat.nlink > 1) {
        return {
          deleted: false,
          path: filePath,
          code: 'symlink',
          reason: 'Refused to delete a hardlinked file.',
        };
      }

      // Canonicalize both paths via native realpath (handles 8.3 short paths & junctions).
      const realRoot = await resolveWithAncestors(rootAbs, realpathFn);
      const realFile = await resolveWithAncestors(targetAbs, realpathFn);
      if (!isStrictlyInside(normalizeForCompare(realFile), normalizeForCompare(realRoot))) {
        return {
          deleted: false,
          path: filePath,
          code: 'outside-root',
          reason: 'Resolved real path escapes the allowlisted cache root.',
        };
      }

      // Single unlink attempt — zero aggressive retries, zero force killing.
      try {
        await fs.unlink(realFile);
        return { deleted: true, path: realFile };
      } catch (err: unknown) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') {
          return {
            deleted: false,
            path: filePath,
            code: 'in-use',
            reason: 'In use or locked by another process.',
          };
        }
        if (code === 'ENOENT') {
          return {
            deleted: false,
            path: filePath,
            code: 'not-found',
            reason: 'File disappeared before deletion.',
          };
        }
        return {
          deleted: false,
          path: filePath,
          code: 'error',
          reason: err instanceof Error ? err.message : String(err),
        };
      }
    },
  };
}

let defaultGuard: PrivacyGuard | null = null;

export function getDefaultPrivacyGuard(): PrivacyGuard {
  if (!defaultGuard) {
    defaultGuard = createPrivacyGuard();
  }
  return defaultGuard;
}
