import { create } from 'zustand';
import type { AppVersionInfo, ElevationStatus } from '@shared/ipc';

export type ThemeMode = 'dark' | 'light';

interface AppState {
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;
  showDiscover: boolean;
  setShowDiscover: (show: boolean) => void;
  versionInfo: AppVersionInfo | null;
  setVersionInfo: (info: AppVersionInfo | null) => void;
  elevation: ElevationStatus | null;
  setElevation: (status: ElevationStatus | null) => void;
}

export const useAppStore = create<AppState>((set) => ({
  theme: 'dark',
  setTheme: (theme) => set({ theme }),
  toggleTheme: () => set((s) => ({ theme: s.theme === 'dark' ? 'light' : 'dark' })),
  commandPaletteOpen: false,
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  showDiscover: false, // Off by default; user opts in from Settings
  setShowDiscover: (showDiscover) => set({ showDiscover }),
  versionInfo: null,
  setVersionInfo: (versionInfo) => set({ versionInfo }),
  elevation: null,
  setElevation: (elevation) => set({ elevation }),
}));
