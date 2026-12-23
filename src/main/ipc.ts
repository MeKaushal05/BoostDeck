import { app, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { IPC_CHANNELS, type AppVersionInfo, type TweakIdDto } from '@shared/ipc';
import { checkElevationStatus } from './elevation';
import { checkAccountContext } from './ops/accountCheck';
import { createJournalStore } from './ops/journal';
import {
  applyTweakWithJournal,
  listTweaks,
  revertAllPending,
  revertJournalEntry,
} from './ops/tweaks';

const VALID_TWEAK_IDS = new Set<string>(['game-mode', 'pointer-precision']);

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
  const journal = createJournalStore();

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

  ipcMain.handle(IPC_CHANNELS.APP_GET_ACCOUNT_CONTEXT, async (event) => {
    assertTrustedSender(event, getMainWindow);
    const ctx = await checkAccountContext();
    return {
      currentUser: ctx.currentUser,
      interactiveUsers: ctx.interactiveUsers,
      mismatch: ctx.mismatch,
      reason: ctx.reason,
    };
  });

  ipcMain.handle(IPC_CHANNELS.TWEAKS_LIST, async (event) => {
    assertTrustedSender(event, getMainWindow);
    return listTweaks(journal);
  });

  ipcMain.handle(IPC_CHANNELS.TWEAKS_APPLY, async (event, id: unknown) => {
    assertTrustedSender(event, getMainWindow);
    if (typeof id !== 'string' || !VALID_TWEAK_IDS.has(id)) {
      return { status: 'error', message: `Invalid tweak ID: ${String(id)}` };
    }
    return applyTweakWithJournal(id as TweakIdDto, { journal });
  });

  ipcMain.handle(
    IPC_CHANNELS.TWEAKS_REVERT,
    async (event, entryId: unknown, options?: { force?: unknown }) => {
      assertTrustedSender(event, getMainWindow);
      if (typeof entryId !== 'string' || entryId.length === 0) {
        return { status: 'error', message: 'Invalid journal entry ID.' };
      }
      return revertJournalEntry(entryId, {
        journal,
        force: options?.force === true,
      });
    },
  );

  ipcMain.handle(IPC_CHANNELS.JOURNAL_LIST_PENDING, async (event) => {
    assertTrustedSender(event, getMainWindow);
    const snapshot = await journal.load();
    const items = snapshot.entries
      .filter((e) => e.status === 'pending' || e.status === 'failed')
      .map((e) => ({
        id: e.id,
        subjectId: e.subjectId,
        label: e.label,
        timestamp: e.timestamp,
        status: e.status as 'pending' | 'failed',
        lastError: e.lastError,
      }));
    return {
      items,
      recoveredFromCorruptFile: snapshot.recoveredFromCorruptFile,
    };
  });

  ipcMain.handle(IPC_CHANNELS.JOURNAL_REVERT_ALL, async (event, options?: { force?: unknown }) => {
    assertTrustedSender(event, getMainWindow);
    return revertAllPending({
      journal,
      force: options?.force === true,
    });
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
