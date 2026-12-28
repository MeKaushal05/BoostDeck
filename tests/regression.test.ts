import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createArcadeStore } from '../src/main/ops/arcadeStore';
import { createRulesStore } from '../src/main/ops/background/rulesStore';
import { createBoostEngine } from '../src/main/ops/boost/boostEngine';
import { createCleanLogStore } from '../src/main/ops/cleaners/cleanLog';
import { getBundledCleanersManifest } from '../src/main/ops/cleaners/cleanersLoader';
import { createNetworkPrefsStore } from '../src/main/ops/diagnose/network';
import {
  ExecCommandError,
  ExecSecurityError,
  runExec,
  type ExecRunner,
} from '../src/main/ops/exec';
import { runFixRecipe } from '../src/main/ops/games/fixerEngine';
import { validateFixRecipe } from '../src/main/ops/games/fixerLoader';
import { createGamesProfileStore } from '../src/main/ops/games/profileStore';
import { createJournalStore } from '../src/main/ops/journal';
import { createPrivacyGuard } from '../src/main/ops/privacyGuard';
import { createSettingsStore } from '../src/main/ops/settings';
import { applyTweakWithJournal, revertJournalEntry } from '../src/main/ops/tweaks';
import { createVaultStore } from '../src/main/ops/vault/vaultEngine';

function makeAccessDeniedExec(): ExecRunner {
  return async (command, args) => {
    if (command === 'reg.exe' && args[0] === 'query') {
      return {
        command,
        args,
        stdout: '',
        stderr: 'ERROR: The system was unable to find the specified registry key or value.',
        exitCode: 1,
        dryRun: false,
        durationMs: 1,
      };
    }
    throw new ExecCommandError('ERROR: Access is denied.', {
      command,
      args,
      exitCode: 1,
      stdout: '',
      stderr: 'ERROR: Access is denied.',
      timedOut: false,
    });
  };
}

function makeStatefulExec(
  initial: Record<string, { type: string; data: string }>,
  opts: { activePlan?: string; plans?: Array<{ guid: string; name: string }> } = {},
) {
  const store = new Map(Object.entries(initial));
  let activePlan = opts.activePlan ?? '381b4222-f694-41f0-9685-ff5bb260df2e';
  const plans = opts.plans ?? [
    { guid: '381b4222-f694-41f0-9685-ff5bb260df2e', name: 'Balanced' },
    { guid: '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c', name: 'High performance' },
  ];
  const exec: ExecRunner = async (command, args) => {
    if (command === 'powercfg.exe') {
      if (args[0] === '/list') {
        const lines = plans.map(
          (p) => `Power Scheme GUID: ${p.guid}  (${p.name})${p.guid === activePlan ? ' *' : ''}`,
        );
        return {
          command,
          args,
          stdout: lines.join('\r\n'),
          stderr: '',
          exitCode: 0,
          dryRun: false,
          durationMs: 1,
        };
      }
      if (args[0] === '/setactive') {
        activePlan = args[1].toLowerCase();
        return {
          command,
          args,
          stdout: '',
          stderr: '',
          exitCode: 0,
          dryRun: false,
          durationMs: 1,
        };
      }
    }
    if (command === 'powershell.exe' && (args[3] ?? '').includes('SystemParametersInfo')) {
      return {
        command,
        args,
        stdout: 'SPI_SETMOUSE_OK\n',
        stderr: '',
        exitCode: 0,
        dryRun: false,
        durationMs: 1,
      };
    }
    if (command === 'reg.exe') {
      const op = args[0];
      const key = `${args[1]}\\${args[3]}`;
      if (op === 'query') {
        const found = store.get(key);
        if (!found) {
          return {
            command,
            args,
            stdout: '',
            stderr: 'not found',
            exitCode: 1,
            dryRun: false,
            durationMs: 1,
          };
        }
        const formatted =
          found.type === 'REG_DWORD' ? `0x${Number(found.data).toString(16)}` : found.data;
        return {
          command,
          args,
          stdout: `${args[1]}\r\n    ${args[3]}    ${found.type}    ${formatted}\r\n`,
          stderr: '',
          exitCode: 0,
          dryRun: false,
          durationMs: 1,
        };
      }
      if (op === 'add') {
        store.set(key, { type: args[5], data: args[7] });
        return {
          command,
          args,
          stdout: 'ok',
          stderr: '',
          exitCode: 0,
          dryRun: false,
          durationMs: 1,
        };
      }
      if (op === 'delete') {
        store.delete(key);
        return {
          command,
          args,
          stdout: 'ok',
          stderr: '',
          exitCode: 0,
          dryRun: false,
          durationMs: 1,
        };
      }
    }
    return { command, args, stdout: '', stderr: '', exitCode: 0, dryRun: false, durationMs: 1 };
  };
  return { store, exec, getActivePlan: () => activePlan };
}

describe('product regression checks (mocked exec and temp folders)', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'boostdeck-reg-'));
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('returns already-applied when pause-notifications is applied twice and reverts cleanly', async () => {
    const fake = makeStatefulExec({});
    const journal = createJournalStore(path.join(dir, 'journal.json'));
    const first = await applyTweakWithJournal('pause-notifications', {
      journal,
      exec: fake.exec,
      skipAccountCheck: true,
    });
    const second = await applyTweakWithJournal('pause-notifications', {
      journal,
      exec: fake.exec,
      skipAccountCheck: true,
    });
    expect(first.status).toBe('applied');
    expect(second.status).toBe('already-applied');
    expect(await journal.listPending()).toHaveLength(1);
    if (first.status === 'applied') {
      const rev = await revertJournalEntry(first.entryId, {
        journal,
        exec: fake.exec,
        skipAccountCheck: true,
      });
      expect(rev.status).toBe('reverted');
      expect(
        fake.store.has(
          'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings\\NOC_GLOBAL_SETTING_TOASTS_ENABLED',
        ),
      ).toBe(false);
    }
  });

  it('marks journal entry failed on access-denied registry writes', async () => {
    const journal = createJournalStore(path.join(dir, 'journal.json'));
    const res = await applyTweakWithJournal('game-mode', {
      journal,
      exec: makeAccessDeniedExec(),
      skipAccountCheck: true,
    });
    expect(res.status).toBe('error');
    const snap = await journal.load();
    expect(snap.entries[0].status).toBe('failed');
    expect(snap.entries[0].lastError).toMatch(/Access is denied/i);
  });

  it('applies and reverts power-plan tweak and refuses when built-in plans are absent', async () => {
    const missingPlanFake = makeStatefulExec(
      {},
      {
        activePlan: '6fecc5ae-f350-48a5-b669-b472cb895ccf',
        plans: [{ guid: '6fecc5ae-f350-48a5-b669-b472cb895ccf', name: 'Custom' }],
      },
    );
    const j1 = createJournalStore(path.join(dir, 'j1.json'));
    expect(
      (
        await applyTweakWithJournal('power-plan', {
          journal: j1,
          exec: missingPlanFake.exec,
          skipAccountCheck: true,
        })
      ).status,
    ).toBe('error');

    const fake = makeStatefulExec({});
    const j2 = createJournalStore(path.join(dir, 'j2.json'));
    const applied = await applyTweakWithJournal('power-plan', {
      journal: j2,
      exec: fake.exec,
      skipAccountCheck: true,
    });
    expect(applied.status).toBe('applied');
    expect(fake.getActivePlan()).toBe('8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c');
    if (applied.status === 'applied') {
      expect(
        (
          await revertJournalEntry(applied.entryId, {
            journal: j2,
            exec: fake.exec,
            skipAccountCheck: true,
          })
        ).status,
      ).toBe('reverted');
      expect(fake.getActivePlan()).toBe('381b4222-f694-41f0-9685-ff5bb260df2e');
    }
  });

  it('retains recoveredFromCorruptFile across subsequent journal.load() calls', async () => {
    const journalPath = path.join(dir, 'journal.json');
    await fs.writeFile(journalPath, '{broken!!!', 'utf8');
    const j = createJournalStore(journalPath);
    const first = await j.load();
    const second = await j.load();
    expect(first.recoveredFromCorruptFile).toMatch(/^journal\.corrupt\./);
    expect(second.recoveredFromCorruptFile).toBe(first.recoveredFromCorruptFile);
  });

  it('recovers gracefully from corrupted JSON in all local data stores', async () => {
    const guard = createPrivacyGuard();
    const corrupt = '{not valid json!!!\u0000';
    const files = {
      journal: path.join(dir, 'journal.json'),
      settings: path.join(dir, 'settings.json'),
      rules: path.join(dir, 'rules.json'),
      cleanLog: path.join(dir, 'clean-log.json'),
      network: path.join(dir, 'network.json'),
      games: path.join(dir, 'games.json'),
      vault: path.join(dir, 'vault.json'),
      arcade: path.join(dir, 'arcade.json'),
      boostSession: path.join(dir, 'boost-session.json'),
    };
    for (const f of Object.values(files)) await fs.writeFile(f, corrupt, 'utf8');

    expect((await createJournalStore(files.journal).load()).recoveredFromCorruptFile).toBeTruthy();
    expect(
      (await createSettingsStore({ filePath: files.settings, guard }).load()).minimizeToTray,
    ).toBe(true);
    expect((await createRulesStore({ filePath: files.rules, guard }).load()).rules).toEqual({});
    expect(await createCleanLogStore({ filePath: files.cleanLog, guard }).load()).toBeNull();
    expect(
      (await createNetworkPrefsStore({ filePath: files.network, guard }).load()).pingHosts.length,
    ).toBeGreaterThan(0);
    expect(
      (await createGamesProfileStore({ filePath: files.games, guard }).load()).profiles,
    ).toEqual({});
    expect((await createVaultStore({ filePath: files.vault, guard }).load()).backups).toEqual([]);
    expect((await createArcadeStore({ filePath: files.arcade, guard }).load()).credits).toBe(0);
    const boost = createBoostEngine({
      sessionFilePath: files.boostSession,
      journal: createJournalStore(files.journal),
      rulesStore: createRulesStore({ filePath: files.rules, guard }),
      settingsStore: createSettingsStore({ filePath: files.settings, guard }),
      guard,
    });
    expect(await boost.getActiveSession()).toBeNull();
  });

  it('sanitizes malformed payloads in networkPrefsStore, settingsStore, and arcadeStore', async () => {
    const guard = createPrivacyGuard();
    const netStore = createNetworkPrefsStore({ filePath: path.join(dir, 'net.json'), guard });
    const savedNet = await netStore.save({
      schemaVersion: 1,
      pingHosts: 'not-an-array' as unknown as string[],
      statusLinks: [{ id: 1, name: null, url: 'https://example.com' }] as unknown as [],
    });
    expect(savedNet.pingHosts).toEqual([]);
    expect(savedNet.statusLinks).toEqual([]);

    const settingsStore = createSettingsStore({ filePath: path.join(dir, 'settings.json'), guard });
    const savedSettings = await settingsStore.update({
      autoBoostEnabled: 'yes' as unknown as boolean,
      minimizeToTray: false,
      extraInjectedKey: 'evil',
      checklist: { preferredPowerPlanGuid: 'not-a-guid', trimMemoryExes: [123, 'notepad.exe'] },
    } as never);
    expect(savedSettings.autoBoostEnabled).toBe(false);
    expect(savedSettings.minimizeToTray).toBe(false);
    expect('extraInjectedKey' in savedSettings).toBe(false);
    expect(savedSettings.checklist.preferredPowerPlanGuid).toBeNull();
    expect(savedSettings.checklist.trimMemoryExes).toEqual(['notepad.exe']);

    const arcadeStore = createArcadeStore({ filePath: path.join(dir, 'arcade.json'), guard });
    const savedArcade = await arcadeStore.save({
      schemaVersion: 1,
      credits: -50,
      totalEarned: Number.POSITIVE_INFINITY,
      tuneClicks: 3.9,
      parts: { 'valid-part': 999999, 'bad key!': 5 },
      dailyDate: 'bad-date',
      dailyTunes: 2,
      achievements: ['first-tune', 'bad space'],
    });
    expect(savedArcade.credits).toBe(0);
    expect(savedArcade.totalEarned).toBe(0);
    expect(savedArcade.tuneClicks).toBe(3);
    expect(savedArcade.parts).toEqual({ 'valid-part': 10_000 });
    expect(savedArcade.achievements).toEqual(['first-tune']);
  });

  it('enforces strict argument shapes for net.exe and powercfg.exe', async () => {
    await expect(runExec('net.exe', ['user'], { dryRun: true })).rejects.toThrow(ExecSecurityError);
    await expect(
      runExec('powercfg.exe', ['/delete', '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c'], {
        dryRun: true,
      }),
    ).rejects.toThrow(ExecSecurityError);
    await expect(runExec('net.exe', ['session'], { dryRun: true })).resolves.toMatchObject({
      dryRun: true,
    });
    await expect(runExec('powercfg.exe', ['/list'], { dryRun: true })).resolves.toMatchObject({
      dryRun: true,
    });
  });

  it('verifies all cleaner roots resolve outside personal, cloud, and browser credential folders', async () => {
    const fakeEnv = {
      USERPROFILE: 'C:\\Users\\SampleUser',
      LOCALAPPDATA: 'C:\\Users\\SampleUser\\AppData\\Local',
      APPDATA: 'C:\\Users\\SampleUser\\AppData\\Roaming',
      PUBLIC: 'C:\\Users\\Public',
    };
    const guard = createPrivacyGuard({ env: fakeEnv });
    const manifest = getBundledCleanersManifest();
    const expand = (r: string) =>
      r
        .replace(/%TEMP%/gi, 'C:\\Users\\SampleUser\\AppData\\Local\\Temp')
        .replace(/%WINDIR%/gi, 'C:\\Windows')
        .replace(/%LOCALAPPDATA%/gi, fakeEnv.LOCALAPPDATA)
        .replace(/%APPDATA%/gi, fakeEnv.APPDATA)
        .replace(/%PROGRAMDATA%/gi, 'C:\\ProgramData')
        .replace(/%STEAMPATH%/gi, 'D:\\Steam');

    for (const cleaner of manifest.cleaners) {
      for (const root of cleaner.roots) {
        expect((await guard.checkPath(expand(root), 'delete')).allowed).toBe(true);
      }
    }
    expect(
      (await guard.checkPath('C:\\Users\\SampleUser\\Documents\\file.txt', 'delete')).allowed,
    ).toBe(false);
    expect(
      (
        await guard.checkPath(
          'C:\\Users\\SampleUser\\AppData\\Local\\Google\\Chrome\\User Data\\Default\\Login Data',
          'delete',
        )
      ).allowed,
    ).toBe(false);
    expect((await guard.checkPath('C:\\Users\\SampleUser\\.ssh\\id_rsa', 'delete')).allowed).toBe(
      false,
    );
  });

  it('validates fixer recipes against disallowed flags and actions', async () => {
    await expect(
      validateFixRecipe({
        schemaVersion: 1,
        id: 'bad-1',
        name: 'Bad',
        targetType: 'game',
        actions: [{ id: 'a', type: 'set-compat-flag', label: 'A', flag: 'RUNASADMIN' }],
      }),
    ).rejects.toThrow();
    await expect(
      validateFixRecipe({
        schemaVersion: 1,
        id: 'bad-2',
        name: 'Bad',
        targetType: 'game',
        actions: [{ id: 'a', type: 'run-shell', label: 'A', cmd: 'whoami' }],
      }),
    ).rejects.toThrow();
    const fake = makeStatefulExec({});
    const res = await runFixRecipe(
      {
        schemaVersion: 1,
        id: 'ok',
        name: 'OK',
        targetType: 'game',
        description: '',
        actions: [
          {
            id: 'g',
            type: 'set-gpu-preference',
            label: 'High Perf GPU',
            description: '',
            preference: 'high-performance',
          },
        ],
      },
      {
        exePath: 'D:\\Games\\Test.exe',
        journal: createJournalStore(path.join(dir, 'fix-j.json')),
        exec: fake.exec,
        skipAccountCheck: true,
      },
    );
    expect(res.steps[0].status).toBe('applied');
  });
});
