import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ExecRunner } from '../src/main/ops/exec';
import {
  launchGameWithPriority,
  removePermanentPriority,
  revertIfeoJournalEntry,
  setPermanentPriority,
} from '../src/main/ops/games/priority';
import { applySmartBalanceCycle } from '../src/main/ops/games/smartBalance';
import { createJournalStore } from '../src/main/ops/journal';
import { createPrivacyGuard } from '../src/main/ops/privacyGuard';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'boostdeck-prio-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    await fs.rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('IFEO permanent priority safety and journal revert', () => {
  it('rejects invalid exe names and locked executables', async () => {
    const base = await makeTempDir();
    const journal = createJournalStore(path.join(base, 'journal.json'));

    for (const bad of [
      '../evil.exe',
      'sub\\game.exe',
      'bad;name.exe',
      'script.bat',
      `${'a'.repeat(65)}.exe`,
    ]) {
      const res = await setPermanentPriority(bad, 'high', {
        confirmed: true,
        isAdmin: true,
        skipAccountCheck: true,
        journal,
      });
      expect(res.status, bad).toBe('error');
    }

    for (const locked of ['vgc.exe', 'msmpeng.exe', 'dwm.exe', 'boostdeck.exe', 'audiodg.exe']) {
      const res = await setPermanentPriority(locked, 'high', {
        confirmed: true,
        isAdmin: true,
        skipAccountCheck: true,
        journal,
      });
      expect(res.status, locked).toBe('refused-locked');
    }
  });

  it('refuses when Debugger exists and prunes only BoostDeck-created empty keys on revert', async () => {
    const base = await makeTempDir();
    const journal = createJournalStore(path.join(base, 'journal.json'));

    let hasDebugger = true;
    const calls: Array<{ cmd: string; args: readonly string[]; env?: Record<string, string> }> = [];
    const mockExec: ExecRunner = async (cmd, args, opts) => {
      calls.push({ cmd, args, env: opts?.env });
      const script = args[3] ?? '';
      if (
        cmd === 'powershell.exe' &&
        script.includes('BOOSTDECK_IFEO_EXE') &&
        script.includes('hasDebugger')
      ) {
        return {
          command: cmd,
          args,
          stdout: JSON.stringify({
            parentExists: false,
            perfExists: false,
            hasDebugger,
            cpuPriorityClass: null,
          }),
          stderr: '',
          exitCode: 0,
          dryRun: false,
          durationMs: 1,
        };
      }
      if (cmd === 'reg.exe' && args[0] === 'query') {
        return {
          command: cmd,
          args,
          stdout: '',
          stderr: '',
          exitCode: 1,
          dryRun: false,
          durationMs: 1,
        };
      }
      return {
        command: cmd,
        args,
        stdout: '{"deletedPerf":true,"deletedParent":true}',
        stderr: '',
        exitCode: 0,
        dryRun: false,
        durationMs: 1,
      };
    };

    const dbgRefused = await setPermanentPriority('BoostDeckIfeoTest.exe', 'high', {
      confirmed: true,
      isAdmin: true,
      skipAccountCheck: true,
      journal,
      exec: mockExec,
    });
    expect(dbgRefused.status).toBe('refused-debugger');

    hasDebugger = false;
    const applied = await setPermanentPriority('BoostDeckIfeoTest.exe', 'above-normal', {
      confirmed: true,
      isAdmin: true,
      skipAccountCheck: true,
      journal,
      exec: mockExec,
    });
    expect(applied.status).toBe('applied');
    if (applied.status === 'applied') {
      expect(applied.dword).toBe(6);
    }

    const pending = await journal.listPending();
    expect(pending).toHaveLength(1);
    expect(pending[0].kind).toBe('ifeo');

    // Revert should delete CpuPriorityClass and request parent delete because BoostDeck created it.
    const reverted = await revertIfeoJournalEntry(pending[0], { exec: mockExec, force: true });
    expect(reverted.status).toBe('reverted');
    const pruneCall = calls.find((c) => c.env?.BOOSTDECK_DELETE_PARENT_IF_EMPTY !== undefined);
    expect(pruneCall?.env?.BOOSTDECK_DELETE_PARENT_IF_EMPTY).toBe('1');

    // External (untracked) remove never deletes parent key.
    calls.length = 0;
    const removedExternal = await removePermanentPriority('UntrackedGame.exe', {
      isAdmin: true,
      journal,
      exec: mockExec,
    });
    expect(removedExternal.status).toBe('removed');
    const extPrune = calls.find((c) => c.env?.BOOSTDECK_DELETE_PARENT_IF_EMPTY !== undefined);
    expect(extPrune?.env?.BOOSTDECK_DELETE_PARENT_IF_EMPTY).toBe('0');
  });

  it('launches launcher games via URI non-elevated and Smart Balance skips active game and locked apps', async () => {
    const opened: string[] = [];
    let pollCount = 0;
    let appliedPrioEnv: Record<string, string> | undefined;
    const mockExec: ExecRunner = async (cmd, args, opts) => {
      if (opts?.env?.BOOSTDECK_PRIORITY_CLASS) {
        appliedPrioEnv = opts.env;
        return {
          command: cmd,
          args,
          stdout: JSON.stringify({ ok: true, skipped: false, applied: 'High' }),
          stderr: '',
          exitCode: 0,
          dryRun: false,
          durationMs: 1,
        };
      }
      return {
        command: cmd,
        args,
        stdout: '[]',
        stderr: '',
        exitCode: 0,
        dryRun: false,
        durationMs: 1,
      };
    };

    const res = await launchGameWithPriority(
      {
        id: 'steam:1',
        name: 'Sample',
        launcher: 'steam',
        installDir: 'D:\\Games\\Sample',
        exeName: 'sample.exe',
        launchUri: 'steam://rungameid/1',
        priority: 'high',
        boostOnLaunch: false,
        smartBalance: false,
        pinned: false,
        sortOrder: 0,
        antiCheatHint: false,
        isManual: false,
      },
      'high',
      {
        exec: mockExec,
        guard: createPrivacyGuard(),
        openExternalFn: async (uri) => {
          opened.push(uri);
        },
        pollIntervalMs: 1,
        waitTimeoutMs: 50,
        queryMetaFn: async () => {
          pollCount += 1;
          if (pollCount < 2) return [];
          return [
            {
              pid: 4242,
              exe: 'sample.exe',
              path: 'D:\\Games\\Sample\\sample.exe',
              startTimeTicks: '123456',
            },
          ];
        },
      },
    );
    expect(opened).toEqual(['steam://rungameid/1']);
    expect(res.pid).toBe(4242);
    expect(appliedPrioEnv?.BOOSTDECK_PRIORITY_CLASS).toBe('High');

    // Smart Balance skips active game & locked system/anti-cheat processes
    const base = await makeTempDir();
    const journal = createJournalStore(path.join(base, 'journal.json'));
    const loweredTargets: string[] = [];
    const sbExec: ExecRunner = async (cmd, args, opts) => {
      if (opts?.env?.BOOSTDECK_EXPECTED_EXE) {
        loweredTargets.push(opts.env.BOOSTDECK_EXPECTED_EXE);
      }
      return {
        command: cmd,
        args,
        stdout: JSON.stringify({ ok: true, skipped: false, previous: 'Normal' }),
        stderr: '',
        exitCode: 0,
        dryRun: false,
        durationMs: 1,
      };
    };

    const sb = await applySmartBalanceCycle(
      [
        {
          exe: 'sample.exe',
          name: 'Sample',
          publisher: '',
          category: 'Game',
          description: '',
          memoryMb: 4000,
          cpuPct: 80,
          pid: 1,
          pids: [1],
          identities: [{ pid: 1, exe: 'sample.exe' }],
          hasWindow: true,
          instanceCount: 1,
          threads: 8,
          locked: true,
          rule: 'leave',
          forceClose: false,
        },
        {
          exe: 'msmpeng.exe',
          name: 'Defender',
          publisher: '',
          category: 'System',
          description: '',
          memoryMb: 300,
          cpuPct: 25,
          pid: 2,
          pids: [2],
          identities: [{ pid: 2, exe: 'msmpeng.exe' }],
          hasWindow: false,
          instanceCount: 1,
          threads: 4,
          locked: true,
          rule: 'leave',
          forceClose: false,
        },
        {
          exe: 'heavyapp.exe',
          name: 'Heavy App',
          publisher: '',
          category: 'Other',
          description: '',
          memoryMb: 500,
          cpuPct: 18,
          pid: 3,
          pids: [3],
          identities: [{ pid: 3, exe: 'heavyapp.exe' }],
          hasWindow: true,
          instanceCount: 1,
          threads: 4,
          locked: false,
          rule: 'leave',
          forceClose: false,
        },
      ],
      { activeGameExe: 'sample.exe', exec: sbExec, journal },
    );
    expect(loweredTargets).toEqual(['heavyapp.exe']);
    expect(sb.lowered).toHaveLength(1);
  });
});
