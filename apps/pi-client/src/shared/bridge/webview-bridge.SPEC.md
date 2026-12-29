---
title: Webview Bridge Compatibility Contract
description: Host authority, surface authorization, snapshot/delta integrity, transient resources, and Composer draft handoff.
scope:
  - apps/pi-client/src/shared/bridge/**
  - apps/pi-client/src/host/bridge/**
  - apps/pi-client/src/ui/bridge/**
  - apps/vscode/src/extension/webview-host/**
  - apps/desktop/src/**
updated: 2026-12-10
---

# Webview Bridge Compatibility Contract

## Connection & surface authorization

- **Immutable Connection authority (`WebviewConnection.ts`, `WebviewActionDispatcher.ts`):** One sidebar Connection follows `SessionRegistry.activeSessionId`; each Session Tab Connection is pinned to one Session id and must never mutate or reinterpret `activeSessionId`. Host authorizes actions strictly from Connection context, ignoring client-supplied ids on panels.
- **Surface boundaries:** Panel Connections may target only their pinned Session (including rename, Fork, file/image, and tool-image requests) and must reject collection-management actions (New, Resume, selection, close/restart, externalization, config, diagnostics) and `/resume` (with sidebar guidance). Sidebar collection actions may target any listed Session, while sidebar conversation actions target only the displayed Session.
- **Exact version & correlated routing (`BRIDGE_VERSION`):** `BRIDGE_VERSION` uses exact equality in both directions—bump it on required-field or delta-semantic changes. Correlated responses (prompts, file search, Fork, tool/Markdown images, Provider Usage) return solely to their originating Connection; invalid, oversized, incompatible, or cross-Session messages perform no Host action.
- **Panel creation & Fork placement:** `createSessionPanel` derives tab group and `cwd` from the asking Connection's pinned Session (or active group + ordinary directory for sidebar), never changes sidebar selection, and fails before creating anything on hosts without editor tabs. Session-Tab-origin Fork keeps the source tab pinned to the original Session id and opens the Fork in a distinct tab without altering sidebar selection (never retarget the pinned Connection).
- **VS Code Session Tab restoration:** Persist only the Session id in Webview state. The Host reattaches only to an existing Session and provides its presentation; restoring the tab does not bypass that Session's `startOnOpen` setting.
- **Assembly invariant (`hostBridge.ts`):** Browser entries install an explicit transport before mounting and sending `ready`; missing transport throws. Only the VS Code adapter acquires the native VS Code API (once per document). Disconnect cleans up subscriptions and stale cleanup must not disconnect a later mount.

## Snapshot/delta & revision integrity

- **Per-Connection delta baseline (`WebviewConnection.ts`, `collectionDelta.ts`):** Each Connection tracks only its displayed Session and advances the baseline **only after successful delivery**. A view shown again may receive deltas only if the same Webview still holds that Session's baseline. A failed delivery, Webview remount, or draft-ownership change invalidates the baseline; restore it from a fresh Host snapshot, never from browser persistence.
- **Ordered collection & revision rules:** `conversationItems` `upsert` requires unchanged prefix order (removal/reordering requires `replace`); writers replace changed objects rather than mutating in place so keyed Webview disclosure state survives reconciliation. `conversationContentRevision` advances only on projected conversation-content changes, never scalar stats/status updates.

## Transient resources (files, images, tree & Provider Usage)

- **Originating-Session file & image rules:** Relative file/image paths resolve against the originating Connection's displayed Session. Local Markdown images read only ordinary files, detect type from bytes (never extension), and return structured inline failures. Only an explicit `remote: true` request (user's `Load image` on HTTPS) contacts the network; Host proxy policy follows `apps/pi-client/src/core/network/proxy-environment.SPEC.md`. Tool-image requests return only the recorded image for that displayed Session/tool (Desktop wire rejection settles with a small inline error). Returned image bytes never enter conversation projection, drafts, persistence, or logs.
- **Session-tree boundary:** Session-tree actions send stable ids and draft presence only—Host refetches authoritative entries and owns native interaction. Complete entries, prompt/image content, tokens, and summaries never cross that boundary; Fork/tree Composer seeds are non-persisted and applied once per mount until submission.
- **Session context inspection:** `inspectSessionContext` is available to sidebar (displayed Session) and panel (pinned Session) Connections and returns one correlated read-only `sessionContextResult` (Pi's current system prompt, registered tools, and loaded skills). It reads from the live Pi process even while streaming, without queuing a message, starting a stopped process, or opening a blocking Extension UI prompt. Temporary snapshot files are bounded and deleted immediately after reading; Desktop settles oversized snapshots with a correlated error. Context snapshots never enter presentation snapshots, conversation history, persistence, or logs.
- **Provider Usage bridge:** Available to sidebar and panel Connections; Host resolves Pi agent dir from workspace root and Host environment (independent of Session `cwd`) using the same Host request proxy policy. `listUsageProviders` returns the complete supported catalog (including `not-configured`) so UI distinguishes unsupported vs unconfigured; `all` queries configured only. Each Connection owns one replaceable request cancelled on disposal/matching cancel; old completions cannot publish or cancel newer work. Credentials, paths, endpoints, and env maps never come from the browser, and usage never enters snapshots, conversation, or persistence (UI cache/presentation rules live in `[SPEC]` comments under `apps/pi-client/src/ui/features/provider-usage/`).
- **Side question view (`/btw`):** A side question and its answer are part of the displayed Session's view, not a correlated response, so every presentation of that Session shows the same card. `dismissSideQuestion` is a conversation action scoped to the displayed Session; it names the question id, and a stale id has no effect. The question, answer and provider error text are conversation content: never logged or exported.

## Composer draft ownership & recovery handoff

- **Ownership transition (`ComposerDraftCache.ts`):** Non-externalized Sidebar Composers remain Webview-local (no Host draft mutations). Opening a Session Tab transfers one complete revisioned draft before externalization commits; panel edits sync immediately (ignoring stale revisions), and snapshots/`draftReplacement` replace local state without echo. Tab closure hands the cached draft back to the Sidebar until re-externalized or Session removal; drafts never persist across Host restart.
- **Recovery lock & merge authority:** `webview-merge` prepends into the Session's local draft only on a matching live request; `host-applied` omits content so the browser cannot double-merge. Host-owned recovery keeps draft authority and Composer lock across tab closure until applied (Runtime completion alone cannot unlock Composer). Ownership changes invalidate in-flight snapshots so final draft and unlocked state arrive together; native insertions during Host-owned Sidebar windows mutate the cache, not a competing local draft. Unresolved authoritative submissions block recovery admission, and pending Sidebar recovery blocks externalization.
- **Oversized Desktop recovery settlement:** A recovery result exceeding Desktop's 32 MiB wire limit must still settle its correlated request: drop returned images with a warning if text fits, otherwise return a small correlated failure—never drop silently, show an unrelated toast, or auto-retry (queue mutation may already have committed).
- **Panel submission rollback window:** Panel submission snapshots and clears the authoritative draft; if the tab closes before resolution, Host authority continues only for that pending recovery window so newer Sidebar edits suppress rollback. Session removal or Host disposal releases all cached handoff state.
