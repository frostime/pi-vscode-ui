---
title: Pi RPC Transport Contract
description: Framing, dialect non-responsibilities, request correlation, and process lifecycle invariants for @frostime/pi-rpc.
scope:
  - packages/pi-rpc/**
updated: 2026-12-10
---

# Pi RPC Transport Contract

Cross-module dialect vs product-layer ownership lives in `.dev/docs/architecture/omp-compatibility.md` and `.dev/docs/protocol/pi-rpc-compatibility.md`.

## Dialect non-responsibilities

- **Isomorphic transport only:** Dialects may handle startup handshake, transport capability negotiation, and isomorphic vocabulary translation (`session_settled` → `agent_settled`). They must never hold session state, assemble `message_update` deltas, synthesize legacy or custom delivery events from `entry_appended` or `message.role: "custom"`, emulate bulk queue recovery (`clearQueue` and `removeOmpQueuedMessage` are distinct primitives, never aliases), or auto-confirm/auto-cancel `extension_ui_request`.
- **Bounded OMP command discovery (`ompCommands.ts`):** Projection returns only Markdown `file` commands (`source: "prompt"`, `runtimeSource: "file"`) and `skill`s, excluding file names shadowed by discovered builtins/aliases (including `:`-prefixed builtins) or other handlers. Separate `prompts/` templates remain unsupported, and discovery never authorizes execution.
- **Protocol v2 negotiation:** Negotiate v2 whenever OMP's `ready` frame advertises it, using the peer's advertised physical/logical byte ceilings (or baseline 1 MiB / 64 MiB defaults; no synthetic 256 KiB or 256-chunk cap; current format requires `count >= 2`). Failed v2 negotiation must fail startup rather than silently downgrading to v1. In v1, oversized responses remain visible command errors rather than terminating the connection.

## Framing & correlation invariants

- **LF-only JSONL framing (`JsonlDecoder.ts`):** Split records solely on byte-decoded LF (`\n`), strip trailing CR, treat `U+2028`/`U+2029` as ordinary JSON string content, and flush a trailing non-empty record at EOF. **Never replace `JsonlDecoder.ts` with `node:readline`**—it breaks these semantics.
- **Fatal protocol errors:** Malformed JSON or a non-object/non-typed RPC record terminates the child immediately and fails all pending requests once.
- **Correlation & acceptance (`PiRpcConnection.ts`, `PiRpcApi.ts`):** Invoke the optional `onRequestId` observer **before** writing to `stdin` (so callers can correlate terminal events that precede acknowledgement) without serializing it. `success: true` means command acceptance only; completion is event-driven. Interactive requests whose upstream hooks may wait for Extension UI (`fork`, `newSession`, `executeExtensionCommand`) disable the request deadline (`null`); process stop or failure still rejects them.

## Process lifecycle & environment

- **Immediate startup cancellation (`PiRpcConnection.ts`):** `stop()` must reject pending requests and any startup `ready` wait immediately rather than waiting for the startup deadline or reporting a ready-frame timeout.
- **Windows child launch (`PiRpcConnection.ts`, `resolvePiExecutable.ts`):** `spawn(..., { shell: false })` must never receive a `.cmd`/`.bat` command. On Windows the PATH fallback resolves an existing `pi.exe` before `pi.cmd`/`pi.bat` within each PATH entry, and any `.cmd`/`.bat` invocation (PATH or configured) rewrites to `node` with the sibling `node_modules/@earendil-works/pi-coding-agent/dist/cli.js` or `dist/bundle/cli.js`; without that CLI it fails before spawning with a `PiRpcProcessError` naming the launcher and the executable setting. A synchronous `spawn` failure is wrapped as `PiRpcProcessError` with the resolved source and command.
- **Environment override deletion (`PiRpcConnection.ts`):** Caller overrides merge onto `process.env`; a property explicitly set to `undefined` must delete that variable from the child environment (required for explicit direct/no-proxy mode). Transport does not interpret proxy policy or credentials.
