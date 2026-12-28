import { describe, expect, it, vi } from 'vitest';
import { checkAccountContext } from '../src/main/ops/accountCheck';
import type { ExecRunner } from '../src/main/ops/exec';

describe('accountCheck.ts', () => {
  it('detects when elevated user differs from signed-in desktop user', async () => {
    const orig = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { value: 'win32' });
    const runner: ExecRunner = vi.fn(async (cmd, args) => ({
      command: cmd,
      args,
      stdout: JSON.stringify({
        currentUser: 'PC\\AdminBob',
        currentSid: 'S-1-5-21-1001',
        interactiveUsers: ['PC\\PlayerAlice'],
        interactiveSids: ['S-1-5-21-1002'],
        mismatch: true,
      }),
      stderr: '',
      exitCode: 0,
      dryRun: false,
      durationMs: 1,
    }));

    try {
      const ctx = await checkAccountContext(runner);
      expect(ctx.mismatch).toBe(true);
      expect(ctx.reason).toContain('PC\\AdminBob');
      expect(ctx.reason).toContain('PC\\PlayerAlice');
    } finally {
      if (orig) Object.defineProperty(process, 'platform', orig);
    }
  });

  it('allows changes when elevated user matches signed-in user', async () => {
    const orig = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { value: 'win32' });
    const runner: ExecRunner = vi.fn(async (cmd, args) => ({
      command: cmd,
      args,
      stdout: JSON.stringify({
        currentUser: 'PC\\PlayerAlice',
        currentSid: 'S-1-5-21-1002',
        interactiveUsers: ['PC\\PlayerAlice'],
        interactiveSids: ['S-1-5-21-1002'],
        mismatch: false,
      }),
      stderr: '',
      exitCode: 0,
      dryRun: false,
      durationMs: 1,
    }));

    try {
      const ctx = await checkAccountContext(runner);
      expect(ctx.mismatch).toBe(false);
    } finally {
      if (orig) Object.defineProperty(process, 'platform', orig);
    }
  });

  it('fails closed when account context lookup throws', async () => {
    const orig = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { value: 'win32' });
    const runner: ExecRunner = vi.fn(async () => {
      throw new Error('WMI unavailable');
    });

    try {
      const ctx = await checkAccountContext(runner);
      expect(ctx.mismatch).toBe(true);
      expect(ctx.reason).toMatch(/Unable to verify/i);
    } finally {
      if (orig) Object.defineProperty(process, 'platform', orig);
    }
  });
});
