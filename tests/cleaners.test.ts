import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { executeClean } from '../src/main/ops/cleaners/cleaner';
import { createCleanLogStore } from '../src/main/ops/cleaners/cleanLog';
import {
  getBundledCleanersManifest,
  resolveCleanerRoots,
  resolveValidatedSteamPath,
  type CleanersManifest,
} from '../src/main/ops/cleaners/cleanersLoader';
import { isOlderThanMinAge, scanCleaners } from '../src/main/ops/cleaners/scanner';
import { createPrivacyGuard } from '../src/main/ops/privacyGuard';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'boostdeck-clean-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('bundled resources/cleaners.json validation', () => {
  it('omits removed unverified entries and passes privacyGuard with zero denied roots', async () => {
    const manifest = getBundledCleanersManifest();
    const ids = manifest.cleaners.map((c) => c.id);
    expect(ids).not.toContain('battlenet-cache');
    expect(ids).not.toContain('ea-app-cache');
    expect(ids).not.toContain('ubisoft-cache');
    expect(ids).toContain('crash-dumps');

    for (const c of manifest.cleaners) {
      for (const root of c.roots) {
        // Never list whole parent web/profile folders or Ubisoft Program Files cache.
        expect(root.toLowerCase()).not.toMatch(/\\htmlcache$/);
        expect(root.toLowerCase()).not.toMatch(/\\htmlcache\\default$/);
        expect(root.toLowerCase()).not.toMatch(/\\cefcache$/);
        expect(root.toLowerCase()).not.toMatch(/\\cefcache\\default$/);
        expect(root.toLowerCase()).not.toContain('ubisoft game launcher');
        expect(root.toLowerCase()).not.toContain('\\discord');
      }
    }

    const fakeHome = 'C:\\Users\\SamplePlayer';
    const fakeSteam = 'D:\\Games\\SteamTest';
    const resolved = await resolveCleanerRoots(manifest, {
      env: {
        LOCALAPPDATA: `${fakeHome}\\AppData\\Local`,
        APPDATA: `${fakeHome}\\AppData\\Roaming`,
        PROGRAMDATA: 'C:\\ProgramData',
        'PROGRAMFILES(X86)': 'C:\\Program Files (x86)',
        TEMP: `${fakeHome}\\AppData\\Local\\Temp`,
        WINDIR: 'C:\\Windows',
        STEAMPATH: fakeSteam,
      },
      guard: createPrivacyGuard({
        env: {
          USERPROFILE: fakeHome,
          LOCALAPPDATA: `${fakeHome}\\AppData\\Local`,
          APPDATA: `${fakeHome}\\AppData\\Roaming`,
          PUBLIC: 'C:\\Users\\Public',
        },
      }),
    });

    for (const entry of resolved.cleaners) {
      for (const root of entry.roots) {
        // Only SteamPath may skip here because fakeSteam has no real steam.exe on disk.
        if (!root.resolvedPath) {
          expect(root.template).toContain('%STEAMPATH%');
        }
      }
    }
  });
});

describe('cleaners security and safety rules', () => {
  it('refuses outside-root, sibling-prefix, traversal, 8.3 short names, ADS, case tricks, and privacy denylist', async () => {
    const base = await makeTempDir();
    const cacheRoot = path.join(base, 'Cache');
    const siblingRoot = path.join(base, 'Cache2');
    await fs.mkdir(cacheRoot, { recursive: true });
    await fs.mkdir(siblingRoot, { recursive: true });

    const siblingFile = path.join(siblingRoot, 'keep.txt');
    await fs.writeFile(siblingFile, 'keep', 'utf8');
    const insideFile = path.join(cacheRoot, 'ok.tmp');
    await fs.writeFile(insideFile, 'ok', 'utf8');

    const guard = createPrivacyGuard();

    // Sibling prefix trick (Cache2 vs Cache)
    expect((await guard.deleteFileUnderRoot(siblingFile, cacheRoot)).deleted).toBe(false);
    // Path traversal (..)
    expect(
      (await guard.deleteFileUnderRoot(path.join(cacheRoot, '..', 'Cache2', 'keep.txt'), cacheRoot))
        .deleted,
    ).toBe(false);
    // Case trick against root
    expect((await guard.deleteFileUnderRoot(siblingFile, cacheRoot.toUpperCase())).deleted).toBe(
      false,
    );
    // Alternate data stream
    expect((await guard.deleteFileUnderRoot(`${insideFile}:hidden`, cacheRoot)).deleted).toBe(
      false,
    );
    expect((await guard.deleteFileUnderRoot(`${insideFile}::$DATA`, cacheRoot)).deleted).toBe(
      false,
    );
    // 8.3 short personal name
    const userHome = process.env.USERPROFILE ?? 'C:\\Users\\Player';
    expect(
      (await guard.deleteFileUnderRoot(path.join(userHome, 'DOCUME~1', 'x.txt'), cacheRoot))
        .deleted,
    ).toBe(false);
    // Privacy denylist paths (Documents, Desktop, Chrome, Discord, OneDrive)
    for (const denied of [
      path.join(userHome, 'Documents', 'a.txt'),
      path.join(userHome, 'Desktop', 'a.txt'),
      path.join(userHome, 'OneDrive', 'a.txt'),
      path.join(userHome, 'AppData', 'Local', 'Google', 'Chrome', 'User Data', 'Default', 'a.txt'),
      path.join(userHome, 'AppData', 'Roaming', 'discord', 'Cache', 'a.txt'),
    ]) {
      const res = await guard.deleteFileUnderRoot(denied, path.dirname(denied));
      expect(res.deleted, denied).toBe(false);
      expect(res.code, denied).toBe('privacy-denied');
    }

    // Sibling file must still exist untouched.
    expect(await fs.readFile(siblingFile, 'utf8')).toBe('keep');
  });

  it('refuses real Windows directory junction escapes pointing outside an allowlisted root', async () => {
    const base = await makeTempDir();
    const cacheRoot = path.join(base, 'AllowedCache');
    const outsideDir = path.join(base, 'OutsideTarget');
    await fs.mkdir(cacheRoot, { recursive: true });
    await fs.mkdir(outsideDir, { recursive: true });

    const outsideFile = path.join(outsideDir, 'precious.dat');
    await fs.writeFile(outsideFile, 'do-not-delete', 'utf8');

    const junctionPath = path.join(cacheRoot, 'escape-junction');
    await fs.symlink(outsideDir, junctionPath, 'junction');

    const guard = createPrivacyGuard();
    const escapedTarget = path.join(junctionPath, 'precious.dat');
    const delRes = await guard.deleteFileUnderRoot(escapedTarget, cacheRoot);
    expect(delRes.deleted).toBe(false);
    expect(delRes.code).toBe('symlink');

    // Scanner must also skip the junction and never list precious.dat.
    const manifest: CleanersManifest = {
      schemaVersion: 1,
      cleaners: [
        {
          id: 'test-junction',
          name: 'Test Junction',
          group: 'Windows',
          description: '',
          roots: ['%TEMP%'],
          patterns: ['*'],
          minAgeDays: 0,
          blockedWhileRunning: [],
          blockedWhileAnyGameRunning: false,
          verifiedOnMachine: true,
          risk: 'low',
          rebuildNote: '',
        },
      ],
      skippedMixedFolders: [],
    };
    const scan = await scanCleaners({
      manifest,
      env: { TEMP: cacheRoot },
      guard,
      runningExesFn: async () => new Set(),
    });
    expect(scan.result.cleaners[0].eligibleFileCount).toBe(0);
    expect(scan.result.cleaners[0].skippedSymlinkCount).toBe(1);
    expect(await fs.readFile(outsideFile, 'utf8')).toBe('do-not-delete');
  });

  it('requires mtime, ctime, and birthtime to ALL be older than minAgeDays', () => {
    const now = 1_750_000_000_000;
    const tenDaysAgo = now - 10 * 24 * 60 * 60 * 1000;
    const twoDaysAgo = now - 2 * 24 * 60 * 60 * 1000;

    expect(
      isOlderThanMinAge(
        { mtimeMs: tenDaysAgo, ctimeMs: tenDaysAgo, birthtimeMs: tenDaysAgo },
        7,
        now,
      ),
    ).toBe(true);
    expect(
      isOlderThanMinAge(
        { mtimeMs: twoDaysAgo, ctimeMs: tenDaysAgo, birthtimeMs: tenDaysAgo },
        7,
        now,
      ),
    ).toBe(false);
    expect(
      isOlderThanMinAge(
        { mtimeMs: tenDaysAgo, ctimeMs: twoDaysAgo, birthtimeMs: tenDaysAgo },
        7,
        now,
      ),
    ).toBe(false);
    expect(
      isOlderThanMinAge(
        { mtimeMs: tenDaysAgo, ctimeMs: tenDaysAgo, birthtimeMs: twoDaysAgo },
        7,
        now,
      ),
    ).toBe(false);
  });

  it('validates STEAMPATH (must pass privacyGuard and contain regular steam.exe)', async () => {
    const base = await makeTempDir();
    const fakeSteam = path.join(base, 'SteamInstall');
    await fs.mkdir(fakeSteam, { recursive: true });
    const guard = createPrivacyGuard();

    const missingExe = await resolveValidatedSteamPath({ guard, overridePath: fakeSteam });
    expect(missingExe.path).toBeNull();
    expect(missingExe.skipReason).toContain('steam.exe');

    const denied = await resolveValidatedSteamPath({
      guard,
      overridePath: path.join(process.env.USERPROFILE ?? 'C:\\Users\\Player', 'Documents', 'Steam'),
    });
    expect(denied.path).toBeNull();
    expect(denied.skipReason).toContain('privacy guard');

    await fs.writeFile(path.join(fakeSteam, 'steam.exe'), 'stub', 'utf8');
    const valid = await resolveValidatedSteamPath({ guard, overridePath: fakeSteam });
    expect(valid.path).toBe(path.resolve(fakeSteam));
  });

  it('blocks cleaners while target app or known game is running, and preview deletes nothing', async () => {
    const base = await makeTempDir();
    const cacheDir = path.join(base, 'ShaderCache');
    await fs.mkdir(cacheDir, { recursive: true });
    const fileA = path.join(cacheDir, 'a.bin');
    await fs.writeFile(fileA, 'shader-bytes', 'utf8');

    const manifest: CleanersManifest = {
      schemaVersion: 1,
      cleaners: [
        {
          id: 'steam-shader-cache',
          name: 'Steam shader cache',
          group: 'Launcher',
          description: '',
          roots: ['%LOCALAPPDATA%'],
          patterns: ['*'],
          minAgeDays: 0,
          blockedWhileRunning: ['steam.exe'],
          blockedWhileAnyGameRunning: true,
          verifiedOnMachine: true,
          risk: 'low',
          rebuildNote: '',
        },
      ],
      skippedMixedFolders: [],
    };
    const guard = createPrivacyGuard();
    const logStore = createCleanLogStore({ filePath: path.join(base, 'clean-log.json'), guard });

    // Running Steam blocks preview & execute
    const scanSteam = await scanCleaners({
      manifest,
      env: { LOCALAPPDATA: cacheDir },
      guard,
      runningExesFn: async () => new Set(['steam.exe']),
    });
    expect(scanSteam.result.cleaners[0].status).toBe('blocked-running');
    expect(scanSteam.result.cleaners[0].blockedByProcess).toBe('steam.exe');
    expect(await fs.readFile(fileA, 'utf8')).toBe('shader-bytes');

    // Running a known game blocks execute even if scan happened before game started
    const scanClean = await scanCleaners({
      manifest,
      env: { LOCALAPPDATA: cacheDir },
      guard,
      runningExesFn: async () => new Set(),
    });
    expect(scanClean.result.cleaners[0].status).toBe('ready');

    // Unconfirmed execution refused
    const unconfirmed = await executeClean({
      cleanerIds: ['steam-shader-cache'],
      confirmed: false,
      snapshot: scanClean,
      guard,
      logStore,
      runningExesFn: async () => new Set(),
    });
    expect(unconfirmed.status).toBe('error');

    // Blocked while cs2.exe runs
    const blockedByGame = await executeClean({
      cleanerIds: ['steam-shader-cache'],
      confirmed: true,
      snapshot: scanClean,
      guard,
      logStore,
      runningExesFn: async () => new Set(['cs2.exe']),
    });
    expect(blockedByGame.status).toBe('completed');
    if (blockedByGame.status === 'completed') {
      expect(blockedByGame.log.totalDeletedCount).toBe(0);
      expect(blockedByGame.log.cleaners[0].blockedByProcess).toBe('cs2.exe');
    }
    expect(await fs.readFile(fileA, 'utf8')).toBe('shader-bytes');

    // Closing game allows clean and writes local-only clean-log.json
    const cleaned = await executeClean({
      cleanerIds: ['steam-shader-cache'],
      confirmed: true,
      snapshot: scanClean,
      guard,
      logStore,
      runningExesFn: async () => new Set(),
    });
    expect(cleaned.status).toBe('completed');
    if (cleaned.status === 'completed') {
      expect(cleaned.log.totalDeletedCount).toBe(1);
    }
    const savedLog = await logStore.load();
    expect(savedLog?.totalDeletedCount).toBe(1);
  });

  it('skips in-use files cleanly and reports them without throwing', async () => {
    const base = await makeTempDir();
    const cacheDir = path.join(base, 'TempCache');
    await fs.mkdir(cacheDir, { recursive: true });
    const lockedFile = path.join(cacheDir, 'locked.tmp');
    await fs.writeFile(lockedFile, 'busy', 'utf8');

    const realGuard = createPrivacyGuard();
    const wrappedGuard = {
      ...realGuard,
      async deleteFileUnderRoot(filePath: string) {
        return {
          deleted: false,
          path: filePath,
          code: 'in-use' as const,
          reason: 'In use or locked by another process.',
        };
      },
    };
    const manifest: CleanersManifest = {
      schemaVersion: 1,
      cleaners: [
        {
          id: 'test-temp',
          name: 'Test Temp',
          group: 'Windows',
          description: '',
          roots: ['%TEMP%'],
          patterns: ['*'],
          minAgeDays: 0,
          blockedWhileRunning: [],
          blockedWhileAnyGameRunning: false,
          verifiedOnMachine: true,
          risk: 'low',
          rebuildNote: '',
        },
      ],
      skippedMixedFolders: [],
    };
    const scan = await scanCleaners({
      manifest,
      env: { TEMP: cacheDir },
      guard: realGuard,
      runningExesFn: async () => new Set(),
    });
    const res = await executeClean({
      cleanerIds: ['test-temp'],
      confirmed: true,
      snapshot: scan,
      guard: wrappedGuard,
      logStore: createCleanLogStore({
        filePath: path.join(base, 'clean-log.json'),
        guard: realGuard,
      }),
      runningExesFn: async () => new Set(),
    });
    expect(res.status).toBe('completed');
    if (res.status === 'completed') {
      expect(res.log.totalDeletedCount).toBe(0);
      expect(res.log.totalSkippedCount).toBe(1);
      expect(res.log.cleaners[0].skippedItems[0].reason).toContain('In use');
    }
    expect(await fs.readFile(lockedFile, 'utf8')).toBe('busy');
  });

  it('refuses a junction used as an allowlisted root and aligns canonicalized root paths', async () => {
    const base = await makeTempDir();
    const realCache = path.join(base, 'RealCache');
    await fs.mkdir(realCache, { recursive: true });
    const filePath = path.join(realCache, 'item.tmp');
    await fs.writeFile(filePath, 'ok', 'utf8');

    const rootJunction = path.join(base, 'JunctionRoot');
    await fs.symlink(realCache, rootJunction, 'junction');

    const guard = createPrivacyGuard();
    const manifest: CleanersManifest = {
      schemaVersion: 1,
      cleaners: [
        {
          id: 'test-root',
          name: 'Test Root',
          group: 'Windows',
          description: '',
          roots: ['%TEMP%'],
          patterns: ['*'],
          minAgeDays: 0,
          blockedWhileRunning: [],
          blockedWhileAnyGameRunning: false,
          verifiedOnMachine: true,
          risk: 'low',
          rebuildNote: '',
        },
      ],
      skippedMixedFolders: [],
    };

    const junctionScan = await scanCleaners({
      manifest,
      env: { TEMP: rootJunction },
      guard,
      runningExesFn: async () => new Set(),
    });
    expect(junctionScan.result.cleaners[0].status).toBe('skipped');
    expect(junctionScan.result.cleaners[0].skippedSymlinkCount).toBe(1);
    expect(junctionScan.result.cleaners[0].eligibleFileCount).toBe(0);

    // Simulate an 8.3 short-path root whose lstatEntry/listDirEntries resolve to realCache.
    const shortAlias = path.join(base, 'REALCA~1');
    const aliasGuard = {
      ...guard,
      async lstatEntry(target: string) {
        if (target === shortAlias) {
          return guard.lstatEntry(realCache);
        }
        return guard.lstatEntry(target);
      },
    };
    const aliasScan = await scanCleaners({
      manifest,
      env: { TEMP: shortAlias },
      guard: aliasGuard,
      runningExesFn: async () => new Set(),
    });
    expect(aliasScan.result.cleaners[0].status).toBe('ready');
    const canonicalRealCache = (await guard.lstatEntry(realCache))!.fullPath;
    expect(aliasScan.result.cleaners[0].roots[0].toLowerCase()).toBe(
      canonicalRealCache.toLowerCase(),
    );
    const cleaned = await executeClean({
      cleanerIds: ['test-root'],
      confirmed: true,
      snapshot: aliasScan,
      guard,
      logStore: createCleanLogStore({
        filePath: path.join(base, 'clean-log.json'),
        guard,
      }),
      runningExesFn: async () => new Set(),
    });
    expect(cleaned.status).toBe('completed');
    if (cleaned.status === 'completed') {
      expect(cleaned.log.totalDeletedCount).toBe(1);
    }
  });
});
