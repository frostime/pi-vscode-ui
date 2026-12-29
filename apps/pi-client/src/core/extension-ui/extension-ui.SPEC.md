---
title: Pi Extension UI Contract
description: Blocking response authority, private Question trust boundary, and unsupported custom TUI red lines.
scope:
  - apps/pi-client/src/core/extension-ui/**
  - apps/pi-client/src/core/question-tool/**
  - apps/pi-client/src/shared/question-tool/**
  - apps/pi-client/src/ui/features/extension-ui/**
  - apps/pi-client/src/ui/features/question-tool/**
updated: 2026-12-10
---

# Pi Extension UI Contract

## Blocking methods

- **Single-response ownership (`ExtensionUiCoordinator`):** Pending `select`, `confirm`, `input`, and `editor` cards belong strictly to the emitting Session and are keyed by RPC request id. Cards cannot migrate between Sessions, produce at most one `extension_ui_response`, cannot be answered after removal, and are never auto-confirmed.
- **Timeout vs termination asymmetry:** When Pi supplies a timeout, Pi owns the default resolution—FrostPi removes the expired card and sends **no** late cancellation or value. Stopping, closing, or aborting a Session must explicitly send `{ cancelled: true }` for each still-pending request before terminating the child.

## Private Question trust boundary

- **Strict promotion gate (`QuestionToolExtensionBridge`):** An `input` request is promoted to Question UI **only** after versioned marker, per-runtime random token, request-file path/identity, byte limit, and schema all validate. Any other `input` stays a standard card.
- **Single pending owner:** Question requests share `ExtensionUiCoordinator`'s pending lifecycle and cancel/abort/stop/close path; do not introduce a second pending-response owner, response file, watcher, or polling loop. A Pi restart cancels pending requests and recreates the per-runtime temporary directory.

## Session-local output & unsupported TUI

- **Originating-session binding:** Non-blocking output (`set_editor_text`, statuses, widgets, notices) binds to the emitting Session, never whichever Session is foreground. Notices are live projection only, never persisted conversation entries.
- **No custom TUI emulation:** Never emulate arbitrary custom TUI components, custom headers/footers/editors, raw terminal input listeners, or theme APIs; ignore unknown structured methods instead of rendering arbitrary JSON so extensions cannot execute presentation code in the Webview.
