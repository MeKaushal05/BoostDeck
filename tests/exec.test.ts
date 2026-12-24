import { afterEach, describe, expect, it } from 'vitest';
import {
  clearDryRunLog,
  ExecSecurityError,
  getDryRunLog,
  INTERNAL_POWERSHELL_SCRIPTS,
  runExec,
  runInternalPowerShell,
} from '../src/main/ops/exec';

describe('exec.ts security and dry-run', () => {
  const originalDryRun = process.env.BOOSTDECK_DRY_RUN;

  afterEach(() => {
    clearDryRunLog();
    if (originalDryRun === undefined) {
      delete process.env.BOOSTDECK_DRY_RUN;
    } else {
      process.env.BOOSTDECK_DRY_RUN = originalDryRun;
    }
  });

  it('logs commands in BOOSTDECK_DRY_RUN=1 mode without executing them', async () => {
    process.env.BOOSTDECK_DRY_RUN = '1';
    const res = await runExec('reg.exe', ['query', 'HKCU\\Software\\Microsoft\\GameBar']);
    expect(res.dryRun).toBe(true);
    expect(res.exitCode).toBe(0);
    expect(res.stdout).toBe('');
    const log = getDryRunLog();
    expect(log).toHaveLength(1);
    expect(log[0].command).toBe('reg.exe');
    expect(log[0].args).toEqual(['query', 'HKCU\\Software\\Microsoft\\GameBar']);
  });

  it('rejects non-allowlisted executables and shells', async () => {
    process.env.BOOSTDECK_DRY_RUN = '1';
    for (const bad of [
      'cmd.exe',
      'cmd',
      'bash',
      'sh',
      'pwsh.exe',
      'wscript.exe',
      'cscript.exe',
      'whoami.exe',
    ]) {
      await expect(runExec(bad, ['/c', 'echo hi'])).rejects.toThrow(ExecSecurityError);
    }
  });

  it('rejects shell strings, whitespace, metacharacters, and executable paths', async () => {
    process.env.BOOSTDECK_DRY_RUN = '1';
    await expect(runExec('reg.exe query HKCU', [])).rejects.toThrow(ExecSecurityError);
    await expect(runExec('reg.exe;whoami', [])).rejects.toThrow(ExecSecurityError);
    await expect(runExec('C:\\Windows\\System32\\reg.exe', ['query'])).rejects.toThrow(
      ExecSecurityError,
    );
    await expect(runExec('../reg.exe', ['query'])).rejects.toThrow(ExecSecurityError);
  });

  it('rejects arbitrary PowerShell script text and allows only constant internal scripts', async () => {
    process.env.BOOSTDECK_DRY_RUN = '1';
    await expect(
      runExec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Write-Host 1']),
    ).rejects.toThrow(ExecSecurityError);

    const ok = await runInternalPowerShell('checkElevation');
    expect(ok.dryRun).toBe(true);
    expect(ok.args[3]).toBe(INTERNAL_POWERSHELL_SCRIPTS.checkElevation);
  });

  it('rejects non-array args, NUL bytes, and disallowed env overrides', async () => {
    process.env.BOOSTDECK_DRY_RUN = '1';
    await expect(runExec('reg.exe', 'query HKCU' as unknown as string[])).rejects.toThrow(
      ExecSecurityError,
    );
    await expect(runExec('reg.exe', ['query', 'HKCU\0bad'])).rejects.toThrow(ExecSecurityError);
    await expect(runExec('reg.exe', ['query'], { env: { PATH: 'C:\\evil' } })).rejects.toThrow(
      ExecSecurityError,
    );
  });

  it('uses explorer.exe / Shell.Application non-elevated path in relaunchApp when elevated', () => {
    const script = INTERNAL_POWERSHELL_SCRIPTS.relaunchApp;
    expect(script).toContain('IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)');
    expect(script).toContain('Shell.Application');
    expect(script).toContain('explorer.exe');
    expect(script).toContain('RELAUNCH_STANDARD_EXPLORER_OK');
    expect(script).toContain('disallowed characters');
  });

  it('verifies exe name, path, and start time before priority, close, and trim scripts', () => {
    for (const key of [
      'setProcessPriority',
      'closeProcessGraceful',
      'forceCloseProcess',
      'trimProcessWorkingSet',
    ] as const) {
      const script = INTERNAL_POWERSHELL_SCRIPTS[key];
      expect(script, key).toContain('BOOSTDECK_EXPECTED_EXE');
      expect(script, key).toContain('BOOSTDECK_EXPECTED_PATH');
      expect(script, key).toContain('BOOSTDECK_EXPECTED_START_TICKS');
      expect(script, key).toContain('PID identity mismatch');
    }
  });

  it('enforces strict fixed arguments for ping.exe, ipconfig.exe, and netsh.exe', async () => {
    process.env.BOOSTDECK_DRY_RUN = '1';

    await expect(runExec('ping.exe', ['-n', '4', '-w', '1500', '1.1.1.1'])).resolves.toMatchObject({
      dryRun: true,
    });
    await expect(runExec('ping.exe', ['-t', '1.1.1.1'])).rejects.toThrow(ExecSecurityError);
    await expect(runExec('ping.exe', ['-n', '99', '-w', '1500', '1.1.1.1'])).rejects.toThrow(
      ExecSecurityError,
    );
    await expect(runExec('ping.exe', ['-n', '4', '-w', '1500', '1.1.1.1;whoami'])).rejects.toThrow(
      ExecSecurityError,
    );

    await expect(runExec('ipconfig.exe', ['/flushdns'])).resolves.toMatchObject({ dryRun: true });
    await expect(runExec('ipconfig.exe', ['/all'])).rejects.toThrow(ExecSecurityError);
    await expect(runExec('ipconfig.exe', ['/release'])).rejects.toThrow(ExecSecurityError);

    await expect(runExec('netsh.exe', ['winsock', 'reset'])).resolves.toMatchObject({
      dryRun: true,
    });
    await expect(runExec('netsh.exe', ['advfirewall', 'reset'])).rejects.toThrow(ExecSecurityError);
    await expect(runExec('netsh.exe', ['winsock', 'show', 'catalog'])).rejects.toThrow(
      ExecSecurityError,
    );
  });
});
