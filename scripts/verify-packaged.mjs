import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import console from 'node:console';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { clearTimeout, setTimeout } from 'node:timers';

const EXE_PATH = path.resolve(process.cwd(), 'release', 'win-unpacked', 'BoostDeck.exe');

const EXPECTED_FUSES = {
  RunAsNode: 'DISABLED',
  EnableCookieEncryption: 'ENABLED',
  EnableNodeOptionsEnvironmentVariable: 'DISABLED',
  EnableNodeCliInspectArguments: 'DISABLED',
  EnableEmbeddedAsarIntegrityValidation: 'ENABLED',
  OnlyLoadAppFromAsar: 'ENABLED',
  GrantFileProtocolExtraPrivileges: 'ENABLED',
};

const FUSE_SENTINEL = Buffer.from('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX');
const FUSE_NAMES = [
  'RunAsNode',
  'EnableCookieEncryption',
  'EnableNodeOptionsEnvironmentVariable',
  'EnableNodeCliInspectArguments',
  'EnableEmbeddedAsarIntegrityValidation',
  'OnlyLoadAppFromAsar',
  'LoadBrowserProcessSpecificV8Snapshot',
  'GrantFileProtocolExtraPrivileges',
  'Fuse_8',
];

function readFuses(exePath) {
  const buf = fs.readFileSync(exePath);
  const idx = buf.indexOf(FUSE_SENTINEL);
  if (idx < 0) {
    throw new Error('Electron fuse sentinel not found in BoostDeck.exe');
  }
  const version = buf[idx + FUSE_SENTINEL.length];
  const length = buf[idx + FUSE_SENTINEL.length + 1];
  const fuses = {};
  for (let i = 0; i < length; i++) {
    const b = buf[idx + FUSE_SENTINEL.length + 2 + i];
    const name = FUSE_NAMES[i] ?? `Fuse_${i}`;
    fuses[name] = b === 49 ? 'ENABLED' : b === 48 ? 'DISABLED' : String(b);
  }
  return { version, fuses, buf };
}

function runExe(args, extraEnv = {}, timeoutMs = 25_000) {
  return new Promise((resolve, reject) => {
    const child = spawn(EXE_PATH, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      env: { ...process.env, ...extraEnv },
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);
    child.stdout.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    });
  });
}

async function main() {
  if (process.platform !== 'win32') {
    console.log('verify:packaged skipped on non-Windows platform.');
    return;
  }
  if (!fs.existsSync(EXE_PATH)) {
    throw new Error(`Packaged binary not found: ${EXE_PATH}`);
  }

  // 1. Verify Electron fuses match exact expected configuration.
  const { version, fuses, buf } = readFuses(EXE_PATH);
  if (version !== 1) {
    throw new Error(`Unexpected Electron fuse version: ${version}`);
  }
  for (const [name, expected] of Object.entries(EXPECTED_FUSES)) {
    if (fuses[name] !== expected) {
      throw new Error(`Fuse mismatch for ${name}: expected ${expected}, got ${fuses[name]}`);
    }
  }
  console.log('Fuses OK:', JSON.stringify(fuses));

  // 2. Verify PE manifest uses asInvoker so Chromium sandbox can spawn restricted child tokens.
  if (!/requestedExecutionLevel\s+level="asInvoker"/.test(buf.toString('utf8'))) {
    throw new Error('BoostDeck.exe PE manifest must use requestedExecutionLevel level="asInvoker"');
  }
  console.log('Manifest OK: requestedExecutionLevel="asInvoker"');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'boostdeck-selftest-'));
  try {
    const userData = path.join(tmpRoot, 'user-data');
    const logFile = path.join(tmpRoot, 'chromium.log');
    fs.mkdirSync(userData, { recursive: true });
    const isolatedEnv = {
      BOOSTDECK_DRY_RUN: '1',
      APPDATA: path.join(tmpRoot, 'Roaming'),
      LOCALAPPDATA: path.join(tmpRoot, 'Local'),
      USERPROFILE: tmpRoot,
      ProgramData: path.join(tmpRoot, 'ProgramData'),
    };

    // 3. Startup self-test with Chromium sandbox ON (no --no-sandbox, no RunAsInvoker shim).
    const res = await runExe(
      [
        '--startup-selftest',
        '--enable-logging=file',
        `--log-file=${logFile}`,
        '--v=1',
        `--user-data-dir=${userData}`,
      ],
      isolatedEnv,
    );
    if (res.timedOut || res.code !== 0 || !res.stdout.includes('STARTUP_SELFTEST_OK')) {
      const logTail = fs.existsSync(logFile)
        ? fs.readFileSync(logFile, 'utf8').split(/\r?\n/).slice(-30).join('\n')
        : '';
      throw new Error(
        `Packaged startup self-test failed (code=${res.code}, timedOut=${res.timedOut})\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}\nLOG:\n${logTail}`,
      );
    }
    const okLine = res.stdout
      .split(/\r?\n/)
      .find((line) => line.startsWith('STARTUP_SELFTEST_OK '));
    console.log(okLine);

    // 4. Confirm ELECTRON_RUN_AS_NODE is blocked while startup self-test still passes.
    const nodeRes = await runExe(
      ['--startup-selftest', '-e', 'console.log("SHOULD_NOT_RUN")', `--user-data-dir=${userData}`],
      { ...isolatedEnv, ELECTRON_RUN_AS_NODE: '1' },
    );
    if (
      nodeRes.stdout.includes('SHOULD_NOT_RUN') ||
      nodeRes.timedOut ||
      nodeRes.code !== 0 ||
      !nodeRes.stdout.includes('STARTUP_SELFTEST_OK')
    ) {
      throw new Error(
        `ELECTRON_RUN_AS_NODE check failed (code=${nodeRes.code})\nSTDOUT:\n${nodeRes.stdout}\nSTDERR:\n${nodeRes.stderr}`,
      );
    }
    console.log('ELECTRON_RUN_AS_NODE blocked OK');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
