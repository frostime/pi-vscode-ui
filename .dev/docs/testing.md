---
title: Testing Strategy
description: Select checks by changed responsibility, run isolated Host verification and interpret the results.
scope:
  - apps/**/test/**
  - packages/**/test/**
  - scripts/test/**
updated: 2026-12-31
---

# Testing Strategy

## Start with the changed responsibility

Start with the affected file or package. `.agents/skills/dual-maintenance/SKILL.md` selects product ownership; a VS Code integration does not require a Desktop launch.

| Responsibility | Test owner/environment |
|---|---|
| RPC mechanics and dialects | `packages/pi-rpc`; decoder, fake processes and protocol fixtures |
| Shared Runtime/projection | `apps/pi-client/test/unit`; isolated Pi settings and controlled children |
| Shared Registry/configuration/bridge | `apps/pi-client/test/host`; injected services, no native hosts |
| Shared UI/browser behavior | `apps/vscode/test/unit`; jsdom `*.dom.test.ts` components |
| VS Code adapter and coordination | `apps/vscode/test`; mocked services or the actual Extension Host E2E runner |
| Desktop adaptation and state | `apps/desktop/test`; injected native services; real GUI smoke is separate |
| Provider Usage engine | `packages/provider-usage`; synthetic credentials and controlled network boundaries |

Shared UI tests live in the extension package but protect both products. Vitest separates ordinary unit/SSR and DOM projects; DOM tests use browser resolution. Shared-client backend tests are not component coverage.

```bash
pnpm --dir <package> exec vitest run <test-file>
pnpm --dir <package> exec vitest <test-file>       # watch
```

Finish shared boundary/assembly changes with `pnpm check`: version policy, lint, types, tests (including engineering scripts), both JS builds and extension bundle budgets. `pnpm check:vscode` excludes Desktop-only packages. Neither gate runs Rust, GUI smoke, E2E or packaged verification; select those explicitly below.

Shared UI changes affecting host-supplied themes, typography, resource URLs or shell integration need Desktop build/smoke. A component-private style edit alone does not; use focused tests and the [UI spec](design/ui-spec.md) for appearance, keyboard and narrow-width checks. DOM tests cannot establish rendered fonts or native resource loading.

## Real-client UI interaction

For the real VS Code command palette and FrostPi Webview, use the repository skill at `.agents/skills/frostpi-vscode-gui/SKILL.md`. It routes both exploratory Playwright use and the Close Session smoke test through an isolated VS Code window with fake Pi. The smoke verifies FrostPi's response to Cancel and Confirm through a workbench-rendered custom dialog. It does not exercise Windows-native confirmation or Open/Save file pickers.

Use Desktop's CDP runner for real-browser layout, input and focus checks. Build with `pnpm build:desktop` first: JS-only output does not update the embedded renderer. See [development prerequisites](development.md#product-local-work).

Extend `apps/desktop/scripts/smoke.mjs` with its existing fixtures/waits and `cdp-client.mjs`; do not add another automation path. Tell the user before running it: it opens and operates visible windows, including close/reopen and crash checks. Desktop results do not establish VS Code bindings or native dialog behavior unless that operation is exercised.

## Real Host verification

Commands run from the repository root unless another directory is shown.

| Task | Entry | Prerequisite/effect |
|---|---|---|
| Extension Host E2E | `node apps/vscode/test/e2e/runTest.cjs` | Build the extension first; uses/downloads VS Code and opens an isolated Host |
| Rust compile check | `cargo check --locked --manifest-path apps/desktop/src-tauri/Cargo.toml` | Windows toolchain and current JS/renderer; no window |
| Rust tests | `cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --features custom-protocol` | Same prerequisite; embeds renderer assets and runs Rust tests, not GUI |
| Desktop GUI smoke | From `apps/desktop`: `node scripts/smoke.mjs` | Complete Desktop build; default exe path is relative to that directory |
| Installed MSI acceptance | Install the packaged MSI, then see `#windows-native-evidence` | Isolated data; manual, including the two-version upgrade |

For Rust-only work, `node scripts/build.mjs --scope desktop` supplies the JS/renderer prerequisite without compiling the exe. For GUI checks, use a complete build instead. Desktop acceptance runs locally before tagging; hosted Desktop publication does not run tests. Automated smoke or recorded manual acceptance can satisfy that local check; the workflow and evidence requirements belong to [release.md](release.md#independent-desktop-release).

## Evidence boundaries

| Evidence | Establishes | Does not establish |
|---|---|---|
| Type/import/schema checks | Consistent declarations and environment boundaries | Working native operations or rendered resources |
| Unit/DOM tests | Named behavior under controlled inputs | Every real Host binding or model flow |
| Extension Host E2E | Activation, command registration, New/Stop and default editor-tab closure keeping its controlled Pi child alive in VS Code; named Close confirmation needs explicit native/manual interaction | Complete Webview, remote, theme or real-model acceptance |
| Desktop GUI smoke | Real WebView2/application IPC, hide/restore and renderer-failure cleanup with controlled Pi | Tray menu Exit/confirmation, real-Pi history or model responses |
| Packaged verification | The built layout's executable works with isolated data | Later source edits, MSI installation, signing, other OSes or complete user experience |
| Real two-version MSI upgrade | The tested old→new installation, data retention and automatic relaunch into the same profile | Other versions, cancellation recovery, rollback or package-security guarantees |
| Shared Runtime with real Pi | Selected operations with the installed runtime | GUI/packaging behavior |
| Real Pi GUI acceptance | Actual tested send, Stop, history and blocking-input paths | Every runtime/provider/extension combination |

Require explicit successful results, not just process exit. Extension Host E2E needs both a successful exit and its suite-completion marker. Closing the manual-test window does not mark acceptance as passed; record human steps/results in the change directory. Treat timeout/environment-blocked runs as unverified, not passed or automatically a product defect.

Record results against the commit, not as evergreen claims here. Shared-source propagation needs actual product outputs; matching screenshots or a prototype do not prove shared implementation.

## Native checks and isolation

Automated tests use synthetic settings, temporary Projects/profiles/session roots and controlled Pi, never real user sessions repurposed as fixtures. Smoke reports its artifact directory. Startup exceptions must fail the run rather than leave a native dialog waiting. Real account/model probes need appropriate authorization.

The E2E runner preserves caller proxies for SDK downloads, then sanitizes the isolated launch. `FROSTPI_VSCODE_EXECUTABLE` selects an existing absolute launcher for offline runs; `FROSTPI_E2E_TIMEOUT_MS` overrides the 180-second watchdog. Cleanup may stop only the owned runner tree, never a process-name wildcard, the user's IDE or updater.

The smoke runner accepts an explicit executable path and otherwise runs the built layout at `src-tauri/target/release`. Its optional `--real-pi` uses isolated data and an offline extension command/confirmation/custom-message path; it does not test model completion or durable real-Pi history. `PI_OFFLINE` suppresses automatic activity, not explicit model calls. It also accepts `--native-dialogs` as described below.

From `apps/desktop`, `node scripts/smoke.mjs --project-git` runs only the top-bar Git preview checks. It requires Git on PATH and a current Desktop build. It opens a visible window with a temporary repository, linked checkout and non-Git Project, captures menu and detail screenshots in the reported directory, and uses the renderer-failure cleanup path. Run ordinary smoke separately for broader coverage.

### Windows native evidence

An MSI release needs one real old-version → new-version upgrade on Windows, using a separate product identity/UpgradeCode, install directory and test profile. Confirm retained data, application usability, all-user/UAC installation and automatic reopen into the same profile. Check that Sessions across all Projects and pending New/Resume block installation, while checks/downloads remain usable; a downloaded version must remain installable after restart and offline without requesting latest. Compilation and GUI smoke are not substitutes. If UAC cannot run in the current environment, prepare a user-assisted run. Never uninstall or replace the user's normal product. Do not add cancellation recovery, rollback, tampered-package or payload-audit acceptance requirements.

Native automation (`apps/desktop/scripts/native-window.ps1`) must target only test-process windows. Regular smoke checks hide/restore and renderer-failure cleanup; its `manualChecks` lists tray right-click Exit/confirmation and confirming no native WebView2 context menu appears beneath the transcript link menu, which Windows menu automation cannot reliably exercise. For those checks, run the installed MSI (or the built layout), exit through the tray and reopen it; record the source commit and observed results separately. Do not relabel renderer-failure cleanup as normal Exit coverage.

`--native-dialogs` additionally exercises file/folder dialogs and clipboard preservation on an unlocked foreground desktop. Focus restrictions make that phase unverified, not passed; keep it opt-in. Composition events are not complete Windows IME acceptance.

Mocked native services establish backend behavior, not OS bindings. Real dialogs, accessibility, memory and startup-performance claims each require evidence at that boundary.
