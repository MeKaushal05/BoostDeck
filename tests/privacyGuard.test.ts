import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createPrivacyGuard,
  PrivacyViolationError,
  type PrivacyGuard,
} from '../src/main/ops/privacyGuard';

describe('privacyGuard', () => {
  let tempRoot: string;
  let userHome: string;
  let otherUser: string;
  let publicDir: string;
  let localAppData: string;
  let roamingAppData: string;
  let guard: PrivacyGuard;

  beforeEach(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'boostdeck-pg-'));
    const usersRoot = path.join(tempRoot, 'Users');
    userHome = path.join(usersRoot, 'Player');
    otherUser = path.join(usersRoot, 'OtherUser');
    publicDir = path.join(usersRoot, 'Public');
    localAppData = path.join(userHome, 'AppData', 'Local');
    roamingAppData = path.join(userHome, 'AppData', 'Roaming');

    await fs.mkdir(path.join(userHome, 'Documents'), { recursive: true });
    await fs.mkdir(path.join(userHome, 'AppData', 'Local', 'Temp', 'GameCache'), {
      recursive: true,
    });
    await fs.mkdir(otherUser, { recursive: true });

    guard = createPrivacyGuard({
      env: {
        USERPROFILE: userHome,
        LOCALAPPDATA: localAppData,
        APPDATA: roamingAppData,
        PUBLIC: publicDir,
      },
    });
  });

  afterEach(async () => {
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  it('blocks personal folders under user profile and Public', async () => {
    for (const folder of ['Documents', 'Desktop', 'Pictures', 'Videos', 'Music', 'Downloads']) {
      const userCheck = await guard.checkPath(path.join(userHome, folder, 'file.txt'), 'read');
      expect(userCheck.allowed, folder).toBe(false);

      const pubCheck = await guard.checkPath(path.join(publicDir, folder, 'file.txt'), 'delete');
      expect(pubCheck.allowed, `Public/${folder}`).toBe(false);
    }
  });

  it('blocks cloud-sync folders including OneDrive business folders', async () => {
    for (const cloud of [
      'OneDrive',
      'OneDrive - Contoso Corp',
      'Dropbox',
      'Google Drive',
      'My Drive',
      'iCloudDrive',
      'iCloud',
      'Proton Drive',
    ]) {
      const res = await guard.checkPath(path.join(userHome, cloud, 'notes.txt'), 'list');
      expect(res.allowed, cloud).toBe(false);
    }
  });

  it('blocks browser profiles, messaging apps, SSH/GPG, Windows Credentials/Protect, and password managers', async () => {
    const blockedPaths = [
      path.join(localAppData, 'Google', 'Chrome', 'User Data', 'Default', 'Login Data'),
      path.join(localAppData, 'Microsoft', 'Edge', 'User Data', 'Default', 'Cookies'),
      path.join(localAppData, 'BraveSoftware', 'Brave-Browser', 'User Data'),
      path.join(roamingAppData, 'Mozilla', 'Firefox', 'Profiles', 'abc.default'),
      path.join(roamingAppData, 'discord', 'Local Storage'),
      path.join(roamingAppData, 'Slack'),
      path.join(roamingAppData, 'Thunderbird'),
      path.join(localAppData, 'Microsoft', 'Outlook'),
      path.join(userHome, '.ssh', 'id_ed25519'),
      path.join(userHome, '.gnupg', 'secring.gpg'),
      path.join(roamingAppData, 'Microsoft', 'Credentials', 'DFBE70A7'),
      path.join(roamingAppData, 'Microsoft', 'Protect', 'S-1-5-21'),
      path.join(localAppData, '1Password', 'data'),
      path.join(roamingAppData, 'Bitwarden', 'data.json'),
      path.join(roamingAppData, 'KeePass', 'KeePass.config.xml'),
      path.join(tempRoot, 'vaults', 'personal.kdbx'),
      path.join(otherUser, 'secret.txt'),
    ];

    for (const target of blockedPaths) {
      const res = await guard.checkPath(target, 'read');
      expect(res.allowed, target).toBe(false);
    }
  });

  it('blocks path traversal (..) and mixed case bypass attempts', async () => {
    const traversal = path.join(
      localAppData,
      'Temp',
      'GameCache',
      '..',
      '..',
      '..',
      '..',
      'Documents',
    );
    expect((await guard.checkPath(traversal, 'delete')).allowed).toBe(false);

    const mixedCase = path.join(userHome, 'dOcUmEnTs', 'MY_SAVE.sav').toUpperCase();
    expect((await guard.checkPath(mixedCase, 'read')).allowed).toBe(false);
  });

  it('blocks Windows 8.3 short-name aliases and NTFS alternate data streams', async () => {
    expect(
      (await guard.checkPath(path.join(userHome, 'DOCUME~1', 'save.dat'), 'read')).allowed,
    ).toBe(false);
    expect(
      (await guard.checkPath(path.join(userHome, 'ONEDRI~1', 'file.txt'), 'list')).allowed,
    ).toBe(false);
    expect(
      (await guard.checkPath(path.join(userHome, 'BITWAR~1', 'db.json'), 'read')).allowed,
    ).toBe(false);

    const adsOnCache = `${path.join(localAppData, 'Temp', 'GameCache', 'ok.tmp')}:hidden`;
    const adsRes = await guard.checkPath(adsOnCache, 'read');
    expect(adsRes.allowed).toBe(false);
    expect(adsRes.matchedRule).toBe('alternate-data-stream');

    const adsData = `${path.join(userHome, 'Documents', 'a.txt')}::$DATA`;
    expect((await guard.checkPath(adsData, 'delete')).allowed).toBe(false);
  });

  it('blocks a real directory junction pointing into a denied folder', async () => {
    const docsTarget = path.join(userHome, 'Documents');
    const junctionPath = path.join(localAppData, 'Temp', 'GameCache', 'sneaky-junction');
    await fs.symlink(docsTarget, junctionPath, 'junction');

    const check = await guard.checkPath(path.join(junctionPath, 'file.txt'), 'delete');
    expect(check.allowed).toBe(false);
    await expect(guard.deletePath(junctionPath, { recursive: true })).rejects.toThrow(
      PrivacyViolationError,
    );
  });

  it('allows legitimate cache paths and restricts Vault exception to copy only', async () => {
    const cacheFile = path.join(localAppData, 'Temp', 'GameCache', 'shader.bin');
    await guard.writeFile(cacheFile, 'ok');
    expect(await guard.readFile(cacheFile, 'utf8')).toBe('ok');
    await guard.deletePath(cacheFile);

    const vaultFolder = path.join(userHome, 'Documents', 'My Games', 'ExampleGame');
    const vaultGuard = createPrivacyGuard({
      env: {
        USERPROFILE: userHome,
        LOCALAPPDATA: localAppData,
        APPDATA: roamingAppData,
        PUBLIC: publicDir,
      },
      vaultApprovedSources: [vaultFolder],
    });
    const saveFile = path.join(vaultFolder, 'slot1.sav');
    expect((await vaultGuard.checkPath(saveFile, 'copy')).allowed).toBe(true);
    expect((await vaultGuard.checkPath(saveFile, 'delete')).allowed).toBe(false);
    expect((await vaultGuard.checkPath(saveFile, 'move')).allowed).toBe(false);
    expect((await vaultGuard.checkPath(saveFile, 'write')).allowed).toBe(false);
  });

  it('blocks junctions even when USERPROFILE or TEMP uses a Windows 8.3 short path', async () => {
    const shortHome = 'C:\\Users\\RUNNER~1\\Temp\\Users\\Player';
    const expandedDocs = 'C:\\Users\\runneradmin\\Temp\\Users\\Player\\Documents\\save.dat';
    const shortGuard = createPrivacyGuard({
      env: {
        USERPROFILE: shortHome,
        LOCALAPPDATA: `${shortHome}\\AppData\\Local`,
        APPDATA: `${shortHome}\\AppData\\Roaming`,
      },
      realpathFn: async (p) =>
        p.replace(/RUNNER~1/gi, 'runneradmin').replace(/\\link-to-docs/gi, '\\Documents'),
    });

    expect(
      (await shortGuard.checkPath(`${shortHome}\\link-to-docs\\save.dat`, 'delete')).allowed,
    ).toBe(false);
    expect((await shortGuard.checkPath(expandedDocs, 'read')).allowed).toBe(false);
  });

  it('allows current user temp paths via Windows 8.3 short username while still blocking other users', async () => {
    const shortGuard = createPrivacyGuard({
      env: {
        USERPROFILE: 'C:\\Users\\runneradmin',
        LOCALAPPDATA: 'C:\\Users\\runneradmin\\AppData\\Local',
        APPDATA: 'C:\\Users\\runneradmin\\AppData\\Roaming',
      },
      realpathFn: async (p) => p.replace(/^C:\\Users\\RUNNER~1/i, 'C:\\Users\\runneradmin'),
    });

    const ownTemp = await shortGuard.checkPath(
      'C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\boostdeck\\rules.json',
      'write',
    );
    expect(ownTemp.allowed).toBe(true);

    const otherUser = await shortGuard.checkPath(
      'C:\\Users\\SomeoneElse\\AppData\\Local\\Temp\\rules.json',
      'write',
    );
    expect(otherUser.allowed).toBe(false);
    expect(otherUser.matchedRule).toBe('other-user-profile');
  });
});
