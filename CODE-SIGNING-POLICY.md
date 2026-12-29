# Code Signing Policy

## Status

BoostDeck is applying for free code signing provided by [SignPath.io](https://signpath.io/), certificate by [SignPath Foundation](https://signpath.org/). Early releases (including `v0.1.0`) are currently **unsigned**; code signing is disabled in CI until approval is complete.

Once approved and enabled, Windows releases will display the certificate issued to **SignPath Foundation**.

## Team roles

Roles correspond to permissions on `https://github.com/MeKaushal05/BoostDeck`:

- **Committers and reviewers:** Kaushal (`@MeKaushal05`) — repository owner and maintainer. Changes from external contributors require pull-request review and passing CI/CodeQL checks before merging to `main`.
- **Approvers:** Kaushal (`@MeKaushal05`) — reviews and approves each release signing request before any binary is signed.

If additional maintainers join the project, this policy will be updated to list them before granting signing or approval permissions.

## Signing scope and build integrity

Only official release artifacts built by GitHub Actions on `windows-latest` from version tags (`v*`) pointing to a commit on `main` (matching `package.json` version) may be submitted for signing.

When `SIGNING_ENABLED` is set to `true` in repository variables, `.github/workflows/release.yml` performs two-stage signing:

1. **Stage 1 — App executable:** Signs `BoostDeck.exe` (subject to SignPath Foundation confirming Electron app-host signing) and verifies `app.asar` integrity remains valid.
2. **Stage 2 — Installer package:** Signs `BoostDeck-Setup-<version>.exe` and its embedded uninstaller via SignPath Artifact Configuration XML.

After signing, CI computes `SHA256SUMS.txt` from the final installer, attaches a GitHub build provenance attestation (`actions/attest-build-provenance`), and publishes the release.

## What is never signed

BoostDeck never submits the following for signing:

- Pull-request builds, feature branches, or commits that are not on `main`
- Local builds created on developer workstations
- Unmodified third-party upstream binaries bundled in the package (`d3dcompiler_47.dll`, `ffmpeg.dll`, `vulkan-1.dll`, `vk_swiftshader.dll`, `dxcompiler.dll`, and `resources/elevate.exe`) under SignPath Foundation's own-source-code rules — already-signed system/Microsoft libraries (such as `d3dcompiler_47.dll`) are left untouched
- Malware, spyware, adware, potentially unwanted programs (PUPs), or bundled extras
- Arbitrary third-party files or forks

## Privacy statement

This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it.

- No account, sign-in, analytics, advertising, or telemetry.
- Privileged rollback state stays locally under `%PROGRAMDATA%/BoostDeck/`; user preferences stay under `%APPDATA%/BoostDeck/`.
- Network access occurs only when explicitly triggered by the user: ping checks, opening official HTTPS game server status pages in the system browser, or enabling the opt-in Discover static feed (off by default).

See [`docs/PRIVACY-AND-TRUST.md`](docs/PRIVACY-AND-TRUST.md) and [`SECURITY.md`](SECURITY.md) for full details.

## CI configuration (names only — no secrets in repository)

Signing remains off by default until `SIGNING_ENABLED` is set to `true` in **GitHub Settings → Secrets and variables → Actions**.

- **Repository variables:**
  - `SIGNING_ENABLED` (`true` to enable two-stage signing; unset/`false` builds unsigned releases)
  - `SIGNPATH_ORGANIZATION_ID`
  - `SIGNPATH_PROJECT_SLUG`
  - `SIGNPATH_SIGNING_POLICY_SLUG`
  - `SIGNPATH_INNER_ARTIFACT_CONFIG_SLUG`
  - `SIGNPATH_INSTALLER_ARTIFACT_CONFIG_SLUG`
- **Repository secret:**
  - `SIGNPATH_API_TOKEN`
