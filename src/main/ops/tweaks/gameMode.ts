import {
  readRegistryValue,
  regValuesEqual,
  restoreRegistryValue,
  writeRegistryValue,
  type RegKeyTarget,
  type RegValue,
} from '../registry';
import type { ExecRunner } from '../exec';
import type { Tweak, TweakActionOutcome, TweakDetection, TweakRevertOutcome } from './types';

export interface GameModeState {
  autoGameModeEnabled: RegValue;
}

const GAME_MODE_KEY: RegKeyTarget = {
  hive: 'HKCU',
  subKey: 'Software\\Microsoft\\GameBar',
  valueName: 'AutoGameModeEnabled',
};

const TARGET_STATE: GameModeState = {
  autoGameModeEnabled: {
    exists: true,
    type: 'REG_DWORD',
    data: '1',
  },
};

export const gameModeTweak: Tweak<GameModeState> = {
  meta: {
    id: 'game-mode',
    name: 'Windows Game Mode',
    description:
      'Turns on Windows Game Mode so background Windows Update restarts and notifications stay quieter during play.',
    risk: 'low',
    needsReboot: false,
    needsAdmin: false,
    registryPaths: ['HKCU\\Software\\Microsoft\\GameBar\\AutoGameModeEnabled'],
  },
  targetState: TARGET_STATE,

  async detect(exec?: ExecRunner): Promise<TweakDetection<GameModeState>> {
    const val = await readRegistryValue(GAME_MODE_KEY, exec);
    const snapshot: GameModeState = { autoGameModeEnabled: val };
    const applied = val.exists && val.type === 'REG_DWORD' && val.data === '1';
    return {
      applied,
      supported: true,
      currentLabel: formatGameModeState(snapshot),
      snapshot,
    };
  },

  async apply(exec?: ExecRunner): Promise<TweakActionOutcome<GameModeState>> {
    const result = await writeRegistryValue(GAME_MODE_KEY, 'REG_DWORD', '1', exec);
    return {
      previous: { autoGameModeEnabled: result.previous },
      applied: TARGET_STATE,
      liveApplied: true,
    };
  },

  async revert(previous: GameModeState, exec?: ExecRunner): Promise<TweakRevertOutcome> {
    await restoreRegistryValue(GAME_MODE_KEY, previous.autoGameModeEnabled, exec);
    return { liveApplied: true };
  },

  statesEqual(a: GameModeState, b: GameModeState): boolean {
    return regValuesEqual(a.autoGameModeEnabled, b.autoGameModeEnabled);
  },

  formatState: formatGameModeState,
};

function formatGameModeState(state: GameModeState): string {
  const val = state.autoGameModeEnabled;
  if (!val.exists) return 'Not set (default)';
  if (val.data === '1') return 'Enabled';
  if (val.data === '0') return 'Disabled';
  return `Value ${val.data ?? 'unknown'}`;
}
