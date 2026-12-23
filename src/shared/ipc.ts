export const IPC_CHANNELS = {
  APP_GET_VERSION: 'boostdeck:app:get-version',
  APP_GET_ELEVATION: 'boostdeck:app:get-elevation',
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

export interface BoostDeckApi {
  app: {
    getVersion: () => Promise<AppVersionInfo>;
    getElevationStatus: () => Promise<ElevationStatus>;
  };
  window: {
    minimize: () => Promise<void>;
    toggleMaximize: () => Promise<boolean>;
    close: () => Promise<void>;
    isMaximized: () => Promise<boolean>;
    onMaximizedChanged: (listener: (maximized: boolean) => void) => () => void;
  };
}
