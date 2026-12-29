---
name: write-module-spec
description: "Write, update, or prune FrostPi module contracts in SPEC.md, *.SPEC.md or nearby comments. Enforces qualification, inward proximity, and zero-based pruning. Not for READMEs or cross-module docs."
metadata:
    author: frostime
    updated: 2026-12-06
    version: 3.0
---

# Write a Module SPEC

Paths below are workspace-root-relative. `CONTRIBUTING.md` owns contribution requirements and approval of contract changes.

Code states what behavior currently *is*; a SPEC records only what future edits *must not violate* when local code and types cannot make that boundary obvious.

Concrete code must pick specific values and structures (`max-width: 960px`, `timeout = 5000`, helper splits). Most are replaceable choices—even if intentional, shared across files, or unchanged for years—not SPECs. Recording them freezes current choices into false law.

## Gate 1: Qualification

Apply the counterfactual edit test before writing any SPEC entry:

> If a maintainer reads only local code, types, and nearby tests, then alters a value, refactors flow, or "cleans up" an oddity, is the effect just the obvious local change—or hidden breakage / crossing an unauthorized boundary?

Record an entry **only** in three categories:

1. **Hidden technical contracts:** Cross-file or boundary invariants (state, ordering, concurrency), wire/persistence compatibility, or deliberate non-responsibilities (so intentional omissions are not "fixed").
2. **Load-bearing external/runtime premises:** Host, OS/runtime, hardware, or third-party limits invisible in code that dictate this module's implementation. Bind the premise directly to the code constraint it forces; never write standalone background prose.
3. **Domain & security red lines:** Hard quotas, auth/trust boundaries, billing/compliance rules, or data-integrity guarantees that routine edits must never loosen. Leave ordinary business logic, validation, and workflows to code and tests.

**Reject:** rules enforceable via types, schemas, or assertions; ordinary UI, formatting, empirical parameter, or structural choices (even if requested in the current task); and summaries of APIs, control flow, or task changes.

Most edits add **zero** SPECs. Only if an unexplained oddity looks plausibly load-bearing, ask 2–3 concrete questions; if arbitrary or unknown, skip it—never invent rationale.

### Contrast: Same Surface, Different Verdict

- **Rejected (Ordinary choice):** `Layout.tsx` and `Header.tsx` set `max-width: 960px`. *(Changing it to `1200px` only widens the layout; code is the full truth.)*
- **Kept (External premise):**
  > - **960px width ceiling (`Layout.tsx`):** Fixed `980px` host WebView lacks horizontal scroll; exceeding `960px` clips right-edge actions.
- **Rejected (Routine logic):** `exportRows()` formats timestamps as `YYYY-MM-DD HH:mm` and sorts newest-first.
- **Kept (Domain red line):**
  > - **Free-tier export cap (`exportRows` in `src/export/service.ts`):** Enforce `limit <= 100` server-side before querying; client pagination is untrusted and billing gates bulk export.
- **Kept in local comment (Single-function scope):**
  ```ts
  // [SPEC] Flush pending transcript writes before releasing workspaceLock;
  // reversing this order lets a fast reopen read a truncated tail.
  async close(): Promise<void> { ... }
  ```
- **Kept in `src/session/session.SPEC.md` (Deliberate non-responsibility):**
  > - **No automatic RPC retry:** `src/session/` surfaces child crashes once; restart backoff belongs solely to the host adapter (see `.dev/docs/process-lifecycle.md`).

## Gate 2: Inward Proximity

Never put ad-hoc `README.md`, `DESIGN.md`, or `NOTES.md` in source folders. FrostPi source-local standalone contracts use `SPEC.md` or `*.SPEC.md`, as a last resort. Update the existing owning SPEC; create one only when an admitted obligation has no existing home, not merely because a directory exists:

| Scope | Required Home |
|---|---|
| **Enforceable in code** | **Types, schemas, assertions.** Delete prose once encoded. |
| **Single block, function, or file** | **Inline or header `[SPEC]` comment** on that code. |
| **Module-wide or boundary** (including module premises & red lines) | Existing **`SPEC.md` or `*.SPEC.md`** that owns the obligation. |
| **Cross-module** (shared runtime, topology, protocols, global red lines) | **`.dev/docs/`**; use `.agents/skills/write-dev-doc/SKILL.md`. Link, never duplicate. |
| **Active change goals & plans** | **`.dev/changes/<slug>/`** (`change-based-development`). No TODOs or history. |

Write for an engineer with the code already open: cut throat-clearing, local-code recaps, concept explanations, and truisms ("for stability", "to prevent bugs"). Cite exact symbols, states, or workspace-relative `.dev/docs/` paths (no line numbers); state only the non-obvious constraint and **exact failure mode** in 1–2 tight sentences. Keep zero `.md` files if types and `[SPEC]` comments suffice.

## Reading, Updating, and Zero-Based Pruning

Read the existing SPEC and nearby `[SPEC]` comments with the code before editing. Whenever touching or reviewing a SPEC, judge existing text from zero:

- **Authority belongs to Gate 1 contracts, not existing prose.** Entries failing Gate 1 carry zero authority. If an edit conflicts with a genuine Gate 1 contract, stop and surface the conflict—never silently weaken a valid rule to make code pass.
- **Delete or rewrite whole entries; never patch trivia.** When an edit invalidates a non-SPEC entry (e.g., `960px` to `1200px` or a changed signature), **delete the entire entry**—never tweak numbers or wordsmith stale trivia in place. Rewrite valid updated rules cleanly as constraint + consequence.
- **Prune by confidence:**
  1. **High-confidence noise (delete silently):** Delete entries that restate code/signatures, record ordinary choices, or duplicate type/assertion checks. Sink single-file rules into `[SPEC]` comments; delete empty `<module>.SPEC.md` files.
  2. **Low-confidence entries (confirm first):** If an existing claim or odd code constraint looks plausibly load-bearing (e.g., an unverified external premise or domain cap), ask the user before deleting or overriding it.

Do not sweep unrelated SPECs as part of a local contribution.
