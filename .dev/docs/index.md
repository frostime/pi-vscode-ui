---
title: FrostPi Engineering Guide
description: Choose the source map, contract or workflow needed for a maintenance task.
scope:
  - "**"
updated: 2026-12-10
---

# FrostPi Engineering Guide

`AGENTS.md` states the Pi GUI's purpose, the two products' relationship and global boundaries. Use this router for the task at hand; the docs are not a required reading sequence.

## Locate the owner and contract

| Question | Read |
|---|---|
| Where is a feature implemented? | `.dev/docs/feature-map.md`, then the nearest module SPEC with its code |
| Does a change belong to shared code, VS Code or Desktop? | `.agents/skills/dual-maintenance/SKILL.md`, for adaptation and first-check decisions |
| How do processes, state and data boundaries fit together? | `.dev/docs/architecture/overview.md`, including its data ownership table |
| What must shared application/host changes preserve? | `apps/pi-client/SPEC.md` |
| What are the Session state, Fork and recovery rules? | `apps/pi-client/src/host/session-lifecycle.SPEC.md`; it also identifies the VS Code reference policy |
| How do browser messages, pinned views and draft handoff work? | `apps/pi-client/src/shared/bridge/webview-bridge.SPEC.md` |
| Which Desktop invariants must host, navigation or renderer changes preserve? | `apps/desktop/SPEC.md` |
| What spans shared UI layout, styles, themes and accessibility? | `.dev/docs/design/ui-spec.md`; feature-specific details stay with their feature |
| Which Pi protocol assumptions cross module boundaries? | `.dev/docs/protocol/pi-rpc-compatibility.md` and `packages/pi-rpc/SPEC.md` |
| How should OMP support be extended without spreading runtime branches? | `.dev/docs/architecture/omp-compatibility.md`, for the two-layer design and ownership test |

## Choose a workflow

- `.agents/skills/write-module-spec/SKILL.md`: decide which durable obligations belong in a SPEC or nearby comment; routine UI values and implementation details do not qualify.
- `.agents/skills/write-dev-doc/SKILL.md`: write or prune cross-module engineering guidance without duplicating code or existing authorities.
- `.dev/docs/development.md`: install dependencies, build/start a product, generate settings and preserve shared-source resolution.
- `.dev/docs/testing.md`: choose checks by changed responsibility, run focused or real-Host tests, and interpret their evidence.
- `.dev/docs/release.md`: version, package, verify and publish each product with its release gates and credentials.
- `.dev/docs/troubleshooting.md`: investigate runtime, discovery, search or editor symptoms before changing behavior.
- `.dev/known-issues/README.md`: check whether an observed issue matches a deferred case before opening a new change.
