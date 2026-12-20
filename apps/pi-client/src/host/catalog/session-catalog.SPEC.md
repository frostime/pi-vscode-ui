---
title: Existing-Session Discovery and Resume
description: Session root isolation, read-only boundaries, path equivalence, and title authority.
scope:
  - apps/pi-client/src/host/catalog/**
updated: 2026-12-10
---

# Existing-Session Discovery and Resume

- **Read-only & no fallback scanning (`SessionCatalog`):** Discovery never invokes Pi's terminal selector, creates session directories, or writes/modifies JSONL. Each allowed `cwd` resolves only its single highest-priority effective session directory (`pi` precedence vs `oh-my-pi`'s `~/.omp/agent/sessions`, which ignores Pi settings/env and accepts only explicit `--session-dir`). Missing or empty roots yield empty results—never fall back to the global `sessions/` root or lower-priority settings.
- **Relative `sessionDir` base:** Expand `~` and resolve relative `sessionDir` values against the workspace/worktree `cwd`, never relative to the settings file. Custom directories are used directly without appending an encoded `cwd`.
- **Path equivalence & out-of-workspace gate:** Candidate JSONL header `cwd` must match an allowed workspace/worktree directory (including symlink/junction aliases) without rewriting the header; catalog filtering, browse validation, and picker grouping must share this equivalence rule. Never start a browsed session whose `cwd` lies outside the allowed set—offer to open its owning folder first.
- **Title authority (`session_info`):** The latest `session_info` by file offset wins, including an empty name that clears the title. A complete scan must not lose to an older title from a bounded fast read, and a cleared title may fall back to preview/basename—never an earlier name.
- **Deliberate non-responsibilities:** Selecting an already-open session activates its existing Runtime rather than spawning a duplicate; the catalog does not parse the full entry graph, own live tree navigation, or migrate Pi history.
