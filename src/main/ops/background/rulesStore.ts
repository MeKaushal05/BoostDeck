import path from 'node:path';
import type { BackgroundRule } from '@shared/ipc';
import { getDefaultPrivacyGuard, type PrivacyGuard } from '../privacyGuard';
import { evaluateProcessLock, normalizeExeKey } from './locked';

export interface SavedBackgroundRule {
  rule: BackgroundRule;
  forceClose: boolean;
  displayName?: string;
  updatedAt: string;
}

export interface BackgroundRulesSnapshot {
  schemaVersion: 1;
  rules: Record<string, SavedBackgroundRule>;
}

const VALID_RULES = new Set<string>([
  'leave',
  'lower_priority',
  'close_reopen',
  'keep_off_startup',
]);

export function getDefaultRulesPath(): string {
  const appData = process.env.APPDATA;
  if (!appData) {
    throw new Error('APPDATA environment variable is not set.');
  }
  return path.join(appData, 'BoostDeck', 'rules.json');
}

export class LockedItemError extends Error {
  readonly exeKey: string;
  readonly reason: string;

  constructor(exeKey: string, reason: string) {
    super(`Cannot set a rule for locked item "${exeKey}": ${reason}`);
    this.name = 'LockedItemError';
    this.exeKey = exeKey;
    this.reason = reason;
  }
}

export interface RulesStore {
  readonly filePath: string;
  load(): Promise<BackgroundRulesSnapshot>;
  setRule(input: {
    exe: string;
    rule: BackgroundRule;
    forceClose?: boolean;
    displayName?: string;
    category?: string;
    activeGameExes?: ReadonlySet<string>;
    activeLauncherExes?: ReadonlySet<string>;
  }): Promise<BackgroundRulesSnapshot>;
  setForceClose(input: {
    exe: string;
    forceClose: boolean;
    category?: string;
  }): Promise<BackgroundRulesSnapshot>;
  setBulkRule(input: {
    exes: readonly string[];
    rule: BackgroundRule;
    activeGameExes?: ReadonlySet<string>;
    activeLauncherExes?: ReadonlySet<string>;
  }): Promise<{
    snapshot: BackgroundRulesSnapshot;
    updated: string[];
    skippedLocked: Array<{ exe: string; reason: string }>;
  }>;
  replaceAll(snapshot: BackgroundRulesSnapshot): Promise<BackgroundRulesSnapshot>;
}

const RESERVED_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_RULES_BYTES = 1 * 1024 * 1024;

function isValidSnapshot(value: unknown): value is BackgroundRulesSnapshot {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  if (
    obj.schemaVersion !== 1 ||
    !obj.rules ||
    typeof obj.rules !== 'object' ||
    Array.isArray(obj.rules)
  ) {
    return false;
  }
  for (const [k, v] of Object.entries(obj.rules as Record<string, unknown>)) {
    if (RESERVED_OBJECT_KEYS.has(k)) continue;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
    const entry = v as Record<string, unknown>;
    if (typeof entry.rule !== 'string' || !VALID_RULES.has(entry.rule)) return false;
    if (typeof entry.forceClose !== 'boolean') return false;
  }
  return true;
}

export function createRulesStore(
  options: { filePath?: string; guard?: PrivacyGuard } = {},
): RulesStore {
  const filePath = options.filePath ?? getDefaultRulesPath();
  const guard = options.guard ?? getDefaultPrivacyGuard();

  const load = async (): Promise<BackgroundRulesSnapshot> => {
    try {
      const st = await guard.lstatEntry(filePath);
      if (!st || !st.isFile || st.isSymbolicLink || st.size > MAX_RULES_BYTES) {
        return { schemaVersion: 1, rules: {} };
      }
      const raw = await guard.readFile(filePath, 'utf8');
      const parsed: unknown = JSON.parse(raw.replace(/^\uFEFF/, ''));
      if (isValidSnapshot(parsed)) {
        // Never honor stale rules for locked items or prototype keys even if edited externally.
        const sanitized: Record<string, SavedBackgroundRule> = Object.create(null);
        for (const [key, entry] of Object.entries(parsed.rules)) {
          if (RESERVED_OBJECT_KEYS.has(key)) continue;
          const norm = normalizeExeKey(key);
          if (!norm || RESERVED_OBJECT_KEYS.has(norm)) continue;
          if (!evaluateProcessLock(norm).locked) {
            sanitized[norm] = entry;
          }
        }
        return { schemaVersion: 1, rules: { ...sanitized } };
      }
    } catch {
      // Missing or malformed file falls back safely to default ("leave everything alone").
    }
    return { schemaVersion: 1, rules: {} };
  };

  const save = async (snapshot: BackgroundRulesSnapshot): Promise<void> => {
    const payload = JSON.stringify(snapshot, null, 2) + '\n';
    await guard.writeFile(filePath, payload, { ensureParentDir: true });
  };

  const setRule: RulesStore['setRule'] = async (input) => {
    const exeKey = normalizeExeKey(input.exe);
    if (!exeKey || !VALID_RULES.has(input.rule)) {
      throw new Error(`Invalid background rule update for "${input.exe}".`);
    }
    const lock = evaluateProcessLock(exeKey, {
      category: input.category,
      activeGameExes: input.activeGameExes,
      activeLauncherExes: input.activeLauncherExes,
    });
    if (lock.locked) {
      throw new LockedItemError(exeKey, lock.reason ?? 'Protected process');
    }

    const current = await load();
    const prev = current.rules[exeKey];
    if (input.rule === 'leave') {
      delete current.rules[exeKey];
    } else {
      current.rules[exeKey] = {
        rule: input.rule,
        forceClose: input.forceClose ?? prev?.forceClose ?? false,
        displayName: input.displayName ?? prev?.displayName,
        updatedAt: new Date().toISOString(),
      };
    }
    await save(current);
    return current;
  };

  const setForceClose: RulesStore['setForceClose'] = async (input) => {
    const exeKey = normalizeExeKey(input.exe);
    const lock = evaluateProcessLock(exeKey, { category: input.category });
    if (lock.locked) {
      throw new LockedItemError(exeKey, lock.reason ?? 'Protected process');
    }

    const current = await load();
    const existing = current.rules[exeKey];
    if (!existing) {
      current.rules[exeKey] = {
        rule: 'leave',
        forceClose: input.forceClose,
        updatedAt: new Date().toISOString(),
      };
    } else {
      existing.forceClose = input.forceClose;
      existing.updatedAt = new Date().toISOString();
    }
    await save(current);
    return current;
  };

  const setBulkRule: RulesStore['setBulkRule'] = async (input) => {
    if (!VALID_RULES.has(input.rule)) {
      throw new Error(`Invalid bulk rule: ${String(input.rule)}`);
    }
    const current = await load();
    const updated: string[] = [];
    const skippedLocked: Array<{ exe: string; reason: string }> = [];

    for (const rawExe of input.exes) {
      const exeKey = normalizeExeKey(rawExe);
      const lock = evaluateProcessLock(exeKey, {
        activeGameExes: input.activeGameExes,
        activeLauncherExes: input.activeLauncherExes,
      });
      if (lock.locked) {
        skippedLocked.push({ exe: exeKey, reason: lock.reason ?? 'Protected process' });
        continue;
      }
      if (input.rule === 'leave') {
        delete current.rules[exeKey];
      } else {
        const prev = current.rules[exeKey];
        current.rules[exeKey] = {
          rule: input.rule,
          forceClose: prev?.forceClose ?? false,
          displayName: prev?.displayName,
          updatedAt: new Date().toISOString(),
        };
      }
      updated.push(exeKey);
    }

    await save(current);
    return { snapshot: current, updated, skippedLocked };
  };

  const replaceAll: RulesStore['replaceAll'] = async (snapshot) => {
    const clean: Record<string, SavedBackgroundRule> = {};
    for (const [rawKey, entry] of Object.entries(snapshot.rules)) {
      const exeKey = normalizeExeKey(rawKey);
      if (!evaluateProcessLock(exeKey).locked && VALID_RULES.has(entry.rule)) {
        clean[exeKey] = entry;
      }
    }
    const next: BackgroundRulesSnapshot = { schemaVersion: 1, rules: clean };
    await save(next);
    return next;
  };

  return { filePath, load, setRule, setForceClose, setBulkRule, replaceAll };
}
