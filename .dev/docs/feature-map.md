---
title: Feature → Code Map
description: Product features, owning code, and nearest contracts.
scope:
  - apps/**
  - packages/**
updated: 2026-12-14
---

# Feature → Code Map

Use this map to locate a feature's source and nearest contract. Paths are workspace-relative unless a section states otherwise. For questions about process placement, state authority or dependency direction, read [architecture overview](architecture/overview.md).

## Session lifecycle, persistence, and Projects

- Shared collection: `apps/pi-client/src/host/SessionRegistry.ts`; metadata: `apps/pi-client/src/host/sessions/SessionPersistence.ts`; single-session execution/state: `apps/pi-client/src/core/sessions/`.
- VS Code assembly: `apps/vscode/src/extension/activate.ts`, `clientHost.ts`, and remote-safe session index storage `apps/vscode/src/extension/storage/WorkspaceFileMemento.ts`.
- Desktop Project roots and user-owned order: `apps/desktop/src/main/desktopProjects.ts`; Project ownership/last Session/sidebar state: `apps/desktop/src/main/DesktopProjectNavigation.ts`; action adaptation: `apps/desktop/src/main/DesktopActionDispatcher.ts`; Project action registry and external-tool detection: `apps/desktop/src/main/projectActions.ts`; action menu: `apps/desktop/src/renderer/ProjectActionMenu.svelte`; sidebar/drawer/resize/reorder: `apps/desktop/src/renderer/DesktopShell.svelte`. `apps/desktop/src/main/createDesktopBackend.ts` assembles the shared Registry/client with `apps/desktop/src/main/desktopHost.ts`; `apps/desktop/src/main/backend.ts` binds private transport to the Windows Tauri shell. Versioned Project/client Memento data lives in `apps/desktop/src/main/storage/DesktopStateStore.ts`; both JSON stores use the bounded/atomic `apps/desktop/src/main/storage/jsonFile.ts` helper.
- Contracts: `apps/pi-client/SPEC.md`, `apps/pi-client/src/host/session-lifecycle.SPEC.md`, and `apps/desktop/SPEC.md`.

## Working directories, history catalog, and session tree

- Shared Git worktree discovery: `apps/pi-client/src/host/sessions/SessionWorkingDirectories.ts`; history scan/picker: `apps/pi-client/src/host/catalog/`.
- Tree interaction: `apps/pi-client/src/host/pickers/SessionTreePicker.ts`; tree projection/private bridge: `apps/pi-client/src/core/sessions/tree/`.
- Fork of a busy session in a second Pi process: `SessionRegistry.#forkInNewProcess`.
- Model-selection flags dropped on resume: `apps/pi-client/src/core/configuration/resumeLaunchArguments.ts`.
- Closing a session with its editor tab: `SessionPanelManager.onDidCloseTab` and `SessionWebviewCoordinator`.
- Stopping a session while keeping it listed, and deleting it with Pi's file: `SessionRegistry.stopSession` and `deleteSession`; the trash is `ClientHost.moveToTrash`.
- Pi-side tree/Question artifacts: `apps/pi-client/pi-extensions/`; both products bundle the same sources into their distributions.
- Catalog contract: `apps/pi-client/src/host/catalog/session-catalog.SPEC.md`.

## Conversation projection and transport

- Projection: `apps/pi-client/src/core/conversation/ConversationProjection.ts`; persisted/live identity is owned with `apps/pi-client/src/core/sessions/SessionEntryState.ts` and `apps/pi-client/src/core/sessions/SessionViewState.ts`.
- Contract: `apps/pi-client/src/core/conversation/conversation-projection.SPEC.md`.
- Pi subprocess/framing/dialects: `packages/pi-rpc/src/`; start with `PiRpcConnection.ts` and `PiRpcApi.ts`. Contracts: `packages/pi-rpc/SPEC.md` and `.dev/docs/protocol/pi-rpc-compatibility.md`.

## Host interface and presentation bridge

- Finite injected VS Code-shaped services: `apps/pi-client/src/host/clientHost.ts`. Real implementation: `apps/vscode/src/extension/clientHost.ts`; Desktop translation: `apps/desktop/src/main/desktopHost.ts`. Static UI support is declared in `apps/pi-client/src/shared/model/clientUiCapabilities.ts` with Desktop's values in `apps/desktop/src/shared/desktopCapabilities.ts`.
- Shared authorization/dispatch/synchronization/drafts: `apps/pi-client/src/host/bridge/`; start with `WebviewConnection.ts`, `WebviewActionDispatcher.ts`, and `ComposerDraftCache.ts`.
- Shared browser bridge and presentation state: `apps/pi-client/src/ui/bridge/` and `state/`.
- VS Code sidebar/tab assembly: `apps/vscode/src/extension/webview-host/SessionWebviewCoordinator.ts` and `SessionPanelManager.ts`; native browser transport: `apps/vscode/src/webview/bridge/vscodeBridge.ts`.
- Desktop finite application IPC: `apps/desktop/src/shared/desktopBridge.ts`, `apps/desktop/src/shared/desktopTransport.ts`, `apps/desktop/src/renderer/tauriBridge.ts`.
- Windows native host: finite browser adapter `apps/desktop/src/renderer/tauriBridge.ts`; private Node transport `apps/desktop/src/main/backend.ts` and `DesktopWire.ts`; native window/process/native operations `apps/desktop/src-tauri/src/`. It authorizes the local window and owns the Node/Pi process tree.
- Contract: `apps/pi-client/src/shared/bridge/webview-bridge.SPEC.md`.

## Shared UI

Paths below are relative to `apps/pi-client/src/ui/` unless stated otherwise.

- Root/composition: `ClientApp.svelte`, `shell/SidebarShell.svelte`, `shell/SessionInteraction.svelte`; footer metrics: `shell/ResponseMetrics.svelte`, `shell/SessionMetrics.svelte`, `features/usage/ContextUsagePopover.svelte`; editor availability: `apps/pi-client/src/shared/model/clientUiCapabilities.ts`.
- Session Header/New/Resume: `features/sessions/SessionHeader.svelte` and `features/sessions/SessionList.svelte`; the Session Tab's own header: `features/sessions/PanelSessionHeader.svelte`; the page shown while no Session exists: `features/onboarding/OnboardingView.svelte`. A new Session in an editor tab, saved or Temporary, goes through `createSessionPanel` to `SessionWebviewCoordinator.createSessionInPanel`.
- Host slash commands (`/compact`, `/new`, `/reload`, `/name`, `/alias`): parsing, runtime gating and the per-Session completion entries in `apps/pi-client/src/core/sessions/hostCommands.ts`; dispatch in `apps/pi-client/src/host/SessionRegistry.ts` (`sendPrompt`). `features/composer/frostPiCommands.ts` holds only the static, runtime-independent entries.
- Large-session recent preview: cursor and start in `apps/pi-client/src/core/sessions/historyWindow.ts`, used by `SessionRuntime.#loadHistoryInternal`; full load before tree operations in `SessionRegistry.#loadFullHistory`; the banner is in `features/conversation/ConversationView.svelte`.
- Turn folding (finished-turn summary, step runs folded by the Focus View): `features/conversation/collapseTurnTrace.ts` plans, `features/conversation/AgentTurn.svelte` renders.
- Composer/mentions/attachments: `features/composer/Composer.svelte` and `features/composer/composer.SPEC.md`; shared file search: `apps/pi-client/src/host/file-search/`; VS Code editor capture: `apps/vscode/src/extension/composer/`.
- Pending-message recovery: `apps/pi-client/src/core/sessions/QueuedPromptRecovery.ts` owns backend ordering/results; `features/composer/queuedPromptRecoveryStore.svelte.ts` owns UI correlation/feedback. Group entry: `features/conversation/ConversationView.svelte`; draft authority: bridge contract, not a second queue.
- Conversation/scrolling/images: `features/conversation/ConversationView.svelte`, `features/conversation/scrolling/`, `features/conversation/ToolImages.svelte`, `features/conversation/ImageLightbox.svelte`, and Host Markdown image loaders in `apps/pi-client/src/host/bridge/markdown-images/`. Markdown and link context menu: `features/conversation/markdown/renderMarkdown.ts`, `features/conversation/markdown/transcriptLinkMenu.ts`, `apps/pi-client/src/shared/model/linkContextMenu.ts`, and `features/conversation/markdown/markdown.SPEC.md`.
- Response annotation: `features/annotation-review/` (constraints in `[SPEC]` comments); shell coordination: `shell/SessionInteraction.svelte`.
- Models: `features/models/ModelPicker.svelte` (scope/projection constraints in `[SPEC]` comments on `ModelPicker.svelte` and `apps/pi-client/src/core/models/resolvePiModelScope.ts`). Thinking-level metadata compatibility is documented beside `getSupportedThinkingLevels` in `features/models/thinkingLevels.ts`.
- Extension/Question UI: `features/extension-ui/`, `features/question-tool/`; shared coordination: `apps/pi-client/src/core/extension-ui/` (contract: `apps/pi-client/src/core/extension-ui/extension-ui.SPEC.md`) and `apps/pi-client/src/core/question-tool/`.
- Provider usage surface: `features/provider-usage/` (presentation constraints in `[SPEC]` comments); credential/query engine remains `packages/provider-usage/` (contract: `packages/provider-usage/SPEC.md`). Safe reports travel through the common validated bridge.
- Styles/theme: `styles/`; preserve VS Code variables, FrostPi mappings and Codicons. Desktop palettes: `apps/desktop/src/renderer/theme.css`; application: `apps/desktop/src/renderer/theme.ts`; persisted choice: `desktop.theme` in the Desktop settings schema. Desktop interface typography: `apps/desktop/src/renderer/uiTypography.ts`; native Zoom/shortcuts: `apps/desktop/src/renderer/tauriBridge.ts` plus backend settings writes and `apps/desktop/src-tauri/src/native.rs`. Cross-feature requirements: `.dev/docs/design/ui-spec.md`.
- Desktop-only outer navigation/dialogs: `apps/desktop/src/renderer/DesktopApp.svelte` and `apps/desktop/src/renderer/DesktopShell.svelte`; they mount the same ClientApp, not a second chat implementation.

## Editor, configuration, network, and diagnostics

- VS Code file/selection/external Composer editor: `apps/vscode/src/extension/composer/`; file/diff navigation: `apps/vscode/src/extension/conversation/openReferencedLocation.ts` and `apps/vscode/src/extension/file-changes/`. Desktop file opening: `apps/desktop/src/main/openReferencedLocation.ts`; pure reference parsing/whitelist: `apps/pi-client/src/shared/files/fileReferences.ts`.
- Shared setting parsing: `apps/pi-client/src/host/readConfiguration.ts`; Runtime invocation/compatibility: `apps/pi-client/src/core/configuration/`; process proxy calculation: `apps/pi-client/src/core/network/`.
- Desktop settings storage/import/actions: `apps/desktop/src/main/settings/`; original-key schema additions and finite operations: `apps/desktop/src/shared/desktopSettings.ts`; settings modal/draft coordination: `apps/desktop/src/renderer/SettingsPanel.svelte`; grouped labels: `settingsPresentation.ts`; schema-based draft conversion: `settingsForm.ts`; field controls/key disclosure: `SettingRow.svelte` in the same renderer directory. Contract: `apps/desktop/SPEC.md`.
- Desktop updates: Settings' `UpdateSection.svelte` consumes `src/shared/desktopUpdates.ts`; `src/main/createDesktopBackend.ts` owns Session admission, while `src-tauri/src/updates/` owns cache and the official updater Rust API. Installation waits for the native `Backend::drain` acknowledgement (`src-tauri/src/main.rs`). The renderer has no updater plugin permissions. Paths are relative to `apps/desktop/`; contract: `apps/desktop/SPEC.md`.
- Proxy calculation and native configuration/secrets: `apps/pi-client/src/core/network/` (contract: `apps/pi-client/src/core/network/proxy-environment.SPEC.md`) and `apps/vscode/src/extension/network/`. Proxy changes require process restart.
- Pi settings: `apps/pi-client/src/core/_shared/pi-settings/loadPiSettings.ts` (constraints in `[SPEC]` comments); cache-miss projection: `apps/pi-client/src/core/conversation/cacheMissDetection.ts`.
- Diagnostics, status and notifications: VS Code `apps/vscode/src/extension/diagnostics/`, `status-bar/`, `notifications/`; Desktop native notifications via `systemToast` in `apps/desktop/src/main/desktopHost.ts` and `apps/desktop/src-tauri/src/native.rs`.

## Verification and packaging

- Workspace drivers (`scripts/`): `workspaces.mjs`, `build.mjs`, `quality.mjs`, `check.mjs`, `check-bundle-size.mjs`, `generate-notices.mjs`, `clean.mjs`. Product JS compilers: `apps/vscode/build.mjs`, `apps/desktop/build.mjs`. VSIX: `scripts/package-vsix.mjs` and `scripts/verify-vsix.mjs`.
- Desktop (`apps/desktop/scripts/`): `build.mjs` completes JS + Rust and leaves the runnable layout at `src-tauri/target/release`; `packaging.mjs` owns the runtime inventory shared by that layout and the MSI; `desktop-notices.mjs` and `native-notices.mjs` generate license notices; `smoke.mjs` is the GUI check for that layout. MSI delivery uses `package-msi.mjs`, `msi-contract.mjs` and `prepare-msi-release.mjs` for building/signing and checking required publication inputs, not payload/provenance audits. Signed MSI builds embed the public key and publish their version manifest after the installer and signature.
- Package-local scripts and tests: `apps/pi-client/`, `apps/vscode/`, `apps/desktop/`, `packages/pi-rpc/`, `packages/provider-usage/`.
- Workflows: [development.md](development.md), [testing.md](testing.md), [release.md](release.md). Root scripts orchestrate packages; plugin-local build must not require Desktop.
