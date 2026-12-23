import { describe, expect, it, vi } from 'vitest';
import { checkElevationStatus } from '../src/main/elevation';
import type { ExecRunner } from '../src/main/ops/exec';

describe('checkElevationStatus', () => {
  it('reports standard user when net.exe session exits with code 2 on Windows', async () => {
    const origPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { value: 'win32' });
    const runner: ExecRunner = vi.fn(async (cmd, args) => ({
      command: cmd,
      args,
      stdout: '',
      stderr: 'System error 5 has occurred.',
      exitCode: 2,
      dryRun: false,
      durationMs: 1,
    }));

    try {
      const status = await checkElevationStatus(runner);
      expect(status).toEqual({
        isAdmin: false,
        checkedBy: 'windows-net-session',
      });
    } finally {
      if (origPlatform) Object.defineProperty(process, 'platform', origPlatform);
    }
  });

  it('reports administrator when net.exe session succeeds on Windows', async () => {
    const origPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { value: 'win32' });
    const runner: ExecRunner = vi.fn(async (cmd, args) => ({
      command: cmd,
      args,
      stdout: 'There are no entries in the list.',
      stderr: '',
      exitCode: 0,
      dryRun: false,
      durationMs: 1,
    }));

    try {
      const status = await checkElevationStatus(runner);
      expect(status).toEqual({
        isAdmin: true,
        checkedBy: 'windows-net-session',
      });
    } finally {
      if (origPlatform) Object.defineProperty(process, 'platform', origPlatform);
    }
  });
});
