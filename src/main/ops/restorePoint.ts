import { checkElevationStatus } from '../elevation';
import { runInternalPowerShell, type ExecRunner } from './exec';

export type RestorePointStatus =
  'created' | 'dry-run' | 'needs-admin' | 'protection-disabled' | 'frequency-limited' | 'failed';

export interface RestorePointResult {
  status: RestorePointStatus;
  description: string;
  message: string;
  detail?: string;
}

export function sanitizeRestorePointDescription(input?: string): string {
  const cleaned = (input ?? 'BoostDeck Manual Backup')
    .replace(/[^A-Za-z0-9 ._:-]/g, '')
    .trim()
    .slice(0, 80);
  return cleaned || 'BoostDeck Manual Backup';
}

export async function createRestorePoint(
  description?: string,
  options: { exec?: ExecRunner; isAdmin?: boolean } = {},
): Promise<RestorePointResult> {
  const safeDescription = sanitizeRestorePointDescription(description);
  const isAdmin = options.isAdmin ?? (await checkElevationStatus()).isAdmin;

  if (!isAdmin) {
    return {
      status: 'needs-admin',
      description: safeDescription,
      message: 'Administrator rights are required to create a Windows restore point.',
    };
  }

  try {
    const res = await runInternalPowerShell(
      'createRestorePoint',
      {
        timeoutMs: 60_000,
        env: { BOOSTDECK_RP_DESC: safeDescription },
      },
      options.exec,
    );

    if (res.dryRun) {
      return {
        status: 'dry-run',
        description: safeDescription,
        message: 'Dry-run mode enabled: restore point command was logged, not executed.',
      };
    }

    return {
      status: 'created',
      description: safeDescription,
      message: 'Windows restore point created.',
    };
  } catch (err: unknown) {
    const stderr = (err as { stderr?: string }).stderr ?? '';
    const message = err instanceof Error ? err.message : String(err);
    const combined = `${message}\n${stderr}`.toLowerCase();

    if (
      combined.includes('disabled') ||
      combined.includes('not enabled') ||
      combined.includes('0x80070422') ||
      combined.includes('1058') ||
      combined.includes('cannot be enabled')
    ) {
      return {
        status: 'protection-disabled',
        description: safeDescription,
        message:
          'System Protection is turned off for your Windows drive. Turn it on in System Properties → System Protection to create restore points.',
        detail: (stderr || message).trim(),
      };
    }

    if (
      combined.includes('frequency') ||
      combined.includes('1440') ||
      combined.includes('24 hours') ||
      combined.includes('already been created')
    ) {
      return {
        status: 'frequency-limited',
        description: safeDescription,
        message:
          'Windows limits automatic restore point creation to once every 24 hours. A recent restore point already exists.',
        detail: (stderr || message).trim(),
      };
    }

    return {
      status: 'failed',
      description: safeDescription,
      message: 'Windows declined to create a restore point.',
      detail: (stderr || message).trim(),
    };
  }
}
