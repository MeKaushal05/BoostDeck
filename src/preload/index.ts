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
    revertAll: (options) => ipcRenderer.invoke(IPC_CHANNELS.JOURNAL_REVERT_ALL, options),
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
  },
};

contextBridge.exposeInMainWorld('boostdeck', api);
