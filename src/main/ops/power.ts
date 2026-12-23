import { runExec, type ExecRunner } from './exec';

export interface PowerPlan {
  guid: string;
  name: string;
  active: boolean;
}

const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PLAN_LINE_RE =
  /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\s+\(([^)]+)\)(\s*\*?)?/i;

export function parsePowerPlansOutput(stdout: string): PowerPlan[] {
  const plans: PowerPlan[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const match = line.match(PLAN_LINE_RE);
    if (!match) continue;
    plans.push({
      guid: match[1].toLowerCase(),
      name: match[2].trim(),
      active: (match[3] ?? '').includes('*'),
    });
  }
  return plans;
}

export async function listPowerPlans(exec: ExecRunner = runExec): Promise<PowerPlan[]> {
  const res = await exec('powercfg.exe', ['/list']);
  if (res.dryRun) return [];
  return parsePowerPlansOutput(res.stdout);
}

export async function getActivePowerPlan(exec: ExecRunner = runExec): Promise<PowerPlan | null> {
  const plans = await listPowerPlans(exec);
  return plans.find((p) => p.active) ?? null;
}

export async function setActivePowerPlan(
  guid: string,
  exec: ExecRunner = runExec,
): Promise<{ previousGuid: string | null; activeGuid: string; dryRun: boolean }> {
  if (typeof guid !== 'string' || !GUID_RE.test(guid)) {
    throw new Error(`Invalid power plan GUID: ${String(guid)}`);
  }
  const activeBefore = await getActivePowerPlan(exec);
  const targetGuid = guid.toLowerCase();
  const res = await exec('powercfg.exe', ['/setactive', targetGuid]);
  return {
    previousGuid: activeBefore ? activeBefore.guid : null,
    activeGuid: targetGuid,
    dryRun: res.dryRun,
  };
}
