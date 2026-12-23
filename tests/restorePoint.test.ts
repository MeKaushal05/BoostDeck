import { describe, expect, it, vi } from 'vitest';
import type { ExecRunner } from '../src/main/ops/exec';
import { createRestorePoint, sanitizeRestorePointDescription } from '../src/main/ops/restorePoint';

describe('restorePoint.ts', () => {
  it('sanitizes description strings safely', () => {
    expect(sanitizeRestorePointDescription('Boost $(whoami); rm -rf')).toBe('Boost whoami rm -rf');
    expect(sanitizeRestorePointDescription('   ')).toBe('BoostDeck Manual Backup');
  });

  it('returns needs-admin when not elevated', async () => {
    const runner = vi.fn() as unknown as ExecRunner;
    const res = await createRestorePoint('Test', { exec: runner, isAdmin: false });
    expect(res.status).toBe('needs-admin');
    expect(runner).not.toHaveBeenCalled();
  });

  it('supports dry-run and maps System Protection disabled and cooldown errors', async () => {
    const dryRunner: ExecRunner = vi.fn(async (cmd, args) => ({
      command: cmd,
      args,
      stdout: '',
      stderr: '',
      exitCode: 0,
      dryRun: true,
      durationMs: 1,
    }));
    expect((await createRestorePoint('Test', { exec: dryRunner, isAdmin: true })).status).toBe(
      'dry-run',
    );

    const disabledRunner: ExecRunner = vi.fn(async () => {
      throw Object.assign(new Error('failed'), {
        stderr: 'The service cannot be started, System Protection is disabled (0x80070422).',
      });
    });
    expect((await createRestorePoint('Test', { exec: disabledRunner, isAdmin: true })).status).toBe(
      'protection-disabled',
    );

    const cooldownRunner: ExecRunner = vi.fn(async () => {
      throw Object.assign(new Error('failed'), {
        stderr:
          'A new system restore point cannot be created because one has already been created within the past 1440 minutes.',
      });
    });
    expect((await createRestorePoint('Test', { exec: cooldownRunner, isAdmin: true })).status).toBe(
      'frequency-limited',
    );
  });
});
