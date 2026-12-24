import si from 'systeminformation';
import knownAppsData from '../../../../resources/known-apps.json';
import type { ProcessCategory, ProcessIdentityDto, RunningProcessDto } from '@shared/ipc';
import { runInternalPowerShell, type ExecRunner } from '../exec';
import { getDefaultPrivacyGuard, type PrivacyGuard } from '../privacyGuard';
import { evaluateProcessLock, normalizeExeKey } from './locked';
import type { BackgroundRulesSnapshot } from './rulesStore';

interface KnownAppEntry {
  name: string;
  publisher: string;
  category: ProcessCategory;
  description: string;
}

const KNOWN_APPS = knownAppsData.apps as Record<string, KnownAppEntry>;

const GAME_LAUNCHER_EXES = new Set([
  'steam.exe',
  'steamwebhelper.exe',
  'epicgameslauncher.exe',
  'battle.net.exe',
  'upc.exe',
  'eadesktop.exe',
  'galaxyclient.exe',
  'riotclientservices.exe',
  'xboxpcapp.exe',
]);

export interface RawProcessEntry {
  pid: number;
  parentPid?: number;
  name: string;
  cpu: number;
  memRss: number;
  path?: string;
  command?: string;
  priority?: number;
  priorityClass?: string;
  hasWindow?: boolean;
  startTimeTicks?: string;
  threads?: number;
}

interface RawProcessMeta {
  pid?: number;
  exe?: string;
  path?: string | null;
  priorityClass?: string | null;
  hasWindow?: boolean;
  startTimeTicks?: string | null;
}

function formatFallbackName(exe: string): string {
  const base = exe.replace(/\.exe$/i, '');
  if (!base) return exe;
  return base.charAt(0).toUpperCase() + base.slice(1);
}

function inferPublisherFromPath(filePath: string | undefined): string {
  if (!filePath) return 'Unknown publisher';
  const lower = filePath.toLowerCase();
  if (lower.includes('\\windows\\system32') || lower.includes('\\windows\\syswow64')) {
    return 'Microsoft';
  }
  if (lower.includes('\\program files\\nvidia')) return 'NVIDIA';
  if (lower.includes('\\program files\\amd')) return 'AMD';
  if (lower.includes('\\program files\\intel')) return 'Intel';
  if (lower.includes('\\program files\\google')) return 'Google';
  if (lower.includes('\\program files\\microsoft')) return 'Microsoft';
  return 'Local app';
}

function inferPriorityLabel(priority: number | undefined): string | undefined {
  if (typeof priority !== 'number' || !Number.isFinite(priority)) return undefined;
  if (priority <= 4) return 'Idle';
  if (priority <= 6) return 'BelowNormal';
  if (priority <= 8) return 'Normal';
  if (priority <= 10) return 'AboveNormal';
  if (priority <= 13) return 'High';
  return 'Realtime';
}

function isBoostDeckProcess(entry: RawProcessEntry, selfPid: number): boolean {
  if (entry.pid === selfPid) return true;
  const exe = normalizeExeKey(entry.name);
  if (exe === 'boostdeck.exe') return true;
  if (exe === 'electron.exe') {
    const cmd = (entry.command ?? '').toLowerCase();
    const p = (entry.path ?? '').toLowerCase();
    if (cmd.includes('boostdeck') || p.includes('boostdeck')) return true;
  }
  return false;
}

export async function fetchProcessMetaMap(exec?: ExecRunner): Promise<Map<number, RawProcessMeta>> {
  const map = new Map<number, RawProcessMeta>();
  if (process.platform !== 'win32' && !exec) return map;
  try {
    const res = await runInternalPowerShell('listProcessMeta', { timeoutMs: 8000 }, exec);
    if (res.dryRun || !res.stdout.trim()) return map;
    const parsed: unknown = JSON.parse(res.stdout.trim());
    const rows: RawProcessMeta[] = Array.isArray(parsed) ? parsed : [parsed as RawProcessMeta];
    for (const row of rows) {
      if (typeof row?.pid === 'number') {
        map.set(row.pid, row);
      }
    }
  } catch {
    // Keep listing processes even if optional metadata probe fails.
  }
  return map;
}

export async function aggregateProcesses(
  rawList: readonly RawProcessEntry[],
  rulesSnapshot: BackgroundRulesSnapshot,
  options: {
    guard?: PrivacyGuard;
    selfPid?: number;
    extraGameExes?: ReadonlySet<string>;
  } = {},
): Promise<{ processes: RunningProcessDto[]; activeGames: string[] }> {
  const guard = options.guard ?? getDefaultPrivacyGuard();
  const selfPid = options.selfPid ?? process.pid;

  const activeGameExes = new Set<string>();
  for (const raw of rawList) {
    const exe = normalizeExeKey(raw.name);
    const known = KNOWN_APPS[exe];
    if (known?.category === 'Game' || options.extraGameExes?.has(exe)) {
      activeGameExes.add(exe);
    }
  }
  const activeLauncherExes = activeGameExes.size > 0 ? GAME_LAUNCHER_EXES : new Set<string>();

  interface GroupBucket {
    exe: string;
    pids: number[];
    identities: ProcessIdentityDto[];
    hasWindow: boolean;
    primaryPid: number;
    primaryMemBytes: number;
    totalMemBytes: number;
    totalCpuPct: number;
    totalThreads: number;
    samplePath?: string;
    samplePriorityClass?: string;
    samplePriority?: number;
    containsSelf: boolean;
  }

  const groups = new Map<string, GroupBucket>();

  for (const raw of rawList) {
    if (!raw.name) continue;
    const exe = normalizeExeKey(raw.name);
    const memBytes = Math.max(0, (raw.memRss || 0) * 1024);
    const cpuPct = Math.max(0, Number.isFinite(raw.cpu) ? raw.cpu : 0);
    const threads = Math.max(0, Number.isFinite(raw.threads) ? (raw.threads ?? 0) : 0);
    const isSelf = isBoostDeckProcess(raw, selfPid);
    const identity: ProcessIdentityDto = {
      pid: raw.pid,
      exe,
      executablePath: raw.path || undefined,
      startTimeTicks: raw.startTimeTicks || undefined,
    };

    const existing = groups.get(exe);
    if (!existing) {
      groups.set(exe, {
        exe,
        pids: [raw.pid],
        identities: [identity],
        hasWindow: Boolean(raw.hasWindow),
        primaryPid: raw.pid,
        primaryMemBytes: memBytes,
        totalMemBytes: memBytes,
        totalCpuPct: cpuPct,
        totalThreads: threads,
        samplePath: raw.path || undefined,
        samplePriorityClass: raw.priorityClass || undefined,
        samplePriority: raw.priority,
        containsSelf: isSelf,
      });
    } else {
      existing.pids.push(raw.pid);
      existing.identities.push(identity);
      if (raw.hasWindow) existing.hasWindow = true;
      existing.totalMemBytes += memBytes;
      existing.totalCpuPct += cpuPct;
      existing.totalThreads += threads;
      if (memBytes > existing.primaryMemBytes) {
        existing.primaryMemBytes = memBytes;
        existing.primaryPid = raw.pid;
        if (raw.path) existing.samplePath = raw.path;
        if (raw.priorityClass) existing.samplePriorityClass = raw.priorityClass;
        if (raw.priority !== undefined) existing.samplePriority = raw.priority;
      }
      if (isSelf) existing.containsSelf = true;
    }
  }

  const items: RunningProcessDto[] = [];
  for (const group of groups.values()) {
    const known = KNOWN_APPS[group.exe];
    const category: ProcessCategory = known?.category ?? 'Other';
    const lock = group.containsSelf
      ? { locked: true, reason: 'BoostDeck itself' }
      : evaluateProcessLock(group.exe, {
          pid: group.primaryPid,
          selfPid,
          category,
          activeGameExes,
          activeLauncherExes,
        });

    let safePathHint: string | undefined;
    if (group.samplePath) {
      const check = await guard.checkPath(group.samplePath, 'read');
      if (check.allowed) {
        safePathHint = group.samplePath;
      }
    }

    const saved = rulesSnapshot.rules[group.exe];
    const effectiveRule = lock.locked ? 'leave' : (saved?.rule ?? 'leave');
    const effectiveForce = lock.locked ? false : Boolean(saved?.forceClose);

    items.push({
      exe: group.exe,
      name: known?.name ?? formatFallbackName(group.exe),
      publisher: known?.publisher ?? inferPublisherFromPath(safePathHint),
      category,
      description:
        known?.description ??
        (lock.locked && lock.reason
          ? `${lock.reason} (protected from background rules)`
          : 'Background process'),
      memoryMb: Math.round(group.totalMemBytes / (1024 * 1024)),
      cpuPct: Math.min(100, Number(group.totalCpuPct.toFixed(1))),
      pid: group.primaryPid,
      pids: group.pids,
      identities: group.identities,
      hasWindow: group.hasWindow,
      instanceCount: group.pids.length,
      threads: group.totalThreads,
      pathHint: safePathHint,
      priorityClass: group.samplePriorityClass ?? inferPriorityLabel(group.samplePriority),
      locked: lock.locked,
      lockedReason: lock.reason,
      rule: effectiveRule,
      forceClose: effectiveForce,
    });
  }

  items.sort((a, b) => b.memoryMb - a.memoryMb || a.name.localeCompare(b.name));
  return { processes: items, activeGames: [...activeGameExes] };
}

export async function listRunningProcesses(
  rulesSnapshot: BackgroundRulesSnapshot,
  options: {
    guard?: PrivacyGuard;
    exec?: ExecRunner;
    selfPid?: number;
    extraGameExes?: ReadonlySet<string>;
  } = {},
): Promise<RunningProcessDto[]> {
  const [data, metaMap] = await Promise.all([si.processes(), fetchProcessMetaMap(options.exec)]);
  const rawList: RawProcessEntry[] = data.list.map((p) => {
    const meta = metaMap.get(p.pid);
    return {
      pid: p.pid,
      parentPid: p.parentPid,
      name: p.name,
      cpu: p.cpu,
      memRss: p.memRss,
      path: p.path || meta?.path || undefined,
      command: p.command,
      priority: p.priority,
      priorityClass: meta?.priorityClass || undefined,
      hasWindow: Boolean(meta?.hasWindow),
      startTimeTicks: meta?.startTimeTicks || undefined,
      threads: p.threads ?? undefined,
    };
  });
  const { processes } = await aggregateProcesses(rawList, rulesSnapshot, options);
  return processes;
}

export async function detectActiveGameExes(allowlist?: ReadonlySet<string>): Promise<string[]> {
  const data = await si.processes();
  const found = new Set<string>();
  for (const proc of data.list) {
    const exe = normalizeExeKey(proc.name);
    if (allowlist) {
      if (allowlist.has(exe)) found.add(exe);
    } else if (KNOWN_APPS[exe]?.category === 'Game') {
      found.add(exe);
    }
  }
  return [...found];
}
