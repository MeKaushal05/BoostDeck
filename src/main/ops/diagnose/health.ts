import si from 'systeminformation';
import { listStartupItems } from '../background/startup';
import { runInternalPowerShell, type ExecRunner } from '../exec';
import { getActivePowerPlan } from '../power';
import { gameModeTweak } from '../tweaks/gameMode';

export interface DriveHealthDto {
  mount: string;
  fsType: string;
  totalGb: number;
  freeGb: number;
  usedPct: number;
  hasGames: boolean;
}

export interface GpuHealthDto {
  name: string;
  driverVersion: string | null;
  driverDate: string | null;
  driverAgeDays: number | null;
}

export interface PcHealthDto {
  capturedAt: string;
  cpuModel: string | null;
  cpuLoadPct: number | null;
  cpuTempC: number | null;
  ramTotalGb: number | null;
  ramUsedGb: number | null;
  ramUsedPct: number | null;
  drives: DriveHealthDto[];
  gpus: GpuHealthDto[];
  activePowerPlan: string | null;
  gameModeLabel: string;
  startupCount: number | null;
  sensorNotes: string[];
}

export function normalizeSensorNumber(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Number(value.toFixed(1));
}

export function computeDriverAgeDays(
  driverDateIso: string | null,
  nowMs = Date.now(),
): number | null {
  if (!driverDateIso) return null;
  const ms = Date.parse(driverDateIso);
  if (!Number.isFinite(ms) || ms <= 0 || ms > nowMs + 86_400_000) return null;
  return Math.max(0, Math.floor((nowMs - ms) / 86_400_000));
}

export async function gatherPcHealth(
  options: {
    exec?: ExecRunner;
    gameDriveLetters?: ReadonlySet<string>;
    nowMs?: number;
    readCpuTempFn?: () => Promise<number | null>;
    readMemFn?: () => Promise<{ total: number; used: number } | null>;
    readLoadFn?: () => Promise<number | null>;
    readDrivesFn?: () => Promise<
      Array<{ mount: string; type: string; size: number; available: number }>
    >;
    readCpuFn?: () => Promise<string | null>;
    readStartupCountFn?: () => Promise<number | null>;
  } = {},
): Promise<PcHealthDto> {
  const nowMs = options.nowMs ?? Date.now();
  const gameDrives = new Set(
    [...(options.gameDriveLetters ?? [])].map((d) => d.trim().toLowerCase().slice(0, 2)),
  );
  const sensorNotes: string[] = [];

  const [cpuModel, cpuLoadPct, mem, fsList, psRaw, activePlan, gmDet, startupCount] =
    await Promise.all([
      options.readCpuFn
        ? options.readCpuFn().catch(() => null)
        : si
            .cpu()
            .then((c) => `${c.manufacturer} ${c.brand}`.trim() || null)
            .catch(() => null),
      options.readLoadFn
        ? options.readLoadFn().catch(() => null)
        : si
            .currentLoad()
            .then((l) => normalizeSensorNumber(l.currentLoad))
            .catch(() => null),
      options.readMemFn
        ? options.readMemFn().catch(() => null)
        : si
            .mem()
            .then((m) => ({ total: m.total, used: m.total - m.available }))
            .catch(() => null),
      options.readDrivesFn
        ? options.readDrivesFn().catch(() => [])
        : si
            .fsSize()
            .then((list) =>
              list.map((d) => ({
                mount: d.mount,
                type: d.type,
                size: d.size,
                available: d.available,
              })),
            )
            .catch(() => []),
      runInternalPowerShell(
        'getHealthTelemetry',
        { timeoutMs: 10_000, allowNonZeroExit: true },
        options.exec,
      )
        .then((r) => (r.dryRun || !r.stdout.trim() ? null : JSON.parse(r.stdout.trim())))
        .catch(() => null),
      getActivePowerPlan(options.exec).catch(() => null),
      gameModeTweak
        .detect(options.exec)
        .catch(() => ({ currentLabel: 'Not available on this PC' })),
      options.readStartupCountFn
        ? options.readStartupCountFn().catch(() => null)
        : listStartupItems(options.exec)
            .then((items) => items.length)
            .catch(() => null),
    ]);

  let cpuTempC: number | null;
  if (options.readCpuTempFn) {
    cpuTempC = await options.readCpuTempFn().catch(() => null);
  } else {
    const siTemp = await si
      .cpuTemperature()
      .then((t) => (t.main && t.main > 0 && t.main < 150 ? Number(t.main.toFixed(1)) : null))
      .catch(() => null);
    const wmiTemp =
      psRaw &&
      typeof psRaw.thermalTempC === 'number' &&
      psRaw.thermalTempC > 0 &&
      psRaw.thermalTempC < 150
        ? Number(psRaw.thermalTempC.toFixed(1))
        : null;
    cpuTempC = siTemp ?? wmiTemp;
  }
  if (cpuTempC === null) {
    sensorNotes.push(
      'Temperature sensor: not available on this PC (normal without vendor WMI/admin driver access).',
    );
  }

  const rawGpus: Array<{ name?: string; driverVersion?: string; driverDateIso?: string | null }> =
    psRaw && Array.isArray(psRaw.gpus) ? psRaw.gpus : psRaw?.gpus ? [psRaw.gpus] : [];
  const gpus: GpuHealthDto[] = rawGpus.map((g) => ({
    name: g.name || 'Unknown GPU',
    driverVersion: g.driverVersion || null,
    driverDate: g.driverDateIso ? g.driverDateIso.slice(0, 10) : null,
    driverAgeDays: computeDriverAgeDays(g.driverDateIso ?? null, nowMs),
  }));
  if (gpus.length === 0) {
    sensorNotes.push('GPU driver info: not available on this PC.');
  }

  const drives: DriveHealthDto[] = fsList
    .filter((d) => d.size > 0)
    .map((d) => {
      const totalGb = Number((d.size / (1024 * 1024 * 1024)).toFixed(1));
      const freeGb = Number((d.available / (1024 * 1024 * 1024)).toFixed(1));
      const usedPct = Number((((d.size - d.available) / d.size) * 100).toFixed(1));
      const drivePrefix = d.mount.trim().toLowerCase().slice(0, 2);
      return {
        mount: d.mount,
        fsType: d.type,
        totalGb,
        freeGb,
        usedPct,
        hasGames: gameDrives.has(drivePrefix),
      };
    });

  const ramTotalGb =
    mem && mem.total > 0 ? Number((mem.total / (1024 * 1024 * 1024)).toFixed(1)) : null;
  const ramUsedGb =
    mem && mem.total > 0 ? Number((mem.used / (1024 * 1024 * 1024)).toFixed(1)) : null;
  const ramUsedPct =
    mem && mem.total > 0 ? Number(((mem.used / mem.total) * 100).toFixed(1)) : null;

  return {
    capturedAt: new Date(nowMs).toISOString(),
    cpuModel,
    cpuLoadPct,
    cpuTempC,
    ramTotalGb,
    ramUsedGb,
    ramUsedPct,
    drives,
    gpus,
    activePowerPlan: activePlan?.name ?? null,
    gameModeLabel: gmDet.currentLabel,
    startupCount,
    sensorNotes,
  };
}
