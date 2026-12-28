import type { StartupItemDto, ToggleStartupResultDto } from '@shared/ipc';
import { checkElevationStatus } from '../../elevation';
import { checkAccountContext } from '../accountCheck';
import { runInternalPowerShell, type ExecRunner } from '../exec';
import { createJournalStore, type JournalEntry, type JournalStore } from '../journal';
import {
  readRegistryValue,
  restoreRegistryValue,
  writeRegistryValue,
  type RegHive,
  type RegValue,
} from '../registry';
import { evaluateStartupLock } from './locked';

const APPROVED_ENABLED_HEX = '020000000000000000000000';
const APPROVED_DISABLED_HEX = '030000000000000000000000';

export interface InternalStartupRecord extends StartupItemDto {
  hive: 'HKCU' | 'HKLM' | 'TASK';
  subKey: string;
  approvedSubKey: string;
  valueName: string;
}

interface RawStartupRow {
  kind?: 'registry' | 'folder' | 'task';
  hive?: 'HKCU' | 'HKLM' | 'TASK';
  subKey?: string;
  approvedSubKey?: string;
  valueName?: string;
  name?: string;
  publisher?: string;
  command?: string;
  source?: string;
  enabled?: boolean;
  approvedHex?: string | null;
}

export interface StartupJournalPrevious {
  kind: 'registry' | 'folder';
  hive: RegHive;
  approvedSubKey: string;
  valueName: string;
  previous: RegValue;
}

export interface TaskJournalPrevious {
  taskPath: string;
  taskName: string;
  enabled: boolean;
}

function makeStartupId(row: {
  kind: 'registry' | 'folder' | 'task';
  hive: string;
  subKey: string;
  approvedSubKey: string;
  valueName: string;
}): string {
  if (row.kind === 'task') {
    return `task:${row.subKey}:${row.valueName}`;
  }
  if (row.kind === 'folder') {
    return `folder:${row.hive}:${row.valueName}`;
  }
  return `reg:${row.hive}:${row.approvedSubKey}:${row.valueName}`;
}

function estimateImpact(name: string, command: string): 'Low' | 'Medium' | 'High' {
  const hay = `${name} ${command}`.toLowerCase();
  if (
    hay.includes('steam') ||
    hay.includes('epic') ||
    hay.includes('chrome') ||
    hay.includes('edge') ||
    hay.includes('discord') ||
    hay.includes('teams') ||
    hay.includes('onedrive') ||
    hay.includes('adobe')
  ) {
    return 'High';
  }
  if (
    hay.includes('update') ||
    hay.includes('launcher') ||
    hay.includes('spotify') ||
    hay.includes('dropbox') ||
    hay.includes('overwolf')
  ) {
    return 'Medium';
  }
  return 'Low';
}

function inferStartupPublisher(name: string, command: string, author?: string): string {
  if (author && author.trim().length > 0 && !author.startsWith('$(')) return author.trim();
  const hay = `${name} ${command}`.toLowerCase();
  if (hay.includes('microsoft') || hay.includes('onedrive') || hay.includes('edge')) {
    return 'Microsoft';
  }
  if (hay.includes('steam') || hay.includes('valve')) return 'Valve';
  if (hay.includes('epic')) return 'Epic Games';
  if (hay.includes('discord')) return 'Discord Inc.';
  if (hay.includes('nvidia')) return 'NVIDIA';
  if (hay.includes('realtek')) return 'Realtek';
  if (hay.includes('google') || hay.includes('chrome')) return 'Google';
  if (hay.includes('riot')) return 'Riot Games';
  return 'Unknown publisher';
}

export async function listStartupRecords(exec?: ExecRunner): Promise<InternalStartupRecord[]> {
  if (process.platform !== 'win32' && !exec) {
    return [];
  }
  try {
    const res = await runInternalPowerShell('listStartupItems', { timeoutMs: 12_000 }, exec);
    if (res.dryRun || !res.stdout.trim()) return [];
    const parsed: unknown = JSON.parse(res.stdout.trim());
    const rows: RawStartupRow[] = Array.isArray(parsed) ? parsed : [parsed as RawStartupRow];
    const items: InternalStartupRecord[] = [];
    for (const r of rows) {
      if (!r || !r.kind || !r.valueName || !r.hive || !r.subKey) continue;
      const name = r.name?.trim() || r.valueName;
      const command = r.command ?? '';
      const source = r.source ?? r.kind;
      const lock = evaluateStartupLock({ name, command, source });
      items.push({
        id: makeStartupId({
          kind: r.kind,
          hive: r.hive,
          subKey: r.subKey,
          approvedSubKey: r.approvedSubKey ?? '',
          valueName: r.valueName,
        }),
        kind: r.kind,
        hive: r.hive,
        subKey: r.subKey,
        approvedSubKey: r.approvedSubKey ?? '',
        valueName: r.valueName,
        name,
        publisher: inferStartupPublisher(name, command, r.publisher),
        source,
        command,
        impact: estimateImpact(name, command),
        enabled: r.enabled !== false,
        locked: lock.locked,
        lockedReason: lock.reason,
        needsAdmin: r.hive === 'HKLM' || r.kind === 'task',
      });
    }
    return items.sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

export async function listStartupItems(exec?: ExecRunner): Promise<StartupItemDto[]> {
  const records = await listStartupRecords(exec);
  return records.map(
    ({
      id,
      kind,
      name,
      publisher,
      source,
      command,
      impact,
      enabled,
      locked,
      lockedReason,
      needsAdmin,
    }) => ({
      id,
      kind,
      name,
      publisher,
      source,
      command,
      impact,
      enabled,
      locked,
      lockedReason,
      needsAdmin,
    }),
  );
}

export async function toggleStartupItem(
  itemId: string,
  enabled: boolean,
  options: {
    exec?: ExecRunner;
    journal?: JournalStore;
    skipAccountCheck?: boolean;
    isAdminOverride?: boolean;
  } = {},
): Promise<ToggleStartupResultDto> {
  if (typeof itemId !== 'string' || itemId.length === 0) {
    return { status: 'error', message: 'Invalid startup item identifier.' };
  }

  // Re-read authoritative startup entries from Windows; never trust client-supplied keys.
  const records = await listStartupRecords(options.exec);
  const item = records.find((r) => r.id === itemId);
  if (!item) {
    return { status: 'error', message: 'Startup item was not found. Refresh and try again.' };
  }

  if (item.locked) {
    return {
      status: 'locked',
      id: item.id,
      message: `${item.name} is locked (${item.lockedReason ?? 'protected item'}) and cannot be changed.`,
    };
  }

  if (item.hive === 'HKCU' && !options.skipAccountCheck) {
    const account = await checkAccountContext(options.exec);
    if (account.mismatch) {
      return {
        status: 'account-mismatch',
        message: account.reason ?? 'Account mismatch detected.',
      };
    }
  }

  if (item.needsAdmin) {
    const isAdmin = options.isAdminOverride ?? (await checkElevationStatus(options.exec)).isAdmin;
    if (!isAdmin) {
      return {
        status: 'needs-admin',
        id: item.id,
        message: `Changing "${item.name}" requires Administrator rights.`,
      };
    }
  }

  const journal = options.journal ?? createJournalStore();

  try {
    if (item.kind === 'task') {
      const prev: TaskJournalPrevious = {
        taskPath: item.subKey,
        taskName: item.valueName,
        enabled: item.enabled,
      };
      const entry = await journal.recordBeforeChange({
        kind: 'task',
        subjectId: item.id,
        label: `Startup task: ${item.name}`,
        previous: prev,
        applied: { taskPath: item.subKey, taskName: item.valueName, enabled },
      });

      try {
        await runInternalPowerShell(
          'setScheduledTaskEnabled',
          {
            timeoutMs: 10_000,
            env: {
              BOOSTDECK_TASK_PATH: item.subKey,
              BOOSTDECK_TASK_NAME: item.valueName,
              BOOSTDECK_TASK_ENABLED: enabled ? '1' : '0',
            },
          },
          options.exec,
        );
        return { status: 'updated', id: item.id, enabled, entryId: entry.id };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await journal.markFailed(entry.id, msg);
        return { status: 'error', message: msg };
      }
    }

    // Registry Run key or Startup folder: use Windows StartupApproved binary value.
    const hive: RegHive = item.hive === 'HKLM' ? 'HKLM' : 'HKCU';
    const target = {
      hive,
      subKey: item.approvedSubKey,
      valueName: item.valueName,
    };
    const previous = await readRegistryValue(target, options.exec);
    const nextHex = enabled ? APPROVED_ENABLED_HEX : APPROVED_DISABLED_HEX;

    const entry = await journal.recordBeforeChange<StartupJournalPrevious, { hex: string }>({
      kind: 'startup',
      subjectId: item.id,
      label: `Startup item: ${item.name}`,
      previous: {
        kind: item.kind,
        hive,
        approvedSubKey: item.approvedSubKey,
        valueName: item.valueName,
        previous,
      },
      applied: { hex: nextHex },
    });

    try {
      await writeRegistryValue(target, 'REG_BINARY', nextHex, options.exec);
      return { status: 'updated', id: item.id, enabled, entryId: entry.id };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await journal.markFailed(entry.id, msg);
      return { status: 'error', message: msg };
    }
  } catch (err) {
    return { status: 'error', message: err instanceof Error ? err.message : String(err) };
  }
}

const ALLOWED_STARTUP_APPROVED_SUBKEYS = new Set([
  'software\\microsoft\\windows\\currentversion\\explorer\\startupapproved\\run',
  'software\\microsoft\\windows\\currentversion\\explorer\\startupapproved\\run32',
  'software\\microsoft\\windows\\currentversion\\explorer\\startupapproved\\startupfolder',
]);
const PROTECTED_TASK_RE =
  /(defender|msmpeng|securityhealth|smartscreen|windowsupdate|vanguard|battleye|easyanticheat|anticheat)/i;

export async function revertStartupEntry(entry: JournalEntry, exec?: ExecRunner): Promise<void> {
  if (entry.kind === 'startup') {
    const prev = entry.previous as StartupJournalPrevious;
    if (
      (prev.hive !== 'HKCU' && prev.hive !== 'HKLM') ||
      typeof prev.approvedSubKey !== 'string' ||
      !ALLOWED_STARTUP_APPROVED_SUBKEYS.has(prev.approvedSubKey.toLowerCase()) ||
      typeof prev.valueName !== 'string' ||
      !prev.valueName ||
      prev.valueName.startsWith('/') ||
      prev.valueName.startsWith('-')
    ) {
      throw new Error('Rejected startup journal entry outside StartupApproved allowlist.');
    }
    await restoreRegistryValue(
      { hive: prev.hive, subKey: prev.approvedSubKey, valueName: prev.valueName },
      prev.previous,
      exec,
    );
    return;
  }
  if (entry.kind === 'task') {
    const prev = entry.previous as TaskJournalPrevious;
    if (
      typeof prev.taskPath !== 'string' ||
      !prev.taskPath.startsWith('\\') ||
      !prev.taskPath.endsWith('\\') ||
      prev.taskPath.includes('..') ||
      prev.taskPath.toLowerCase().startsWith('\\microsoft\\windows\\') ||
      typeof prev.taskName !== 'string' ||
      !prev.taskName ||
      PROTECTED_TASK_RE.test(prev.taskName)
    ) {
      throw new Error('Rejected protected or invalid scheduled task journal entry.');
    }
    await runInternalPowerShell(
      'setScheduledTaskEnabled',
      {
        timeoutMs: 10_000,
        env: {
          BOOSTDECK_TASK_PATH: prev.taskPath,
          BOOSTDECK_TASK_NAME: prev.taskName,
          BOOSTDECK_TASK_ENABLED: prev.enabled ? '1' : '0',
        },
      },
      exec,
    );
    return;
  }
  throw new Error(`Unsupported startup journal entry kind: ${entry.kind}`);
}
