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

export interface GameBarShortcutState {
  useNexus: RegValue;
}

const NEXUS_KEY: RegKeyTarget = {
  hive: 'HKCU',
  subKey: 'Software\\Microsoft\\GameBar',
  valueName: 'UseNexusForGameBarEnabled',
};

const TARGET_STATE: GameBarShortcutState = {
  useNexus: { exists: true, type: 'REG_DWORD', data: '0' },
};

function formatState(state: GameBarShortcutState): string {
  if (!state.useNexus.exists) return 'Default (on)';
  if (state.useNexus.data === '0') return 'Off';
  if (state.useNexus.data === '1') return 'On';
  return `Value ${state.useNexus.data ?? 'unknown'}`;
}

export const gameBarShortcutTweak: Tweak<GameBarShortcutState> = {
  meta: {
    id: 'game-bar-shortcut',
    name: 'Disable controller Game Bar shortcut',
    description:
      'Stops the Xbox button on a controller from accidentally opening Game Bar mid-match. Reversible under HKCU.',
    risk: 'low',
    needsReboot: false,
    needsAdmin: false,
    registryPaths: ['HKCU\\Software\\Microsoft\\GameBar\\UseNexusForGameBarEnabled'],
  },
  targetState: TARGET_STATE,

  async detect(exec?: ExecRunner): Promise<TweakDetection<GameBarShortcutState>> {
    const val = await readRegistryValue(NEXUS_KEY, exec);
    const snapshot: GameBarShortcutState = { useNexus: val };
    const applied = val.exists && val.type === 'REG_DWORD' && val.data === '0';
    return {
      applied,
      supported: true,
      currentLabel: formatState(snapshot),
      snapshot,
    };
  },

  async apply(exec?: ExecRunner): Promise<TweakActionOutcome<GameBarShortcutState>> {
    const result = await writeRegistryValue(NEXUS_KEY, 'REG_DWORD', '0', exec);
    return {
      previous: { useNexus: result.previous },
      applied: TARGET_STATE,
      liveApplied: true,
    };
  },

  async revert(previous: GameBarShortcutState, exec?: ExecRunner): Promise<TweakRevertOutcome> {
    await restoreRegistryValue(NEXUS_KEY, previous.useNexus, exec);
    return { liveApplied: true };
  },

  statesEqual(a: GameBarShortcutState, b: GameBarShortcutState): boolean {
    return regValuesEqual(a.useNexus, b.useNexus);
  },

  formatState,
};
