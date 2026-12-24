import knownApps from '../../../../resources/known-apps.json';
import type { WindowsServiceDto } from '@shared/ipc';
import { runInternalPowerShell, type ExecRunner } from '../exec';

const SERVICE_EXPLANATIONS = knownApps.services as Record<string, string>;

interface RawServiceRow {
  Name?: string;
  DisplayName?: string;
  State?: string;
  StartMode?: string;
  Description?: string | null;
}

export async function listWindowsServices(exec?: ExecRunner): Promise<WindowsServiceDto[]> {
  if (process.platform !== 'win32' && !exec) {
    return [];
  }
  try {
    const res = await runInternalPowerShell('listWindowsServices', { timeoutMs: 12_000 }, exec);
    if (res.dryRun || !res.stdout.trim()) return [];
    const parsed: unknown = JSON.parse(res.stdout.trim());
    const rows: RawServiceRow[] = Array.isArray(parsed) ? parsed : [parsed as RawServiceRow];
    return rows
      .filter((r) => typeof r?.Name === 'string' && r.Name.length > 0)
      .map((r) => {
        const name = r.Name!;
        const state = r.State ?? 'Unknown';
        const status: WindowsServiceDto['status'] =
          state === 'Running' ? 'Running' : state === 'Stopped' ? 'Stopped' : state;
        const startMode = r.StartMode ?? 'Unknown';
        const explanation =
          SERVICE_EXPLANATIONS[name] ??
          (typeof r.Description === 'string' && r.Description.trim()
            ? r.Description.trim()
            : 'Windows or installed app background service (read-only view).');
        return {
          name,
          displayName: r.DisplayName?.trim() || name,
          status,
          startup: startMode,
          explanation,
        };
      });
  } catch {
    return [];
  }
}
