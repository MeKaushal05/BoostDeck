export const IPC_CHANNELS = {
  APP_GET_VERSION: 'boostdeck:app:get-version',
  APP_GET_ELEVATION: 'boostdeck:app:get-elevation',
  APP_GET_ACCOUNT_CONTEXT: 'boostdeck:app:get-account-context',
  TWEAKS_LIST: 'boostdeck:tweaks:list',
  TWEAKS_APPLY: 'boostdeck:tweaks:apply',
  TWEAKS_REVERT: 'boostdeck:tweaks:revert',
  JOURNAL_LIST_PENDING: 'boostdeck:journal:list-pending',
  JOURNAL_LIST_ALL: 'boostdeck:journal:list-all',
  JOURNAL_REVERT_ALL: 'boostdeck:journal:revert-all',
  SETTINGS_GET: 'boostdeck:settings:get',
  SETTINGS_UPDATE: 'boostdeck:settings:update',
  RESTORE_POINT_CREATE: 'boostdeck:restorepoint:create',
  VAULT_LOAD: 'boostdeck:vault:load',
  VAULT_PICK_FOLDER: 'boostdeck:vault:pick-folder',
  VAULT_SET_DEST: 'boostdeck:vault:set-dest',
  VAULT_ADD_SOURCE: 'boostdeck:vault:add-source',
  VAULT_REMOVE_SOURCE: 'boostdeck:vault:remove-source',
  VAULT_BACKUP: 'boostdeck:vault:backup',
  VAULT_PREVIEW_RESTORE: 'boostdeck:vault:preview-restore',
  VAULT_EXECUTE_RESTORE: 'boostdeck:vault:execute-restore',
  STORAGE_SCAN: 'boostdeck:storage:scan',
  STORAGE_UNINSTALL: 'boostdeck:storage:uninstall',
  ARCADE_LOAD: 'boostdeck:arcade:load',
  ARCADE_SAVE: 'boostdeck:arcade:save',
  DISCOVER_FETCH: 'boostdeck:discover:fetch',
  DISCOVER_OPEN_URL: 'boostdeck:discover:open-url',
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
  BOOST_GET_STATUS: 'boostdeck:boost:get-status',
  BOOST_GET_TELEMETRY: 'boostdeck:boost:get-telemetry',
  BOOST_APPLY: 'boostdeck:boost:apply',
  BOOST_RESTORE: 'boostdeck:boost:restore',
  BOOST_UPDATE_SETTINGS: 'boostdeck:boost:update-settings',
  BOOST_UPDATE_CHECKLIST: 'boostdeck:boost:update-checklist',
  CLEAN_SCAN: 'boostdeck:clean:scan',
  CLEAN_EXECUTE: 'boostdeck:clean:execute',
  CLEAN_GET_LOG: 'boostdeck:clean:get-log',
  GAMES_DETECT: 'boostdeck:games:detect',
  GAMES_PICK_EXE: 'boostdeck:games:pick-exe',
  GAMES_ADD_MANUAL: 'boostdeck:games:add-manual',
  GAMES_REMOVE_MANUAL: 'boostdeck:games:remove-manual',
  GAMES_UPDATE_PROFILE: 'boostdeck:games:update-profile',
  GAMES_SET_HIDDEN: 'boostdeck:games:set-hidden',
  GAMES_SAVE_ORDER: 'boostdeck:games:save-order',
  GAMES_OPEN_FOLDER: 'boostdeck:games:open-folder',
  GAMES_VERIFY_FILES: 'boostdeck:games:verify-files',
  GAMES_LAUNCH: 'boostdeck:games:launch',
  PRIORITY_LIST_SAVED: 'boostdeck:priority:list-saved',
  PRIORITY_SET_PERMANENT: 'boostdeck:priority:set-permanent',
  PRIORITY_REMOVE_PERMANENT: 'boostdeck:priority:remove-permanent',
  PRIORITY_SMART_BALANCE_RUN: 'boostdeck:priority:smart-balance-run',
  FIXER_LIST_RECIPES: 'boostdeck:fixer:list-recipes',
  FIXER_RUN_RECIPE: 'boostdeck:fixer:run-recipe',
  FIXER_REVERT_ENTRY: 'boostdeck:fixer:revert-entry',
  DIAG_HEALTH: 'boostdeck:diag:health',
  DIAG_GET_NETWORK_PREFS: 'boostdeck:diag:get-network-prefs',
  DIAG_SAVE_NETWORK_PREFS: 'boostdeck:diag:save-network-prefs',
  DIAG_PING_HOST: 'boostdeck:diag:ping-host',
  DIAG_OPEN_STATUS_URL: 'boostdeck:diag:open-status-url',
  DIAG_GET_CONNECTIONS: 'boostdeck:diag:get-connections',
  DIAG_FLUSH_DNS: 'boostdeck:diag:flush-dns',
  DIAG_RESET_WINSOCK: 'boostdeck:diag:reset-winsock',
  WINDOW_MINIMIZE: 'boostdeck:window:minimize',
  WINDOW_TOGGLE_MAXIMIZE: 'boostdeck:window:toggle-maximize',
  WINDOW_CLOSE: 'boostdeck:window:close',
  WINDOW_IS_MAXIMIZED: 'boostdeck:window:is-maximized',
  WINDOW_MAXIMIZED_CHANGED: 'boostdeck:window:maximized-changed',
  WINDOW_VISIBILITY_CHANGED: 'boostdeck:window:visibility-changed',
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

export type TweakIdDto =
  | 'game-mode'
  | 'pointer-precision'
  | 'pause-notifications'
  | 'hags'
  | 'game-dvr'
  | 'game-bar-shortcut'
  | 'power-plan';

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

export interface JournalAllItemDto {
  id: string;
  kind: string;
  subjectId: string;
  label: string;
  timestamp: string;
  status: 'pending' | 'reverted' | 'failed' | 'expired';
  revertedAt?: string;
  expiredReason?: string;
  lastError?: string;
}

export interface RestorePointResultDto {
  status:
    'created' | 'dry-run' | 'needs-admin' | 'protection-disabled' | 'frequency-limited' | 'failed';
  description: string;
  message: string;
  detail?: string;
}

export interface VaultBackupSummaryDto {
  backupId: string;
  label: string;
  backupDir: string;
  createdAt: string;
  sourceHint: string;
  fileCount: number;
  totalBytes: number;
  inCloudFolder: boolean;
}

export interface VaultStoreDto {
  schemaVersion: 1;
  destinationRoot: string | null;
  savedSources: Array<{ id: string; label: string; sourcePath: string }>;
  backups: VaultBackupSummaryDto[];
}

export interface VaultRestorePreviewItemDto {
  relativePath: string;
  status: 'new' | 'overwrite' | 'missing-in-backup' | 'checksum-mismatch';
  backupSize: number;
  existingSize?: number;
  sha256: string;
}

export interface VaultRestorePreviewDto {
  backupId: string;
  backupDir: string;
  targetDir: string;
  items: VaultRestorePreviewItemDto[];
  newCount: number;
  overwriteCount: number;
  invalidCount: number;
  totalBytes: number;
  canRestore: boolean;
  cloudWarning?: string;
}

export interface GameStorageEntryDto {
  id: string;
  name: string;
  launcher: GameLauncherIdDto;
  installDir: string;
  sizeBytes: number;
  fileCount: number;
  skippedCount: number;
  lastPlayedIso: string | null;
  uninstallUri: string | null;
  uninstallMethod: 'steam-uri' | 'windows-apps';
}

export interface ArcadeSaveStateDto {
  schemaVersion: 1;
  credits: number;
  totalEarned: number;
  tuneClicks: number;
  parts: Record<string, number>;
  dailyDate: string;
  dailyTunes: number;
  achievements: string[];
}

export interface DiscoverEntryDto {
  id: string;
  title: string;
  summary: string;
  releaseDate: string;
  url: string;
}

export interface DiscoverFeedDto {
  schemaVersion: 1;
  updatedAt: string;
  entries: DiscoverEntryDto[];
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

export interface ProcessIdentityDto {
  pid: number;
  exe: string;
  executablePath?: string;
  startTimeTicks?: string;
}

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
  identities: ProcessIdentityDto[];
  hasWindow: boolean;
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

export interface BoostChecklistPrefsDto {
  powerPlan: boolean;
  preferredPowerPlanGuid: string | null;
  gameMode: boolean;
  pauseNotifications: boolean;
  trimMemory: boolean;
  trimMemoryExes: string[];
  applyBackgroundRules: boolean;
}

export interface BoostSettingsDto {
  schemaVersion: 1;
  checklist: BoostChecklistPrefsDto;
  autoBoostEnabled: boolean;
  smartSuggestionsEnabled: boolean;
  minimizeToTray: boolean;
}

export interface PowerPlanOptionDto {
  guid: string;
  name: string;
  active: boolean;
  score: number;
}

export interface BoostMemoryBreakdownDto {
  totalGb: number;
  freeGb: number;
  osGb: number;
  gameGb: number;
  bgGb: number;
}

export interface BoostSessionSnapshotDto {
  capturedAt: string;
  memory: BoostMemoryBreakdownDto;
  bgAppCount: number;
  cpuPct: number;
  activeGames: string[];
}

export interface BoostChecklistItemDto {
  id: 'power' | 'gamemode' | 'notifications' | 'memory' | 'rules';
  label: string;
  before: string;
  after: string;
  enabled: boolean;
  note?: string;
}

export interface BoostTrimCandidateDto {
  exe: string;
  name: string;
  memoryMb: number;
  ticked: boolean;
}

export interface BoostStatusDto {
  mode: 'idle' | 'applying' | 'active';
  startedAt: string | null;
  trigger: 'manual' | 'auto-game' | null;
  before: BoostSessionSnapshotDto;
  after: BoostSessionSnapshotDto | null;
  current: BoostSessionSnapshotDto;
  checklist: BoostChecklistItemDto[];
  settings: BoostSettingsDto;
  powerPlans: PowerPlanOptionDto[];
  pendingJournalCount: number;
  trimCandidates: BoostTrimCandidateDto[];
}

export interface BoostTelemetryDto {
  cpuPct: number;
  ramUsedPct: number;
  freeGb: number;
  totalGb: number;
}

export type BoostApplyResultDto =
  | { status: 'active'; boost: BoostStatusDto; notes: string[]; errors: string[] }
  | { status: 'already-active'; message: string }
  | { status: 'account-mismatch'; message: string }
  | { status: 'error'; message: string };

export type BoostRestoreResultDto =
  | {
      status: 'restored';
      revertedCount: number;
      conflictCount: number;
      failedCount: number;
      errors: string[];
      boost: BoostStatusDto;
    }
  | { status: 'account-mismatch'; message: string };

export interface CleanSkippedMixedFolderDto {
  path: string;
  reason: string;
}

export interface CleanPreviewCleanerDto {
  id: string;
  name: string;
  group: 'Windows' | 'GPU Shader' | 'Launcher' | 'Gaming App';
  description: string;
  rebuildNote: string;
  risk: 'low' | 'medium' | 'high';
  minAgeDays: number;
  verifiedOnMachine: boolean;
  status: 'ready' | 'empty' | 'all-recent' | 'not-found' | 'blocked-running' | 'skipped';
  blockedByProcess: string | null;
  roots: string[];
  skippedRoots: Array<{ path: string; reason: string }>;
  eligibleFileCount: number;
  eligibleBytes: number;
  totalSeenFileCount: number;
  totalSeenBytes: number;
  skippedTooNewCount: number;
  skippedSymlinkCount: number;
  skippedUnreadableCount: number;
  skippedPatternCount: number;
  samplePaths: string[];
}

export interface CleanScanResultDto {
  scannedAt: string;
  cleaners: CleanPreviewCleanerDto[];
  skippedMixedFolders: CleanSkippedMixedFolderDto[];
  totalEligibleBytes: number;
  totalEligibleFiles: number;
  steamSkipReason?: string;
}

export interface CleanCleanerResultDto {
  id: string;
  name: string;
  deletedCount: number;
  freedBytes: number;
  skippedCount: number;
  blockedByProcess: string | null;
  deletedPaths: string[];
  skippedItems: Array<{ path: string; reason: string }>;
}

export interface CleanRunLogDto {
  timestamp: string;
  totalDeletedCount: number;
  totalFreedBytes: number;
  totalSkippedCount: number;
  cleaners: CleanCleanerResultDto[];
}

export type CleanExecuteResultDto =
  { status: 'completed'; log: CleanRunLogDto } | { status: 'error'; message: string };

export type GameLauncherIdDto =
  'steam' | 'epic' | 'xbox' | 'ea' | 'ubisoft' | 'roblox' | 'gog' | 'manual';

export type GamePriorityLevelDto = 'normal' | 'above-normal' | 'high';

export interface GameLibraryEntryDto {
  id: string;
  name: string;
  launcher: GameLauncherIdDto;
  launcherAppId?: string;
  installDir: string;
  exePath?: string;
  exeName?: string;
  launchUri?: string;
  verifyUri?: string;
  launchArgs?: string;
  priority: GamePriorityLevelDto;
  boostOnLaunch: boolean;
  smartBalance: boolean;
  pinned: boolean;
  sortOrder: number;
  hidden: boolean;
  antiCheatHint: boolean;
  antiCheatReason?: string;
  isManual: boolean;
}

export interface LauncherSummaryDto {
  launcher: GameLauncherIdDto;
  label: string;
  foundCount: number;
  note?: string;
}

export interface GameLibraryDto {
  games: GameLibraryEntryDto[];
  launchers: LauncherSummaryDto[];
  hiddenCount: number;
}

export interface SavedPriorityDto {
  exeName: string;
  cpuPriorityClass: number;
  priority: GamePriorityLevelDto | 'other';
  hasDebugger: boolean;
  managedByBoostDeck: boolean;
  pendingEntryId: string | null;
}

export type SetPermanentPriorityResultDto =
  | {
      status: 'applied';
      exeName: string;
      priority: GamePriorityLevelDto;
      entryId: string;
      dword: number;
    }
  | { status: 'refused-locked' | 'refused-debugger' | 'needs-admin' | 'error'; message: string };

export type RemovePermanentPriorityResultDto = {
  status: 'removed' | 'refused-debugger' | 'needs-admin' | 'error';
  message: string;
};

export interface LaunchGameResultDto {
  status: 'launched' | 'error';
  launchMode?: 'launcher-uri' | 'standard-user-exe';
  pid?: number;
  appliedPriority?: string;
  message: string;
}

export interface FixRecipeActionDto {
  id: string;
  type: 'set-compat-flag' | 'set-gpu-preference' | 'clear-cache-folder' | 'open-settings-page';
  label: string;
  description: string;
  flag?: 'DISABLEDXMAXIMIZEDWINDOWEDMODE' | 'HIGHDPIAWARE';
  preference?: 'high-performance' | 'power-saving' | 'default';
  cleanerId?: string;
  uri?: string;
}

export interface FixRecipeDto {
  schemaVersion: 1;
  id: string;
  name: string;
  targetType: 'game' | 'launcher' | 'app';
  description: string;
  actions: FixRecipeActionDto[];
}

export interface FixStepLogDto {
  actionId: string;
  type: FixRecipeActionDto['type'];
  label: string;
  status: 'applied' | 'skipped' | 'needs-confirmation' | 'blocked-running' | 'opened' | 'error';
  message: string;
  entryId?: string;
  previewFiles?: number;
  previewBytes?: number;
}

export interface RunFixRecipeResultDto {
  recipeId: string;
  steps: FixStepLogDto[];
  pendingCacheConfirmation: boolean;
}

export interface DriveHealthDto {
  mount: string;
  fsType: string;
  totalGb: number;
  freeGb: number;
  usedPct: number;
  hasGames: boolean;
}

export interface GpuHealthDto {
  name: string;
  driverVersion: string | null;
  driverDate: string | null;
  driverAgeDays: number | null;
}

export interface PcHealthDto {
  capturedAt: string;
  cpuModel: string | null;
  cpuLoadPct: number | null;
  cpuTempC: number | null;
  ramTotalGb: number | null;
  ramUsedGb: number | null;
  ramUsedPct: number | null;
  drives: DriveHealthDto[];
  gpus: GpuHealthDto[];
  activePowerPlan: string | null;
  gameModeLabel: string;
  startupCount: number | null;
  sensorNotes: string[];
}

export interface PingResultDto {
  host: string;
  sent: number;
  received: number;
  lossPct: number;
  minMs: number | null;
  avgMs: number | null;
  maxMs: number | null;
  jitterMs: number | null;
  samplesMs: number[];
  error?: string;
}

export interface ServerStatusLinkDto {
  id: string;
  name: string;
  url: string;
}

export interface NetworkPrefsDto {
  schemaVersion: 1;
  pingHosts: string[];
  statusLinks: ServerStatusLinkDto[];
}

export interface ActiveConnectionDto {
  localAddress: string;
  localPort: number;
  remoteAddress: string;
  remotePort: number;
  state: string;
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
    listAll: () => Promise<{ items: JournalAllItemDto[]; recoveredFromCorruptFile?: string }>;
    revertAll: (options?: { force?: boolean }) => Promise<RevertAllResultDto>;
  };
  settings: {
    get: () => Promise<BoostSettingsDto>;
    update: (patch: Partial<Omit<BoostSettingsDto, 'schemaVersion'>>) => Promise<BoostSettingsDto>;
    createRestorePoint: (description?: string) => Promise<RestorePointResultDto>;
  };
  vault: {
    load: () => Promise<VaultStoreDto>;
    pickFolder: (title?: string) => Promise<string | null>;
    setDestination: (
      dirPath: string,
    ) => Promise<{ ok: boolean; message?: string; store: VaultStoreDto }>;
    addSource: (
      label: string,
      sourcePath: string,
    ) => Promise<{ ok: boolean; message?: string; store: VaultStoreDto }>;
    removeSource: (id: string) => Promise<VaultStoreDto>;
    backup: (
      sourceId: string,
    ) => Promise<{ ok: boolean; message: string; cloudWarning?: string; store: VaultStoreDto }>;
    previewRestore: (
      backupDir: string,
      targetDir: string,
    ) => Promise<{ ok: boolean; preview?: VaultRestorePreviewDto; message?: string }>;
    executeRestore: (
      backupDir: string,
      targetDir: string,
      confirmed: boolean,
      createSafetyCopy?: boolean,
    ) => Promise<{ ok: boolean; message: string; store: VaultStoreDto }>;
  };
  storage: {
    scan: () => Promise<GameStorageEntryDto[]>;
    uninstall: (gameId: string) => Promise<{ ok: boolean; message: string }>;
  };
  arcade: {
    load: () => Promise<ArcadeSaveStateDto>;
    save: (state: ArcadeSaveStateDto) => Promise<ArcadeSaveStateDto>;
  };
  discover: {
    fetchFeed: (
      enabled: boolean,
    ) => Promise<
      { status: 'ok'; feed: DiscoverFeedDto } | { status: 'disabled' | 'error'; message: string }
    >;
    openUrl: (url: string) => Promise<{ ok: boolean; message?: string }>;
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
  boost: {
    getStatus: () => Promise<BoostStatusDto>;
    getTelemetry: () => Promise<BoostTelemetryDto>;
    apply: () => Promise<BoostApplyResultDto>;
    restore: (options?: { force?: boolean }) => Promise<BoostRestoreResultDto>;
    updateSettings: (
      patch: Partial<Omit<BoostSettingsDto, 'schemaVersion'>>,
    ) => Promise<BoostStatusDto>;
    updateChecklist: (patch: Partial<BoostChecklistPrefsDto>) => Promise<BoostStatusDto>;
  };
  clean: {
    scan: () => Promise<CleanScanResultDto>;
    execute: (cleanerIds: string[], confirmed: boolean) => Promise<CleanExecuteResultDto>;
    getLog: () => Promise<CleanRunLogDto | null>;
  };
  games: {
    detect: () => Promise<GameLibraryDto>;
    pickExe: () => Promise<string | null>;
    addManual: (input: {
      name: string;
      exePath: string;
      priority?: GamePriorityLevelDto;
      launchArgs?: string;
    }) => Promise<
      { status: 'added'; game: GameLibraryEntryDto } | { status: 'error'; message: string }
    >;
    removeManual: (id: string) => Promise<boolean>;
    updateProfile: (
      id: string,
      patch: Partial<
        Pick<
          GameLibraryEntryDto,
          'name' | 'priority' | 'boostOnLaunch' | 'smartBalance' | 'pinned' | 'launchArgs'
        >
      >,
    ) => Promise<
      { status: 'updated'; game: GameLibraryEntryDto } | { status: 'error'; message: string }
    >;
    setHidden: (id: string, hidden: boolean) => Promise<void>;
    saveOrder: (orderedIds: string[]) => Promise<void>;
    openFolder: (dirPath: string) => Promise<{ ok: boolean; message?: string }>;
    verifyFiles: (id: string) => Promise<{ ok: boolean; message?: string }>;
    launch: (id: string, priority?: GamePriorityLevelDto) => Promise<LaunchGameResultDto>;
  };
  priority: {
    listSaved: () => Promise<SavedPriorityDto[]>;
    setPermanent: (
      exeName: string,
      priority: GamePriorityLevelDto,
      confirmed: boolean,
    ) => Promise<SetPermanentPriorityResultDto>;
    removePermanent: (exeName: string) => Promise<RemovePermanentPriorityResultDto>;
    runSmartBalance: (activeGameExe: string) => Promise<{ lowered: number; skipped: number }>;
  };
  fixer: {
    listRecipes: () => Promise<FixRecipeDto[]>;
    runRecipe: (
      recipeId: string,
      options?: { exePath?: string; confirmCacheDelete?: boolean },
    ) => Promise<RunFixRecipeResultDto>;
    revertEntry: (entryId: string) => Promise<RevertTweakResultDto>;
  };
  diagnose: {
    getHealth: () => Promise<PcHealthDto>;
    getNetworkPrefs: () => Promise<NetworkPrefsDto>;
    saveNetworkPrefs: (prefs: NetworkPrefsDto) => Promise<NetworkPrefsDto>;
    pingHost: (host: string, count?: number) => Promise<PingResultDto>;
    openStatusUrl: (url: string) => Promise<{ ok: boolean; message?: string }>;
    getConnections: (pid: number) => Promise<ActiveConnectionDto[]>;
    flushDns: () => Promise<{ ok: boolean; output: string }>;
    resetWinsock: (confirmed: boolean) => Promise<{ ok: boolean; output: string }>;
  };
  window: {
    minimize: () => Promise<void>;
    toggleMaximize: () => Promise<boolean>;
    close: () => Promise<void>;
    isMaximized: () => Promise<boolean>;
    onMaximizedChanged: (listener: (maximized: boolean) => void) => () => void;
    onVisibilityChanged: (listener: (visible: boolean) => void) => () => void;
  };
}
