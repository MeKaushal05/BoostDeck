export const IPC_CHANNELS = {
  APP_GET_VERSION: 'boostdeck:app:get-version',
  APP_GET_ELEVATION: 'boostdeck:app:get-elevation',
  APP_GET_ACCOUNT_CONTEXT: 'boostdeck:app:get-account-context',
  TWEAKS_LIST: 'boostdeck:tweaks:list',
  TWEAKS_APPLY: 'boostdeck:tweaks:apply',
  TWEAKS_REVERT: 'boostdeck:tweaks:revert',
  JOURNAL_LIST_PENDING: 'boostdeck:journal:list-pending',
  JOURNAL_REVERT_ALL: 'boostdeck:journal:revert-all',
  BG_LIST_PROCESSES: 'boostdeck:bg:list-processes',
  BG_GET_RULES: 'boostdeck:bg:get-rules',
  BG_SET_RULE: 'boostdeck:bg:set-rule',
  BG_SET_BULK_RULE: 'boostdeck:bg:set-bulk-rule',
  BG_SET_FORCE_CLOSE: 'boostdeck:bg:set-force-close',
  BG_PREVIEW_RULES: 'boostdeck:bg:preview-rules',
  BG_LIST_STARTUP: 'boostdeck:bg:list-startup',
  BG_TOGGLE_STARTUP: 'boostdeck:bg:toggle-startup',
  BG_LIST_SERVICES: 'boostdeck:bg:list-services',
  BG_REVERT_ENTRY: 'boostdeck:bg:revert-entry',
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
  kind: string;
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

export type ProcessCategory =
  | 'Game'
  | 'Launcher'
  | 'Overlay'
  | 'Browser'
  | 'Chat'
  | 'Cloud sync'
  | 'Updater'
  | 'System'
  | 'Other';

export type BackgroundRule = 'leave' | 'lower_priority' | 'close_reopen' | 'keep_off_startup';

export interface RunningProcessDto {
  exe: string;
  name: string;
  publisher: string;
  category: ProcessCategory;
  description: string;
  memoryMb: number;
  cpuPct: number;
  pid: number;
  pids: number[];
  instanceCount: number;
  threads: number;
  pathHint?: string;
  priorityClass?: string;
  locked: boolean;
  lockedReason?: string;
  rule: BackgroundRule;
  forceClose: boolean;
}

export interface BackgroundRuleEntryDto {
  rule: BackgroundRule;
  forceClose: boolean;
  displayName?: string;
  updatedAt: string;
}

export interface BackgroundRulePreviewItemDto {
  exe: string;
  name: string;
  rule: BackgroundRule;
  forceClose: boolean;
  pids: number[];
  estimatedMemoryMb: number;
  actionSummary: string;
}

export type SetRuleResultDto =
  | { status: 'saved'; exe: string; rule: BackgroundRule; forceClose: boolean }
  | { status: 'locked'; exe: string; message: string }
  | { status: 'error'; message: string };

export type SetBulkRuleResultDto =
  | {
      status: 'saved';
      updated: string[];
      skippedLocked: Array<{ exe: string; reason: string }>;
    }
  | { status: 'error'; message: string };

export interface StartupItemDto {
  id: string;
  kind: 'registry' | 'folder' | 'task';
  name: string;
  publisher: string;
  source: string;
  command: string;
  impact: 'Low' | 'Medium' | 'High';
  enabled: boolean;
  locked: boolean;
  lockedReason?: string;
  needsAdmin: boolean;
}

export type ToggleStartupResultDto =
  | { status: 'updated'; id: string; enabled: boolean; entryId: string }
  | { status: 'locked'; id: string; message: string }
  | { status: 'needs-admin'; id: string; message: string }
  | { status: 'account-mismatch'; message: string }
  | { status: 'error'; message: string };

export interface WindowsServiceDto {
  name: string;
  displayName: string;
  status: string;
  startup: string;
  explanation: string;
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
  background: {
    listProcesses: () => Promise<RunningProcessDto[]>;
    getRules: () => Promise<Record<string, BackgroundRuleEntryDto>>;
    setRule: (exe: string, rule: BackgroundRule, displayName?: string) => Promise<SetRuleResultDto>;
    setBulkRule: (exes: string[], rule: BackgroundRule) => Promise<SetBulkRuleResultDto>;
    setForceClose: (exe: string, forceClose: boolean) => Promise<SetRuleResultDto>;
    previewRules: () => Promise<BackgroundRulePreviewItemDto[]>;
    listStartup: () => Promise<StartupItemDto[]>;
    toggleStartup: (id: string, enabled: boolean) => Promise<ToggleStartupResultDto>;
    listServices: () => Promise<WindowsServiceDto[]>;
    revertEntry: (entryId: string) => Promise<RevertTweakResultDto>;
  };
  window: {
    minimize: () => Promise<void>;
    toggleMaximize: () => Promise<boolean>;
    close: () => Promise<void>;
    isMaximized: () => Promise<boolean>;
    onMaximizedChanged: (listener: (maximized: boolean) => void) => () => void;
  };
}
