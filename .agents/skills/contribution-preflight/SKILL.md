---
name: contribution-preflight
description: "Use when implementing or preparing a FrostPi contribution PR. Apply the project's ownership and code-quality rules, assess the complete diff and prepare proportionate evidence. Not a maintainer review or release workflow."
---

# Contribution preflight

Paths below are workspace-root-relative. Read `CONTRIBUTING.md` before implementation; it owns scope, code-quality, documentation and release-file requirements. Use `.github/pull_request_template.md` for the handoff, not a separate self-review report.

## Find the existing owners

Locate the affected source and SPEC through `.dev/docs/feature-map.md`. Trace the authoritative configuration, state and policy used by the existing feature before proposing another representation. For application changes, use `.agents/skills/dual-maintenance/SKILL.md` to choose source ownership, product adaptation and first checks without requiring Desktop for a VS Code-only integration.

Compare the proposal with the existing responsibilities and durable guarantees. If the change touches Pi session state, message flow, queueing, commands, or RPC behavior, run `.agents/skills/pi-parity-check/SKILL.md` before implementation to verify it does not break native Pi TUI behavior or extensions. Obtain a maintainer decision before expanding them or changing product direction. A small fix that restores an existing contract can proceed directly; a local font-size adjustment is not automatically a contract change.

## Apply the code-quality rules during implementation

Apply `CONTRIBUTING.md`'s "Preserve ownership and code quality" section to the changed code, not just its description:

- For each new rule, default table or mutable representation, locate its definition and all writers. If an existing source owns the same decision, consume or derive it rather than maintain another copy. For generated outputs, projections or caches, trace how the authoritative source updates or rebuilds them; copying values is not evidence that they stay consistent.
- Follow the changed behavior through its callers. Check whether callers now duplicate parsing or repair, remember an undocumented order, or coordinate another module's flags and cleanup. Resolve these dependencies at their owning boundary, not with a new patch in each caller.
- Trace each added abstraction, retry, fallback or persistent state to its concrete requirement. Apply the guide's extraction and failure rules; passing tests alone does not justify an extra layer or an expanded guarantee.

Limit corrections to the contribution's purpose and the problems it introduces or amplifies. Do not use this self-check to refactor unrelated code.

## Check the complete delta before handoff

Compare the complete PR diff with its stated purpose, including intended new files. Separate unrelated changes. Inspect changes to state ownership or determinism, background work, persistence, interfaces, failure handling, resource use and privileges for changes to existing assumptions. Report actual shifts with the affected owner, callers and before/after behavior; do not infer safety from a UI path or a small diff. Resolve uncertain responsibility changes with maintainers instead of claiming no impact.

When writing or pruning a module contract, use `.agents/skills/write-module-spec/SKILL.md`; only durable obligations belong in a SPEC. For cross-module developer guidance, use `.agents/skills/write-dev-doc/SKILL.md`. An ordinary implementation change or visible UI adjustment does not by itself require a documentation edit.

Use `.dev/docs/testing.md` to choose and run checks for the changed responsibility. Fill the PR template from observed results and the actual diff. Identify failed, environment-blocked and unrun checks separately; do not label unresolved scope or verification as ready. Leave CHANGELOG and package/product versions unchanged, and put suggested release notes in the PR description.
