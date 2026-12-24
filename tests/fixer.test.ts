import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ExecRunner } from '../src/main/ops/exec';
import { mergeCompatFlag, runFixRecipe } from '../src/main/ops/games/fixerEngine';
import {
  FixRecipeValidationError,
  loadBundledFixRecipes,
  validateFixRecipe,
} from '../src/main/ops/games/fixerLoader';
import { createJournalStore } from '../src/main/ops/journal';
import { revertAnyJournalEntry } from '../src/main/ops/journalDispatcher';
import { createPrivacyGuard } from '../src/main/ops/privacyGuard';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'boostdeck-fixer-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    await fs.rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Game Fixer recipes and HKCU backup/revert', () => {
  it('validates all bundled recipes in resources/fixes/', async () => {
    const recipes = await loadBundledFixRecipes();
    expect(recipes.length).toBeGreaterThanOrEqual(4);
    for (const r of recipes) {
      for (const a of r.actions) {
        if (a.type === 'set-compat-flag') {
          expect(a.flag).not.toBe('RUNASADMIN');
        }
      }
    }
  });

  it('rejects unknown actions, RUNASADMIN, disallowed URIs, and arbitrary cache paths', async () => {
    await expect(
      validateFixRecipe({
        schemaVersion: 1,
        id: 'bad-action',
        name: 'Bad',
        targetType: 'game',
        actions: [{ id: 'a', type: 'run-shell', label: 'Bad', command: 'whoami' }],
      }),
    ).rejects.toThrow(FixRecipeValidationError);

    await expect(
      validateFixRecipe({
        schemaVersion: 1,
        id: 'bad-flag',
        name: 'Bad Flag',
        targetType: 'game',
        actions: [{ id: 'a', type: 'set-compat-flag', label: 'Admin', flag: 'RUNASADMIN' }],
      }),
    ).rejects.toThrow(FixRecipeValidationError);

    await expect(
      validateFixRecipe({
        schemaVersion: 1,
        id: 'bad-uri',
        name: 'Bad URI',
        targetType: 'game',
        actions: [
          { id: 'a', type: 'open-settings-page', label: 'Evil', uri: 'https://evil.example' },
        ],
      }),
    ).rejects.toThrow(FixRecipeValidationError);

    await expect(
      validateFixRecipe({
        schemaVersion: 1,
        id: 'bad-path',
        name: 'Bad Path',
        targetType: 'game',
        actions: [
          {
            id: 'a',
            type: 'clear-cache-folder',
            label: 'Docs',
            path: 'C:\\Users\\Sample\\Documents',
          },
        ],
      }),
    ).rejects.toThrow(FixRecipeValidationError);
  });

  it('merges compat flags preserving tilde and existing tokens', () => {
    expect(mergeCompatFlag(undefined, 'DISABLEDXMAXIMIZEDWINDOWEDMODE')).toBe(
      '~ DISABLEDXMAXIMIZEDWINDOWEDMODE',
    );
    expect(mergeCompatFlag('~ WIN8RTM', 'DISABLEDXMAXIMIZEDWINDOWEDMODE')).toBe(
      '~ WIN8RTM DISABLEDXMAXIMIZEDWINDOWEDMODE',
    );
    expect(mergeCompatFlag('~ WIN8RTM HIGHDPIAWARE', 'HIGHDPIAWARE')).toBe(
      '~ WIN8RTM HIGHDPIAWARE',
    );
  });

  it('journals HKCU compat and GPU preference changes and reverts them cleanly', async () => {
    const base = await makeTempDir();
    const exePath = path.join(base, 'TestGame.exe');
    await fs.writeFile(exePath, 'stub', 'utf8');
    const journal = createJournalStore(path.join(base, 'journal.json'));

    const fakeReg = new Map<string, string>();
    fakeReg.set(
      `HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Layers::${exePath}`,
      '~ WIN8RTM',
    );

    const mockExec: ExecRunner = async (cmd, args) => {
      if (cmd === 'reg.exe' && args[0] === 'query') {
        const key = `${args[1]}::${args[3]}`;
        const val = fakeReg.get(key);
        if (val === undefined) {
          return {
            command: cmd,
            args,
            stdout: '',
            stderr: '',
            exitCode: 1,
            dryRun: false,
            durationMs: 1,
          };
        }
        return {
          command: cmd,
          args,
          stdout: `    ${args[3]}    REG_SZ    ${val}\n`,
          stderr: '',
          exitCode: 0,
          dryRun: false,
          durationMs: 1,
        };
      }
      if (cmd === 'reg.exe' && args[0] === 'add') {
        fakeReg.set(`${args[1]}::${args[3]}`, args[7]);
        return {
          command: cmd,
          args,
          stdout: '',
          stderr: '',
          exitCode: 0,
          dryRun: false,
          durationMs: 1,
        };
      }
      if (cmd === 'reg.exe' && args[0] === 'delete') {
        fakeReg.delete(`${args[1]}::${args[3]}`);
        return {
          command: cmd,
          args,
          stdout: '',
          stderr: '',
          exitCode: 0,
          dryRun: false,
          durationMs: 1,
        };
      }
      return {
        command: cmd,
        args,
        stdout: '',
        stderr: '',
        exitCode: 0,
        dryRun: false,
        durationMs: 1,
      };
    };

    const recipe = await validateFixRecipe({
      schemaVersion: 1,
      id: 'test-recipe',
      name: 'Test Recipe',
      targetType: 'game',
      actions: [
        {
          id: 'fso',
          type: 'set-compat-flag',
          label: 'Disable FSO',
          description: '',
          flag: 'DISABLEDXMAXIMIZEDWINDOWEDMODE',
        },
        {
          id: 'gpu',
          type: 'set-gpu-preference',
          label: 'High GPU',
          description: '',
          preference: 'high-performance',
        },
      ],
    });

    const out = await runFixRecipe(recipe, {
      exePath,
      journal,
      exec: mockExec,
      guard: createPrivacyGuard(),
      skipAccountCheck: true,
    });
    expect(out.steps.map((s) => s.status)).toEqual(['applied', 'applied']);
    expect(
      fakeReg.get(
        `HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Layers::${exePath}`,
      ),
    ).toBe('~ WIN8RTM DISABLEDXMAXIMIZEDWINDOWEDMODE');
    expect(fakeReg.get(`HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences::${exePath}`)).toBe(
      'GpuPreference=2;',
    );

    // Revert both journaled changes
    for (const s of out.steps) {
      if (s.entryId) {
        const rev = await revertAnyJournalEntry(s.entryId, {
          journal,
          exec: mockExec,
          skipAccountCheck: true,
        });
        expect(rev.status).toBe('reverted');
      }
    }
    expect(
      fakeReg.get(
        `HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Layers::${exePath}`,
      ),
    ).toBe('~ WIN8RTM');
    expect(
      fakeReg.get(`HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences::${exePath}`),
    ).toBeUndefined();
  });
});
