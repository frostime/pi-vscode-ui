---
name: contribution-preflight
description: "Plan and self-check a FrostPi contribution before implementation or PR submission: confirm scope, assess actual impact and prepare evidence. Not a maintainer review or release workflow."
---

# Contribution preflight

Paths below are workspace-root-relative. Read `CONTRIBUTING.md` before implementing or preparing a contribution PR; it owns contribution policy and impact definitions. Use `.github/pull_request_template.md` for the PR description rather than creating another report format.

## Before implementation

Locate the source owner and SPEC through `.dev/docs/feature-map.md`. Compare the proposed behavior with that contract. If it changes product direction, responsibilities or long-term guarantees, obtain the maintainer decision before implementing it. A small fix that restores an existing contract can proceed directly.

For application changes, use `.agents/skills/dual-maintenance/SKILL.md` to choose source ownership, Desktop adaptation and focused verification. Do not turn a VS Code-only integration into a Desktop requirement.

## Before PR handoff

Compare the complete PR diff against its stated purpose, including committed changes and any intended uncommitted or new files. Identify unrelated work for separation; explain supporting refactors rather than hiding them under the feature summary.

Check whether the diff changes state ownership/determinism, concurrency/background work, persistence/lifecycle, dependencies/interfaces/defaults, failure handling, resource bounds or trust/permissions. For actual shifts, trace the affected owners and callers and explain before/after behavior in the template's impact section. Use the contribution guide's three dimensions; do not infer safety from a UI path or a small diff. Mark unresolved boundaries as uncertain and seek the maintainer decision instead of claiming no impact.

Use `.dev/docs/testing.md` to select evidence for the affected responsibility and interpret its limits. Run the applicable checks and report results, failures and unverified paths honestly. Update changed contracts in their owning SPEC; do not edit a SPEC merely to satisfy a checkbox.

Inspect the diff for the release-file restrictions in `CONTRIBUTING.md`: leave CHANGELOG and package/product versions unchanged. Put suggested release notes in the PR description instead. Fill the template from the diff and observed evidence; if scope, approval or verification remains unresolved, disclose it rather than declaring the PR ready.
