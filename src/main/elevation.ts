import type { ElevationStatus } from '@shared/ipc';
import { runExec, runInternalPowerShell, type ExecRunner } from './ops/exec';

/**
 * Checks whether the current process is running elevated (Administrator on Windows).
 * All process calls route through ops/exec.ts.
 */
export async function checkElevationStatus(exec: ExecRunner = runExec): Promise<ElevationStatus> {
  if (process.platform !== 'win32') {
    const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
    return {
      isAdmin: isRoot,
      checkedBy: 'posix-uid',
    };
  }

  // Primary check: `net.exe session` exits 0 only when the process holds Administrator rights.
  try {
    const res = await exec('net.exe', ['session'], {
      timeoutMs: 3000,
      windowsHide: true,
      allowNonZeroExit: true,
    });
    if (!res.dryRun) {
      if (res.exitCode === 0) {
        return { isAdmin: true, checkedBy: 'windows-net-session' };
      }
      if (res.exitCode === 2) {
        return { isAdmin: false, checkedBy: 'windows-net-session' };
      }
    }
  } catch {
    // Fall through to WindowsIdentity check.
  }

  // Fallback check via constant internal PowerShell script.
  try {
    const res = await runInternalPowerShell('checkElevation', { timeoutMs: 5000 }, exec);
    if (res.dryRun) {
      return { isAdmin: false, checkedBy: 'unknown', detail: 'dry-run mode' };
    }
    const trimmed = res.stdout.trim().toLowerCase();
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
