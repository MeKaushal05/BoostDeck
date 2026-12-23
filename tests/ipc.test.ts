import { describe, expect, it } from 'vitest';
import { IPC_CHANNELS } from '@shared/ipc';

describe('IPC channel contract', () => {
  it('uses unique namespaced channel identifiers', () => {
    const values = Object.values(IPC_CHANNELS);
    expect(values.length).toBeGreaterThan(0);
    expect(new Set(values).size).toBe(values.length);
    for (const ch of values) {
      expect(ch).toMatch(/^boostdeck:[a-z]+:[a-z-]+$/);
    }
  });
});
