import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { IPC_CHANNELS, type BoostDeckApi } from '@shared/ipc';

const api: BoostDeckApi = {
  app: {
    getVersion: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_VERSION),
    getElevationStatus: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_ELEVATION),
    getAccountContext: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_ACCOUNT_CONTEXT),
  },
  tweaks: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.TWEAKS_LIST),
    apply: (id) => ipcRenderer.invoke(IPC_CHANNELS.TWEAKS_APPLY, id),
    revert: (entryId, options) => ipcRenderer.invoke(IPC_CHANNELS.TWEAKS_REVERT, entryId, options),
  },
  journal: {
    listPending: () => ipcRenderer.invoke(IPC_CHANNELS.JOURNAL_LIST_PENDING),
    listAll: () => ipcRenderer.invoke(IPC_CHANNELS.JOURNAL_LIST_ALL),
    revertAll: (options) => ipcRenderer.invoke(IPC_CHANNELS.JOURNAL_REVERT_ALL, options),
  },
  settings: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET),
    update: (patch) => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_UPDATE, patch),
    createRestorePoint: (description) =>
      ipcRenderer.invoke(IPC_CHANNELS.RESTORE_POINT_CREATE, description),
  },
  vault: {
    load: () => ipcRenderer.invoke(IPC_CHANNELS.VAULT_LOAD),
    pickFolder: (title) => ipcRenderer.invoke(IPC_CHANNELS.VAULT_PICK_FOLDER, title),
    setDestination: (dirPath) => ipcRenderer.invoke(IPC_CHANNELS.VAULT_SET_DEST, dirPath),
    addSource: (label, sourcePath) =>
      ipcRenderer.invoke(IPC_CHANNELS.VAULT_ADD_SOURCE, label, sourcePath),
    removeSource: (id) => ipcRenderer.invoke(IPC_CHANNELS.VAULT_REMOVE_SOURCE, id),
    backup: (sourceId) => ipcRenderer.invoke(IPC_CHANNELS.VAULT_BACKUP, sourceId),
    previewRestore: (backupDir, targetDir) =>
      ipcRenderer.invoke(IPC_CHANNELS.VAULT_PREVIEW_RESTORE, backupDir, targetDir),
    executeRestore: (backupDir, targetDir, confirmed, createSafetyCopy) =>
      ipcRenderer.invoke(
        IPC_CHANNELS.VAULT_EXECUTE_RESTORE,
        backupDir,
        targetDir,
        confirmed,
        createSafetyCopy,
      ),
  },
  storage: {
    scan: () => ipcRenderer.invoke(IPC_CHANNELS.STORAGE_SCAN),
    uninstall: (gameId) => ipcRenderer.invoke(IPC_CHANNELS.STORAGE_UNINSTALL, gameId),
  },
  arcade: {
    load: () => ipcRenderer.invoke(IPC_CHANNELS.ARCADE_LOAD),
    save: (state) => ipcRenderer.invoke(IPC_CHANNELS.ARCADE_SAVE, state),
  },
  discover: {
    fetchFeed: (enabled) => ipcRenderer.invoke(IPC_CHANNELS.DISCOVER_FETCH, enabled),
    openUrl: (url) => ipcRenderer.invoke(IPC_CHANNELS.DISCOVER_OPEN_URL, url),
  },
  background: {
    listProcesses: () => ipcRenderer.invoke(IPC_CHANNELS.BG_LIST_PROCESSES),
    getRules: () => ipcRenderer.invoke(IPC_CHANNELS.BG_GET_RULES),
    setRule: (exe, rule, displayName) =>
      ipcRenderer.invoke(IPC_CHANNELS.BG_SET_RULE, exe, rule, displayName),
    setBulkRule: (exes, rule) => ipcRenderer.invoke(IPC_CHANNELS.BG_SET_BULK_RULE, exes, rule),
    setForceClose: (exe, forceClose) =>
      ipcRenderer.invoke(IPC_CHANNELS.BG_SET_FORCE_CLOSE, exe, forceClose),
    previewRules: () => ipcRenderer.invoke(IPC_CHANNELS.BG_PREVIEW_RULES),
    listStartup: () => ipcRenderer.invoke(IPC_CHANNELS.BG_LIST_STARTUP),
    toggleStartup: (id, enabled) => ipcRenderer.invoke(IPC_CHANNELS.BG_TOGGLE_STARTUP, id, enabled),
    listServices: () => ipcRenderer.invoke(IPC_CHANNELS.BG_LIST_SERVICES),
    revertEntry: (entryId) => ipcRenderer.invoke(IPC_CHANNELS.BG_REVERT_ENTRY, entryId),
  },
  boost: {
    getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.BOOST_GET_STATUS),
    getTelemetry: () => ipcRenderer.invoke(IPC_CHANNELS.BOOST_GET_TELEMETRY),
    apply: () => ipcRenderer.invoke(IPC_CHANNELS.BOOST_APPLY),
    restore: (options) => ipcRenderer.invoke(IPC_CHANNELS.BOOST_RESTORE, options),
    updateSettings: (patch) => ipcRenderer.invoke(IPC_CHANNELS.BOOST_UPDATE_SETTINGS, patch),
    updateChecklist: (patch) => ipcRenderer.invoke(IPC_CHANNELS.BOOST_UPDATE_CHECKLIST, patch),
  },
  clean: {
    scan: () => ipcRenderer.invoke(IPC_CHANNELS.CLEAN_SCAN),
    execute: (cleanerIds, confirmed) =>
      ipcRenderer.invoke(IPC_CHANNELS.CLEAN_EXECUTE, cleanerIds, confirmed),
    getLog: () => ipcRenderer.invoke(IPC_CHANNELS.CLEAN_GET_LOG),
  },
  games: {
    detect: () => ipcRenderer.invoke(IPC_CHANNELS.GAMES_DETECT),
    pickExe: () => ipcRenderer.invoke(IPC_CHANNELS.GAMES_PICK_EXE),
    addManual: (input) => ipcRenderer.invoke(IPC_CHANNELS.GAMES_ADD_MANUAL, input),
    removeManual: (id) => ipcRenderer.invoke(IPC_CHANNELS.GAMES_REMOVE_MANUAL, id),
    updateProfile: (id, patch) => ipcRenderer.invoke(IPC_CHANNELS.GAMES_UPDATE_PROFILE, id, patch),
    setHidden: (id, hidden) => ipcRenderer.invoke(IPC_CHANNELS.GAMES_SET_HIDDEN, id, hidden),
    saveOrder: (orderedIds) => ipcRenderer.invoke(IPC_CHANNELS.GAMES_SAVE_ORDER, orderedIds),
    openFolder: (dirPath) => ipcRenderer.invoke(IPC_CHANNELS.GAMES_OPEN_FOLDER, dirPath),
    verifyFiles: (id) => ipcRenderer.invoke(IPC_CHANNELS.GAMES_VERIFY_FILES, id),
    launch: (id, priority) => ipcRenderer.invoke(IPC_CHANNELS.GAMES_LAUNCH, id, priority),
  },
  priority: {
    listSaved: () => ipcRenderer.invoke(IPC_CHANNELS.PRIORITY_LIST_SAVED),
    setPermanent: (exeName, priority, confirmed) =>
      ipcRenderer.invoke(IPC_CHANNELS.PRIORITY_SET_PERMANENT, exeName, priority, confirmed),
    removePermanent: (exeName) =>
      ipcRenderer.invoke(IPC_CHANNELS.PRIORITY_REMOVE_PERMANENT, exeName),
    runSmartBalance: (activeGameExe) =>
      ipcRenderer.invoke(IPC_CHANNELS.PRIORITY_SMART_BALANCE_RUN, activeGameExe),
  },
  fixer: {
    listRecipes: () => ipcRenderer.invoke(IPC_CHANNELS.FIXER_LIST_RECIPES),
    runRecipe: (recipeId, options) =>
      ipcRenderer.invoke(IPC_CHANNELS.FIXER_RUN_RECIPE, recipeId, options),
    revertEntry: (entryId) => ipcRenderer.invoke(IPC_CHANNELS.FIXER_REVERT_ENTRY, entryId),
  },
  diagnose: {
    getHealth: () => ipcRenderer.invoke(IPC_CHANNELS.DIAG_HEALTH),
    getNetworkPrefs: () => ipcRenderer.invoke(IPC_CHANNELS.DIAG_GET_NETWORK_PREFS),
    saveNetworkPrefs: (prefs) => ipcRenderer.invoke(IPC_CHANNELS.DIAG_SAVE_NETWORK_PREFS, prefs),
    pingHost: (host, count) => ipcRenderer.invoke(IPC_CHANNELS.DIAG_PING_HOST, host, count),
    openStatusUrl: (url) => ipcRenderer.invoke(IPC_CHANNELS.DIAG_OPEN_STATUS_URL, url),
    getConnections: (pid) => ipcRenderer.invoke(IPC_CHANNELS.DIAG_GET_CONNECTIONS, pid),
    flushDns: () => ipcRenderer.invoke(IPC_CHANNELS.DIAG_FLUSH_DNS),
    resetWinsock: (confirmed) => ipcRenderer.invoke(IPC_CHANNELS.DIAG_RESET_WINSOCK, confirmed),
  },
  window: {
    minimize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MINIMIZE),
    toggleMaximize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_TOGGLE_MAXIMIZE),
    close: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_CLOSE),
    isMaximized: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_IS_MAXIMIZED),
    onMaximizedChanged: (listener) => {
      const wrapped = (_event: IpcRendererEvent, maximized: boolean) => {
        listener(Boolean(maximized));
      };
      ipcRenderer.on(IPC_CHANNELS.WINDOW_MAXIMIZED_CHANGED, wrapped);
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.WINDOW_MAXIMIZED_CHANGED, wrapped);
      };
    },
    onVisibilityChanged: (listener) => {
      const wrapped = (_event: IpcRendererEvent, visible: boolean) => {
        listener(Boolean(visible));
      };
      ipcRenderer.on(IPC_CHANNELS.WINDOW_VISIBILITY_CHANGED, wrapped);
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.WINDOW_VISIBILITY_CHANGED, wrapped);
      };
    },
  },
};

contextBridge.exposeInMainWorld('boostdeck', api);
