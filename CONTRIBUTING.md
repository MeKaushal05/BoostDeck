# Contributing to BoostDeck

Thanks for contributing to BoostDeck.

## Local setup

Requires Windows 10 or 11 (64-bit), **Node.js LTS**, and **Git**. In Windows PowerShell, use `npm.cmd` if script execution policy blocks `npm.ps1`.

```powershell
git clone https://github.com/MeKaushal05/BoostDeck.git
cd BoostDeck
npm.cmd install
npm.cmd run dev
```

## Coding standards and checks

Before opening a pull request, run all checks and make sure they pass cleanly:

```powershell
npm.cmd run format:check
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test
npm.cmd run build
```

To verify the packaged Windows binary with Chromium's sandbox enabled (matching CI):

```powershell
npx.cmd electron-builder --win dir --publish never
npm.cmd run verify:packaged
```

Guidelines:

- Keep TypeScript strict and avoid disabling lint rules unless necessary.
- Keep UI text at `12 px` or larger, use bundled local fonts (no CDNs), and maintain `>= 4.5:1` contrast in both dark and light themes (`tests/contrast.test.ts`).
- Keep Electron security intact: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, typed `contextBridge`, and strict CSP headers.
- Run external commands only with `child_process.execFile` and argument arrays—never interpolate user input into shell strings.
- Respect BoostDeck's safety boundaries: never touch personal/browser/cloud-sync data, never hook or read game or anti-cheat memory, keep system tweaks reversible (except explicitly labeled confirmation-gated actions such as Winsock reset), and never make unverified FPS claims.

## Submitting a pull request

1. Create a focused branch from `main`.
2. Make one logical change per pull request (avoid mixing refactors with features).
3. Never commit secrets, tokens, `.env` files, build output (`out/`, `dist/`, `release/`), or archives.
4. Use clear, descriptive commit messages.
5. Open a pull request describing what changed for the user and how you tested it on Windows.
