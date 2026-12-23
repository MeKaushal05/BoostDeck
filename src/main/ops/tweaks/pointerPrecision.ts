import { runInternalPowerShell, type ExecRunner } from '../exec';
import {
  readRegistryValue,
  regValuesEqual,
  restoreRegistryValue,
  writeRegistryValue,
  type RegKeyTarget,
  type RegValue,
} from '../registry';
import type { Tweak, TweakActionOutcome, TweakDetection, TweakRevertOutcome } from './types';

export interface PointerPrecisionState {
  mouseSpeed: RegValue;
  mouseThreshold1: RegValue;
  mouseThreshold2: RegValue;
}

const MOUSE_SUBKEY = 'Control Panel\\Mouse';

const SPEED_KEY: RegKeyTarget = { hive: 'HKCU', subKey: MOUSE_SUBKEY, valueName: 'MouseSpeed' };
const THRESHOLD1_KEY: RegKeyTarget = {
  hive: 'HKCU',
  subKey: MOUSE_SUBKEY,
  valueName: 'MouseThreshold1',
};
const THRESHOLD2_KEY: RegKeyTarget = {
  hive: 'HKCU',
  subKey: MOUSE_SUBKEY,
  valueName: 'MouseThreshold2',
};

const TARGET_STATE: PointerPrecisionState = {
  mouseSpeed: { exists: true, type: 'REG_SZ', data: '0' },
  mouseThreshold1: { exists: true, type: 'REG_SZ', data: '0' },
  mouseThreshold2: { exists: true, type: 'REG_SZ', data: '0' },
};

const SIGN_OUT_NOTE = 'Saved to registry; takes effect after sign-out.';

async function applyMouseSettingsLive(exec?: ExecRunner): Promise<boolean> {
  try {
    const res = await runInternalPowerShell('applyMouseSettings', { timeoutMs: 10_000 }, exec);
    if (res.dryRun) return true;
    return res.exitCode === 0 && res.stdout.includes('SPI_SETMOUSE_OK');
  } catch {
    return false;
  }
}

function formatPointerState(state: PointerPrecisionState): string {
  if (
    state.mouseSpeed.exists &&
    state.mouseSpeed.data === '0' &&
    state.mouseThreshold1.data === '0' &&
    state.mouseThreshold2.data === '0'
  ) {
    return 'Off (raw linear motion)';
  }
  const spd = state.mouseSpeed.exists ? (state.mouseSpeed.data ?? '?') : 'unset';
  const t1 = state.mouseThreshold1.exists ? (state.mouseThreshold1.data ?? '?') : 'unset';
  const t2 = state.mouseThreshold2.exists ? (state.mouseThreshold2.data ?? '?') : 'unset';
  if (state.mouseSpeed.data === '1') {
    return `On (${spd} / ${t1} / ${t2})`;
  }
  return `Custom (${spd} / ${t1} / ${t2})`;
}

export const pointerPrecisionTweak: Tweak<PointerPrecisionState> = {
  meta: {
    id: 'pointer-precision',
    name: 'Enhance pointer precision off',
    description:
      'Turns off Windows mouse acceleration so pointer movement matches physical hand speed 1:1.',
    risk: 'low',
    needsReboot: false,
    needsAdmin: false,
    registryPaths: [
      'HKCU\\Control Panel\\Mouse\\MouseSpeed',
      'HKCU\\Control Panel\\Mouse\\MouseThreshold1',
      'HKCU\\Control Panel\\Mouse\\MouseThreshold2',
    ],
  },
  targetState: TARGET_STATE,

  async detect(exec?: ExecRunner): Promise<TweakDetection<PointerPrecisionState>> {
    const [mouseSpeed, mouseThreshold1, mouseThreshold2] = await Promise.all([
      readRegistryValue(SPEED_KEY, exec),
      readRegistryValue(THRESHOLD1_KEY, exec),
      readRegistryValue(THRESHOLD2_KEY, exec),
    ]);
    const snapshot: PointerPrecisionState = { mouseSpeed, mouseThreshold1, mouseThreshold2 };
    const applied =
      mouseSpeed.exists &&
      mouseSpeed.data === '0' &&
      mouseThreshold1.exists &&
      mouseThreshold1.data === '0' &&
      mouseThreshold2.exists &&
      mouseThreshold2.data === '0';

    return {
      applied,
      supported: true,
      currentLabel: formatPointerState(snapshot),
      snapshot,
    };
  },

  async apply(exec?: ExecRunner): Promise<TweakActionOutcome<PointerPrecisionState>> {
    const speedRes = await writeRegistryValue(SPEED_KEY, 'REG_SZ', '0', exec);
    const t1Res = await writeRegistryValue(THRESHOLD1_KEY, 'REG_SZ', '0', exec);
    const t2Res = await writeRegistryValue(THRESHOLD2_KEY, 'REG_SZ', '0', exec);

    const liveApplied = await applyMouseSettingsLive(exec);
    return {
      previous: {
        mouseSpeed: speedRes.previous,
        mouseThreshold1: t1Res.previous,
        mouseThreshold2: t2Res.previous,
      },
      applied: TARGET_STATE,
      liveApplied,
      note: liveApplied ? 'Applied live.' : SIGN_OUT_NOTE,
    };
  },

  async revert(previous: PointerPrecisionState, exec?: ExecRunner): Promise<TweakRevertOutcome> {
    await restoreRegistryValue(SPEED_KEY, previous.mouseSpeed, exec);
    await restoreRegistryValue(THRESHOLD1_KEY, previous.mouseThreshold1, exec);
    await restoreRegistryValue(THRESHOLD2_KEY, previous.mouseThreshold2, exec);

    const liveApplied = await applyMouseSettingsLive(exec);
    return {
      liveApplied,
      note: liveApplied ? 'Restored live.' : SIGN_OUT_NOTE,
    };
  },

  statesEqual(a: PointerPrecisionState, b: PointerPrecisionState): boolean {
    return (
      regValuesEqual(a.mouseSpeed, b.mouseSpeed) &&
      regValuesEqual(a.mouseThreshold1, b.mouseThreshold1) &&
      regValuesEqual(a.mouseThreshold2, b.mouseThreshold2)
    );
  },

  formatState: formatPointerState,
};
