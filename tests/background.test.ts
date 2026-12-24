import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  handleSetBackgroundRule,
  handleSetBulkBackgroundRule,
  handleSetForceClose,
} from '../src/main/ipc';
import { evaluateProcessLock, evaluateStartupLock } from '../src/main/ops/background/locked';
import { aggregateProcesses } from '../src/main/ops/background/processes';
import { applyBackgroundRules, buildRulesPreview } from '../src/main/ops/background/rulesEngine';
import { createRulesStore, LockedItemError } from '../src/main/ops/background/rulesStore';
import { listWindowsServices } from '../src/main/ops/background/services';
import {
  listStartupItems,
  revertStartupEntry,
  toggleStartupItem,
} from '../src/main/ops/background/startup';
import type { ExecRunner } from '../src/main/ops/exec';
import { createJournalStore } from '../src/main/ops/journal';
import { createPrivacyGuard } from '../src/main/ops/privacyGuard';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'boostdeck-bg-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('locked process protection', () => {
  it('locks system, security, drivers, anti-cheat, active game, launcher, and BoostDeck', () => {
    expect(evaluateProcessLock('MsMpEng.exe').locked).toBe(true);
    expect(evaluateProcessLock('audiodg.exe').locked).toBe(true);
    expect(evaluateProcessLock('vgc.exe').locked).toBe(true);
    expect(evaluateProcessLock('EasyAntiCheat_EOS.exe').locked).toBe(true);
    expect(evaluateProcessLock('explorer.exe').locked).toBe(true);
    expect(evaluateProcessLock('svchost.exe').locked).toBe(true);
    expect(evaluateProcessLock('boostdeck.exe').locked).toBe(true);
    expect(evaluateProcessLock('node.exe', { pid: 1234, selfPid: 1234 }).locked).toBe(true);
    expect(
      evaluateProcessLock('customgame.exe', { activeGameExes: new Set(['customgame.exe']) }).locked,
    ).toBe(true);
    expect(
      evaluateProcessLock('steam.exe', { activeLauncherExes: new Set(['steam.exe']) }).locked,
    ).toBe(true);
    expect(evaluateProcessLock('discord.exe').locked).toBe(false);
    expect(evaluateProcessLock('chrome.exe').locked).toBe(false);
  });

  it('prevents locked items from being saved, bulk-updated, or modified via direct IPC handlers', async () => {
    const dir = await makeTempDir();
    const guard = createPrivacyGuard();
    const rulesStore = createRulesStore({
      filePath: path.join(dir, 'rules.json'),
      guard,
    });

    // Direct store rejection
    await expect(
      rulesStore.setRule({ exe: 'MsMpEng.exe', rule: 'close_reopen' }),
    ).rejects.toBeInstanceOf(LockedItemError);

    // Direct IPC handler rejection (single)
    const singleLocked = await handleSetBackgroundRule(
      'vgc.exe',
      'lower_priority',
      'Riot Vanguard',
      { rulesStore, activeGamesProvider: async () => ['cs2.exe'] },
    );
    expect(singleLocked.status).toBe('locked');

    // Active game rejected via IPC handler
    const activeGame = await handleSetBackgroundRule('cs2.exe', 'close_reopen', 'CS2', {
      rulesStore,
      activeGamesProvider: async () => ['cs2.exe'],
    });
    expect(activeGame.status).toBe('locked');

    // Force-close flag rejected on locked item via IPC handler
    const forceLocked = await handleSetForceClose('audiodg.exe', true, { rulesStore });
    expect(forceLocked.status).toBe('locked');

    // Bulk select mixes locked + unlocked: locked skipped, unlocked saved
    const bulk = await handleSetBulkBackgroundRule(
      ['MsMpEng.exe', 'vgc.exe', 'audiodg.exe', 'cs2.exe', 'discord.exe', 'spotify.exe'],
      'lower_priority',
      { rulesStore, activeGamesProvider: async () => ['cs2.exe'] },
    );
    expect(bulk.status).toBe('saved');
    if (bulk.status === 'saved') {
      expect(bulk.updated).toEqual(['discord.exe', 'spotify.exe']);
      expect(bulk.skippedLocked.map((s) => s.exe)).toEqual([
        'msmpeng.exe',
        'vgc.exe',
        'audiodg.exe',
        'cs2.exe',
      ]);
    }

    const loaded = await rulesStore.load();
    expect(Object.keys(loaded.rules).sort()).toEqual(['discord.exe', 'spotify.exe']);
  });

  it('persists rules.json across reload and strips externally injected locked items', async () => {
    const dir = await makeTempDir();
    const rulesPath = path.join(dir, 'rules.json');
    const guard = createPrivacyGuard();
    const storeA = createRulesStore({ filePath: rulesPath, guard });
    await storeA.setRule({ exe: 'discord.exe', rule: 'lower_priority', displayName: 'Discord' });

    // Inject a locked item directly on disk and confirm load strips it.
    const raw = JSON.parse(await fs.readFile(rulesPath, 'utf8')) as {
      schemaVersion: 1;
      rules: Record<string, unknown>;
    };
    raw.rules['msmpeng.exe'] = {
      rule: 'close_reopen',
      forceClose: true,
      updatedAt: new Date().toISOString(),
    };
    await fs.writeFile(rulesPath, JSON.stringify(raw), 'utf8');

    const storeB = createRulesStore({ filePath: rulesPath, guard });
    const loaded = await storeB.load();
    expect(loaded.rules['discord.exe']?.rule).toBe('lower_priority');
    expect(loaded.rules['msmpeng.exe']).toBeUndefined();
  });

  it('locks active game and its launcher during process aggregation and hides denied paths', async () => {
    const guard = createPrivacyGuard({ env: { USERPROFILE: 'C:\\Users\\Alice' } });
    const { processes, activeGames } = await aggregateProcesses(
      [
        {
          pid: 500,
          name: 'cs2.exe',
          cpu: 42,
          memRss: 3_500_000,
          path: 'C:\\Games\\CS2\\cs2.exe',
        },
        {
          pid: 501,
          name: 'steam.exe',
          cpu: 2,
          memRss: 300_000,
          path: 'C:\\Program Files (x86)\\Steam\\steam.exe',
        },
        {
          pid: 502,
          name: 'discord.exe',
          cpu: 1.5,
          memRss: 400_000,
          path: 'C:\\Users\\Alice\\Documents\\discord.exe',
        },
      ],
      { schemaVersion: 1, rules: {} },
      { guard, selfPid: 9999 },
    );

    expect(activeGames).toEqual(['cs2.exe']);
    const cs2 = processes.find((p) => p.exe === 'cs2.exe')!;
    const steam = processes.find((p) => p.exe === 'steam.exe')!;
    const discord = processes.find((p) => p.exe === 'discord.exe')!;
    expect(cs2.locked).toBe(true);
    expect(steam.locked).toBe(true);
    expect(discord.locked).toBe(false);
    expect(discord.pathHint).toBeUndefined();
  });
});

describe('rulesEngine execution and safety', () => {
  it('skips locked items and tries graceful close before opt-in force close', async () => {
    const dir = await makeTempDir();
    const journal = createJournalStore(path.join(dir, 'journal.json'));
    const guard = createPrivacyGuard({ env: { USERPROFILE: 'C:\\Users\\TestUser' } });
    const calls: Array<{ cmd: string; env?: Record<string, string> }> = [];

    const mockExec: ExecRunner = async (cmd, args, opts) => {
      calls.push({ cmd, env: opts?.env });
      const script = args[3] ?? '';
      if (script.includes('CloseMainWindow')) {
        const pid = opts?.env?.BOOSTDECK_TARGET_PID;
        return {
          command: cmd,
          args,
          stdout: JSON.stringify({
            exited: pid === '2001',
            hadWindow: true,
            executablePath: 'C:\\Apps\\TestApp.exe',
          }),
          stderr: '',
          exitCode: 0,
          dryRun: false,
          durationMs: 1,
        };
      }
      if (script.includes('Stop-Process')) {
        return {
          command: cmd,
          args,
          stdout: JSON.stringify({
            exited: true,
            executablePath: 'C:\\Apps\\Stubborn.exe',
          }),
          stderr: '',
          exitCode: 0,
          dryRun: false,
          durationMs: 1,
        };
      }
      return {
        command: cmd,
        args,
        stdout: '',
        stderr: '',
        exitCode: 0,
        dryRun: false,
        durationMs: 1,
      };
    };

    const processes = [
      {
        exe: 'msmpeng.exe',
        name: 'Defender',
        publisher: 'Microsoft',
        category: 'System' as const,
        description: 'AV',
        memoryMb: 200,
        cpuPct: 1,
        pid: 1001,
        pids: [1001],
        identities: [{ pid: 1001, exe: 'msmpeng.exe', startTimeTicks: '100' }],
        hasWindow: false,
        instanceCount: 1,
        threads: 5,
        locked: true,
        lockedReason: 'Security software',
        rule: 'leave' as const,
        forceClose: false,
      },
      {
        exe: 'graceful.exe',
        name: 'GracefulApp',
        publisher: 'Test',
        category: 'Other' as const,
        description: 'Exits cleanly',
        memoryMb: 120,
        cpuPct: 0.5,
        pid: 2001,
        pids: [2001],
        identities: [
          {
            pid: 2001,
            exe: 'graceful.exe',
            executablePath: 'C:\\Apps\\TestApp.exe',
            startTimeTicks: '2001',
          },
        ],
        hasWindow: true,
        instanceCount: 1,
        threads: 3,
        locked: false,
        rule: 'close_reopen' as const,
        forceClose: false,
      },
      {
        exe: 'stuck_noforce.exe',
        name: 'StuckNoForce',
        publisher: 'Test',
        category: 'Other' as const,
        description: 'Does not close gracefully',
        memoryMb: 100,
        cpuPct: 0.5,
        pid: 2002,
        pids: [2002],
        identities: [
          {
            pid: 2002,
            exe: 'stuck_noforce.exe',
            executablePath: 'C:\\Apps\\Stuck.exe',
            startTimeTicks: '2002',
          },
        ],
        hasWindow: true,
        instanceCount: 1,
        threads: 2,
        locked: false,
        rule: 'close_reopen' as const,
        forceClose: false,
      },
      {
        exe: 'stuck_force.exe',
        name: 'StuckForce',
        publisher: 'Test',
        category: 'Other' as const,
        description: 'Opt-in force enabled',
        memoryMb: 100,
        cpuPct: 0.5,
        pid: 2003,
        pids: [2003],
        identities: [
          {
            pid: 2003,
            exe: 'stuck_force.exe',
            executablePath: 'C:\\Apps\\Stubborn.exe',
            startTimeTicks: '2003',
          },
        ],
        hasWindow: true,
        instanceCount: 1,
        threads: 2,
        locked: false,
        rule: 'close_reopen' as const,
        forceClose: true,
      },
    ];

    const rulesSnapshot = {
      schemaVersion: 1 as const,
      rules: {
        'msmpeng.exe': { rule: 'close_reopen' as const, forceClose: true, updatedAt: '' },
        'graceful.exe': { rule: 'close_reopen' as const, forceClose: false, updatedAt: '' },
        'stuck_noforce.exe': { rule: 'close_reopen' as const, forceClose: false, updatedAt: '' },
        'stuck_force.exe': { rule: 'close_reopen' as const, forceClose: true, updatedAt: '' },
      },
    };

    const preview = buildRulesPreview(processes, rulesSnapshot);
    expect(preview.map((p) => p.exe)).toEqual([
      'graceful.exe',
      'stuck_noforce.exe',
      'stuck_force.exe',
    ]);

    const summary = await applyBackgroundRules(processes, rulesSnapshot, {
      exec: mockExec,
      journal,
      guard,
    });

    expect(summary.skipped.some((s) => s.exe === 'msmpeng.exe')).toBe(true);
    expect(summary.skipped.some((s) => s.exe === 'stuck_noforce.exe')).toBe(true);
    expect(summary.closed.map((c) => ({ exe: c.exe, forced: c.forced }))).toEqual([
      { exe: 'graceful.exe', forced: false },
      { exe: 'stuck_force.exe', forced: true },
    ]);
    // Ensure force-kill was called ONLY for PID 2003 (opt-in forceClose=true).
    const forcedPids = calls
      .filter((c) => c.env?.BOOSTDECK_TARGET_PID && !c.env?.BOOSTDECK_WAIT_MS)
      .map((c) => c.env?.BOOSTDECK_TARGET_PID);
    expect(forcedPids).toEqual(['2003']);
  });

  it('skips priority change and close when PID identity (path or start time) changed', async () => {
    const dir = await makeTempDir();
    const journal = createJournalStore(path.join(dir, 'journal.json'));
    const guard = createPrivacyGuard();
    const capturedEnvs: Array<Record<string, string> | undefined> = [];

    const mockExec: ExecRunner = async (cmd, args, opts) => {
      capturedEnvs.push(opts?.env);
      return {
        command: cmd,
        args,
        stdout: JSON.stringify({
          ok: false,
          exited: false,
          skipped: true,
          reason: 'PID identity mismatch (start time changed)',
        }),
        stderr: '',
        exitCode: 0,
        dryRun: false,
        durationMs: 1,
      };
    };

    const procs = [
      {
        exe: 'reused_prio.exe',
        name: 'ReusedPrio',
        publisher: 'Test',
        category: 'Other' as const,
        description: '',
        memoryMb: 80,
        cpuPct: 0,
        pid: 5001,
        pids: [5001],
        identities: [
          {
            pid: 5001,
            exe: 'reused_prio.exe',
            executablePath: 'C:\\Apps\\Old.exe',
            startTimeTicks: '11111',
          },
        ],
        hasWindow: false,
        instanceCount: 1,
        threads: 2,
        locked: false,
        rule: 'lower_priority' as const,
        forceClose: false,
      },
      {
        exe: 'reused_close.exe',
        name: 'ReusedClose',
        publisher: 'Test',
        category: 'Other' as const,
        description: '',
        memoryMb: 80,
        cpuPct: 0,
        pid: 5002,
        pids: [5002],
        identities: [
          {
            pid: 5002,
            exe: 'reused_close.exe',
            executablePath: 'C:\\Apps\\Old2.exe',
            startTimeTicks: '22222',
          },
        ],
        hasWindow: true,
        instanceCount: 1,
        threads: 2,
        locked: false,
        rule: 'close_reopen' as const,
        forceClose: true,
      },
    ];

    const summary = await applyBackgroundRules(
      procs,
      {
        schemaVersion: 1,
        rules: {
          'reused_prio.exe': { rule: 'lower_priority', forceClose: false, updatedAt: '' },
          'reused_close.exe': { rule: 'close_reopen', forceClose: true, updatedAt: '' },
        },
      },
      { exec: mockExec, journal, guard },
    );

    expect(summary.lowered).toEqual([]);
    expect(summary.closed).toEqual([]);
    expect(summary.skipped).toHaveLength(2);
    expect(capturedEnvs[0]?.BOOSTDECK_EXPECTED_PATH).toBe('C:\\Apps\\Old.exe');
    expect(capturedEnvs[0]?.BOOSTDECK_EXPECTED_START_TICKS).toBe('11111');
    expect(capturedEnvs[1]?.BOOSTDECK_EXPECTED_PATH).toBe('C:\\Apps\\Old2.exe');
    expect(capturedEnvs[1]?.BOOSTDECK_EXPECTED_START_TICKS).toBe('22222');
  });
});

describe('startup items and read-only services', () => {
  it('toggles StartupApproved via journal and reverts cleanly', async () => {
    const dir = await makeTempDir();
    const journal = createJournalStore(path.join(dir, 'journal.json'));
    const regState = new Map<string, string>();
    const rawStartup = [
      {
        kind: 'registry',
        hive: 'HKCU',
        subKey: 'Software\\Microsoft\\Windows\\CurrentVersion\\Run',
        approvedSubKey:
          'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run',
        valueName: 'Discord',
        name: 'Discord',
        command: 'C:\\Users\\Alice\\AppData\\Local\\Discord\\Update.exe',
        source: 'HKCU Run',
        enabled: true,
        approvedHex: null,
      },
      {
        kind: 'registry',
        hive: 'HKLM',
        subKey: 'Software\\Microsoft\\Windows\\CurrentVersion\\Run',
        approvedSubKey:
          'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run',
        valueName: 'SecurityHealth',
        name: 'SecurityHealth',
        command: 'C:\\Windows\\System32\\SecurityHealthSystray.exe',
        source: 'HKLM Run',
        enabled: true,
        approvedHex: null,
      },
    ];

    const mockExec: ExecRunner = async (cmd, args) => {
      if (cmd === 'powershell.exe') {
        return {
          command: cmd,
          args,
          stdout: JSON.stringify(rawStartup),
          stderr: '',
          exitCode: 0,
          dryRun: false,
          durationMs: 1,
        };
      }
      if (cmd === 'reg.exe' && args[0] === 'query') {
        const key = `${args[1]}\\${args[3]}`;
        const val = regState.get(key);
        if (!val) {
          return {
            command: cmd,
            args,
            stdout: '',
            stderr: 'not found',
            exitCode: 1,
            dryRun: false,
            durationMs: 1,
          };
        }
        return {
          command: cmd,
          args,
          stdout: `    ${args[3]}    REG_BINARY    ${val}`,
          stderr: '',
          exitCode: 0,
          dryRun: false,
          durationMs: 1,
        };
      }
      if (cmd === 'reg.exe' && args[0] === 'add') {
        const key = `${args[1]}\\${args[3]}`;
        regState.set(key, args[7]);
      }
      if (cmd === 'reg.exe' && args[0] === 'delete') {
        const key = `${args[1]}\\${args[3]}`;
        regState.delete(key);
      }
      return {
        command: cmd,
        args,
        stdout: '',
        stderr: '',
        exitCode: 0,
        dryRun: false,
        durationMs: 1,
      };
    };

    const items = await listStartupItems(mockExec);
    const discord = items.find((i) => i.name === 'Discord')!;
    const security = items.find((i) => i.name === 'SecurityHealth')!;
    expect(security.locked).toBe(true);
    expect(
      evaluateStartupLock({ name: 'Riot Vanguard', command: 'vgtray.exe', source: 'HKLM Run' })
        .locked,
    ).toBe(true);

    // Locked startup item must be rejected
    const lockedRes = await toggleStartupItem(security.id, false, {
      exec: mockExec,
      journal,
      skipAccountCheck: true,
      isAdminOverride: true,
    });
    expect(lockedRes.status).toBe('locked');

    // Toggle Discord off -> writes StartupApproved disabled binary (03 00...)
    const offRes = await toggleStartupItem(discord.id, false, {
      exec: mockExec,
      journal,
      skipAccountCheck: true,
    });
    expect(offRes.status).toBe('updated');
    const regKey =
      'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run\\Discord';
    expect(regState.get(regKey)).toBe('030000000000000000000000');

    // Revert removes the newly created StartupApproved entry
    const snap = await journal.load();
    await revertStartupEntry(snap.entries[0], mockExec);
    expect(regState.has(regKey)).toBe(false);
  });

  it('lists Windows services strictly read-only with explanations', async () => {
    const mockExec: ExecRunner = async (cmd, args) => ({
      command: cmd,
      args,
      stdout: JSON.stringify([
        {
          Name: 'WinDefend',
          DisplayName: 'Microsoft Defender Antivirus Service',
          State: 'Running',
          StartMode: 'Auto',
          Description: 'Fallback desc',
        },
      ]),
      stderr: '',
      exitCode: 0,
      dryRun: false,
      durationMs: 1,
    });

    const services = await listWindowsServices(mockExec);
    expect(services).toHaveLength(1);
    expect(services[0].name).toBe('WinDefend');
    expect(services[0].status).toBe('Running');
    expect(services[0].explanation).toContain('malware');
  });
});
