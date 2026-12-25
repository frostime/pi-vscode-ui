<!-- Draft GitHub Issue (problem record & refactoring direction). Do not post until maintainer approves. -->

# Busy-session Fork concurrency, extension UI, and live-turn targeting issues

## Background

While reviewing #38 (which consolidates four fork improvements, including the closed #36, #39, and #40 PRs), we investigated the underlying Fork lifecycle on `main` and found several issues in the busy-session Fork path introduced in #13, alongside design constraints for forking the user message of an in-progress turn.

This issue documents the observed problems, risks, and planned refactoring direction so contributors and users have shared context for the upcoming Fork work.

---

## Observed behavior and risks

1. **Concurrent JSONL writes and shared `sessionId` on busy Fork (#13):**
   - Currently `#forkInNewProcess` launches a second Pi process with `--session <sourceFile>` directly against the live session file that the source Pi process is still writing to.
   - Under controlled concurrency timing (reproduced on both `691331e`'s busy path and #38's `4a021b8`), when an extension calls `pi.appendEntry` in `session_shutdown(reason: "fork")` after the source process appends its reply, the helper writes onto its stale leaf and creates a sibling branch. The source's reply stays in the file, but reopening the source session follows the helper's later sibling branch and hides that reply.
   - Because both processes open the file with the same `sessionId`, extensions that key external state by session ID may confuse the two instances (for example, running shutdown cleanup for the helper against the same session ID used by the still-running source).
2. **Hidden `session_before_fork` UI and session-creation blocking:**
   - The helper runtime is kept outside `#runtimes` and its `onChange` updates are suppressed. In a controlled Registry test with Pi's official `examples/extensions/confirm-destructive.ts`, idle Fork showed and answered the confirmation on `6a88072`, while routing through `#forkInNewProcess` on `4a021b8` never surfaced the prompt; the busy path on `main` shares the same hidden-helper code path.
   - When an extension prompt has no `timeout` and the Fork is not cancelled, the `fork` RPC stays pending indefinitely and `#withSessionCreation` rejects `New Session` requests. The Cancel Fork button also lives only in transient Webview state and is lost when the view rebuilds.
3. **Lifecycle, cancellation, and concurrency gaps:**
   - Cancelling while queued in `#startQueue` can still spawn Pi. Deletion protection already exists for busy Fork on `main`, but consistent guards and post-dialog re-checks across `close`, `delete`, `stop`, `restart`, `/new`, and branch navigation—plus preventing re-entry if the source becomes idle mid-fork—are still needed.
4. **Live-turn message Fork (#36):**
   - Current `main` offers Fork only on messages that already carry a persisted `sourceEntryId`, so users cannot fork the current turn's user message (or a mid-run steer) before the turn settles.
   - In a controlled RPC counterexample on #38 (`4a021b8`), reverse-matching `getEntries` by `timestamp` resolved two live user messages sharing a timestamp (`[e1, e2]`) to `[e2, e2]`, and gating the Fork button on `session.isStreaming` also exposed Fork on rejected/unpersisted optimistic bubbles.

---

## Planned refactoring direction

### Phase 1 — Busy Fork isolation, extension UI, and lifecycle hardening

- **Keep idle Fork in-process (native Pi lifecycle):** Idle Fork remains on the source Pi instance so `session_before_fork` hooks run on the original instance (without promising arbitrary memory transfer to the forked session), one-shot `-e` launch args remain intact, and `parentSession` stays exact.
- **Isolate busy Fork via a short-lived private temporary copy:**
  - Open the source JSONL read-only and stream-copy up to the size observed when opening the source, through the last complete record (discarding any incomplete trailing line being appended concurrently), into a private per-operation temporary snapshot `T`. Rewrite **only** `T`'s v3 session header `id` (fresh UUID) and `cwd` (canonical source cwd). FrostPi does not write to the source session file or rewrite Pi's newly created fork file.
  - Launch the helper Pi process on `--session T` so Pi writes the forked session directly into the real session directory while the source session file stays single-writer (helper hooks see the temporary snapshot identity rather than the source session). Remove `T` once Pi commits (`cancelled: false`) and `getState()` confirms the helper has left `T` (or after stopping the helper on cancel/failure), with PID-verified cleanup for abnormal-exit remnants, and update `PRIVACY.md` to document this full temporary local copy (including images and non-active branches, plus possible remnants on abnormal exit).
  - Explicitly reject busy Fork when the source has per-launch `customLaunchArguments` (e.g. one-shot `-e`), rather than silently skipping extensions or replaying arbitrary flags.
- **Reuse existing Webview extension UI & tighten lifecycle guards:**
  - Expose a dedicated `pendingFork` state on the source session's view model (separate from the source session's own `pendingExtensionUi`) so `ExtensionUiHost` renders blocking `select`/`confirm`/`input`/multiline `editor` prompts and respects `timeout` across startup and pre/post-commit hooks, routed strictly by `(sourceSessionId, operationId, requestId)`.
  - Update the Webview bridge so `cancelFork` validates `(sessionId, operationId)` and Cancel Fork recovers across view rebuilds. Check per-source active fork guards before branching idle vs. busy, remove `#withSessionCreation` from busy Fork (while keeping existing start/history queues), recheck cancellation before spawning in `#startQueue`, guard conflicting source actions (`close`, `delete`, `stop`, `restart`, `/new`, tree navigation) including post-dialog re-checks, and avoid stealing focus if the user navigated away before the forked session finishes.

### Phase 2 — Safe live-turn message Fork

- Mark only Pi-confirmed unadopted user messages (`#markLiveTurnEligible`—meaning Pi emitted the user event, not yet assuming disk flush) as fork-eligible.
- Resolve `messageId → entryId` **on click** via a read-only `get_entries(cursor)` active-path + FIFO index check (re-verifying source instance, projection generation, cursor, and eligible queue) without changing normal streaming projection or advancing `#entries.cursor`. Refuse cleanly whenever uniqueness cannot be proven.

---

## Known boundaries & long-term upstream direction

- On Pi 1.11.0, because busy Fork runs on a temporary snapshot `T`, Pi records `T` in the forked session's `header.parentSession`. In controlled RPC probes, reopening and continuing conversation in the forked session worked after deleting `T` (further forks, arbitrary extensions, and the full resume UI have not been exhaustively tested), while in Pi's native TUI `/resume` tree view a busy-forked session appears as a top-level entry rather than nested under the source session, and extensions relying on `parentSession` may also be affected. Idle-forked sessions retain exact `parentSession` lineage. We intentionally do not rewrite Pi's forked JSONL to mask this.
- Long-term: an explicit `parentSession` option upstream would only fix lineage and would not avoid the temporary copy; removing `T` altogether requires a non-switching detached entry-fork capability in upstream Pi RPC.
