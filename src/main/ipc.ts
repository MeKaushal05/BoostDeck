import { app, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { IPC_CHANNELS, type AppVersionInfo } from '@shared/ipc';
import { checkElevationStatus } from './elevation';

function assertTrustedSender(
  event: IpcMainInvokeEvent,
  getMainWindow: () => BrowserWindow | null,
): BrowserWindow {
  const win = getMainWindow();
  if (!win || win.isDestroyed() || event.sender.id !== win.webContents.id) {
    throw new Error('Rejected IPC call from untrusted sender.');
  }
  return win;
}

export function registerIpcHandlers(getMainWindow: () => BrowserWindow | null): void {
  ipcMain.handle(IPC_CHANNELS.APP_GET_VERSION, (event): AppVersionInfo => {
    assertTrustedSender(event, getMainWindow);
    return {
      version: app.getVersion(),
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      platform: `${process.platform}-${process.arch}`,
    };
  });

  ipcMain.handle(IPC_CHANNELS.APP_GET_ELEVATION, async (event) => {
    assertTrustedSender(event, getMainWindow);
    return checkElevationStatus();
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_MINIMIZE, (event) => {
    const win = assertTrustedSender(event, getMainWindow);
    win.minimize();
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_TOGGLE_MAXIMIZE, (event): boolean => {
    const win = assertTrustedSender(event, getMainWindow);
    if (win.isMaximized()) {
      win.unmaximize();
      return false;
    }
    win.maximize();
    return true;
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_CLOSE, (event) => {
    const win = assertTrustedSender(event, getMainWindow);
    win.close();
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_IS_MAXIMIZED, (event): boolean => {
    const win = assertTrustedSender(event, getMainWindow);
    return win.isMaximized();
  });
}
