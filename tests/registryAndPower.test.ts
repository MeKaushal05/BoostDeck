import { describe, expect, it, vi } from 'vitest';
import type { ExecRunner } from '../src/main/ops/exec';
import { listPowerPlans, parsePowerPlansOutput, setActivePowerPlan } from '../src/main/ops/power';
import {
  parseRegQueryOutput,
  restoreRegistryValue,
  validateExeName,
  writeRegistryValue,
} from '../src/main/ops/registry';

describe('registry and power wrappers', () => {
  it('parses reg query output for REG_DWORD, REG_SZ, and absent values', () => {
    expect(
      parseRegQueryOutput(
        '\r\nHKEY_CURRENT_USER\\Software\\Microsoft\\GameBar\r\n    AutoGameModeEnabled    REG_DWORD    0x1\r\n',
        'AutoGameModeEnabled',
      ),
    ).toEqual({ exists: true, type: 'REG_DWORD', data: '1' });

    expect(
      parseRegQueryOutput(
        'HKEY_CURRENT_USER\\Control Panel\\Mouse\r\n    MouseThreshold1    REG_SZ    6\r\n',
        'MouseThreshold1',
      ),
    ).toEqual({ exists: true, type: 'REG_SZ', data: '6' });

    expect(parseRegQueryOutput('ERROR: The system was unable to find...', 'Missing')).toEqual({
      exists: false,
    });
  });

  it('reads previous value before writing and deletes when restoring an absent value', async () => {
    const calls: Array<{ cmd: string; args: readonly string[] }> = [];
    const runner: ExecRunner = vi.fn(async (cmd, args) => {
      calls.push({ cmd, args });
      if (args[0] === 'query') {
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
        stdout: '',
        stderr: '',
        exitCode: 0,
        dryRun: false,
        durationMs: 1,
      };
    });

    const target = {
      hive: 'HKCU' as const,
      subKey: 'Software\\Microsoft\\GameBar',
      valueName: 'AutoGameModeEnabled',
    };
    const writeRes = await writeRegistryValue(target, 'REG_DWORD', '1', runner);
    expect(writeRes.previous).toEqual({ exists: false });
    expect(calls[0].args[0]).toBe('query');
    expect(calls[1].args[0]).toBe('add');

    await restoreRegistryValue(target, { exists: false }, runner);
    expect(calls[2].args[0]).toBe('delete');
  });

  it('validates exe names strictly for IFEO safety', () => {
    expect(validateExeName('cs2.exe')).toBe('cs2.exe');
    expect(validateExeName('My Game-2.0.exe')).toBe('My Game-2.0.exe');
    expect(() => validateExeName('../evil.exe')).toThrow();
    expect(() => validateExeName('dir\\game.exe')).toThrow();
    expect(() => validateExeName('script.bat')).toThrow();
    expect(() => validateExeName(' .exe')).toThrow();
    expect(() => validateExeName('CON.exe')).toThrow();
    expect(() => validateExeName('NUL.exe')).toThrow();
    expect(() => validateExeName('COM1.exe')).toThrow();
  });

  it('parses powercfg /list dynamically and validates GUIDs', async () => {
    const sample = [
      'Existing Power Schemes (* Active)',
      '-----------------------------------',
      'Power Scheme GUID: 381b4222-f694-41f0-9685-ff5bb260df2e  (Balanced) *',
      'Power Scheme GUID: 8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c  (High performance)',
    ].join('\r\n');

    expect(parsePowerPlansOutput(sample)).toEqual([
      { guid: '381b4222-f694-41f0-9685-ff5bb260df2e', name: 'Balanced', active: true },
      { guid: '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c', name: 'High performance', active: false },
    ]);

    const runner: ExecRunner = vi.fn(async (cmd, args) => ({
      command: cmd,
      args,
      stdout: args[0] === '/list' ? sample : '',
      stderr: '',
      exitCode: 0,
      dryRun: false,
      durationMs: 1,
    }));

    const plans = await listPowerPlans(runner);
    expect(plans).toHaveLength(2);
    const setRes = await setActivePowerPlan('8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c', runner);
    expect(setRes.previousGuid).toBe('381b4222-f694-41f0-9685-ff5bb260df2e');
    await expect(setActivePowerPlan('not-a-guid', runner)).rejects.toThrow();
  });
});
