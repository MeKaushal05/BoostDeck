import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { IPC_CHANNELS, type BoostDeckApi } from '@shared/ipc';

const api: BoostDeckApi = {
  app: {
    getVersion: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_VERSION),
    getElevationStatus: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_ELEVATION),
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
