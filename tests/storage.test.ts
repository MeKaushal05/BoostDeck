import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildUninstallAction,
  measureGameStorage,
  parseSteamLastPlayed,
} from '../src/main/ops/games/storage';
import { createPrivacyGuard } from '../src/main/ops/privacyGuard';

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    await fs.rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Game Storage measurement and uninstall delegation', () => {
  it('measures folder sizes safely and delegates uninstalls to launcher URIs or Installed apps', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'boostdeck-storage-'));
    tempDirs.push(dir);
    const installDir = path.join(dir, 'steamapps', 'common', 'SampleGame');
    await fs.mkdir(installDir, { recursive: true });
    await fs.writeFile(path.join(installDir, 'game.bin'), Buffer.alloc(4096));
    await fs.writeFile(
      path.join(dir, 'steamapps', 'appmanifest_4242.acf'),
      '"AppState" { "LastPlayed" "1700000000" }',
      'utf8',
    );

    const out = await measureGameStorage(
      [
        {
          id: 'steam:4242',
          name: 'Sample Game',
          launcher: 'steam',
          launcherAppId: '4242',
          installDir,
          antiCheatHint: false,
          isManual: false,
        },
      ],
      { guard: createPrivacyGuard() },
    );
    expect(out[0].sizeBytes).toBe(4096);
    expect(out[0].fileCount).toBe(1);
    expect(out[0].lastPlayedIso).toBe(new Date(1700000000 * 1000).toISOString());
    expect(out[0].uninstallUri).toBe('steam://uninstall/4242');

    expect(buildUninstallAction({ launcher: 'epic' }).uninstallUri).toBe(
      'ms-settings:appsfeatures',
    );
    expect(parseSteamLastPlayed('"AppState" {}')).toBeNull();
  });
});
