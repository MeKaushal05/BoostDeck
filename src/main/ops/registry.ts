import { runExec, type ExecRunner } from './exec';

export type RegHive = 'HKCU' | 'HKLM';
export type RegValueType = 'REG_SZ' | 'REG_EXPAND_SZ' | 'REG_DWORD' | 'REG_QWORD' | 'REG_BINARY';

export interface RegValue {
  exists: boolean;
  type?: RegValueType;
  data?: string;
}

export interface RegKeyTarget {
  hive: RegHive;
  subKey: string;
  valueName: string;
}

export interface RegWriteResult {
  target: RegKeyTarget;
  previous: RegValue;
  written: { type: RegValueType; data: string };
  dryRun: boolean;
}

export const SAFE_EXE_NAME_REGEX = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,63}\.exe$/;
const RESERVED_WINDOWS_NAMES = new Set([
  'con',
  'prn',
  'aux',
  'nul',
  'com1',
  'com2',
  'com3',
  'com4',
  'com5',
  'com6',
  'com7',
  'com8',
  'com9',
  'lpt1',
  'lpt2',
  'lpt3',
  'lpt4',
  'lpt5',
  'lpt6',
  'lpt7',
  'lpt8',
  'lpt9',
]);

const ALLOWED_HIVES = new Set<string>(['HKCU', 'HKLM']);
const ALLOWED_TYPES = new Set<string>([
  'REG_SZ',
  'REG_EXPAND_SZ',
  'REG_DWORD',
  'REG_QWORD',
  'REG_BINARY',
]);

export function validateExeName(exeName: string): string {
  if (typeof exeName !== 'string' || !SAFE_EXE_NAME_REGEX.test(exeName)) {
    throw new Error(`Invalid executable name: ${String(exeName)}`);
  }
  if (exeName.includes('..') || exeName.includes('/') || exeName.includes('\\')) {
    throw new Error(`Executable name must not contain path segments: ${exeName}`);
  }
  const stem = exeName.slice(0, -4).split('.')[0].trim().toLowerCase();
  if (RESERVED_WINDOWS_NAMES.has(stem)) {
    throw new Error(`Reserved Windows device name is not allowed: ${exeName}`);
  }
  return exeName;
}

function formatFullKeyPath(target: RegKeyTarget): string {
  if (!ALLOWED_HIVES.has(target.hive)) {
    throw new Error(`Unsupported registry hive: ${String(target.hive)}`);
  }
  if (!target.subKey || /[\0\r\n]/.test(target.subKey)) {
    throw new Error('Invalid registry subKey.');
  }
  if (!target.valueName || /[\0\r\n]/.test(target.valueName)) {
    throw new Error('Invalid registry valueName.');
  }
  const normalizedSubKey = target.subKey.replace(/^\\+|\\+$/g, '');
  return `${target.hive}\\${normalizedSubKey}`;
}

export function normalizeRegData(type: RegValueType, rawData: string): string {
  if (type === 'REG_DWORD' || type === 'REG_QWORD') {
    const trimmed = rawData.trim();
    if (/^0x[0-9a-f]+$/i.test(trimmed)) {
      return String(parseInt(trimmed, 16));
    }
    if (/^\d+$/.test(trimmed)) {
      return String(Number(trimmed));
    }
    return trimmed;
  }
  return rawData;
}

export function regValuesEqual(a: RegValue, b: RegValue): boolean {
  if (!a.exists && !b.exists) return true;
  if (a.exists !== b.exists) return false;
  if (a.type !== b.type) return false;
  if (a.type && b.type && a.data !== undefined && b.data !== undefined) {
    return normalizeRegData(a.type, a.data) === normalizeRegData(b.type, b.data);
  }
  return a.data === b.data;
}

export function parseRegQueryOutput(stdout: string, valueName: string): RegValue {
  const escaped = valueName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const lineRe = new RegExp(`^\\s*${escaped}\\s+(REG_[A-Z_]+)\\s*(.*)$`, 'im');
  const match = stdout.match(lineRe);
  if (!match) {
    return { exists: false };
  }
  const type = match[1].toUpperCase() as RegValueType;
  if (!ALLOWED_TYPES.has(type)) {
    return { exists: false };
  }
  const raw = match[2].trim();
  return {
    exists: true,
    type,
    data: normalizeRegData(type, raw),
  };
}

export async function readRegistryValue(
  target: RegKeyTarget,
  exec: ExecRunner = runExec,
): Promise<RegValue> {
  const fullKey = formatFullKeyPath(target);
  const res = await exec('reg.exe', ['query', fullKey, '/v', target.valueName], {
    allowNonZeroExit: true,
  });
  if (res.dryRun || res.exitCode !== 0) {
    return { exists: false };
  }
  return parseRegQueryOutput(res.stdout, target.valueName);
}

export async function writeRegistryValue(
  target: RegKeyTarget,
  type: RegValueType,
  data: string,
  exec: ExecRunner = runExec,
): Promise<RegWriteResult> {
  const fullKey = formatFullKeyPath(target);
  if (!ALLOWED_TYPES.has(type)) {
    throw new Error(`Unsupported registry value type: ${String(type)}`);
  }
  if (typeof data !== 'string' || /[\0\r\n]/.test(data)) {
    throw new Error('Invalid registry value data.');
  }
  const normalizedData = normalizeRegData(type, data);
  const previous = await readRegistryValue(target, exec);

  const res = await exec('reg.exe', [
    'add',
    fullKey,
    '/v',
    target.valueName,
    '/t',
    type,
    '/d',
    normalizedData,
    '/f',
  ]);

  return {
    target,
    previous,
    written: { type, data: normalizedData },
    dryRun: res.dryRun,
  };
}

export async function deleteRegistryValue(
  target: RegKeyTarget,
  exec: ExecRunner = runExec,
): Promise<{ target: RegKeyTarget; previous: RegValue; dryRun: boolean }> {
  const fullKey = formatFullKeyPath(target);
  const previous = await readRegistryValue(target, exec);
  if (!previous.exists) {
    return { target, previous, dryRun: false };
  }
  const res = await exec('reg.exe', ['delete', fullKey, '/v', target.valueName, '/f']);
  return { target, previous, dryRun: res.dryRun };
}

export async function restoreRegistryValue(
  target: RegKeyTarget,
  previous: RegValue,
  exec: ExecRunner = runExec,
): Promise<void> {
  const fullKey = formatFullKeyPath(target);
  if (!previous.exists) {
    await exec('reg.exe', ['delete', fullKey, '/v', target.valueName, '/f'], {
      allowNonZeroExit: true,
    });
    return;
  }
  if (!previous.type || previous.data === undefined) {
    throw new Error(
      `Cannot restore registry value ${fullKey}\\${target.valueName}: incomplete snapshot.`,
    );
  }
  await exec('reg.exe', [
    'add',
    fullKey,
    '/v',
    target.valueName,
    '/t',
    previous.type,
    '/d',
    normalizeRegData(previous.type, previous.data),
    '/f',
  ]);
}
