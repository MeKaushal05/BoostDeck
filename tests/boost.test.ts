import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { RunningProcessDto } from '../src/shared/ipc';
import { createRulesStore } from '../src/main/ops/background/rulesStore';
import { createAutoBoostWatcher } from '../src/main/ops/boost/autoBoostWatcher';
import {
  computeMemoryBreakdown,
  createBoostEngine,
  pickTargetPowerPlan,
} from '../src/main/ops/boost/boostEngine';
import { createSmartSuggestionsWatcher } from '../src/main/ops/boost/smartSuggestions';
import type { ExecRunner } from '../src/main/ops/exec';
import { createJournalStore } from '../src/main/ops/journal';
import { createPrivacyGuard } from '../src/main/ops/privacyGuard';
import { createSettingsStore } from '../src/main/ops/settings';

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

describe('power plan detection and memory breakdown', () => {
  it('ranks power plans dynamically without hardcoded GUIDs', () => {
    const picked = pickTargetPowerPlan(
      [
        { guid: '11111111-1111-1111-1111-111111111111', name: 'Silent', active: false },
        { guid: '22222222-2222-2222-2222-222222222222', name: 'Balanced', active: true },
        { guid: '33333333-3333-3333-3333-333333333333', name: 'Performance', active: false },
      ],
      null,
    );
    expect(picked?.name).toBe('Performance');

    const preferred = pickTargetPowerPlan(
      [
        { guid: '11111111-1111-1111-1111-111111111111', name: 'Silent', active: false },
        { guid: '22222222-2222-2222-2222-222222222222', name: 'Balanced', active: true },
      ],
      '11111111-1111-1111-1111-111111111111',
    );
    expect(preferred?.name).toBe('Silent');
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
});

describe('boostEngine lifecycle, recovery, and privacy guard', () => {
  it('applies checklist journal-first, survives simulated restart, and restores everything cleanly', async () => {
    const dir = await makeTempDir();
    const guard = createPrivacyGuard();
    const journalPath = path.join(dir, 'journal.json');
    const sessionPath = path.join(dir, 'boost-session.json');
    const rulesPath = path.join(dir, 'rules.json');
    const settingsPath = path.join(dir, 'settings.json');

    let activeGuid = '22222222-2222-2222-2222-222222222222';
    const regState = new Map<string, string>();
    regState.set('HKCU\\Software\\Microsoft\\GameBar\\AutoGameModeEnabled', '0');
    // NOC_GLOBAL_SETTING_TOASTS_ENABLED intentionally absent initially!
    const relaunched: string[] = [];

    const mockExec: ExecRunner = async (cmd, args, opts) => {
      if (cmd === 'powercfg.exe' && args[0] === '/list') {
        const mark = (guid: string) => (guid === activeGuid ? ' *' : '');
        return {
          command: cmd,
          args,
          stdout: [
            `Power Scheme GUID: 22222222-2222-2222-2222-222222222222  (Balanced)${mark('22222222-2222-2222-2222-222222222222')}`,
            `Power Scheme GUID: 33333333-3333-3333-3333-333333333333  (Performance)${mark('33333333-3333-3333-3333-333333333333')}`,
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
              hadWindow: true,
              executablePath: 'C:\\Windows\\System32\\notepad.exe',
            }),
            stderr: '',
            exitCode: 0,
            dryRun: false,
            durationMs: 1,
          };
        }
        if (script.includes('Start-Process')) {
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
        instanceCount: 1,
        threads: 2,
        pathHint: 'C:\\Windows\\System32\\notepad.exe',
        locked: false,
        rule: 'close_reopen',
        forceClose: false,
      },
      {
        exe: 'msmpeng.exe',
        name: 'Defender',
        publisher: 'Microsoft',
        category: 'System',
        description: 'AV',
        memoryMb: 300,
        cpuPct: 1,
        pid: 100,
        pids: [100],
        instanceCount: 1,
        threads: 5,
        locked: true,
        lockedReason: 'Security software',
        rule: 'leave',
        forceClose: false,
      },
    ];

    const rulesStore = createRulesStore({ filePath: rulesPath, guard });
    await rulesStore.setRule({ exe: 'notepad.exe', rule: 'close_reopen', displayName: 'Notepad' });

    const settingsStore = createSettingsStore({ filePath: settingsPath, guard });
    const journalA = createJournalStore(journalPath);
    const engineA = createBoostEngine({
      exec: mockExec,
      journal: journalA,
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
      skipAccountCheck: true,
    });

    const applied = await engineA.applyBoost('manual');
    expect(applied.status).toBe('active');
    expect(activeGuid).toBe('33333333-3333-3333-3333-333333333333');
    expect(regState.get('HKCU\\Software\\Microsoft\\GameBar\\AutoGameModeEnabled')).toBe('1');
    expect(
      regState.get(
        'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings\\NOC_GLOBAL_SETTING_TOASTS_ENABLED',
      ),
    ).toBe('0');

    // Simulate closing and reopening the app mid-boost with fresh store instances.
    const journalB = createJournalStore(journalPath);
    const engineB = createBoostEngine({
      exec: mockExec,
      journal: journalB,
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
      skipAccountCheck: true,
    });

    const reopenedStatus = await engineB.getStatus();
    expect(reopenedStatus.mode).toBe('active');
    expect(reopenedStatus.pendingJournalCount).toBe(4);

    // Restore everything -> exact prior state + notepad relaunched.
    const restored = await engineB.restoreEverything();
    expect(restored.status).toBe('restored');
    if (restored.status === 'restored') {
      expect(restored.revertedCount).toBe(4);
      expect(restored.boost.mode).toBe('idle');
    }
    expect(activeGuid).toBe('22222222-2222-2222-2222-222222222222');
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

    // No game -> stays idle
    await watcher.pollOnce();
    expect((await engine.getActiveSession())?.active).toBeFalsy();

    // Game launches -> auto-boosts
    runningGames = ['cs2.exe'];
    await watcher.pollOnce();
    expect((await engine.getActiveSession())?.active).toBe(true);
    expect(events).toEqual(['auto-boosted:cs2.exe']);

    // Game exits -> auto-restores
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
