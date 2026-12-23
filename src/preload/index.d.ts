import type { BoostDeckApi } from '@shared/ipc';

declare global {
  interface Window {
    boostdeck: BoostDeckApi;
  }
}

export {};
