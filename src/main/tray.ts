import { app, Menu, nativeImage, Tray } from 'electron';
import path from 'node:path';
import type { BoostEngine } from './ops/boost/boostEngine';

export interface BoostTrayController {
  refresh(): Promise<void>;
  destroy(): void;
}

function resolveTrayIconPath(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'icons', 'tray.png');
  }
  return path.join(app.getAppPath(), 'resources', 'icons', 'tray.png');
}

export function createBoostTray(options: {
  engine: BoostEngine;
  onShowWindow: () => void;
  onQuit: () => void;
}): BoostTrayController {
  const iconPath = resolveTrayIconPath();
  const image = nativeImage.createFromPath(iconPath);
  const tray = new Tray(image);
  tray.setToolTip('BoostDeck');

  const refresh = async (): Promise<void> => {
    const session = await options.engine.getActiveSession().catch(() => null);
    const active = Boolean(session?.active);
    tray.setToolTip(active ? 'BoostDeck — Boost active' : 'BoostDeck — Idle');

    const menu = Menu.buildFromTemplate([
      {
        label: 'Show BoostDeck',
        click: () => options.onShowWindow(),
      },
      { type: 'separator' },
      {
        label: active ? 'Boost Active' : 'Boost',
        enabled: !active,
        click: () => {
          void options.engine.applyBoost('manual').then(() => refresh());
        },
      },
      {
        label: 'Restore',
        enabled: active,
        click: () => {
          void options.engine.restoreEverything().then(() => refresh());
        },
      },
      { type: 'separator' },
      {
        label: 'Quit',
        click: () => options.onQuit(),
      },
    ]);
    tray.setContextMenu(menu);
  };

  tray.on('click', () => options.onShowWindow());
  tray.on('double-click', () => options.onShowWindow());

  void refresh();

  return {
    refresh,
    destroy: () => tray.destroy(),
  };
}
