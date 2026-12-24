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

export interface NotificationsState {
  toastsEnabled: RegValue;
}

const TOASTS_KEY: RegKeyTarget = {
  hive: 'HKCU',
  subKey: 'Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings',
  valueName: 'NOC_GLOBAL_SETTING_TOASTS_ENABLED',
};

const TARGET_STATE: NotificationsState = {
  toastsEnabled: {
    exists: true,
    type: 'REG_DWORD',
    data: '0',
  },
};

export const pauseNotificationsTweak: Tweak<NotificationsState> = {
  meta: {
    id: 'pause-notifications',
    name: 'Pause toast notifications',
    description:
      'Turns off Windows toast notifications during a Boost session and restores the previous state afterward.',
    risk: 'low',
    needsReboot: false,
    needsAdmin: false,
    registryPaths: [
      'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings\\NOC_GLOBAL_SETTING_TOASTS_ENABLED',
    ],
  },
  targetState: TARGET_STATE,

  async detect(exec?: ExecRunner): Promise<TweakDetection<NotificationsState>> {
    const val = await readRegistryValue(TOASTS_KEY, exec);
    const snapshot: NotificationsState = { toastsEnabled: val };
    const applied = val.exists && val.type === 'REG_DWORD' && val.data === '0';
    return {
      applied,
      supported: true,
      currentLabel: formatNotificationsState(snapshot),
      snapshot,
    };
  },

  async apply(exec?: ExecRunner): Promise<TweakActionOutcome<NotificationsState>> {
    const result = await writeRegistryValue(TOASTS_KEY, 'REG_DWORD', '0', exec);
    return {
      previous: { toastsEnabled: result.previous },
      applied: TARGET_STATE,
      liveApplied: true,
    };
  },

  async revert(previous: NotificationsState, exec?: ExecRunner): Promise<TweakRevertOutcome> {
    await restoreRegistryValue(TOASTS_KEY, previous.toastsEnabled, exec);
    return { liveApplied: true };
  },

  statesEqual(a: NotificationsState, b: NotificationsState): boolean {
    return regValuesEqual(a.toastsEnabled, b.toastsEnabled);
  },

  formatState: formatNotificationsState,
};

function formatNotificationsState(state: NotificationsState): string {
  const val = state.toastsEnabled;
  if (!val.exists) return 'Allowed (default)';
  if (val.data === '0') return 'Paused';
  if (val.data === '1') return 'Allowed';
  return `Value ${val.data ?? 'unknown'}`;
}
