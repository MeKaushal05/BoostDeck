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

export interface GameDvrState {
  gameDvrEnabled: RegValue;
  appCaptureEnabled: RegValue;
}

const GAME_DVR_KEY: RegKeyTarget = {
  hive: 'HKCU',
  subKey: 'System\\GameConfigStore',
  valueName: 'GameDVR_Enabled',
};

const APP_CAPTURE_KEY: RegKeyTarget = {
  hive: 'HKCU',
  subKey: 'Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR',
  valueName: 'AppCaptureEnabled',
};

const TARGET_STATE: GameDvrState = {
  gameDvrEnabled: { exists: true, type: 'REG_DWORD', data: '0' },
  appCaptureEnabled: { exists: true, type: 'REG_DWORD', data: '0' },
};

function formatGameDvrState(state: GameDvrState): string {
  const off1 = state.gameDvrEnabled.exists && state.gameDvrEnabled.data === '0';
  const off2 = state.appCaptureEnabled.exists && state.appCaptureEnabled.data === '0';
  if (off1 && off2) return 'Off';
  if (!state.gameDvrEnabled.exists && !state.appCaptureEnabled.exists) return 'Default (on)';
  return 'On';
}

export const gameDvrTweak: Tweak<GameDvrState> = {
  meta: {
    id: 'game-dvr',
    name: 'Turn off background game recording',
    description:
      'Turns off Xbox Game Bar background video capture (GameDVR) while keeping normal Windows functionality intact.',
    risk: 'low',
    needsReboot: false,
    needsAdmin: false,
    registryPaths: [
      'HKCU\\System\\GameConfigStore\\GameDVR_Enabled',
      'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR\\AppCaptureEnabled',
    ],
  },
  targetState: TARGET_STATE,

  async detect(exec?: ExecRunner): Promise<TweakDetection<GameDvrState>> {
    const [gameDvrEnabled, appCaptureEnabled] = await Promise.all([
      readRegistryValue(GAME_DVR_KEY, exec),
      readRegistryValue(APP_CAPTURE_KEY, exec),
    ]);
    const snapshot: GameDvrState = { gameDvrEnabled, appCaptureEnabled };
    const applied =
      gameDvrEnabled.exists &&
      gameDvrEnabled.data === '0' &&
      appCaptureEnabled.exists &&
      appCaptureEnabled.data === '0';
    return {
      applied,
      supported: true,
      currentLabel: formatGameDvrState(snapshot),
      snapshot,
    };
  },

  async apply(exec?: ExecRunner): Promise<TweakActionOutcome<GameDvrState>> {
    const r1 = await writeRegistryValue(GAME_DVR_KEY, 'REG_DWORD', '0', exec);
    const r2 = await writeRegistryValue(APP_CAPTURE_KEY, 'REG_DWORD', '0', exec);
    return {
      previous: { gameDvrEnabled: r1.previous, appCaptureEnabled: r2.previous },
      applied: TARGET_STATE,
      liveApplied: true,
    };
  },

  async revert(previous: GameDvrState, exec?: ExecRunner): Promise<TweakRevertOutcome> {
    await restoreRegistryValue(GAME_DVR_KEY, previous.gameDvrEnabled, exec);
    await restoreRegistryValue(APP_CAPTURE_KEY, previous.appCaptureEnabled, exec);
    return { liveApplied: true };
  },

  statesEqual(a: GameDvrState, b: GameDvrState): boolean {
    return (
      regValuesEqual(a.gameDvrEnabled, b.gameDvrEnabled) &&
      regValuesEqual(a.appCaptureEnabled, b.appCaptureEnabled)
    );
  },

  formatState: formatGameDvrState,
};
