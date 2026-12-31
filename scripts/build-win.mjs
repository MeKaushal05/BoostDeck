import console from 'node:console';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';

const require = createRequire(import.meta.url);
const { build, Platform } = require('electron-builder');
const nsisUtil = require('app-builder-lib/out/targets/nsis/nsisUtil');

function parseArgs(argv) {
  let target = 'nsis';
  let prepackaged;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--target' && argv[i + 1]) {
      target = argv[++i];
    } else if (arg === '--prepackaged' && argv[i + 1]) {
      prepackaged = argv[++i];
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (target !== 'nsis' && target !== 'dir') {
    throw new Error(`Unsupported target: ${target} (expected "nsis" or "dir")`);
  }
  return { target, prepackaged };
}

async function main() {
  const { target, prepackaged } = parseArgs(process.argv.slice(2));

  // electron-builder ignores `packElevateHelper: false` when `perMachine: true`.
  // BoostDeck does not use electron-updater or elevate.exe (NSIS uses UAC_RunElevated and
  // BoostDeck self-elevates via its own ShellExecute "runas" script). Keep perMachine: true
  // and admin-only Program Files ACLs intact, and skip injecting unused elevate.exe.
  const helperProto = nsisUtil?.CopyElevateHelper?.prototype;
  if (!helperProto || typeof helperProto.addToArchive !== 'function') {
    throw new Error(
      'electron-builder internals changed: CopyElevateHelper.prototype.addToArchive not found. Review scripts/build-win.mjs before upgrading.',
    );
  }
  helperProto.addToArchive = async () => {
    console.log('Skipping unused resources/elevate.exe injection (perMachine kept true).');
  };

  const options = {
    targets: Platform.WINDOWS.createTarget([target]),
    publish: 'never',
    config: path.resolve(process.cwd(), 'electron-builder.yml'),
  };
  if (prepackaged) {
    options.prepackaged = path.resolve(process.cwd(), prepackaged);
  }

  const artifacts = await build(options);
  console.log('Build finished:', artifacts);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
