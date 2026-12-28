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

  it('restricts reg.exe to query and managed subkey add/delete prefixes (whole segments only)', async () => {
    process.env.BOOSTDECK_DRY_RUN = '1';

    // Permitted read-only queries
    await expect(
      runExec('reg.exe', ['query', 'HKCU\\Software\\Microsoft\\GameBar']),
    ).resolves.toMatchObject({ dryRun: true });
    await expect(
      runExec('reg.exe', ['query', 'HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\Games', '/s']),
    ).resolves.toMatchObject({ dryRun: true });
    await expect(
      runExec('reg.exe', [
        'query',
        'HKCU\\Software\\Microsoft\\GameBar',
        '/v',
        'AutoGameModeEnabled',
      ]),
    ).resolves.toMatchObject({ dryRun: true });

    // Permitted managed writes (case-insensitive & whole-segment child paths)
    await expect(
      runExec('reg.exe', [
        'add',
        'hkcu\\software\\microsoft\\gamebar',
        '/v',
        'AutoGameModeEnabled',
        '/t',
        'REG_DWORD',
        '/d',
        '1',
        '/f',
      ]),
    ).resolves.toMatchObject({ dryRun: true });
    await expect(
      runExec('reg.exe', [
        'add',
        'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\game.exe\\PerfOptions',
        '/v',
        'CpuPriorityClass',
        '/t',
        'REG_DWORD',
        '/d',
        '6',
        '/f',
      ]),
    ).resolves.toMatchObject({ dryRun: true });
    await expect(
      runExec('reg.exe', [
        'delete',
        'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run',
        '/v',
        'ExampleApp',
        '/f',
      ]),
    ).resolves.toMatchObject({ dryRun: true });

    // Forbidden reg.exe subcommands
    for (const bad of [
      ['import', 'C:\\evil.reg'],
      ['export', 'HKLM\\SAM', 'C:\\out.reg'],
      ['save', 'HKLM\\SAM', 'C:\\out.hiv'],
      ['load', 'HKLM\\TMP', 'C:\\in.hiv'],
      ['restore', 'HKLM\\TMP', 'C:\\in.hiv'],
      ['copy', 'HKCU\\Software\\Microsoft\\GameBar', 'HKCU\\Software\\Other', '/s'],
      ['compare', 'HKCU\\Software\\Microsoft\\GameBar', 'HKCU\\Software\\Other'],
    ]) {
      await expect(runExec('reg.exe', bad)).rejects.toThrow(ExecSecurityError);
    }

    // Extra flags
    await expect(
      runExec('reg.exe', ['query', 'HKCU\\Software\\Microsoft\\GameBar', '/v', 'X', '/reg:64']),
    ).rejects.toThrow(ExecSecurityError);
    await expect(
      runExec('reg.exe', [
        'add',
        'HKCU\\Software\\Microsoft\\GameBar',
        '/v',
        'AutoGameModeEnabled',
        '/t',
        'REG_DWORD',
        '/d',
        '1',
        '/f',
        '/reg:64',
      ]),
    ).rejects.toThrow(ExecSecurityError);

    // Unmanaged keys, wrong hive, traversal, and partial-segment prefix tricks ("GameBarFoo")
    for (const badKey of [
      'HKCU\\Software\\Microsoft\\GameBarFoo',
      'HKCU\\Software\\Microsoft\\GameBar\\..\\Other',
      'HKLM\\Software\\Microsoft\\GameBar',
      'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
      'HKCU\\Software\\Microsoft\\GameBar/',
      'HKCR\\Software\\Microsoft\\GameBar',
    ]) {
      await expect(
        runExec('reg.exe', ['add', badKey, '/v', 'Test', '/t', 'REG_DWORD', '/d', '1', '/f']),
      ).rejects.toThrow(ExecSecurityError);
      await expect(runExec('reg.exe', ['delete', badKey, '/v', 'Test', '/f'])).rejects.toThrow(
        ExecSecurityError,
      );
    }

    // Strict value-name, type, and range checks (blocks IFEO Debugger, wrong types, flag-like /v, query traversal)
    await expect(
      runExec('reg.exe', [
        'add',
        'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\cmd.exe',
        '/v',
        'Debugger',
        '/t',
        'REG_SZ',
        '/d',
        'C:\\evil.exe',
        '/f',
      ]),
    ).rejects.toThrow(ExecSecurityError);
    await expect(
      runExec('reg.exe', [
        'add',
        'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\game.exe\\PerfOptions',
        '/v',
        'CpuPriorityClass',
        '/t',
        'REG_DWORD',
        '/d',
        '9',
        '/f',
      ]),
    ).rejects.toThrow(ExecSecurityError);
    await expect(
      runExec('reg.exe', [
        'add',
        'HKCU\\Software\\Microsoft\\GameBar',
        '/v',
        'AutoGameModeEnabled',
        '/t',
        'REG_SZ',
        '/d',
        '1',
        '/f',
      ]),
    ).rejects.toThrow(ExecSecurityError);
    await expect(
      runExec('reg.exe', [
        'add',
        'HKCU\\Software\\Microsoft\\GameBar',
        '/v',
        'AutoGameModeEnabled',
        '/t',
        'REG_DWORD',
        '/d',
        '2',
        '/f',
      ]),
    ).rejects.toThrow(ExecSecurityError);
    await expect(
      runExec('reg.exe', [
        'add',
        'HKCU\\Software\\Microsoft\\GameBar',
        '/v',
        '/f',
        '/t',
        'REG_DWORD',
        '/d',
        '1',
        '/f',
      ]),
    ).rejects.toThrow(ExecSecurityError);
    await expect(
      runExec('reg.exe', ['query', 'HKCU\\Software\\Microsoft\\GameBar\\..\\Other', '/v', 'X']),
    ).rejects.toThrow(ExecSecurityError);
    await expect(
      runExec('reg.exe', ['query', 'HKCU\\Software\\Microsoft\\GameBar', '/v', 'X /s']),
    ).rejects.toThrow(ExecSecurityError);
  });
});
