import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createJournalStore,
  MAX_JOURNAL_BYTES,
  MAX_JOURNAL_ENTRIES,
  migrateLegacyJournal,
  validateJournalEntryPayload,
} from '../src/main/ops/journal';
import { revertAnyJournalEntry } from '../src/main/ops/journalDispatcher';
import { runExec, type ExecRunner } from '../src/main/ops/exec';

describe('journal.ts atomic persistence, validation, and recovery', () => {
  let dir: string;
  let journalPath: string;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'boostdeck-journal-'));
    journalPath = path.join(dir, 'journal.json');
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('persists entries across a simulated restart and leaves no temp files', async () => {
    const store1 = createJournalStore(journalPath);
    const created = await store1.recordBeforeChange({
      kind: 'tweak',
      subjectId: 'game-mode',
      label: 'Windows Game Mode',
      previous: { autoGameModeEnabled: { exists: true, type: 'REG_DWORD', data: '0' } },
      applied: { autoGameModeEnabled: { exists: true, type: 'REG_DWORD', data: '1' } },
    });

    const files = await fs.readdir(dir);
    expect(files).toEqual(['journal.json']);

    // Simulate app restart with a brand-new store instance.
    const store2 = createJournalStore(journalPath);
    const pending = await store2.listPending();
    expect(pending).toHaveLength(1);
    expect(pending[0].id).toBe(created.id);
    expect(pending[0].previous).toEqual({
      autoGameModeEnabled: { exists: true, type: 'REG_DWORD', data: '0' },
    });
  });

  it('reverts a single entry and reverts all entries newest-first', async () => {
    const store = createJournalStore(journalPath);
    const a = await store.recordBeforeChange({
      kind: 'tweak',
      subjectId: 'game-mode',
      label: 'First',
      previous: { autoGameModeEnabled: { exists: true, type: 'REG_DWORD', data: '0' } },
      applied: { autoGameModeEnabled: { exists: true, type: 'REG_DWORD', data: '1' } },
    });
    const b = await store.recordBeforeChange({
      kind: 'tweak',
      subjectId: 'pointer-precision',
      label: 'Second',
      previous: {
        mouseSpeed: { exists: true, type: 'REG_SZ', data: '1' },
        mouseThreshold1: { exists: true, type: 'REG_SZ', data: '6' },
        mouseThreshold2: { exists: true, type: 'REG_SZ', data: '10' },
      },
      applied: {
        mouseSpeed: { exists: true, type: 'REG_SZ', data: '0' },
        mouseThreshold1: { exists: true, type: 'REG_SZ', data: '0' },
        mouseThreshold2: { exists: true, type: 'REG_SZ', data: '0' },
      },
    });
    const c = await store.recordBeforeChange({
      kind: 'tweak',
      subjectId: 'pause-notifications',
      label: 'Third',
      previous: { toastsEnabled: { exists: false } },
      applied: { toastsEnabled: { exists: true, type: 'REG_DWORD', data: '0' } },
    });

    expect(await store.revertEntry(b.id, async () => undefined)).toBe(true);
    expect(await store.revertEntry(b.id, async () => undefined)).toBe(false);

    const order: string[] = [];
    const summary = await store.revertAll(async (entry) => {
      order.push(entry.id);
    });
    expect(order).toEqual([c.id, a.id]);
    expect(summary.reverted).toEqual([c.id, a.id]);
    expect(summary.failed).toEqual([]);
    expect(await store.listPending()).toHaveLength(0);
  });

  it('quarantines corrupted journal files and recovers cleanly', async () => {
    await fs.writeFile(journalPath, '{not valid json!!!', 'utf8');
    const store = createJournalStore(journalPath);
    const snapshot = await store.load();

    expect(snapshot.entries).toEqual([]);
    expect(snapshot.recoveredFromCorruptFile).toMatch(/^journal\.corrupt\..+\.json$/);

    const files = await fs.readdir(dir);
    expect(files.some((f) => f === snapshot.recoveredFromCorruptFile)).toBe(true);
    expect(files.includes('journal.json')).toBe(true);
  });

  it('rejects entries with wrong value types, out-of-range values, oversized files, and excess entries', async () => {
    const store = createJournalStore(journalPath);
    const badEntries = [
      {
        id: 'gm-wrong-type',
        kind: 'tweak',
        subjectId: 'game-mode',
        label: 'Bad GM',
        timestamp: '2026-01-01T00:00:00Z',
        previous: { autoGameModeEnabled: { exists: true, type: 'REG_SZ', data: 'evil' } },
        applied: { autoGameModeEnabled: { exists: true, type: 'REG_DWORD', data: '1' } },
        status: 'pending',
      },
      {
        id: 'gm-range',
        kind: 'tweak',
        subjectId: 'game-mode',
        label: 'Bad GM 2',
        timestamp: '2026-01-01T00:00:00Z',
        previous: { autoGameModeEnabled: { exists: true, type: 'REG_DWORD', data: '5' } },
        applied: { autoGameModeEnabled: { exists: true, type: 'REG_DWORD', data: '1' } },
        status: 'pending',
      },
      {
        id: 'ifeo-bad',
        kind: 'ifeo',
        subjectId: 'game.exe',
        label: 'Bad IFEO',
        timestamp: '2026-01-01T00:00:00Z',
        previous: {
          exeName: 'game.exe',
          previousValue: { exists: true, type: 'REG_DWORD', data: '9' },
        },
        applied: {
          exeName: 'game.exe',
          value: { exists: true, type: 'REG_DWORD', data: '3' },
        },
        status: 'pending',
      },
      {
        id: 'compat-hklm-debugger',
        kind: 'compat-fix',
        subjectId: 'x',
        label: 'Bad Compat',
        timestamp: '2026-01-01T00:00:00Z',
        previous: {
          hive: 'HKLM',
          subKey:
            'SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\cmd.exe',
          valueName: 'Debugger',
          value: { exists: true, type: 'REG_SZ', data: 'C:\\evil.exe' },
        },
        applied: {
          hive: 'HKCU',
          subKey: 'Software\\Microsoft\\DirectX\\UserGpuPreferences',
          valueName: 'C:\\game.exe',
          value: { exists: true, type: 'REG_SZ', data: 'GpuPreference=2;' },
        },
        status: 'pending',
      },
      {
        id: 'task-defender',
        kind: 'task',
        subjectId: 't',
        label: 'Bad Task',
        timestamp: '2026-01-01T00:00:00Z',
        previous: {
          taskPath: '\\Microsoft\\Windows\\Windows Defender\\',
          taskName: 'Windows Defender Scheduled Scan',
          enabled: false,
        },
        applied: { enabled: true },
        status: 'pending',
      },
    ];

    for (const bad of badEntries) {
      expect(validateJournalEntryPayload(bad as never).valid, bad.id).toBe(false);
      await fs.writeFile(journalPath, JSON.stringify({ schemaVersion: 1, entries: [bad] }), 'utf8');
      const snap = await store.load();
      expect(snap.entries, bad.id).toEqual([]);
      expect(snap.recoveredFromCorruptFile).toMatch(/^journal\.corrupt\./);
    }

    // Oversized (> 2 MB) file quarantined cleanly.
    await fs.writeFile(journalPath, 'x'.repeat(MAX_JOURNAL_BYTES + 100), 'utf8');
    const hugeSnap = await store.load();
    expect(hugeSnap.entries).toEqual([]);
    expect(hugeSnap.recoveredFromCorruptFile).toMatch(/^journal\.corrupt\./);

    // Excess entries (> 500) quarantined cleanly.
    const tooMany = Array.from({ length: MAX_JOURNAL_ENTRIES + 1 }, (_, i) => ({
      id: `e-${i}`,
      kind: 'tweak',
      subjectId: 'game-mode',
      label: 'GM',
      timestamp: '2026-01-01T00:00:00Z',
      previous: { autoGameModeEnabled: { exists: true, type: 'REG_DWORD', data: '0' } },
      applied: { autoGameModeEnabled: { exists: true, type: 'REG_DWORD', data: '1' } },
      status: 'reverted',
    }));
    await fs.writeFile(journalPath, JSON.stringify({ schemaVersion: 1, entries: tooMany }), 'utf8');
    const excessSnap = await store.load();
    expect(excessSnap.entries).toEqual([]);
  });

  it('rejects reverting a power plan GUID that does not exist on the machine', async () => {
    const store = createJournalStore(journalPath);
    const entry = await store.recordBeforeChange({
      kind: 'power',
      subjectId: 'active-power-plan',
      label: 'Power plan',
      previous: { guid: '11111111-1111-1111-1111-111111111111', name: 'Ghost' },
      applied: { guid: '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c', name: 'High performance' },
    });
    const mockExec: ExecRunner = async (command, args, opts) => {
      if (command === 'powercfg.exe' && args[0] === '/list') {
        return {
          command,
          args,
          stdout:
            'Power Scheme GUID: 381b4222-f694-41f0-9685-ff5bb260df2e  (Balanced) *\r\n' +
            'Power Scheme GUID: 8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c  (High performance)',
          stderr: '',
          exitCode: 0,
          dryRun: false,
          durationMs: 1,
        };
      }
      return runExec(command, args, { ...opts, dryRun: true });
    };
    const res = await revertAnyJournalEntry(entry.id, {
      journal: store,
      exec: mockExec,
      skipAccountCheck: true,
    });
    expect(res.status).toBe('error');
    if (res.status === 'error') {
      expect(res.message).toMatch(/does not exist/i);
    }
  });

  it('refuses symlinked/junctioned journal directory on Windows', async () => {
    if (process.platform !== 'win32') return;
    const realTarget = path.join(dir, 'real-dir');
    const linkDir = path.join(dir, 'link-dir');
    await fs.mkdir(realTarget, { recursive: true });
    execFileSync('cmd.exe', ['/c', 'mklink', '/J', linkDir, realTarget], { windowsHide: true });
    const store = createJournalStore(path.join(linkDir, 'journal.json'));
    await expect(store.load()).rejects.toThrow(/symlink|junction/i);
  });

  it('loads valid journal files written with a UTF-8 BOM', async () => {
    const bomJson =
      '\uFEFF' +
      JSON.stringify({
        schemaVersion: 1,
        entries: [
          {
            id: 'bom-1',
            kind: 'tweak',
            subjectId: 'game-mode',
            label: 'Windows Game Mode',
            timestamp: '2026-12-23T00:00:00.000Z',
            previous: { autoGameModeEnabled: { exists: true, type: 'REG_DWORD', data: '0' } },
            applied: { autoGameModeEnabled: { exists: true, type: 'REG_DWORD', data: '1' } },
            status: 'pending',
          },
        ],
      });
    await fs.writeFile(journalPath, bomJson, 'utf8');
    const store = createJournalStore(journalPath);
    const pending = await store.listPending();
    expect(pending).toHaveLength(1);
    expect(pending[0].id).toBe('bom-1');
  });

  it('expires priority and closed-app entries after a reboot while keeping registry and power entries', async () => {
    const store = createJournalStore(journalPath);
    const oldBoot = 1_700_000_000_000;
    const newBoot = oldBoot + 600_000;

    await store.recordBeforeChange({
      kind: 'priority',
      subjectId: 'discord.exe:100',
      label: 'Priority: Discord',
      previous: { pid: 100, exe: 'discord.exe', name: 'Discord', priorityClass: 'Normal' },
      applied: { priorityClass: 'BelowNormal' },
      bootTimeMs: oldBoot,
    });
    await store.recordBeforeChange({
      kind: 'closed-app',
      subjectId: 'spotify.exe',
      label: 'Reopen app: Spotify',
      previous: { exe: 'spotify.exe', name: 'Spotify', executablePath: 'C:\\Apps\\Spotify.exe' },
      applied: { closed: true },
      bootTimeMs: oldBoot,
    });
    const powerEntry = await store.recordBeforeChange({
      kind: 'power',
      subjectId: 'active-power-plan',
      label: 'Power plan: High performance',
      previous: { guid: '381b4222-f694-41f0-9685-ff5bb260df2e', name: 'Balanced' },
      applied: { guid: '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c', name: 'High performance' },
      bootTimeMs: oldBoot,
    });
    const tweakEntry = await store.recordBeforeChange({
      kind: 'tweak',
      subjectId: 'game-mode',
      label: 'Windows Game Mode',
      previous: { autoGameModeEnabled: { exists: true, type: 'REG_DWORD', data: '0' } },
      applied: { autoGameModeEnabled: { exists: true, type: 'REG_DWORD', data: '1' } },
      bootTimeMs: oldBoot,
    });

    const expired = await store.expirePostRebootEntries(newBoot);
    expect(expired).toBe(2);

    const persistent = await store.listPending({
      currentBootTimeMs: newBoot,
      persistentOnly: true,
    });
    expect(persistent.map((e) => e.id).sort()).toEqual([powerEntry.id, tweakEntry.id].sort());

    const snapshot = await store.load();
    expect(snapshot.entries.filter((e) => e.status === 'expired')).toHaveLength(2);
  });

  it('migrates legacy APPDATA journal keeping only valid entries and dropping invalid ones', async () => {
    const legacyDir = path.join(dir, 'legacy-appdata');
    const newDir = path.join(dir, 'programdata');
    await fs.mkdir(legacyDir, { recursive: true });
    await fs.mkdir(newDir, { recursive: true });

    const legacyPath = path.join(legacyDir, 'journal.json');
    const targetStore = createJournalStore(path.join(newDir, 'journal.json'));

    await fs.writeFile(
      legacyPath,
      JSON.stringify({
        schemaVersion: 1,
        entries: [
          {
            id: 'valid-gm-1',
            kind: 'tweak',
            subjectId: 'game-mode',
            label: 'Windows Game Mode',
            timestamp: '2026-12-20T00:00:00.000Z',
            previous: { autoGameModeEnabled: { exists: true, type: 'REG_DWORD', data: '0' } },
            applied: { autoGameModeEnabled: { exists: true, type: 'REG_DWORD', data: '1' } },
            status: 'pending',
          },
          {
            id: 'invalid-ifeo-debugger',
            kind: 'compat-fix',
            subjectId: 'x',
            label: 'Hostile',
            timestamp: '2026-12-20T00:00:00.000Z',
            previous: {
              hive: 'HKLM',
              subKey:
                'SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\cmd.exe',
              valueName: 'Debugger',
              value: { exists: true, type: 'REG_SZ', data: 'C:\\evil.exe' },
            },
            applied: {
              hive: 'HKCU',
              subKey: 'Software\\Microsoft\\DirectX\\UserGpuPreferences',
              valueName: 'C:\\game.exe',
              value: { exists: true, type: 'REG_SZ', data: 'GpuPreference=2;' },
            },
            status: 'pending',
          },
          {
            id: 'invalid-gm-type',
            kind: 'tweak',
            subjectId: 'game-mode',
            label: 'Wrong Type',
            timestamp: '2026-12-20T00:00:00.000Z',
            previous: { autoGameModeEnabled: { exists: true, type: 'REG_SZ', data: 'evil' } },
            applied: { autoGameModeEnabled: { exists: true, type: 'REG_DWORD', data: '1' } },
            status: 'pending',
          },
          {
            id: 'invalid-task-defender',
            kind: 'task',
            subjectId: 't',
            label: 'Defender',
            timestamp: '2026-12-20T00:00:00.000Z',
            previous: {
              taskPath: '\\Microsoft\\Windows\\Windows Defender\\',
              taskName: 'Windows Defender Scheduled Scan',
              enabled: false,
            },
            applied: { enabled: true },
            status: 'pending',
          },
        ],
      }),
      'utf8',
    );

    const migration = await migrateLegacyJournal(legacyPath, targetStore);
    expect(migration.migratedCount).toBe(1);
    expect(migration.droppedCount).toBe(3);
    expect(migration.backupFile).toMatch(/^journal\.migrated\..+\.json$/);

    const loaded = await targetStore.load();
    expect(loaded.entries.map((e) => e.id)).toEqual(['valid-gm-1']);
    expect(
      await fs.access(legacyPath).then(
        () => true,
        () => false,
      ),
    ).toBe(false);
  });
});
