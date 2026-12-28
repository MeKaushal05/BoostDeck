import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { evaluateProcessLock } from '../src/main/ops/background/locked';
import { matchesPattern } from '../src/main/ops/cleaners/scanner';
import { isValidHttpsStatusUrl } from '../src/main/ops/diagnose/network';
import { fetchDiscoverFeed, isValidDiscoverUrl } from '../src/main/ops/discover';
import { sanitizeLaunchArgs } from '../src/main/ops/games/types';
import { createPrivacyGuard } from '../src/main/ops/privacyGuard';
import { executeVaultRestore, previewVaultRestore } from '../src/main/ops/vault/vaultEngine';

describe('security hardening regressions', () => {
  let tmp: string;

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'boostdeck-sec-'));
  });

  afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
  });

  it('blocks extended UNC, device paths, reserved names, trailing dots/spaces, and fullwidth Unicode in privacyGuard', async () => {
    const guard = createPrivacyGuard({
      env: {
        USERPROFILE: 'C:\\Users\\SampleUser',
        LOCALAPPDATA: 'C:\\Users\\SampleUser\\AppData\\Local',
        APPDATA: 'C:\\Users\\SampleUser\\AppData\\Roaming',
        PUBLIC: 'C:\\Users\\Public',
      },
    });
    const blocked = [
      '\\\\?\\UNC\\localhost\\c$\\Users\\SampleUser\\Documents\\secret.txt',
      '\\\\.\\C:\\Users\\SampleUser\\Documents\\secret.txt',
      'C:\\Users\\SampleUser\\Documents.\\secret.txt',
      'C:\\Users\\SampleUser\\Documents \\secret.txt',
      'C:\\Users\\SampleUser\\\uFF24ocuments\\secret.txt',
      'C:\\Users\\SampleUser\\Temp\\CON',
      'C:\\Users\\SampleUser\\Temp\\NUL.txt',
      'C:\\Users\\SampleUser\\Temp\\COM1',
    ];
    for (const p of blocked) {
      expect((await guard.checkPath(p, 'read')).allowed, p).toBe(false);
    }
  });

  it('refuses NTFS hardlinks in privacyGuard readFile and deleteFileUnderRoot', async () => {
    if (process.platform !== 'win32') return;
    const simUser = path.join(tmp, 'SimUser');
    const simDocs = path.join(simUser, 'Documents');
    const simCache = path.join(simUser, 'Cache');
    await fs.mkdir(simDocs, { recursive: true });
    await fs.mkdir(simCache, { recursive: true });
    const secret = path.join(simDocs, 'secret.txt');
    const hardlink = path.join(simCache, 'hl.txt');
    await fs.writeFile(secret, 'SECRET', 'utf8');
    execFileSync('cmd.exe', ['/c', 'mklink', '/H', hardlink, secret], { windowsHide: true });

    const guard = createPrivacyGuard({
      env: {
        USERPROFILE: simUser,
        LOCALAPPDATA: path.join(simUser, 'AppData', 'Local'),
        APPDATA: path.join(simUser, 'AppData', 'Roaming'),
        PUBLIC: path.join(tmp, 'Public'),
      },
    });
    await expect(guard.readFile(hardlink, 'utf8')).rejects.toThrow(/hardlink/i);
    const del = await guard.deleteFileUnderRoot(hardlink, simCache);
    expect(del.deleted).toBe(false);
    expect(await fs.readFile(secret, 'utf8')).toBe('SECRET');
  });

  it('refuses Vault restore escape via subdirectory junction and reserved device names', async () => {
    if (process.platform !== 'win32') return;
    const simUser = path.join(tmp, 'SimUser');
    const guardEnv = {
      USERPROFILE: simUser,
      LOCALAPPDATA: path.join(simUser, 'AppData', 'Local'),
      APPDATA: path.join(simUser, 'AppData', 'Roaming'),
      PUBLIC: path.join(tmp, 'Public'),
    };
    const backupsRoot = path.join(simUser, 'BoostDeck Backups');
    const backupDir = path.join(backupsRoot, 'b1');
    const filesDir = path.join(backupDir, 'files', 'sub');
    const targetDir = path.join(simUser, 'GameSaves');
    const outsideVictim = path.join(simUser, 'OutsideVictim');
    await fs.mkdir(filesDir, { recursive: true });
    await fs.mkdir(targetDir, { recursive: true });
    await fs.mkdir(outsideVictim, { recursive: true });

    const payload = Buffer.from('DATA');
    const sha = crypto.createHash('sha256').update(payload).digest('hex');
    await fs.writeFile(path.join(filesDir, 'save.dat'), payload);
    await fs.writeFile(
      path.join(backupDir, 'manifest.json'),
      JSON.stringify({
        schemaVersion: 1,
        backupId: 'b1',
        label: 'b1',
        sourceHint: targetDir,
        createdAt: new Date().toISOString(),
        fileCount: 1,
        totalBytes: payload.length,
        files: [{ relativePath: 'sub/save.dat', size: payload.length, sha256: sha }],
      }),
    );
    execFileSync('cmd.exe', ['/c', 'mklink', '/J', path.join(targetDir, 'sub'), outsideVictim], {
      windowsHide: true,
    });

    const preview = await previewVaultRestore({ backupDir, targetDir, guardEnv });
    expect(preview.canRestore).toBe(false);
    await expect(
      executeVaultRestore({
        backupDir,
        targetDir,
        confirmed: true,
        createSafetyCopy: false,
        guardEnv,
      }),
    ).rejects.toThrow();
    expect(
      await fs.access(path.join(outsideVictim, 'save.dat')).then(
        () => true,
        () => false,
      ),
    ).toBe(false);

    // Reserved names and trailing dot/space rejected in manifest
    await fs.writeFile(
      path.join(backupDir, 'manifest.json'),
      JSON.stringify({
        schemaVersion: 1,
        backupId: 'b1',
        label: 'b1',
        sourceHint: targetDir,
        createdAt: new Date().toISOString(),
        fileCount: 1,
        totalBytes: payload.length,
        files: [{ relativePath: 'CON', size: payload.length, sha256: sha }],
      }),
    );
    const devPreview = await previewVaultRestore({ backupDir, targetDir, guardEnv });
    expect(devPreview.canRestore).toBe(false);
  });

  it('rejects control characters in URL validators, streams byte limits in Discover, and blocks quotes in launchArgs', async () => {
    expect(isValidDiscoverUrl('https://evil.example/\r\nX-Inject: 1')).toBe(false);
    expect(isValidDiscoverUrl('https://evil.example/\0')).toBe(false);
    expect(isValidHttpsStatusUrl('https://evil.example/\r\n')).toBe(false);
    expect(isValidHttpsStatusUrl('https://evil.example/\0')).toBe(false);
    expect(() => sanitizeLaunchArgs('"quoted"')).toThrow();

    let canceled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(600));
      },
      cancel() {
        canceled = true;
      },
    });
    const res = await fetchDiscoverFeed({
      enabled: true,
      maxBytes: 1024,
      fetchFn: (async () => new Response(stream, { status: 200 })) as typeof fetch,
    });
    expect(res.status).toBe('error');
    expect(canceled).toBe(true);
  });

  it('matches wildcards in linear time without ReDoS and locks trailing-dot and critical system binaries', () => {
    const t0 = performance.now();
    expect(matchesPattern('a'.repeat(50) + 'b', ['*a*a*a*a*a*a*a*a*c'])).toBe(false);
    expect(performance.now() - t0).toBeLessThan(50);

    expect(evaluateProcessLock('msmpeng.exe.').locked).toBe(true);
    expect(evaluateProcessLock('consent.exe').locked).toBe(true);
    expect(evaluateProcessLock('reg.exe').locked).toBe(true);
    expect(evaluateProcessLock('sc.exe').locked).toBe(true);
    expect(evaluateProcessLock('bcdedit.exe').locked).toBe(true);
    expect(evaluateProcessLock('vssadmin.exe').locked).toBe(true);
  });
});
