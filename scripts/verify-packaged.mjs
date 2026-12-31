import { Buffer } from 'node:buffer';
import { execFileSync, spawn } from 'node:child_process';
import console from 'node:console';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { clearTimeout, setTimeout } from 'node:timers';

const UNPACKED_DIR = path.resolve(process.cwd(), 'release', 'win-unpacked');
const EXE_PATH = path.join(UNPACKED_DIR, 'BoostDeck.exe');

// Explicit allowlist of unmodified upstream binaries bundled by Electron that are
// currently unsigned. Any other unsigned .exe or .dll fails verification.
const ALLOWED_UNSIGNED_FILES = new Set([
  'boostdeck_wer.dll',
  'dxcompiler.dll',
  'ffmpeg.dll',
  'vk_swiftshader.dll',
  'vulkan-1.dll',
]);
if (process.env.SIGNING_ENABLED !== 'true') {
  ALLOWED_UNSIGNED_FILES.add('boostdeck.exe');
}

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

function listPeFiles(rootDir) {
  const results = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (/\.(exe|dll)$/i.test(entry.name)) {
        results.push(full);
      }
    }
  };
  walk(rootDir);
  return results.sort();
}

function checkBinariesAndSignatures(rootDir) {
  const files = listPeFiles(rootDir);
  if (files.length === 0) {
    throw new Error(`No .exe or .dll files found in ${rootDir}`);
  }
  const psScript = [
    '$ErrorActionPreference = "Stop"',
    'Import-Module Microsoft.PowerShell.Security -ErrorAction Stop',
    '$paths = @($env:BOOSTDECK_CHECK_FILES -split "\\r?\\n" | Where-Object { $_ })',
    '$out = foreach ($p in $paths) {',
    '  $s = Get-AuthenticodeSignature -LiteralPath $p',
    '  [PSCustomObject]@{ path = $p; status = [string]$s.Status; signer = if ($s.SignerCertificate) { [string]$s.SignerCertificate.Subject } else { "" } }',
    '}',
    'ConvertTo-Json -InputObject @($out) -Compress',
  ].join('\n');
  // Clear PSModulePath inherited from PowerShell 7 (pwsh) so Windows PowerShell 5.1
  // loads its own Microsoft.PowerShell.Security module cleanly on CI runners.
  const childEnv = { ...process.env, BOOSTDECK_CHECK_FILES: files.join('\n') };
  delete childEnv.PSModulePath;
  const raw = execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', psScript],
    {
      encoding: 'utf8',
      windowsHide: true,
      env: childEnv,
    },
  );
  const rows = JSON.parse(raw);
  const unexpected = [];
  console.log('Packaged .exe/.dll signature inventory:');
  for (const row of rows) {
    const rel = path.relative(rootDir, row.path).replace(/\\/g, '/');
    const relLower = rel.toLowerCase();
    const signerLabel = row.signer || '<none>';
    console.log(`  - ${rel} | ${row.status} | ${signerLabel}`);
    if (relLower === 'resources/elevate.exe' || path.basename(relLower) === 'elevate.exe') {
      unexpected.push(`${rel} (unused elevate.exe must not be packaged)`);
      continue;
    }
    if (row.status !== 'Valid' && !ALLOWED_UNSIGNED_FILES.has(relLower)) {
      unexpected.push(`${rel} (status=${row.status}, not in unsigned allowlist)`);
    }
  }
  if (unexpected.length > 0) {
    throw new Error(
      `Unexpected packaged binaries:\n${unexpected.map((u) => `  - ${u}`).join('\n')}`,
    );
  }
  console.log(`Binary signature allowlist OK (${rows.length} files checked).`);
}

async function main() {
  if (process.platform !== 'win32') {
    console.log('verify:packaged skipped on non-Windows platform.');
    return;
  }
  if (!fs.existsSync(EXE_PATH)) {
    throw new Error(`Packaged binary not found: ${EXE_PATH}`);
  }

  // 0. Audit every packaged .exe and .dll against the unsigned allowlist and forbid elevate.exe.
  checkBinariesAndSignatures(UNPACKED_DIR);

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
