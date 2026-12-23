import { execFile } from 'node:child_process';
import path from 'node:path';

/**
 * Byte-for-byte constant PowerShell scripts permitted through `exec.ts`.
 * Callers never supply arbitrary script text; variable values (such as a
 * sanitized restore point description) travel strictly via environment variables.
 */
export const INTERNAL_POWERSHELL_SCRIPTS = {
  checkElevation:
    '[bool]([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)',
  getAccountContext: [
    '$current = [Security.Principal.WindowsIdentity]::GetCurrent()',
    '$currentSid = $current.User.Value',
    '$currentUser = $current.Name',
    '$sessionId = (Get-Process -Id $PID).SessionId',
    '$explorers = @(Get-CimInstance Win32_Process -Filter "Name=\'explorer.exe\'" -ErrorAction SilentlyContinue | Where-Object { $_.SessionId -eq $sessionId })',
    '$interactiveSids = @()',
    '$interactiveUsers = @()',
    'foreach ($proc in $explorers) {',
    '  $sidRes = Invoke-CimMethod -InputObject $proc -MethodName GetOwnerSid -ErrorAction SilentlyContinue',
    '  if ($sidRes -and $sidRes.ReturnValue -eq 0 -and $sidRes.Sid) { $interactiveSids += $sidRes.Sid }',
    '  $ownRes = Invoke-CimMethod -InputObject $proc -MethodName GetOwner -ErrorAction SilentlyContinue',
    '  if ($ownRes -and $ownRes.ReturnValue -eq 0 -and $ownRes.User) {',
    '    $label = if ($ownRes.Domain) { "$($ownRes.Domain)\\$($ownRes.User)" } else { $ownRes.User }',
    '    $interactiveUsers += $label',
    '  }',
    '}',
    '$uniqueSids = @($interactiveSids | Select-Object -Unique)',
    '$uniqueUsers = @($interactiveUsers | Select-Object -Unique)',
    '$mismatch = ($uniqueSids.Count -gt 0) -and ($uniqueSids -notcontains $currentSid)',
    '[PSCustomObject]@{ currentUser = $currentUser; currentSid = $currentSid; interactiveUsers = $uniqueUsers; interactiveSids = $uniqueSids; mismatch = $mismatch } | ConvertTo-Json -Compress',
  ].join('; '),
  applyMouseSettings: [
    '$ErrorActionPreference = "Stop"',
    '$props = Get-ItemProperty -Path "HKCU:\\Control Panel\\Mouse"',
    '$t1 = [int]$props.MouseThreshold1',
    '$t2 = [int]$props.MouseThreshold2',
    '$spd = [int]$props.MouseSpeed',
    'Add-Type -Namespace BoostDeck -Name MouseNative -MemberDefinition @"\n[System.Runtime.InteropServices.DllImport("user32.dll", SetLastError = true)]\npublic static extern bool SystemParametersInfo(uint uiAction, uint uiParam, int[] pvParam, uint fWinIni);\n"@',
    '$params = [int[]]@($t1, $t2, $spd)',
    '$ok = [BoostDeck.MouseNative]::SystemParametersInfo(0x0004, 0, $params, 0x0002)',
    'if (-not $ok) { throw "SystemParametersInfo(SPI_SETMOUSE) returned false." }',
    'Write-Output "SPI_SETMOUSE_OK"',
  ].join('\n'),
  createRestorePoint: [
    '$ErrorActionPreference = "Stop"',
    '$desc = $env:BOOSTDECK_RP_DESC',
    'if ([string]::IsNullOrWhiteSpace($desc)) { $desc = "BoostDeck Backup" }',
    'Checkpoint-Computer -Description $desc -RestorePointType "MODIFY_SETTINGS"',
    'Write-Output "RESTORE_POINT_OK"',
  ].join('\n'),
} as const;

export type InternalPowerShellScriptKey = keyof typeof INTERNAL_POWERSHELL_SCRIPTS;

const ALLOWED_EXES = new Set(['reg.exe', 'powercfg.exe', 'net.exe', 'powershell.exe']);
const ALLOWED_PS_SCRIPTS = new Set<string>(Object.values(INTERNAL_POWERSHELL_SCRIPTS));
const SHELL_META_RE = /[;&|><`$\n\r\0]/;
const ALLOWED_ENV_KEYS = new Set(['BOOSTDECK_RP_DESC']);

export class ExecSecurityError extends Error {
  readonly command: string;

  constructor(message: string, command: string) {
    super(message);
    this.name = 'ExecSecurityError';
    this.command = command;
  }
}

export class ExecCommandError extends Error {
  readonly command: string;
  readonly args: readonly string[];
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;

  constructor(
    message: string,
    info: {
      command: string;
      args: readonly string[];
      exitCode: number | null;
      stdout: string;
      stderr: string;
      timedOut: boolean;
    },
  ) {
    super(message);
    this.name = 'ExecCommandError';
    this.command = info.command;
    this.args = info.args;
    this.exitCode = info.exitCode;
    this.stdout = info.stdout;
    this.stderr = info.stderr;
    this.timedOut = info.timedOut;
  }
}

export interface ExecOptions {
  timeoutMs?: number;
  windowsHide?: boolean;
  cwd?: string;
  maxBufferBytes?: number;
  allowNonZeroExit?: boolean;
  dryRun?: boolean;
  /** Restricted extra environment variables passed to constant internal scripts. */
  env?: Record<string, string>;
}

export interface ExecResult {
  command: string;
  args: readonly string[];
  stdout: string;
  stderr: string;
  exitCode: number;
  dryRun: boolean;
  durationMs: number;
}

export interface DryRunEntry {
  timestamp: string;
  command: string;
  args: readonly string[];
}

export type ExecRunner = (
  command: string,
  args: readonly string[],
  options?: ExecOptions,
) => Promise<ExecResult>;

const dryRunLog: DryRunEntry[] = [];

export function isDryRun(): boolean {
  return process.env.BOOSTDECK_DRY_RUN === '1';
}

export function getDryRunLog(): readonly DryRunEntry[] {
  return [...dryRunLog];
}

export function clearDryRunLog(): void {
  dryRunLog.length = 0;
}

function validateInvocation(command: string, args: readonly string[]): string {
  if (typeof command !== 'string' || command.length === 0) {
    throw new ExecSecurityError('Command must be a non-empty string.', String(command));
  }
  if (/\s/.test(command) || SHELL_META_RE.test(command)) {
    throw new ExecSecurityError(
      `Command contains disallowed whitespace or shell characters: ${command}`,
      command,
    );
  }
  // Reject directory paths or path traversal; require exact bare executable name.
  if (command.includes('/') || command.includes('\\') || path.basename(command) !== command) {
    throw new ExecSecurityError(
      `Only bare allowlisted executable names are permitted: ${command}`,
      command,
    );
  }

  const normalizedExe = command.toLowerCase();
  if (!ALLOWED_EXES.has(normalizedExe)) {
    throw new ExecSecurityError(`Executable is not allowlisted: ${command}`, command);
  }

  if (!Array.isArray(args)) {
    throw new ExecSecurityError('Command arguments must be passed as an array.', command);
  }
  for (const arg of args) {
    if (typeof arg !== 'string') {
      throw new ExecSecurityError('Every command argument must be a string.', command);
    }
    if (arg.includes('\0')) {
      throw new ExecSecurityError('Command arguments must not contain NUL bytes.', command);
    }
  }

  if (normalizedExe === 'powershell.exe') {
    const isFixedCall =
      args.length === 4 &&
      args[0] === '-NoProfile' &&
      args[1] === '-NonInteractive' &&
      args[2] === '-Command' &&
      ALLOWED_PS_SCRIPTS.has(args[3]);
    if (!isFixedCall) {
      throw new ExecSecurityError(
        'powershell.exe may only run registered constant internal scripts.',
        command,
      );
    }
  }

  return normalizedExe;
}

function buildSafeEnv(extra?: Record<string, string>): NodeJS.ProcessEnv | undefined {
  if (!extra) return undefined;
  const merged: NodeJS.ProcessEnv = { ...process.env };
  for (const [key, value] of Object.entries(extra)) {
    if (!ALLOWED_ENV_KEYS.has(key)) {
      throw new ExecSecurityError(`Disallowed environment variable override: ${key}`, key);
    }
    if (typeof value !== 'string' || value.includes('\0')) {
      throw new ExecSecurityError(`Invalid value for environment variable: ${key}`, key);
    }
    merged[key] = value;
  }
  return merged;
}

export async function runExec(
  command: string,
  args: readonly string[],
  options: ExecOptions = {},
): Promise<ExecResult> {
  const normalizedExe = validateInvocation(command, args);
  const safeEnv = buildSafeEnv(options.env);
  const dryRun = options.dryRun ?? isDryRun();
  const startedAt = Date.now();

  if (dryRun) {
    dryRunLog.push({
      timestamp: new Date().toISOString(),
      command: normalizedExe,
      args: [...args],
    });
    return {
      command: normalizedExe,
      args: [...args],
      stdout: '',
      stderr: '',
      exitCode: 0,
      dryRun: true,
      durationMs: Date.now() - startedAt,
    };
  }

  const timeoutMs = options.timeoutMs ?? 10_000;
  const maxBufferBytes = options.maxBufferBytes ?? 2 * 1024 * 1024;

  return new Promise<ExecResult>((resolve, reject) => {
    execFile(
      normalizedExe,
      [...args],
      {
        shell: false,
        windowsHide: options.windowsHide ?? true,
        timeout: timeoutMs,
        maxBuffer: maxBufferBytes,
        cwd: options.cwd,
        env: safeEnv,
        encoding: 'utf8',
      },
      (error, stdout, stderr) => {
        const durationMs = Date.now() - startedAt;
        const outStr = typeof stdout === 'string' ? stdout : String(stdout ?? '');
        const errStr = typeof stderr === 'string' ? stderr : String(stderr ?? '');

        if (!error) {
          resolve({
            command: normalizedExe,
            args: [...args],
            stdout: outStr,
            stderr: errStr,
            exitCode: 0,
            dryRun: false,
            durationMs,
          });
          return;
        }

        const errWithMeta = error as NodeJS.ErrnoException & {
          code?: number | string;
          killed?: boolean;
          signal?: NodeJS.Signals | null;
        };
        const exitCode = typeof errWithMeta.code === 'number' ? errWithMeta.code : 1;
        const timedOut = Boolean(errWithMeta.killed && errWithMeta.signal === 'SIGTERM');

        if (options.allowNonZeroExit && !timedOut && typeof errWithMeta.code === 'number') {
          resolve({
            command: normalizedExe,
            args: [...args],
            stdout: outStr,
            stderr: errStr,
            exitCode,
            dryRun: false,
            durationMs,
          });
          return;
        }

        reject(
          new ExecCommandError(
            timedOut
              ? `Command timed out after ${timeoutMs} ms: ${normalizedExe}`
              : errWithMeta.message ||
                  `Command failed with exit code ${exitCode}: ${normalizedExe}`,
            {
              command: normalizedExe,
              args: [...args],
              exitCode: typeof errWithMeta.code === 'number' ? errWithMeta.code : null,
              stdout: outStr,
              stderr: errStr,
              timedOut,
            },
          ),
        );
      },
    );
  });
}

export function runInternalPowerShell(
  scriptKey: InternalPowerShellScriptKey,
  options: ExecOptions = {},
  runner: ExecRunner = runExec,
): Promise<ExecResult> {
  return runner(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', INTERNAL_POWERSHELL_SCRIPTS[scriptKey]],
    options,
  );
}
