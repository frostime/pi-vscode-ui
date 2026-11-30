---
name: write-module-spec
description: "Use when writing, updating or pruning FrostPi module contracts in SPEC.md, *.SPEC.md or nearby code comments. Decide which obligations deserve specification and where they belong; not for routine UI tuning or documenting every code change."
---

# Write a module SPEC

Paths below are workspace-root-relative. `CONTRIBUTING.md` owns contribution requirements and approval of contract changes. Read the existing SPEC alongside its code before editing either; a SPEC states obligations, not a transcript of what the current implementation happens to do.

## Admit durable obligations, not current details

Before adding a rule, ask: must a future implementation preserve this behavior to keep an established responsibility, caller guarantee or compatibility promise? If changing it is only an ordinary local design adjustment, do not promote it into a SPEC. A value remaining unchanged for a long time does not make it a contract.

Retain non-obvious responsibility boundaries, invariants, cross-file ordering or lifecycle obligations, deliberate non-responsibilities and persisted/wire-format compatibility requirements. Do not add class inventories, control-flow walkthroughs, current UI measurements, temporary workarounds or task progress. Concrete setting values and type definitions stay authoritative in their source; link to that source instead of maintaining a second definition.

For example, changing a default font size from 13px to 14px needs a PR explanation and visual evidence, not a SPEC entry. Requiring both Hosts to derive typography from the same setting authority can belong in a SPEC because it constrains ownership across implementations. Likewise, a default governing data retention can be contractual; the fact that a value is called a "default" does not decide admission.

## Place each rule at its narrowest durable owner

- If types, validation or tests can enforce the rule, use them. Retain a SPEC statement when it still explains an enduring guarantee, responsibility or compatibility constraint; test coverage alone is not a reason to delete it.
- A non-obvious constraint local to one block or file belongs in a nearby comment, not a new Markdown file. Do not label ordinary implementation commentary as a contract.
- A module-boundary or cross-file obligation belongs in the existing `SPEC.md` or `*.SPEC.md` that owns it. Create a SPEC only when an admitted obligation has no existing home, not merely because a directory exists.
- Cross-module architecture and workflows belong in `.dev/docs/`; use `.agents/skills/write-dev-doc/SKILL.md` before authoring that guidance.

SPECs are read with code. Supply enough context to identify the owner, condition, required behavior and non-obvious consequence, without making the SPEC a standalone module tutorial. Use exact symbols and actionable file/section references, not line numbers or unexplained labels.

## Update and prune without weakening guarantees

Change only the claims affected by an approved contract decision. If code conflicts with an existing requirement, surface the conflict instead of rewriting the SPEC to legitimize the implementation. Restoring specified behavior needs no ceremonial SPEC edit.

When pruning, remove code narration and obsolete claims, relocate genuinely local constraints, and replace duplicated values with their authoritative source. Do not delete a still-required guarantee because it looks obvious after reading the implementation or now has a test. Do not sweep unrelated SPECs as part of a local contribution.
