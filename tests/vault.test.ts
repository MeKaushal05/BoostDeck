import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createPrivacyGuard } from '../src/main/ops/privacyGuard';
import {
  createVaultBackup,
  executeVaultRestore,
  previewVaultRestore,
} from '../src/main/ops/vault/vaultEngine';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'boostdeck-vault-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    await fs.rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Vault copy-only backups, destination exception, and safe restore', () => {
  it('backs up plain folders with SHA-256 manifest, previews overwrites, creates safety copy by default, and never deletes source', async () => {
    const base = await makeTempDir();
    const fakeHome = path.join(base, 'Home');
    const sourceDir = path.join(fakeHome, 'Documents', 'My Games', 'SampleGame');
    const destRoot = path.join(fakeHome, 'OneDrive');
    const restoreTarget = path.join(fakeHome, 'RestoreTarget');
    await fs.mkdir(sourceDir, { recursive: true });
    await fs.mkdir(destRoot, { recursive: true });
    await fs.mkdir(restoreTarget, { recursive: true });

    await fs.writeFile(path.join(sourceDir, 'slot1.sav'), 'original-save-v1', 'utf8');
    await fs.writeFile(path.join(sourceDir, 'settings.ini'), 'vol=80', 'utf8');

    const guardEnv = {
      USERPROFILE: fakeHome,
      LOCALAPPDATA: path.join(fakeHome, 'AppData', 'Local'),
      APPDATA: path.join(fakeHome, 'AppData', 'Roaming'),
    };

    const backup = await createVaultBackup({
      label: 'Sample Game',
      sourceDir,
      destinationDir: destRoot,
      guardEnv,
    });
    expect(backup.summary.fileCount).toBe(2);
    expect(backup.summary.inCloudFolder).toBe(true);
    expect(backup.cloudWarning).toContain('cloud-sync');
    expect(backup.summary.backupDir.toLowerCase()).toContain('boostdeck backups');

    // Original source files must remain untouched.
    expect(await fs.readFile(path.join(sourceDir, 'slot1.sav'), 'utf8')).toBe('original-save-v1');

    // Restore to a DIFFERENT user-picked target (never trusting manifest sourceHint).
    await fs.writeFile(path.join(restoreTarget, 'slot1.sav'), 'modified-later', 'utf8');

    const preview = await previewVaultRestore({
      backupDir: backup.summary.backupDir,
      targetDir: restoreTarget,
      guardEnv,
    });
    expect(preview.canRestore).toBe(true);
    expect(preview.overwriteCount).toBe(1);
    expect(preview.newCount).toBe(1);

    await expect(
      executeVaultRestore({
        backupDir: backup.summary.backupDir,
        targetDir: restoreTarget,
        confirmed: false,
        guardEnv,
      }),
    ).rejects.toThrow(/confirmation/i);

    const restored = await executeVaultRestore({
      backupDir: backup.summary.backupDir,
      targetDir: restoreTarget,
      confirmed: true,
      guardEnv,
    });
    expect(restored.restoredCount).toBe(2);
    expect(restored.safetyCopyDir).toBeTruthy();
    expect(await fs.readFile(path.join(restoreTarget, 'slot1.sav'), 'utf8')).toBe(
      'original-save-v1',
    );
    expect(
      await fs.readFile(path.join(restored.safetyCopyDir!, 'files', 'slot1.sav'), 'utf8'),
    ).toBe('modified-later');
  });

  it('detects tampered backup files via SHA-256 and refuses restore', async () => {
    const base = await makeTempDir();
    const src = path.join(base, 'Src');
    const dst = path.join(base, 'Dst');
    const target = path.join(base, 'Target');
    await fs.mkdir(src, { recursive: true });
    await fs.mkdir(dst, { recursive: true });
    await fs.mkdir(target, { recursive: true });
    await fs.writeFile(path.join(src, 'a.sav'), 'clean', 'utf8');

    const backup = await createVaultBackup({ label: 'Check', sourceDir: src, destinationDir: dst });
    await fs.writeFile(path.join(backup.summary.backupDir, 'files', 'a.sav'), 'corrupted', 'utf8');

    const preview = await previewVaultRestore({
      backupDir: backup.summary.backupDir,
      targetDir: target,
    });
    expect(preview.canRestore).toBe(false);
    expect(preview.invalidCount).toBe(1);
    expect(preview.items[0].status).toBe('checksum-mismatch');
  });

  it('still hard-blocks .ssh, credentials, Chrome, and .kdbx even with Vault exceptions', async () => {
    const fakeHome = 'C:\\Users\\SamplePlayer';
    const env = {
      USERPROFILE: fakeHome,
      LOCALAPPDATA: `${fakeHome}\\AppData\\Local`,
      APPDATA: `${fakeHome}\\AppData\\Roaming`,
    };
    const ssh = `${fakeHome}\\.ssh`;
    const chrome = `${fakeHome}\\AppData\\Local\\Google\\Chrome\\User Data`;
    const docs = `${fakeHome}\\Documents\\My Games\\Test`;
    const guard = createPrivacyGuard({
      env,
      vaultApprovedSources: [ssh, chrome, docs],
      vaultApprovedDestinations: [ssh, `${fakeHome}\\Documents`],
    });

    expect((await guard.checkPath(`${ssh}\\id_ed25519`, 'copy')).allowed).toBe(false);
    expect((await guard.checkPath(`${chrome}\\Default\\Login Data`, 'copy')).allowed).toBe(false);
    expect((await guard.checkPath(`${docs}\\vault.kdbx`, 'copy')).allowed).toBe(false);
    // Allowed scoped paths:
    expect((await guard.checkPath(`${docs}\\save.dat`, 'copy')).allowed).toBe(true);
    expect((await guard.checkPath(`${docs}\\save.dat`, 'delete')).allowed).toBe(false);
    expect(
      (await guard.checkPath(`${fakeHome}\\Documents\\BoostDeck Backups\\b1\\a.sav`, 'write'))
        .allowed,
    ).toBe(true);
    expect((await guard.checkPath(`${fakeHome}\\Documents\\outside.txt`, 'write')).allowed).toBe(
      false,
    );
  });
});
