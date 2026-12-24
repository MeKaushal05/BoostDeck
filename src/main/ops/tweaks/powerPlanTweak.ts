import {
  MICROSOFT_HIGH_PERFORMANCE_GUID,
  MICROSOFT_ULTIMATE_PERFORMANCE_GUID,
} from '../boost/boostEngine';
import type { ExecRunner } from '../exec';
import { listPowerPlans, setActivePowerPlan } from '../power';
import type { Tweak, TweakActionOutcome, TweakDetection, TweakRevertOutcome } from './types';

export interface PowerPlanTweakState {
  guid: string;
  name: string;
}

const TARGET_FALLBACK: PowerPlanTweakState = {
  guid: MICROSOFT_HIGH_PERFORMANCE_GUID,
  name: 'High performance',
};

function findBuiltInPerfPlan(plans: readonly { guid: string; name: string; active: boolean }[]) {
  const ult = plans.find((p) => p.guid.toLowerCase() === MICROSOFT_ULTIMATE_PERFORMANCE_GUID);
  if (ult) return ult;
  return plans.find((p) => p.guid.toLowerCase() === MICROSOFT_HIGH_PERFORMANCE_GUID) ?? null;
}

export const powerPlanTweak: Tweak<PowerPlanTweakState> = {
  meta: {
    id: 'power-plan',
    name: 'High / Ultimate Performance power plan',
    description:
      'Switches to Microsoft’s built-in Ultimate or High performance GUID when available. Never matches plans by name.',
    risk: 'low',
    needsReboot: false,
    needsAdmin: false,
    registryPaths: ['powercfg /setactive <built-in Microsoft GUID>'],
  },
  targetState: TARGET_FALLBACK,

  async resolveTarget(exec?: ExecRunner): Promise<PowerPlanTweakState> {
    const plans = await listPowerPlans(exec);
    const target = findBuiltInPerfPlan(plans);
    if (!target) {
      throw new Error('No built-in Microsoft High or Ultimate Performance plan exists on this PC.');
    }
    return { guid: target.guid.toLowerCase(), name: target.name };
  },

  async detect(exec?: ExecRunner): Promise<TweakDetection<PowerPlanTweakState>> {
    const plans = await listPowerPlans(exec).catch(() => []);
    const active = plans.find((p) => p.active);
    const target = findBuiltInPerfPlan(plans);
    const snapshot: PowerPlanTweakState = active
      ? { guid: active.guid.toLowerCase(), name: active.name }
      : { guid: '', name: 'Unknown' };
    if (!target) {
      return {
        applied: false,
        supported: false,
        currentLabel: active ? `${active.name} (no built-in perf plan)` : 'Not available',
        snapshot,
      };
    }
    const applied = Boolean(active && active.guid.toLowerCase() === target.guid.toLowerCase());
    return {
      applied,
      supported: true,
      currentLabel: active ? active.name : 'Unknown',
      snapshot,
    };
  },

  async apply(exec?: ExecRunner): Promise<TweakActionOutcome<PowerPlanTweakState>> {
    const plans = await listPowerPlans(exec);
    const active = plans.find((p) => p.active);
    const target = findBuiltInPerfPlan(plans);
    if (!target) {
      throw new Error('No built-in Microsoft High or Ultimate Performance plan exists on this PC.');
    }
    if (!active) {
      throw new Error('Unable to detect the currently active power plan before switching.');
    }
    await setActivePowerPlan(target.guid, exec);
    return {
      previous: { guid: active.guid.toLowerCase(), name: active.name },
      applied: { guid: target.guid.toLowerCase(), name: target.name },
      liveApplied: true,
      note: `Switched from ${active.name} to ${target.name}.`,
    };
  },

  async revert(previous: PowerPlanTweakState, exec?: ExecRunner): Promise<TweakRevertOutcome> {
    if (!previous.guid) {
      throw new Error('Previous power plan GUID is missing from journal snapshot.');
    }
    await setActivePowerPlan(previous.guid, exec);
    return { liveApplied: true, note: `Restored ${previous.name}.` };
  },

  statesEqual(a: PowerPlanTweakState, b: PowerPlanTweakState): boolean {
    return a.guid.toLowerCase() === b.guid.toLowerCase();
  },

  formatState(state: PowerPlanTweakState): string {
    return state.name ? `${state.name}` : state.guid || 'Unknown';
  },
};
