# Contributing to BoostDeck

Thanks for your interest in contributing. Read [`SPEC.md`](SPEC.md) before making changes—especially Section 2 (Hard rules).

## Local setup

Requires Windows 10/11, Node.js LTS, and Git. Use `npm.cmd` in Windows PowerShell if `npm.ps1` is blocked by execution policy.

```powershell
npm.cmd install
npm.cmd run dev
```

## Checks before opening a PR

All of the following must pass with zero errors:

```powershell
npm.cmd run format:check
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test
npm.cmd run build
```

If you change UI code or CSS tokens:

- Verify both dark and light themes at `1100×720` and `960×620`.
- Keep WCAG AA text contrast at `>= 4.5:1` (`tests/contrast.test.ts` checks `tokens.css`).
- Do not add external fonts, CDN links, emoji icons, or fabricated telemetry.

## Commit style

- Keep commits focused and scoped to one phase or task.
- Use clear messages such as `Phase 2: Background Manager (rules, startup apps, locked items)` or `docs: update security reporting steps`.
- Never force-push `main`, and never commit secrets, tokens, `.env` files, build outputs (`out/`, `dist/`, `release/`), or archives.

## Non-negotiable rules (from `SPEC.md` Section 2)

1. **No game interference.** Never inject into, hook, attach to, or read memory of any game or anti-cheat process.
2. **Reversible by default.** Record previous values in the journal before changing settings. Explicitly labeled irreversible actions (like Winsock reset) require a confirmation dialog stating they cannot be undone.
3. **Scan before delete.** Cleaning always previews sizes/paths first and deletes only inside allowlisted roots.
4. **Personal-data firewall.** Route all file operations through `privacyGuard.ts` (once added in Phase 1). Never touch personal, cloud-sync, browser, messaging, or email folders.
5. **User decides what runs.** Defaults leave every app alone; system, security, driver, anti-cheat, and active game/launcher processes stay locked.
6. **No shell string building.** Use `child_process.execFile` with argument arrays and strict input validation.
7. **Honest claims.** Report only measurable values—no fabricated percentages or FPS-gain promises.
8. **No telemetry, accounts, ads, or bundled software.** Network access is opt-in only.
9. **Electron security.** Keep `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, typed `contextBridge`, and strict CSP.
10. **Confirm risky actions.** Medium/high-risk changes must show a confirmation dialog describing exactly what changes.
11. **Out of scope forever.** No registry "cleaning", driver updating, disabling Windows Defender or Windows Update, debloat scripts, or overclocking.
