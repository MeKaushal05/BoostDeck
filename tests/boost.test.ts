import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { RunningProcessDto } from '../src/shared/ipc';
import { createRulesStore } from '../src/main/ops/background/rulesStore';
import {
  AUTO_BOOST_GAME_EXES,
  createAutoBoostWatcher,
} from '../src/main/ops/boost/autoBoostWatcher';
import {
  computeMemoryBreakdown,
  createBoostEngine,
  MICROSOFT_HIGH_PERFORMANCE_GUID,
  MICROSOFT_ULTIMATE_PERFORMANCE_GUID,
  pickTargetPowerPlan,
} from '../src/main/ops/boost/boostEngine';
import { trimTickedProcesses } from '../src/main/ops/boost/memoryTrim';
import { createSmartSuggestionsWatcher } from '../src/main/ops/boost/smartSuggestions';
import type { ExecRunner } from '../src/main/ops/exec';
import { createJournalStore, getCurrentBootTimeMs } from '../src/main/ops/journal';
import { createPrivacyGuard } from '../src/main/ops/privacyGuard';
import { createSettingsStore, DEFAULT_SETTINGS } from '../src/main/ops/settings';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'boostdeck-boost-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('power plan detection and defaults', () => {
  it('defaults strictly to Microsoft fixed GUIDs, never by plan name, and honors user choice', () => {
    // OEM / custom names with non-Microsoft GUIDs must NOT be auto-selected.
    const oemOnly = pickTargetPowerPlan(
      [
        { guid: '27fa6203-3987-4dcc-918d-748559d549ec', name: 'Performance', active: false },
        { guid: '6fecc5ae-f350-48a5-b669-b472cb895ccf', name: 'Turbo', active: false },
        { guid: '381b4222-f694-41f0-9685-ff5bb260df2e', name: 'Balanced', active: true },
      ],
      null,
    );
    expect(oemOnly).toBeNull();

    // Fixed Microsoft High performance GUID is auto-selected.
    const highPicked = pickTargetPowerPlan(
      [
        { guid: '381b4222-f694-41f0-9685-ff5bb260df2e', name: 'Balanced', active: true },
        { guid: MICROSOFT_HIGH_PERFORMANCE_GUID, name: 'Custom Renamed Label', active: false },
      ],
      null,
    );
    expect(highPicked?.guid).toBe(MICROSOFT_HIGH_PERFORMANCE_GUID);

    // Ultimate Performance fixed GUID takes precedence over High performance.
    const ultimatePicked = pickTargetPowerPlan(
      [
        { guid: MICROSOFT_HIGH_PERFORMANCE_GUID, name: 'High performance', active: false },
        { guid: MICROSOFT_ULTIMATE_PERFORMANCE_GUID, name: 'Ultimate', active: false },
      ],
      null,
    );
    expect(ultimatePicked?.guid).toBe(MICROSOFT_ULTIMATE_PERFORMANCE_GUID);

    // User-selected GUID is honored even when it is an OEM plan.
    const userPicked = pickTargetPowerPlan(
      [
        { guid: '27fa6203-3987-4dcc-918d-748559d549ec', name: 'Performance', active: false },
        { guid: '381b4222-f694-41f0-9685-ff5bb260df2e', name: 'Balanced', active: true },
      ],
      '27fa6203-3987-4dcc-918d-748559d549ec',
    );
    expect(userPicked?.guid).toBe('27fa6203-3987-4dcc-918d-748559d549ec');
  });

  it('defaults memory trim and auto-boost watcher to off with explicit game list', () => {
    expect(DEFAULT_SETTINGS.checklist.trimMemory).toBe(false);
    expect(DEFAULT_SETTINGS.autoBoostEnabled).toBe(false);
    expect(AUTO_BOOST_GAME_EXES.has('cs2.exe')).toBe(true);
    expect(AUTO_BOOST_GAME_EXES.has('notepad.exe')).toBe(false);
  });

  it('computes honest 4-segment memory totals summing to system total', () => {
    const total = 16 * 1024 * 1024 * 1024;
    const avail = 6.5 * 1024 * 1024 * 1024;
    const procs: RunningProcessDto[] = [
      {
        exe: 'cs2.exe',
        name: 'CS2',
        publisher: 'Valve',
        category: 'Game',
        description: '',
        memoryMb: 4096,
        cpuPct: 30,
        pid: 1,
        pids: [1],
        identities: [{ pid: 1, exe: 'cs2.exe' }],
        hasWindow: true,
        instanceCount: 1,
        threads: 10,
        locked: true,
        lockedReason: 'The game you are playing',
        rule: 'leave',
        forceClose: false,
      },
      {
        exe: 'discord.exe',
        name: 'Discord',
        publisher: 'Discord',
        category: 'Chat',
        description: '',
        memoryMb: 1024,
        cpuPct: 1,
        pid: 2,
        pids: [2],
        identities: [{ pid: 2, exe: 'discord.exe' }],
        hasWindow: true,
        instanceCount: 1,
        threads: 4,
        locked: false,
        rule: 'leave',
        forceClose: false,
      },
    ];
    const { breakdown, bgAppCount } = computeMemoryBreakdown(total, avail, procs);
    expect(bgAppCount).toBe(1);
    const sum = breakdown.osGb + breakdown.gameGb + breakdown.bgGb + breakdown.freeGb;
    expect(Math.abs(sum - breakdown.totalGb)).toBeLessThan(0.05);
  });

  it('skips working-set trim when PID identity (path or start time) mismatches', async () => {
    const proc: RunningProcessDto = {
      exe: 'discord.exe',
      name: 'Discord',
      publisher: 'Discord',
      category: 'Chat',
      description: '',
      memoryMb: 300,
      cpuPct: 0.5,
      pid: 7001,
      pids: [7001],
      identities: [
        {
          pid: 7001,
          exe: 'discord.exe',
          executablePath: 'C:\\Apps\\Discord.exe',
          startTimeTicks: '99999',
        },
      ],
      hasWindow: true,
      instanceCount: 1,
      threads: 4,
      locked: false,
      rule: 'leave',
      forceClose: false,
    };

    const res = await trimTickedProcesses([proc], ['discord.exe'], async (cmd, args, opts) => {
      expect(opts?.env?.BOOSTDECK_EXPECTED_PATH).toBe('C:\\Apps\\Discord.exe');
      expect(opts?.env?.BOOSTDECK_EXPECTED_START_TICKS).toBe('99999');
      return {
        command: cmd,
        args,
        stdout: JSON.stringify({
          ok: false,
          skipped: true,
          reason: 'PID identity mismatch (start time changed)',
        }),
        stderr: '',
        exitCode: 0,
        dryRun: false,
        durationMs: 1,
      };
    });

    expect(res.trimmed).toEqual([]);
    expect(res.skipped).toHaveLength(1);
  });
});

describe('boostEngine lifecycle, recovery, and privacy guard', () => {
  it('applies checklist journal-first, survives simulated restart, and restores everything cleanly', async () => {
    const dir = await makeTempDir();
    const guard = createPrivacyGuard();
    const journalPath = path.join(dir, 'journal.json');
    const sessionPath = path.join(dir, 'boost-session.json');
    const rulesPath = path.join(dir, 'rules.json');
    const settingsPath = path.join(dir, 'settings.json');
    const bootTimeMs = getCurrentBootTimeMs();

    let activeGuid = '381b4222-f694-41f0-9685-ff5bb260df2e';
    const regState = new Map<string, string>();
    regState.set('HKCU\\Software\\Microsoft\\GameBar\\AutoGameModeEnabled', '0');
    const relaunched: string[] = [];

    const mockExec: ExecRunner = async (cmd, args, opts) => {
      if (cmd === 'powercfg.exe' && args[0] === '/list') {
        const mark = (guid: string) => (guid === activeGuid ? ' *' : '');
        return {
          command: cmd,
          args,
          stdout: [
            `Power Scheme GUID: 381b4222-f694-41f0-9685-ff5bb260df2e  (Balanced)${mark('381b4222-f694-41f0-9685-ff5bb260df2e')}`,
            `Power Scheme GUID: ${MICROSOFT_HIGH_PERFORMANCE_GUID}  (High performance)${mark(MICROSOFT_HIGH_PERFORMANCE_GUID)}`,
          ].join('\n'),
          stderr: '',
          exitCode: 0,
          dryRun: false,
          durationMs: 1,
        };
      }
      if (cmd === 'powercfg.exe' && args[0] === '/setactive') {
        activeGuid = args[1];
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
          stdout: `    ${args[3]}    REG_DWORD    0x${Number(val).toString(16)}`,
          stderr: '',
          exitCode: 0,
          dryRun: false,
          durationMs: 1,
        };
      }
      if (cmd === 'reg.exe' && args[0] === 'add') {
        regState.set(`${args[1]}\\${args[3]}`, args[7]);
      }
      if (cmd === 'reg.exe' && args[0] === 'delete') {
        regState.delete(`${args[1]}\\${args[3]}`);
      }
      if (cmd === 'powershell.exe') {
        const script = args[3] ?? '';
        if (script.includes('CloseMainWindow')) {
          return {
            command: cmd,
            args,
            stdout: JSON.stringify({
              exited: true,
              skipped: false,
              hadWindow: true,
              executablePath: 'C:\\Windows\\System32\\notepad.exe',
            }),
            stderr: '',
            exitCode: 0,
            dryRun: false,
            durationMs: 1,
          };
        }
        if (script.includes('RELAUNCH_STANDARD_')) {
          relaunched.push(opts?.env?.BOOSTDECK_RELAUNCH_EXE ?? '');
        }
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

    const sampleProcesses: RunningProcessDto[] = [
      {
        exe: 'notepad.exe',
        name: 'Notepad',
        publisher: 'Microsoft',
        category: 'Other',
        description: 'Plain text editor',
        memoryMb: 60,
        cpuPct: 0,
        pid: 3001,
        pids: [3001],
        identities: [
          {
            pid: 3001,
            exe: 'notepad.exe',
            executablePath: 'C:\\Windows\\System32\\notepad.exe',
            startTimeTicks: '123456',
          },
        ],
        hasWindow: true,
        instanceCount: 1,
        threads: 2,
        pathHint: 'C:\\Windows\\System32\\notepad.exe',
        locked: false,
        rule: 'close_reopen',
        forceClose: false,
      },
    ];

    const rulesStore = createRulesStore({ filePath: rulesPath, guard });
    await rulesStore.setRule({ exe: 'notepad.exe', rule: 'close_reopen', displayName: 'Notepad' });

    const settingsStore = createSettingsStore({ filePath: settingsPath, guard });
    const engineA = createBoostEngine({
      exec: mockExec,
      journal: createJournalStore(journalPath),
      rulesStore,
      settingsStore,
      guard,
      sessionFilePath: sessionPath,
      listProcessesFn: async () => sampleProcesses,
      getMemoryFn: async () => ({
        total: 16 * 1024 * 1024 * 1024,
        available: 8 * 1024 * 1024 * 1024,
      }),
      getCpuLoadFn: async () => 12.5,
      getBootTimeMsFn: () => bootTimeMs,
      skipAccountCheck: true,
    });

    const applied = await engineA.applyBoost('manual');
    expect(applied.status).toBe('active');
    expect(activeGuid).toBe(MICROSOFT_HIGH_PERFORMANCE_GUID);
    expect(regState.get('HKCU\\Software\\Microsoft\\GameBar\\AutoGameModeEnabled')).toBe('1');
    expect(
      regState.get(
        'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings\\NOC_GLOBAL_SETTING_TOASTS_ENABLED',
      ),
    ).toBe('0');

    // Simulate reopening in the same boot session.
    const engineB = createBoostEngine({
      exec: mockExec,
      journal: createJournalStore(journalPath),
      rulesStore: createRulesStore({ filePath: rulesPath, guard }),
      settingsStore: createSettingsStore({ filePath: settingsPath, guard }),
      guard,
      sessionFilePath: sessionPath,
      listProcessesFn: async () => sampleProcesses,
      getMemoryFn: async () => ({
        total: 16 * 1024 * 1024 * 1024,
        available: 8.5 * 1024 * 1024 * 1024,
      }),
      getCpuLoadFn: async () => 10,
      getBootTimeMsFn: () => bootTimeMs,
      skipAccountCheck: true,
    });

    const reopenedStatus = await engineB.getStatus();
    expect(reopenedStatus.mode).toBe('active');
    expect(reopenedStatus.pendingJournalCount).toBe(4);

    const restored = await engineB.restoreEverything();
    expect(restored.status).toBe('restored');
    if (restored.status === 'restored') {
      expect(restored.revertedCount).toBe(4);
      expect(restored.boost.mode).toBe('idle');
    }
    expect(activeGuid).toBe('381b4222-f694-41f0-9685-ff5bb260df2e');
    expect(regState.get('HKCU\\Software\\Microsoft\\GameBar\\AutoGameModeEnabled')).toBe('0');
    expect(
      regState.has(
        'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings\\NOC_GLOBAL_SETTING_TOASTS_ENABLED',
      ),
    ).toBe(false);
    expect(relaunched).toEqual(['C:\\Windows\\System32\\notepad.exe']);
  });
});

describe('auto-boost watcher and Smart suggestions', () => {
  it('auto-boosts when a game starts and restores when it exits (polling only)', async () => {
    const dir = await makeTempDir();
    const guard = createPrivacyGuard();
    const settingsStore = createSettingsStore({ filePath: path.join(dir, 'settings.json'), guard });
    await settingsStore.update({ autoBoostEnabled: true });

    let runningGames: string[] = [];
    const events: string[] = [];
    const engine = createBoostEngine({
      journal: createJournalStore(path.join(dir, 'journal.json')),
      rulesStore: createRulesStore({ filePath: path.join(dir, 'rules.json'), guard }),
      settingsStore,
      guard,
      sessionFilePath: path.join(dir, 'session.json'),
      exec: async (cmd, args) => ({
        command: cmd,
        args,
        stdout: '',
        stderr: '',
        exitCode: 0,
        dryRun: true,
        durationMs: 1,
      }),
      listProcessesFn: async () => [],
      getMemoryFn: async () => ({
        total: 16 * 1024 * 1024 * 1024,
        available: 8 * 1024 * 1024 * 1024,
      }),
      getCpuLoadFn: async () => 10,
      skipAccountCheck: true,
    });

    const watcher = createAutoBoostWatcher({
      engine,
      settingsStore,
      detectGamesFn: async () => runningGames,
      onEvent: (e) => events.push(`${e.type}:${e.gameExe}`),
    });

    await watcher.pollOnce();
    expect((await engine.getActiveSession())?.active).toBeFalsy();

    runningGames = ['cs2.exe'];
    await watcher.pollOnce();
    expect((await engine.getActiveSession())?.active).toBe(true);
    expect(events).toEqual(['auto-boosted:cs2.exe']);

    runningGames = [];
    await watcher.pollOnce();
    expect(await engine.getActiveSession()).toBeNull();
    expect(events).toEqual(['auto-boosted:cs2.exe', 'auto-restored:cs2.exe']);
  });

  it('smart suggestions only notify and enforce cooldown', async () => {
    const dir = await makeTempDir();
    const guard = createPrivacyGuard();
    const settingsStore = createSettingsStore({ filePath: path.join(dir, 'settings.json'), guard });
    await settingsStore.update({ smartSuggestionsEnabled: true });

    const sent: string[] = [];
    const watcher = createSmartSuggestionsWatcher({
      settingsStore,
      thresholdPct: 85,
      cooldownMs: 60_000,
      detectGamesFn: async () => ['valorant-win64-shipping.exe'],
      getRamUsedPctFn: async () => 91,
      notify: (s) => sent.push(s.body),
    });

    const first = await watcher.checkOnce();
    const second = await watcher.checkOnce();
    expect(first?.ramUsedPct).toBe(91);
    expect(second).toBeNull();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('91%');
  });
});
