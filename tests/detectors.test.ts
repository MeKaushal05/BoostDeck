import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ExecRunner } from '../src/main/ops/exec';
import { detectEaGames } from '../src/main/ops/games/detectors/ea';
import { detectEpicGames } from '../src/main/ops/games/detectors/epic';
import { detectGogGames } from '../src/main/ops/games/detectors/gog';
import { detectRobloxGames } from '../src/main/ops/games/detectors/roblox';
import { detectSteamGames } from '../src/main/ops/games/detectors/steam';
import { detectUbisoftGames } from '../src/main/ops/games/detectors/ubisoft';
import { detectXboxGames } from '../src/main/ops/games/detectors/xbox';
import { createGamesProfileStore } from '../src/main/ops/games/profileStore';
import { createPrivacyGuard } from '../src/main/ops/privacyGuard';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'boostdeck-games-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    await fs.rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('launcher detectors with fixtures and privacyGuard', () => {
  it('detects Steam games across libraryfolders.vdf and appmanifest files', async () => {
    const base = await makeTempDir();
    const steamRoot = path.join(base, 'Steam');
    const lib2 = path.join(base, 'Lib2');
    await fs.mkdir(path.join(steamRoot, 'steamapps'), { recursive: true });
    await fs.mkdir(path.join(lib2, 'steamapps', 'common', 'SampleSim'), { recursive: true });
    await fs.writeFile(
      path.join(lib2, 'steamapps', 'common', 'SampleSim', 'SampleSim.exe'),
      'stub',
      'utf8',
    );
    await fs.writeFile(
      path.join(steamRoot, 'steamapps', 'libraryfolders.vdf'),
      `"libraryfolders"\n{\n  "0"\n  {\n    "path" "${lib2.replace(/\\/g, '\\\\')}"\n  }\n}\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(lib2, 'steamapps', 'appmanifest_12345.acf'),
      `"AppState"\n{\n  "appid" "12345"\n  "name" "Sample Sim"\n  "installdir" "SampleSim"\n}\n`,
      'utf8',
    );

    const res = await detectSteamGames({
      guard: createPrivacyGuard(),
      steamPathOverride: steamRoot,
    });
    expect(res.games).toHaveLength(1);
    expect(res.games[0].launchUri).toBe('steam://rungameid/12345');
    expect(res.games[0].verifyUri).toBe('steam://validate/12345');
    expect(res.games[0].exeName).toBe('SampleSim.exe');
    expect(res.summary.foundCount).toBe(1);
  });

  it('detects Epic manifest entries and skips incomplete installs and denied paths', async () => {
    const base = await makeTempDir();
    const manifestsDir = path.join(base, 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
    const installDir = path.join(base, 'Games', 'EpicSample');
    await fs.mkdir(manifestsDir, { recursive: true });
    await fs.mkdir(installDir, { recursive: true });
    await fs.writeFile(
      path.join(manifestsDir, 'sample.item'),
      JSON.stringify({
        DisplayName: 'Epic Sample',
        InstallLocation: installDir,
        LaunchExecutable: 'Bin/Game.exe',
        CatalogNamespace: 'ns',
        CatalogItemId: 'item1',
        AppName: 'App1',
        bIsIncompleteInstall: false,
      }),
      'utf8',
    );
    await fs.writeFile(
      path.join(manifestsDir, 'incomplete.item'),
      JSON.stringify({
        DisplayName: 'Half Installed',
        InstallLocation: installDir,
        bIsIncompleteInstall: true,
      }),
      'utf8',
    );

    const res = await detectEpicGames({
      guard: createPrivacyGuard(),
      programDataOverride: base,
    });
    expect(res.games).toHaveLength(1);
    expect(res.games[0].name).toBe('Epic Sample');
    expect(res.games[0].launchUri).toContain('com.epicgames.launcher://apps/');
  });

  it('filters Xbox packages strictly to XboxGames folders or game-marked manifests', async () => {
    const base = await makeTempDir();
    const gameDir = path.join(base, 'XboxGames', 'CoolGame');
    const nonGameDir = path.join(base, 'StoreApps', 'RandomUtility');
    await fs.mkdir(gameDir, { recursive: true });
    await fs.mkdir(nonGameDir, { recursive: true });
    await fs.writeFile(
      path.join(gameDir, 'AppxManifest.xml'),
      '<Package><Properties><DisplayName>Cool Game</DisplayName></Properties><Applications><Application Id="Game" Executable="cool.exe" /></Applications></Package>',
      'utf8',
    );
    await fs.writeFile(
      path.join(nonGameDir, 'AppxManifest.xml'),
      '<Package><Properties><DisplayName>Utility App</DisplayName></Properties><Applications><Application Id="App" Executable="util.exe" /></Applications></Package>',
      'utf8',
    );

    const res = await detectXboxGames({
      guard: createPrivacyGuard(),
      packagesOverride: [
        {
          name: 'Publisher.CoolGame',
          packageFamilyName: 'Publisher.CoolGame_abc',
          packageFullName: 'Publisher.CoolGame_1.0',
          installLocation: gameDir,
          isXboxFolder: true,
        },
        {
          name: 'Publisher.RandomUtility',
          packageFamilyName: 'Publisher.RandomUtility_xyz',
          packageFullName: 'Publisher.RandomUtility_1.0',
          installLocation: nonGameDir,
          isXboxFolder: false,
        },
      ],
    });
    expect(res.games).toHaveLength(1);
    expect(res.games[0].name).toBe('Cool Game');
    expect(res.games[0].launchUri).toBe('shell:AppsFolder\\Publisher.CoolGame_abc!Game');
  });

  it('detects EA, Ubisoft, GOG via mocked reg.exe and Roblox via Versions folder', async () => {
    const base = await makeTempDir();
    const fakeInstall = path.join(base, 'Installed');
    await fs.mkdir(fakeInstall, { recursive: true });

    const mockExec: ExecRunner = async (_cmd, args) => {
      const target = args[1] ?? '';
      if (target === 'HKLM\\SOFTWARE\\EA Games') {
        return {
          command: 'reg.exe',
          args,
          stdout: `HKEY_LOCAL_MACHINE\\SOFTWARE\\EA Games\\SampleEA\n    DisplayName    REG_SZ    Sample EA Game\n    Install Dir    REG_SZ    ${fakeInstall}\n`,
          stderr: '',
          exitCode: 0,
          dryRun: false,
          durationMs: 1,
        };
      }
      if (target === 'HKLM\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs') {
        return {
          command: 'reg.exe',
          args,
          stdout: `HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs\\777\n    InstallDir    REG_SZ    ${fakeInstall}\n`,
          stderr: '',
          exitCode: 0,
          dryRun: false,
          durationMs: 1,
        };
      }
      if (target === 'HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\Games') {
        return {
          command: 'reg.exe',
          args,
          stdout: `HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\GOG.com\\Games\\999\n    gameName    REG_SZ    Sample GOG\n    path    REG_SZ    ${fakeInstall}\n    exe    REG_SZ    ${path.join(fakeInstall, 'goggame.exe')}\n`,
          stderr: '',
          exitCode: 0,
          dryRun: false,
          durationMs: 1,
        };
      }
      return {
        command: 'reg.exe',
        args,
        stdout: '',
        stderr: '',
        exitCode: 1,
        dryRun: false,
        durationMs: 1,
      };
    };

    const guard = createPrivacyGuard();
    const ea = await detectEaGames({ guard, exec: mockExec });
    const ubi = await detectUbisoftGames({ guard, exec: mockExec });
    const gog = await detectGogGames({ guard, exec: mockExec });
    expect(ea.games[0].name).toBe('Sample EA Game');
    expect(ubi.games[0].launchUri).toBe('uplay://launch/777/0');
    expect(gog.games[0].launchUri).toBe('goggalaxy://openGameView/999');

    const robloxDir = path.join(base, 'Roblox', 'Versions', 'version-1234');
    await fs.mkdir(robloxDir, { recursive: true });
    await fs.writeFile(path.join(robloxDir, 'RobloxPlayerBeta.exe'), 'stub', 'utf8');
    const roblox = await detectRobloxGames({ guard, localAppDataOverride: base });
    expect(roblox.games).toHaveLength(1);
    expect(roblox.games[0].antiCheatHint).toBe(true);
  });

  it('persists hidden IDs and manual games through games.json store', async () => {
    const base = await makeTempDir();
    const exePath = path.join(base, 'SampleManual.exe');
    await fs.writeFile(exePath, 'stub', 'utf8');
    const store = createGamesProfileStore({
      filePath: path.join(base, 'games.json'),
      guard: createPrivacyGuard(),
    });
    const added = await store.addManualGame({
      name: 'Manual Sample',
      exePath,
      priority: 'above-normal',
    });
    await store.setHidden('xbox:wrong.item', true);
    const loaded = await store.load();
    expect(loaded.profiles[added.id]?.priority).toBe('above-normal');
    expect(loaded.hiddenIds).toContain('xbox:wrong.item');
  });
});
