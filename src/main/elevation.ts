import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { ElevationStatus } from '@shared/ipc';

const execFileAsync = promisify(execFile);

/**
 * Checks whether the current process is running elevated (Administrator on Windows).
 * Uses execFile with fixed argument arrays only (SPEC Rule 6).
 */
export async function checkElevationStatus(): Promise<ElevationStatus> {
  if (process.platform !== 'win32') {
    const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
    return {
      isAdmin: isRoot,
      checkedBy: 'posix-uid',
    };
  }

  // Primary check: `net session` exits 0 only when the process holds Administrator rights.
  try {
    await execFileAsync('net.exe', ['session'], {
      timeout: 3000,
      windowsHide: true,
    });
    return {
      isAdmin: true,
      checkedBy: 'windows-net-session',
    };
  } catch (err: unknown) {
    const code = (err as { code?: number | string }).code;
    // Exit code 2 (access denied) is the expected standard-user result.
    if (code === 2) {
      return {
        isAdmin: false,
        checkedBy: 'windows-net-session',
      };
    }
  }

  // Fallback check via WindowsIdentity (no shell string concatenation).
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        '[bool]([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)',
      ],
      { timeout: 5000, windowsHide: true },
    );
    const trimmed = stdout.trim().toLowerCase();
    return {
      isAdmin: trimmed === 'true',
      checkedBy: 'windows-powershell',
    };
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : 'Unable to determine elevation state';
    return {
      isAdmin: false,
      checkedBy: 'unknown',
      detail,
    };
  }
}
