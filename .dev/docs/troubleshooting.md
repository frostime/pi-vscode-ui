---
title: Troubleshooting
description: Choose a recovery action for runtime, discovery, search and editor failures without changing session authority.
scope:
  - apps/**
updated: 2026-12-10
---

# Troubleshooting

Check the environment that actually hosts Pi: the workspace Extension Host for VS Code (possibly remote), or the local Desktop Node backend for Desktop. A command working in a different terminal does not prove it is available there.

VS Code provides FrostPi Output and diagnostic export. Desktop does not provide those IDE surfaces; use its visible startup/settings errors and an isolated development reproduction when needed. Native smoke and diagnostic evidence are described in `.dev/docs/testing.md`.

| Symptom | Applies to | Check or recovery |
|---|---|---|
| Pi does not start | Both products | Verify the configured executable and `pi --mode rpc` in the actual Host environment. A `.js`/`.mjs`/`.cjs` entry also needs `node` on that environment's PATH. Desktop's GUI launch PATH can differ from a development shell; inspect the explicit executable setting rather than relying on shell aliases. Desktop also merges missing machine and user registry environment variables (including PATH) at startup, so an MSI-relaunched instance sees the same user PATH as a Start-menu launch |
| A restored Session cannot load | Both | If only history failed, use retry/load; the child may still be live. A missing/corrupt/incompatible file needs external repair or closing the FrostPi entry, not an empty replacement under the same identity |
| Commands or models look stale | Both, subject to runtime support | Refresh the relevant picker. Extensions may register commands dynamically; cached startup metadata is not the complete runtime surface |
| Desktop UI stays old | Desktop | JS-only checks do not update the embedded renderer. Rebuild with `pnpm build:desktop`; `start` only launches the existing exe |
| Proxy edit appears ineffective | Both | Explicitly restart the affected Pi. Process proxy changes do not alter an existing child; active work and pending input cannot survive that restart |
| A saved Session is absent from Resume | Both | Check the allowed directory/worktree and session-directory settings. Browse handles non-standard storage; a file outside the allowed set requires opening its owning directory, not changing an existing Pi's cwd |
| File/directory mentions are missing | Shared Composer; inspect tools in its Host | Check `fd` on PATH or in Pi's managed bin, exclusions and `frostpi.composer.fileMentions.*`. Older fd versions can omit directory rows. Mentions select paths, not injected file contents |
| `/editor` seems to do nothing | VS Code | It reveals the existing temporary Markdown tab when one is already open. Closing returns its disk text to the owning Composer; Save keeps edits, while Don't Save keeps the last saved/prefilled text |
| Diff or file reference cannot open | Both (Git HEAD diff is VS Code-only) | Git diff needs an open-worktree file tracked in Git HEAD; open untracked files directly. File references resolve from the originating Session cwd, not a later Project selection; Desktop also enforces its path whitelist and `vscode://file/` opener rules. Check that the target and location still exist |

Desktop deliberately leaves unsupported editor/diagnostic operations unavailable. Missing IDE affordances there are not evidence that the shared conversation failed; adding an alternative is a product decision, not a reason to return success from an empty adapter.

## When the simple checks do not explain it

Use `.dev/docs/feature-map.md` to locate the owner, then read the relevant contract before changing behavior:

- `apps/pi-client/src/host/catalog/session-catalog.SPEC.md` defines discovery roots, bounded metadata and Browse authorization.
- `apps/pi-client/src/host/session-lifecycle.SPEC.md` defines startup/history failure and recovery.
- `apps/pi-client/src/ui/features/composer/composer.SPEC.md`, `apps/pi-client/src/core/network/proxy-environment.SPEC.md`, and `[SPEC]` comments in `apps/pi-client/src/host/file-search/` define editor, proxy and file-mention behavior.
- `apps/desktop/SPEC.md` defines settings/state-file error handling and normal reopen.

Keep reproductions in temporary Projects/profiles. Do not repair a test by resetting user state, rewriting Pi history, stopping unrelated processes or bypassing the IDE updater. Log versions, status and safe paths/counts rather than prompts, responses or credentials.
