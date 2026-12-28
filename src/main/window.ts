import { app, BrowserWindow, shell } from 'electron';
import path from 'node:path';
import { IPC_CHANNELS } from '@shared/ipc';

export interface WindowBoundsOptions {
  width?: number;
  height?: number;
  show?: boolean;
  paintWhenInitiallyHidden?: boolean;
}

function isSafeHttpsUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      Boolean(parsed.hostname) &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}

function resolveWindowIconPath(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'icons', 'app.ico');
  }
  return path.join(app.getAppPath(), 'resources', 'icons', 'app.ico');
}

export function createMainWindow(options: WindowBoundsOptions = {}): BrowserWindow {
  const win = new BrowserWindow({
    width: options.width ?? 1100,
    height: options.height ?? 720,
    minWidth: 960,
    minHeight: 620,
    frame: false,
    show: options.show ?? false,
    paintWhenInitiallyHidden: options.paintWhenInitiallyHidden ?? true,
    backgroundColor: '#0F1113',
    title: 'BoostDeck',
    icon: resolveWindowIconPath(),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      navigateOnDragDrop: false,
      spellcheck: false,
      devTools: !app.isPackaged,
    },
  });

  // Block any unexpected in-window navigation (SPEC Rule 9).
  win.webContents.on('will-navigate', (event, targetUrl) => {
    const allowedOrigins = new Set<string>(['file://']);
    const devUrl = !app.isPackaged ? process.env.ELECTRON_RENDERER_URL : undefined;
    if (devUrl) {
      try {
        allowedOrigins.add(new URL(devUrl).origin);
      } catch {
        // Ignore malformed env var.
      }
    }
    try {
      const parsed = new URL(targetUrl);
      if (parsed.protocol === 'file:' && allowedOrigins.has('file://')) return;
      if (allowedOrigins.has(parsed.origin)) return;
    } catch {
      // Invalid URL: block below.
    }
    event.preventDefault();
  });

  // Deny popup windows; never load remote content inside the app window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeHttpsUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const emitVisibility = (visible: boolean) => {
    if (!win.isDestroyed()) {
      win.webContents.send(IPC_CHANNELS.WINDOW_VISIBILITY_CHANGED, visible);
    }
  };

  win.on('maximize', () => {
    if (!win.isDestroyed()) {
      win.webContents.send(IPC_CHANNELS.WINDOW_MAXIMIZED_CHANGED, true);
    }
  });

  win.on('unmaximize', () => {
    if (!win.isDestroyed()) {
      win.webContents.send(IPC_CHANNELS.WINDOW_MAXIMIZED_CHANGED, false);
    }
  });

  win.on('minimize', () => emitVisibility(false));
  win.on('hide', () => emitVisibility(false));
  win.on('restore', () => emitVisibility(true));
  win.on('show', () => emitVisibility(!win.isMinimized()));

  return win;
}
