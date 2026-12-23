import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ExecRunner } from '../src/main/ops/exec';
import { createJournalStore } from '../src/main/ops/journal';
import { applyTweakWithJournal, revertJournalEntry } from '../src/main/ops/tweaks';

interface FakeRegEntry {
  type: string;
  data: string;
}

function createFakeRegExec(
  initial: Record<string, FakeRegEntry>,
  options: { liveMouseOk?: boolean; failWriteFor?: string; accountMismatch?: boolean } = {},
) {
  const store = new Map<string, FakeRegEntry>(Object.entries(initial));
  const exec: ExecRunner = async (command, args) => {
    if (command === 'powershell.exe') {
      const script = args[3] ?? '';
      if (script.includes('GetOwnerSid')) {
        return {
          command,
          args,
          stdout: JSON.stringify(
            options.accountMismatch
              ? {
                  currentUser: 'PC\\AdminBob',
                  currentSid: 'S-1-5-21-999',
                  interactiveUsers: ['PC\\PlayerAlice'],
                  interactiveSids: ['S-1-5-21-111'],
                  mismatch: true,
                }
              : {
                  currentUser: 'PC\\PlayerAlice',
                  currentSid: 'S-1-5-21-111',
                  interactiveUsers: ['PC\\PlayerAlice'],
                  interactiveSids: ['S-1-5-21-111'],
                  mismatch: false,
                },
          ),
          stderr: '',
          exitCode: 0,
          dryRun: false,
          durationMs: 1,
        };
      }
      if (script.includes('SystemParametersInfo')) {
        const ok = options.liveMouseOk !== false;
        return {
          command,
          args,
          stdout: ok ? 'SPI_SETMOUSE_OK\n' : '',
          stderr: ok ? '' : 'failed',
          exitCode: ok ? 0 : 1,
          dryRun: false,
          durationMs: 1,
        };
      }
    }

    if (command === 'reg.exe') {
      const op = args[0];
      const key = `${args[1]}\\${args[3]}`;
      if (op === 'query') {
        const found = store.get(key);
        if (!found) {
          return {
            command,
            args,
            stdout: '',
            stderr: 'not found',
            exitCode: 1,
            dryRun: false,
            durationMs: 1,
          };
        }
        const formatted =
          found.type === 'REG_DWORD' ? `0x${Number(found.data).toString(16)}` : found.data;
        return {
          command,
          args,
          stdout: `${args[1]}\r\n    ${args[3]}    ${found.type}    ${formatted}\r\n`,
          stderr: '',
          exitCode: 0,
          dryRun: false,
          durationMs: 1,
        };
      }
      if (op === 'add') {
        if (options.failWriteFor && key.includes(options.failWriteFor)) {
          throw new Error('simulated reg write failure');
        }
        store.set(key, { type: args[5], data: args[7] });
        return {
          command,
          args,
          stdout: 'ok',
          stderr: '',
          exitCode: 0,
          dryRun: false,
          durationMs: 1,
        };
      }
      if (op === 'delete') {
        store.delete(key);
        return {
          command,
          args,
          stdout: 'ok',
          stderr: '',
          exitCode: 0,
          dryRun: false,
          durationMs: 1,
        };
      }
    }

    return { command, args, stdout: '', stderr: '', exitCode: 0, dryRun: false, durationMs: 1 };
  };

  return { store, exec };
}

describe('tweaks end-to-end with mocked exec and temp journal', () => {
  let dir: string;
  let journalPath: string;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'boostdeck-tweaks-'));
    journalPath = path.join(dir, 'journal.json');
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('applies and reverts Game Mode (including absent initial value)', async () => {
    const key = 'HKCU\\Software\\Microsoft\\GameBar\\AutoGameModeEnabled';
    const fake = createFakeRegExec({});
    const journal = createJournalStore(journalPath);

    const applied = await applyTweakWithJournal('game-mode', {
      journal,
      exec: fake.exec,
      skipAccountCheck: true,
    });
    expect(applied.status).toBe('applied');
    expect(fake.store.get(key)).toEqual({ type: 'REG_DWORD', data: '1' });

    if (applied.status !== 'applied') return;
    const reverted = await revertJournalEntry(applied.entryId, {
      journal,
      exec: fake.exec,
      skipAccountCheck: true,
    });
    expect(reverted.status).toBe('reverted');
    expect(fake.store.has(key)).toBe(false);

    // Idempotent second revert
    const again = await revertJournalEntry(applied.entryId, {
      journal,
      exec: fake.exec,
      skipAccountCheck: true,
    });
    expect(again.status).toBe('already-reverted');
  });

  it('applies and reverts pointer precision and reports sign-out message when live apply fails', async () => {
    const base = 'HKCU\\Control Panel\\Mouse';
    const fake = createFakeRegExec(
      {
        [`${base}\\MouseSpeed`]: { type: 'REG_SZ', data: '1' },
        [`${base}\\MouseThreshold1`]: { type: 'REG_SZ', data: '6' },
        [`${base}\\MouseThreshold2`]: { type: 'REG_SZ', data: '10' },
      },
      { liveMouseOk: false },
    );
    const journal = createJournalStore(journalPath);

    const applied = await applyTweakWithJournal('pointer-precision', {
      journal,
      exec: fake.exec,
      skipAccountCheck: true,
    });
    expect(applied.status).toBe('applied');
    if (applied.status !== 'applied') return;
    expect(applied.liveApplied).toBe(false);
    expect(applied.note).toMatch(/takes effect after sign-out/i);
    expect(fake.store.get(`${base}\\MouseSpeed`)?.data).toBe('0');

    const reverted = await revertJournalEntry(applied.entryId, {
      journal,
      exec: fake.exec,
      skipAccountCheck: true,
    });
    expect(reverted.status).toBe('reverted');
    if (reverted.status === 'reverted') {
      expect(reverted.liveApplied).toBe(false);
      expect(reverted.note).toMatch(/takes effect after sign-out/i);
    }
    expect(fake.store.get(`${base}\\MouseSpeed`)?.data).toBe('1');
    expect(fake.store.get(`${base}\\MouseThreshold1`)?.data).toBe('6');
    expect(fake.store.get(`${base}\\MouseThreshold2`)?.data).toBe('10');
  });

  it('warns on drift before overwriting during revert and supports force overwrite', async () => {
    const key = 'HKCU\\Software\\Microsoft\\GameBar\\AutoGameModeEnabled';
    const fake = createFakeRegExec({ [key]: { type: 'REG_DWORD', data: '0' } });
    const journal = createJournalStore(journalPath);

    const applied = await applyTweakWithJournal('game-mode', {
      journal,
      exec: fake.exec,
      skipAccountCheck: true,
    });
    expect(applied.status).toBe('applied');
    if (applied.status !== 'applied') return;

    // External change after BoostDeck applied 1.
    fake.store.set(key, { type: 'REG_DWORD', data: '2' });

    const conflict = await revertJournalEntry(applied.entryId, {
      journal,
      exec: fake.exec,
      skipAccountCheck: true,
    });
    expect(conflict.status).toBe('conflict');
    expect(fake.store.get(key)?.data).toBe('2');

    const forced = await revertJournalEntry(applied.entryId, {
      journal,
      exec: fake.exec,
      force: true,
      skipAccountCheck: true,
    });
    expect(forced.status).toBe('reverted');
    expect(fake.store.get(key)?.data).toBe('0');
  });

  it('refuses writes on elevated-user vs signed-in-user mismatch', async () => {
    const orig = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { value: 'win32' });
    const fake = createFakeRegExec({}, { accountMismatch: true });
    const journal = createJournalStore(journalPath);

    try {
      const res = await applyTweakWithJournal('game-mode', { journal, exec: fake.exec });
      expect(res.status).toBe('account-mismatch');
      expect(fake.store.size).toBe(0);
      expect(await journal.listPending()).toHaveLength(0);
    } finally {
      if (orig) Object.defineProperty(process, 'platform', orig);
    }
  });
});
