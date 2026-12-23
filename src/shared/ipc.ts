export const IPC_CHANNELS = {
  APP_GET_VERSION: 'boostdeck:app:get-version',
  APP_GET_ELEVATION: 'boostdeck:app:get-elevation',
  APP_GET_ACCOUNT_CONTEXT: 'boostdeck:app:get-account-context',
  TWEAKS_LIST: 'boostdeck:tweaks:list',
  TWEAKS_APPLY: 'boostdeck:tweaks:apply',
  TWEAKS_REVERT: 'boostdeck:tweaks:revert',
  JOURNAL_LIST_PENDING: 'boostdeck:journal:list-pending',
  JOURNAL_REVERT_ALL: 'boostdeck:journal:revert-all',
  WINDOW_MINIMIZE: 'boostdeck:window:minimize',
  WINDOW_TOGGLE_MAXIMIZE: 'boostdeck:window:toggle-maximize',
  WINDOW_CLOSE: 'boostdeck:window:close',
  WINDOW_IS_MAXIMIZED: 'boostdeck:window:is-maximized',
  WINDOW_MAXIMIZED_CHANGED: 'boostdeck:window:maximized-changed',
} as const;

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];

export interface AppVersionInfo {
  version: string;
  electron: string;
  chrome: string;
  node: string;
  platform: string;
}

export interface ElevationStatus {
  isAdmin: boolean;
  checkedBy: 'windows-net-session' | 'windows-powershell' | 'posix-uid' | 'unknown';
  detail?: string;
}

export interface AccountContextDto {
  currentUser: string;
  interactiveUsers: string[];
  mismatch: boolean;
  reason?: string;
}

export type TweakIdDto = 'game-mode' | 'pointer-precision';

export interface TweakDto {
  meta: {
    id: TweakIdDto;
    name: string;
    description: string;
    risk: 'low' | 'medium' | 'high';
    needsReboot: boolean;
    needsAdmin: boolean;
    registryPaths: readonly string[];
  };
  applied: boolean;
  supported: boolean;
  currentLabel: string;
  pendingEntryId: string | null;
}

export interface PendingJournalItemDto {
  id: string;
  subjectId: string;
  label: string;
  timestamp: string;
  status: 'pending' | 'failed';
  lastError?: string;
}

export interface JournalPendingDto {
  items: PendingJournalItemDto[];
  recoveredFromCorruptFile?: string;
}

export type ApplyTweakResultDto =
  | { status: 'applied'; entryId: string; liveApplied: boolean; note?: string }
  | { status: 'already-applied'; message: string }
  | { status: 'account-mismatch'; message: string }
  | { status: 'error'; message: string };

export type RevertTweakResultDto =
  | { status: 'reverted'; entryId: string; liveApplied: boolean; note?: string }
  | { status: 'already-reverted'; entryId: string; message?: string; note?: string }
  | {
      status: 'conflict';
      entryId: string;
      tweakName: string;
      message: string;
      currentLabel: string;
      expectedAppliedLabel: string;
      previousLabel: string;
    }
  | { status: 'account-mismatch'; message: string }
  | { status: 'error'; message: string };

export interface RevertAllResultDto {
  reverted: string[];
  conflicts: Array<Extract<RevertTweakResultDto, { status: 'conflict' }>>;
  failed: Array<{ id: string; error: string }>;
  accountMismatch?: string;
}

export interface BoostDeckApi {
  app: {
    getVersion: () => Promise<AppVersionInfo>;
    getElevationStatus: () => Promise<ElevationStatus>;
    getAccountContext: () => Promise<AccountContextDto>;
  };
  tweaks: {
    list: () => Promise<TweakDto[]>;
    apply: (id: TweakIdDto) => Promise<ApplyTweakResultDto>;
    revert: (entryId: string, options?: { force?: boolean }) => Promise<RevertTweakResultDto>;
  };
  journal: {
    listPending: () => Promise<JournalPendingDto>;
    revertAll: (options?: { force?: boolean }) => Promise<RevertAllResultDto>;
  };
  window: {
    minimize: () => Promise<void>;
    toggleMaximize: () => Promise<boolean>;
    close: () => Promise<void>;
    isMaximized: () => Promise<boolean>;
    onMaximizedChanged: (listener: (maximized: boolean) => void) => () => void;
  };
}
