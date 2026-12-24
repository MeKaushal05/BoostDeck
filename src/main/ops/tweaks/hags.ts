import type { ExecRunner } from '../exec';
import {
  readRegistryValue,
  regValuesEqual,
  restoreRegistryValue,
  writeRegistryValue,
  type RegKeyTarget,
  type RegValue,
} from '../registry';
import type { Tweak, TweakActionOutcome, TweakDetection, TweakRevertOutcome } from './types';

export interface HagsState {
  hwSchMode: RegValue;
}

const HAGS_KEY: RegKeyTarget = {
  hive: 'HKLM',
  subKey: 'SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers',
  valueName: 'HwSchMode',
};

const TARGET_STATE: HagsState = {
  hwSchMode: { exists: true, type: 'REG_DWORD', data: '2' },
};

function formatHagsState(state: HagsState): string {
  if (!state.hwSchMode.exists) return 'Not available on this PC';
  if (state.hwSchMode.data === '2') return 'Enabled';
  if (state.hwSchMode.data === '1') return 'Disabled';
  return `Value ${state.hwSchMode.data ?? 'unknown'}`;
}

export const hagsTweak: Tweak<HagsState> = {
  meta: {
    id: 'hags',
    name: 'Hardware-accelerated GPU scheduling',
    description:
      'Lets supported GPUs manage their own VRAM scheduling to reduce CPU overhead. Requires Administrator and a Windows restart.',
    risk: 'medium',
    needsReboot: true,
    needsAdmin: true,
    registryPaths: ['HKLM\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers\\HwSchMode'],
  },
  targetState: TARGET_STATE,

  async detect(exec?: ExecRunner): Promise<TweakDetection<HagsState>> {
    const val = await readRegistryValue(HAGS_KEY, exec);
    const snapshot: HagsState = { hwSchMode: val };
    const supported = val.exists;
    const applied = val.exists && val.type === 'REG_DWORD' && val.data === '2';
    return {
      applied,
      supported,
      currentLabel: formatHagsState(snapshot),
      snapshot,
    };
  },

  async apply(exec?: ExecRunner): Promise<TweakActionOutcome<HagsState>> {
    const result = await writeRegistryValue(HAGS_KEY, 'REG_DWORD', '2', exec);
    return {
      previous: { hwSchMode: result.previous },
      applied: TARGET_STATE,
      liveApplied: false,
      note: 'Saved to registry; restart Windows to take effect.',
    };
  },

  async revert(previous: HagsState, exec?: ExecRunner): Promise<TweakRevertOutcome> {
    await restoreRegistryValue(HAGS_KEY, previous.hwSchMode, exec);
    return {
      liveApplied: false,
      note: 'Restored in registry; restart Windows to take effect.',
    };
  },

  statesEqual(a: HagsState, b: HagsState): boolean {
    return regValuesEqual(a.hwSchMode, b.hwSchMode);
  },

  formatState: formatHagsState,
};
