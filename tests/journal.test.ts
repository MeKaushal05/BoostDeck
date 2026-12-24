import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createJournalStore } from '../src/main/ops/journal';

describe('journal.ts atomic persistence and recovery', () => {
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
      previous: { exists: true, type: 'REG_DWORD', data: '0' },
      applied: { exists: true, type: 'REG_DWORD', data: '1' },
    });

    const files = await fs.readdir(dir);
    expect(files).toEqual(['journal.json']);

    // Simulate app restart with a brand-new store instance.
    const store2 = createJournalStore(journalPath);
    const pending = await store2.listPending();
    expect(pending).toHaveLength(1);
    expect(pending[0].id).toBe(created.id);
    expect(pending[0].previous).toEqual({ exists: true, type: 'REG_DWORD', data: '0' });
  });

  it('reverts a single entry and reverts all entries newest-first', async () => {
    const store = createJournalStore(journalPath);
    const a = await store.recordBeforeChange({
      kind: 'tweak',
      subjectId: 'game-mode',
      label: 'First',
      previous: 0,
      applied: 1,
    });
    const b = await store.recordBeforeChange({
      kind: 'tweak',
      subjectId: 'pointer-precision',
      label: 'Second',
      previous: 1,
      applied: 0,
    });
    const c = await store.recordBeforeChange({
      kind: 'tweak',
      subjectId: 'game-mode',
      label: 'Third',
      previous: 1,
      applied: 2,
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
});
