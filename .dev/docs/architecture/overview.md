---
title: Architecture Overview
description: How the two products share Pi application behavior, where state lives, and which boundaries adapters must preserve.
scope:
  - apps/**
  - packages/pi-rpc/**
  - packages/provider-usage/**
updated: 2026-12-10
---

# Architecture Overview

## Pi GUI, shared application, separate products

FrostPi provides a GUI for Pi through its native RPC mode. Pi executes agent work, communicates with model providers and owns conversation files. FrostPi presents that work and provides session interaction; it does not replace Pi's execution engine.

The project has two parts: a VS Code extension as the primary product, and a Desktop App maintained alongside it. `apps/pi-client` contains their common UI, session behavior and message contracts. It is FrostPi application code, not a general-purpose host SDK. The products share source, not a background service or running session state.

```text
VS Code Webview                         Tauri WebView2 renderer
       |                                       |
VS Code message endpoint                finite Tauri application bridge
       |                                       |
Workspace Extension Host                Desktop Node backend
       +------- shared Registry / Runtime -----+
                         |
                    Pi children
```

Desktop uses one Windows x64 Tauri/WebView2 shell and one external Node backend, assembled by `apps/desktop/src/main/createDesktopBackend.ts`. Rust exposes finite application requests and performs backend-authorized native operations. The Node backend owns Registry/Runtime and each Session owns one Pi child; the native shell owns the backend process tree.

Each product has its own Registry and Pi processes. VS Code sessions run in the workspace Extension Host, including SSH, WSL and Dev Containers; Desktop runs locally. There is no local-to-remote relay. Untrusted and virtual VS Code workspaces remain unsupported.

VS Code is the reference environment and vocabulary. Its adapter binds real services; Desktop translates the finite capabilities declared in `apps/pi-client/src/host/clientHost.ts`. Unsupported editor services are hidden or rejected, not successful no-ops. Desktop does not constrain plugin development to a lowest common denominator or emulate the whole VS Code SDK.

## Session authority and presentation

A `SessionRuntime` owns one Pi child and its recorded cwd. `SessionRegistry` owns the live collection, selection, metadata lifecycle and startup/history queues. Starts and history loads have separate queues; agent execution is concurrent. Switching presentation does not stop another Pi, change its configuration scope or take ownership of its files. The lifecycle contract is `apps/pi-client/src/host/session-lifecycle.SPEC.md`.

Within a Runtime, `SessionEntryState` retains entry/tree identity, `ConversationProjection` builds persisted/live conversation order, and `SessionViewState` holds scalar status. The Host sends projected models to the UI, not raw Pi events. These owners live under `apps/pi-client/src/core/`; `apps/pi-client/src/core/conversation/conversation-projection.SPEC.md` governs their reconciliation.

One ClientApp/store/transport serves each browser document. VS Code's sidebar follows Registry selection; editor tabs are pinned projections. `SessionWebviewCoordinator` handles native panel placement and draft handoff, not Runtime lifetime. Scroll, disclosure and form state belong to the presentation. Revisioned Composer drafts are transient; their handoff and authorization rules are in `apps/pi-client/src/shared/bridge/webview-bridge.SPEC.md`.

Desktop adds Project ownership and navigation around the same client. A Project is both the browsing context and the New/Resume target. Its last Session or empty state is shown; an opened identity belongs to the initiating Project even when its cwd is a linked worktree. This grouping is Desktop metadata, not a second session lifecycle. The optional Header roster filters navigation only: the complete presentation still carries all live identities so grouping cannot accidentally release another Session's drafts or review state. Read `apps/desktop/SPEC.md` before changing this policy.

## Settings and compatibility have distinct owners

VS Code reads its real configuration; Desktop has independent settings and an explicit first-run import preview. Both use the existing setting keys and generated FrostPi definitions. They do not continuously synchronize settings. Environment-specific values such as proxy mode `vscode` require Desktop adaptation rather than a new meaning in shared parsing. Process invocation and proxy changes take effect on start/restart, not by interrupting a turn.

Shared UI retains VS Code theme variables, FrostPi's semantic mappings and Codicons. VS Code supplies the Webview environment; Desktop supplies corresponding variables and resources. This is not compatibility with Workbench internals or every theme extension. See `.dev/docs/design/ui-spec.md` for cross-feature rules.

Host adaptation is separate from Pi/OMP runtime compatibility. `apps/pi-client/src/core/configuration/runtimeCompatibility.ts` owns runtime defaults, setting projection and product capabilities; `packages/pi-rpc` owns protocol mechanics and dialects. Read `.dev/docs/architecture/omp-compatibility.md` before moving a runtime difference between those layers.

## Data ownership and lifetime

FrostPi has no telemetry endpoint or hosted account service. Pi/model-provider traffic, explicit Provider Usage queries, explicitly loaded remote Markdown images and Desktop update checks/downloads are external data flows, not a claim that the GUI never uses the network. All of them originate in a Host; the browser documents' Content Security Policies grant no remote origin, so rendered conversation content cannot start one.

| Data | Owner and location | Lifetime and boundary |
|---|---|---|
| Session index and selection | Shared SessionPersistence through a VS Code workspace-storage file on the Extension Host's machine (`WorkspaceFileMemento`, reading legacy workspace state once) or Desktop `state.json` | Metadata only; Provisional/Ephemeral exclusions remain in the lifecycle contract. The VS Code file only restores the list: a failed read or save is logged and never stops a Session |
| Desktop Projects and navigation | Desktop `state.json` in the application profile | Includes ownership, last-viewed selection and sidebar layout, not conversation bodies or running-task snapshots |
| User settings | VS Code configuration or Desktop `settings.json` | Original keys; Desktop import is a preview until Save and is not ongoing sync |
| Downloaded Desktop update | Rust shell; `%LOCALAPPDATA%/FrostPi/updates/<profile-key>/` | One atomically persisted installer and release metadata, independent of settings and Pi history; install the local version after restart without requesting latest. Official updater behavior is retained without extra package audits. Private signing keys remain with the release operator/CI |
| Conversation and runtime state | Pi process and its configured session files | Pi owns writes, migration and restoration; storage paths vary with runtime and session-directory settings |
| Composer text and images | Browser state and Host draft cache | In-memory interaction state, not a cross-restart draft store |
| File-mention candidates | Host-side search/cache | Path metadata; mentions do not inject file contents. Explicit file/image operations have separate validated Host paths |
| Credentials | Pi configuration/environment; VS Code proxy authentication separately uses SecretStorage | Provider Usage may read credentials in the Host to query official APIs, but does not refresh/write them or bridge them to UI. Desktop rejects credentials in persisted proxy URLs |
| Provider Usage reports | Browser cache keyed by provider | Safe reports only; no disk persistence. Query/bridge boundaries live in `packages/provider-usage/SPEC.md` and `apps/pi-client/src/shared/bridge/webview-bridge.SPEC.md` |
| Logs and diagnostics | Host logging; diagnostic export where the product supports it | No conversation/image payloads; redact common credentials and URL authentication. An export carries the size of Pi's stderr, never its text, and a bounded error without its stderr excerpt; that text stays in the session's error display and the Host log. Paths, session titles and error messages still require review before sharing |

These are storage boundaries, not another conversation database or credential manager. Product-local constraints stay beside their code; product SPECs hold cross-file invariants. Query/credential behavior belongs in `packages/provider-usage/SPEC.md`.

## Dependency and trust boundaries

- `packages/pi-rpc` owns child processes, JSONL framing, correlation and runtime dialects, with no product host dependency.
- Shared `core` and `host` modules must not import product entries, renderers, VS Code or Electron. Inject host services rather than duplicating shared algorithms in adapters.
- `src/shared` contains serializable contracts and pure helpers; `src/ui` contains browser code. Neither may import Node/backend runtime code.
- Product browser entries install transport before mounting and sending ready. Desktop exposes finite application operations, not Node or raw IPC. The native shell authorizes the local main window; common messages also pass version/schema and session-target authorization.

File references, Markdown images and interaction responses resolve against their originating Session, not a later foreground Project. Filesystem reads and returned image bytes remain Host-mediated and transient. Changing navigation cannot grant filesystem authority or redirect a pending request to another Pi.
