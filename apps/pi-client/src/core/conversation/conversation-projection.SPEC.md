---
title: Conversation Projection
description: Persisted-entry authority, live-to-persisted identity reconciliation, unresolved tool finalization, and turn lifecycle invariants.
scope:
  - apps/pi-client/src/core/conversation/**
  - apps/pi-client/src/core/sessions/SessionEntryState.ts
  - apps/pi-client/src/shared/model/conversationModel.ts
updated: 2026-12-30
---

# Conversation Projection

Bridge delivery ordering and tool-image byte transport live in `apps/pi-client/src/shared/bridge/webview-bridge.SPEC.md`; OMP `skill-prompt` pre-projection lives in `apps/pi-client/src/core/sessions/OmpPromptCompatibility.ts` and `.dev/docs/architecture/omp-compatibility.md`.

## Persisted authority & identity

- **`get_entries` + `leafId` is sole persisted authority (`SessionEntryState.ts`):** Walk `parentId` from leaf to root and reverse; `get_messages` is LLM context and must never hydrate the transcript. Parent-chain order is presentation order (append order is only an incremental cursor; timestamps are display metadata). A missing or cyclic parent chain must fail history loading rather than falling back to append order.
- **Persisted entry identities:**
  - Persisted assistant identity is the session **entry ID**; Pi message IDs and timestamps are live-to-persisted correlation clues only and must never merge two persisted entries.
  - Adjacent assistant thinking blocks merge into one reasoning activity anchored to the **first** block's `contentIndex` (interleaved text, image, or tool activities end the run and preserve protocol order).
  - Tool results update their matching `toolCallId` activity rather than creating a second activity; assistant takeover moves reasoning, response, image, and embedded tool calls as one ownership unit.
  - Compaction never removes or hides earlier active-path items. Branch controls derive identity from their active parent-child edge and sit immediately before the active child; true `branch_summary` items are never attached to or inferred from a control.
  - Tool-result images come strictly from Pi's recorded live results or session history—never a later filesystem read or rerun—and all persisted message images pass the same MIME/Base64/count/size validation as prompt images.

## Live-to-persisted reconciliation

- **FIFO user-turn & custom-message pairing:** A live turn becomes eligible for persisted user identity only after Pi emits its user message event (rejected prompts and immediate extension commands stay ineligible). Eligible turns pair with newly appended user entries in protocol **FIFO** order—never match by text or timestamp equality. A user delivery without a corresponding live slot invalidates incremental user identity adoption: reject it before mutating the projection and rebuild from authoritative history, rather than assigning the next entry to a different bubble. If new input arrives while that repair snapshot is being read, retain the invalidation and live view until a quiet authoritative refresh; a stale snapshot must not clear newer delivery slots.
- **Live Fork is stricter than display:** Native Pi emits the user `message_end` immediately before synchronous append. A provisional bubble needs that finalized delivery in a known FIFO slot with matching displayed content. Gaps and ambiguous promotions disarm the cohort until a quiet history checkpoint. Resolve against an unchanged cursor and an uninterrupted append-ordered active path matching every finalized slot; a lookup never advances the cursor, changes projection, or guesses across a reconciliation race.
- **Bulk recovery mode:** Once bulk queue recovery runs, delivered user content for the rest of that run comes from Pi's actual user event, not queued bubbles (only an initial unconfirmed optimistic turn may adopt its first user event), and `agent_start` must not pre-promote queued turns. Do not add text/timestamp matching, a shadow remote queue, or count-based repair.
- **Custom delivery vs `entry_appended`:** Live `message_end` (`message.role: "custom"`) never consumes queued user prompts, alters turn status, or resets assistant delta assembly; hidden custom messages still reserve an invisible FIFO reconciliation slot. Boundary `entry_appended` custom entries adopt strictly by **entry ID** and never consume `message_end` FIFO slots; repeated `entry_appended` after adoption are ignored.
- **Assistant delta assembly (`PiAssistantMessageAdapter.ts`):** One adapter per projection owns active stream state; clearing it never removes already-displayed interrupted content. Complete `event.message` wins over its accompanying delta; the first indexed part start resets its opening `message_start` fragment so replayed opening text is not duplicated; the first valid part end closes that part and ignores later deltas/ends; a delayed `message_end` with a conflicting identity is ignored. Adjacent thinking blocks merge only at projection time, never inside the adapter.
- **Stable view identity & compaction correlation:** Live/persisted assistant takeover preserves view identity; tool outer IDs stay independent of Pi's `toolCallId` so preparing → bound → executed → persisted update one item; delayed live replays cannot displace persisted placement. Live and persisted compaction correlate **only** via `firstKeptEntryId` (never summary text); missing `firstKeptEntryId` forces full replacement.
- **Preflight & incremental acceptance gate:** Preflight incremental ownership before mutating branch controls or items. Any correlation conflict (e.g. one live item matching multiple entries or a custom-type FIFO mismatch), non-connecting leaf chain, branch movement, or newly discovered branch control preceding the appended segment must leave the visible projection untouched and trigger a full reload.
- **Cache-miss notices & Pi TUI parity gap:** Cache-miss notices are derived presentation (never persisted entries), advancing once across correlated live/persisted assistant takeover or compaction. *Accepted parity gap:* FrostPi analyzes the active path during history replacement whereas Pi TUI scans full append-order entries (including abandoned branches) for its baseline; post-branch-switch notice differences are accepted and affect derived diagnostics only.

## Unresolved tool results

- **Authority boundary:** A tool is `running` only while live execution updates remain possible; a persisted `toolCall` never proves a tool is still running. Incremental assistant takeover preserves live execution state and partial output for the same `toolCallId`, and only a matching persisted `toolResult` is final authority for `complete`/`error` (delayed live events cannot overwrite a persisted result).
- **Finalization to `cancelled`:** Failed attempt (`agent_end`), complete history replacement, `agent_settled`, process stop, or connection failure finalizes all still-running preparing/bound tools as `cancelled` (a later live execution event may restore `running` if Pi still executes it). Finalizing preserves arguments and partial output, never synthesizes output, error, or end time, and never alters the containing turn status. Incremental entry reconciliation alone never finalizes running tools.

## Turn lifecycle & timing

- **Continuation & error anchors:** Partial incremental history refreshes keep the persisted turn cursor while the live turn is running. Assistant `toolUse`—and any non-`error`/`aborted` stop reason on a message containing tool calls (provider quirk)—keeps the turn active. An assistant error holds an `error-awaiting-continuation` anchor so provider retry (`agent_end(willRetry: true)`) or compaction continuation stays in the same turn; `willRetry: false`, replacement, a new user entry, or post-`agent_settled` refresh commits it.
- **Aborted stop mapping:** Treat both `stopReason: "aborted"` and `stopReason: "error"` with exact message `"This operation was aborted"` as stopped; emit a response activity even when empty so stop status stays visible. Live `agent_settled(aborted: true)` marks the active turn stopped without erasing earlier error activities.
- **Queue priority & immutability:** During an active run, steering promotes FIFO before follow-ups (matching Pi); each promotion closes the prior visual turn. Pending prompts marked local-only (held by FrostPi during manual compaction) are never promoted by Pi `agent_start` or user events (such as an extension `triggerTurn` run starting mid-compaction). Writers replace view objects rather than mutating in place (required for bridge deltas and Webview disclosure state). Omit malformed live assistants lacking both ID and timestamp until persisted refresh; do not maintain cross-clue aliases for mid-stream identity mutations.
- **Per-call `durationMs` non-synthesis:** Accept only finite non-negative `durationMs` values from Pi—never synthesize `durationMs` from `startedAt`/`endedAt` (blocked/unexecuted calls have no duration; persisted calls in one assistant message share its timestamp, making timestamp spans an upper bound only, used solely as legacy fallback).
