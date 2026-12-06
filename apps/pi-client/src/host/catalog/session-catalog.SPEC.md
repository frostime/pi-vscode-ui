---
title: Existing-session discovery and resume
description: Session roots, metadata authority, worktree ownership, and browse constraints.
scope:
  - /apps/pi-client/src/host/catalog/**
updated: 2026-12-06
---

# Existing-session discovery and resume

The catalog provides Pi `/resume`-equivalent discovery for the active workspace and allowed same-repository worktrees. It never invokes Pi's terminal selector or modifies session JSONL.

## Roots and ownership

For the default `pi` compatibility profile, each allowed cwd selects only its effective session directory: `--session-dir` in `frostpi.pi.arguments`, `PI_CODING_AGENT_SESSION_DIR`, project `.pi/settings.json` `sessionDir`, user `<agent-dir>/settings.json` `sessionDir`, then `<agent-dir>/sessions/<Pi-encoded-cwd>/`. `<agent-dir>` follows `PI_CODING_AGENT_DIR`, defaulting to `~/.pi/agent`. Discovery must not scan the default global `sessions` root or lower-priority settings as automatic fallbacks. The `oh-my-pi` profile uses `~/.omp/agent/sessions` and does not read Pi settings or Pi session-directory environment overrides; an explicit `--session-dir` is the only root override in that profile.

Relative `sessionDir` values expand `~` and resolve from the relevant workspace/worktree directory used as Pi cwd, never from the settings file. Custom directories are used directly, without appending an encoded cwd. Roots are resolved per allowed working directory and deduplicated. A candidate JSONL header `cwd` must match an allowed directory, including a symbolic-link/junction alias of the same directory. Catalog filtering, browse validation, and picker grouping use the same path-equivalence rule without rewriting the header.

Missing or empty effective directories yield no results, not a wider scan. Discovery is read-only and must not create session directories. Sessions in old configuration locations and storage rewritten by runtime extension hooks require **Browse for a session file…**.

## Metadata authority

The latest `session_info` by file offset owns the title, including an empty value that clears it. A complete scan must not lose to an older title from a bounded read. A cleared title may fall back to a preview or basename, never an earlier name.

## Resume

Selecting a result starts a normal `SessionRuntime` at the header `cwd` with `--session <absolute-jsonl-path>`; Pi owns migration, active tree position, history, model state, and extension loading. Selecting a session already represented in FrostPi activates that runtime instead of spawning a duplicate.

A browsed session outside the active-workspace/allowed-worktree set is not started; FrostPi offers to open its owning folder first. The catalog does not parse the complete graph, own live tree navigation, or write JSONL.
