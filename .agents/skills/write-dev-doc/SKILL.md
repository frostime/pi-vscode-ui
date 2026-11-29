---
name: write-dev-doc
description: "Use when creating, updating or reorganizing FrostPi's durable developer guidance in .dev/docs/, including architecture and development/testing workflows. Not for module SPECs, task history, user READMEs or routine implementation narration."
---

# Write developer guidance

Paths below are workspace-root-relative. `.dev/docs/index.md` routes current engineering guidance; read the relevant topic and affected code before deciding what to change. Update an existing owner rather than introducing a parallel guide for the same rule.

## Decide whether documentation earns its place

Document cross-module relationships, supported workflows and non-obvious constraints that a developer cannot recover from a small, obvious code surface. A new function, file or local parameter adjustment does not itself justify documentation. Do not write inventories of symbols, copied schemas or walkthroughs that merely restate the code.

Choose the narrowest owner:

| Content | Owner |
|---|---|
| Local external constraint or non-obvious implementation reason | Comment beside the affected code |
| Durable module obligation | Existing SPEC; use `.agents/skills/write-module-spec/SKILL.md` for admission and placement |
| Cross-module architecture, ownership or engineering workflow | Existing topic under `.dev/docs/` |

Do not create ad-hoc README, DESIGN or NOTES files inside source modules. Source-local standalone contracts follow the project's SPEC convention; user-facing READMEs have a different purpose from this skill.

## Explain the relationship or procedure, not just its label

Write for a developer who has no authoring-session history. Name the responsible component, the condition that matters and the required action or supported behavior. For a workflow, state prerequisites, exact commands, side effects and what successful evidence establishes. For an architectural rule, explain who owns the decision and what other modules must not duplicate or assume.

Use the project's actual boundaries: Pi owns execution and conversation persistence; the shared client owns common application behavior; product adapters supply Host services. Route product-specific adaptation to `.agents/skills/dual-maintenance/SKILL.md`, verification to `.dev/docs/testing.md` and maintainer release operations to `.dev/docs/release.md`. Do not copy their procedures into a new topic or require Desktop for a VS Code-only workflow.

Keep exact schemas, settings/defaults and command definitions in their authoritative sources. Link to the owning file or section and explain the relevant consequence. Use tables for ownership comparisons and ordered steps only when sequence matters. Do not impose a document template on topics with different needs.

## Keep the result current and discoverable

Use valid GitHub-flavored Markdown. Write document and source references as workspace-root-relative paths without parent-directory traversal or leading slashes. Render these paths as inline code so nested documents do not imply file-relative link resolution. Refer to sections rather than line numbers. List new or relocated topics in `.dev/docs/index.md` with the condition for reading them. Update incoming references when moving a document and refresh existing `updated` metadata when its content changes.

Record only established behavior, supported procedures and approved boundaries as fact. Label consequential unknowns with the decision they block and how to resolve them; do not invent commands, guarantees or fallback policies to complete a section. Code shows current execution, while contracts govern intended behavior. Surface a conflict rather than silently rewriting either authority to make the disagreement disappear.

Before finishing, resolve referenced files from the workspace root and check relevant commands against their actual scripts. Report commands not executed as unverified. Keep temporary test results and authoring history out of durable guidance; prune unrelated duplication only in a separately scoped task.
