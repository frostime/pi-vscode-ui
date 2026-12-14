---
title: Release Procedure
description: Version authority, verified extension publication and independent Windows Desktop delivery.
scope:
  - scripts/**
  - .github/workflows/**
  - package.json
  - apps/vscode/package.json
  - apps/desktop/**
  - packages/pi-rpc/package.json
updated: 2026-12-14
---

# Release Procedure

## Version and authorization

This procedure is for maintainer release operations. Contribution PRs follow `CONTRIBUTING.md` (`#leave-release-files-to-maintainers`): keep CHANGELOG and package/product versions unchanged and put suggested release notes in the PR description.

`apps/vscode/package.json` is the sole product version authority. Use `pnpm version:set <version>`; confirm a tag/version with `node scripts/version.mjs check [expected-version]`. Do not track a separate Desktop version. Edit the root `CHANGELOG.md`; VSIX packaging copies it into the extension rather than maintaining a second authored copy.

Tests, checkpoints and local candidates do not authorize merging, tagging or publication. Obtain that decision separately. Results identify a commit/archive; later source changes need affected checks and a rebuilt deliverable. Do not move published tags.

## VS Code extension release

1. Set the intended version and confirm supported VS Code/Pi assumptions.
2. Install locked dependencies, then run `pnpm check:vscode`, `pnpm package:vsix` and `pnpm verify:vsix`. These exclude Desktop; packaging rebuilds shared dependencies and the extension.
3. Exercise the versioned VSIX in clean local/remote hosts for affected runtime paths. Packaging alone does not establish GUI, theme or model compatibility; see `.dev/docs/testing.md` (`#evidence-boundaries`).
4. Review README/screenshots, privacy/security statements, notices and diagnostics for publication, then use the tested version commit for the tag workflow.

If authorized manual Marketplace publication is needed, publish the existing verified VSIX rather than rebuilding:

```bash
pnpm --dir apps/vscode exec vsce publish --packagePath ../../artifacts/FrostPi-<version>.vsix
```

The path is relative to `apps/vscode` (or use an absolute path). Configure authentication through vsce; FrostPi adds no local credential handling.

### Tag workflow and publishing credentials

`.github/workflows/release.yml` handles `v*` tags: check the tag version, run extension checks, build and verify the VSIX. Stable `vX.Y.Z` tags publish that same VSIX to Marketplace and Open VSX, then create the GitHub Release. Other valid version tags create GitHub prereleases without registry publication. Reruns skip an already published version; source downloads use GitHub's tag archives.

Stable publication requires the `marketplace-publish` GitHub environment:

- `AZURE_CLIENT_ID` and `AZURE_TENANT_ID` variables with an Entra federated identity holding Contributor access to the Marketplace publisher;
- `OVSX_PAT` with access to the Open VSX namespace.

Missing configuration or failed publication fails the release. Never put tokens in Git, packages, logs or chat. Check registry pages and installation from VS Code/VSCodium after publication.

## Desktop packaging (Windows x64)

Desktop ships as a signed MSI for all users with in-app updates. Build prerequisites are in `.dev/docs/development.md` (`#product-local-work`); recipients need Node 22.19+, Pi and WebView2, with Node/Pi available to a normal desktop launch. The MSI does not install those runtimes. Settings stay in `%APPDATA%/FrostPi` unless explicitly overridden; updating program files must not remove the profile or Pi history.

### Local build and packaged verification

```bash
pnpm build:desktop
```

Both root `build:desktop` and Desktop-local `build` rebuild JS and Rust. `build.mjs` then leaves a runnable layout at `src-tauri/target/release/` — the executable, `backend.cjs`, `pi-extensions/` and the runtime `package.json` — carrying the runnable subset of the MSI install inventory, with the renderer embedded. The MSI also installs the license notices and `Cargo.lock`. There is no staging-only packaging shortcut; do not edit sources or run competing builds while checking it.

Packaged verification is `node scripts/smoke.mjs` from `apps/desktop` against that layout, with optional `--real-pi`/`--native-dialogs`. The runner reports its artifact directory; record results in the change record, and read their limits in `.dev/docs/testing.md` (`#real-host-verification`).

### MSI and update signing

```bash
pnpm package:desktop:msi
```

The MSI build needs `FROSTPI_UPDATE_PUBLIC_KEY` (public), `TAURI_SIGNING_PRIVATE_KEY` (secret) and, when used, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (secret). The public key is embedded by the same Tauri configuration override used to compile the EXE. Ordinary `build:desktop` needs no keys and leaves updates disabled. Do not generate a new key per build: existing clients must continue to trust the signing identity. Private-key creation, backup and CI setup are release-operator responsibilities, outside the checkout and application profiles.

`package-msi.mjs` rebuilds JS/Rust, stages matching runtime resources and license notices, builds MSI and invokes the official Tauri signer. Compiler/build subprocesses do not receive private signing material. `packaging.mjs` owns common resource metadata; `msi-contract.mjs` checks necessary release inputs and writes the update manifest atomically. MSI packaging produces no provenance records, payload hash ledgers or separate signature audits.

Packaging includes project/JS/Rust license notices and source references, and fails when a locked Rust dependency's license text is unavailable. System runtimes are not bundled.

Outputs are `FrostPi-<version>-win32-x64.msi`, `.msi.sig` and `FrostPi-desktop-update.json` under `artifacts/`. The update target is `windows-x86_64-msi`; the stable endpoint is the latest GitHub Release's `FrostPi-desktop-update.json`. The application persists one downloaded version atomically and uses it after restart without fetching latest or downloading again during installation. Official updater behavior is retained; FrostPi does not add an attacked/tampered-package guarantee.

MSI installs for all users and requests administrator approval. Updates require every Desktop Session to be closed, save state before starting Windows Installer, and automatically reopen with the same data profile. Users must close other instances manually; FrostPi does not scan processes or coordinate updates across profiles. Windows Authenticode is separate from the updater signature: without an Authenticode certificate, Windows may still display an unknown-publisher warning.

### Independent Desktop release

Test Desktop locally **before pushing the release tag**. Run the affected automated tests locally, build the intended source commit and run `node scripts/smoke.mjs` from `apps/desktop`. Then accept the installed MSI with isolated data: confirm startup, send/reply, Stop, project/session switching, persistence after reopening and tray Exit/confirmation, and use the two-version upgrade procedure in `.dev/docs/testing.md` (`#windows-native-evidence`). Record the source commit, MSI version and observed results in the change record. Building or launching the MSI once does not establish two-version upgrade acceptance, and a timeout or closed test window alone is not a passed manual test.

`.github/workflows/desktop.yml` handles tags and manual dispatch independently of extension publication. The hosted job only compiles, packages and uploads Desktop; it does not run lint, typechecks, unit tests, Rust tests or GUI smoke. Local pre-release acceptance is the test gate. Do not reintroduce hosted test gates without a separate decision to change this release policy. Build and upload errors still fail publication; manual branch dispatch only packages a candidate without publishing.

Configure the repository variable `FROSTPI_UPDATE_PUBLIC_KEY` and the two signing secrets above before running the workflow. MSI packaging fails explicitly if its configuration is missing; it does not create or load key files.

For tags, `node apps/desktop/scripts/prepare-msi-release.mjs v<version>` checks the tag/version, the nonempty installer and the matching manifest target, URL and signature value. Desktop has no archive-integrity, payload-hash or clean-source gate, and `prepare-msi-release.mjs` does not audit provenance or verify cryptography.

CI rebuilds from the tag, so local acceptance covers the tested source, not the exact CI-produced bytes. The hosted MSI has publication-input checks only; do not call it GUI-verified.

The publish job downloads this run's MSI, signature and update manifest, then attaches them to the same GitHub Release as the extension, creating it if necessary. It uploads the update JSON last, only after the corresponding MSI and signature exist. Stable/prerelease status follows the tag. It uses `GITHUB_TOKEN`, not Marketplace credentials; workflow permissions are declared in the YAML.

Published assets are immutable: the workflow uploads without `--clobber` and fails if an asset with the same name already exists. It does not auto-skip byte-identical assets or resume partial uploads on retry; rebuilding a tag may change bytes and must not replace published files.

To supplement an existing release, an explicitly authorized local upload may attach a locally accepted MSI, its signature and the update manifest with `gh release upload <tag> <msi> <msi.sig> FrostPi-desktop-update.json`. Version/signature must match the tag, the source commit must match the tag (or have an identical Git tree, for example a release merge with unchanged contents), and the manifest must be uploaded last. Do not move the tag, rebuild after acceptance or use `--clobber` to replace existing assets.
