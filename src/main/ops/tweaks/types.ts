import type { ExecRunner } from '../exec';

export type TweakRisk = 'low' | 'medium' | 'high';
export type TweakId =
  | 'game-mode'
  | 'pointer-precision'
  | 'pause-notifications'
  | 'hags'
  | 'game-dvr'
  | 'game-bar-shortcut'
  | 'power-plan';

export interface TweakMeta {
  id: TweakId;
  name: string;
  description: string;
  risk: TweakRisk;
  needsReboot: boolean;
  needsAdmin: boolean;
  registryPaths: readonly string[];
}

export interface TweakDetection<TState = unknown> {
  applied: boolean;
  supported: boolean;
  currentLabel: string;
  snapshot: TState;
}

export interface TweakActionOutcome<TState = unknown> {
  previous: TState;
  applied: TState;
  liveApplied: boolean;
  note?: string;
}

export interface TweakRevertOutcome {
  liveApplied: boolean;
  note?: string;
}

export interface Tweak<TState = unknown> {
  meta: TweakMeta;
  /** Target state written by `apply()`. Stored in the journal before modifying Windows. */
  targetState: TTargetOrDefault<TState>;
  /** Optional dynamic target resolver (e.g., Ultimate vs High power plan GUID). */
  resolveTarget?(exec?: ExecRunner): Promise<TState>;
  detect(exec?: ExecRunner): Promise<TweakDetection<TState>>;
  apply(exec?: ExecRunner): Promise<TweakActionOutcome<TState>>;
  revert(previous: TState, exec?: ExecRunner): Promise<TweakRevertOutcome>;
  statesEqual(a: TState, b: TState): boolean;
  formatState(state: TState): string;
}

type TTargetOrDefault<TState> = TState;
