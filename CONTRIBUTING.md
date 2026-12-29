# Contributing

Read `AGENTS.md` and the affected code/SPEC before implementation; `.dev/docs/feature-map.md` locates ownership. Agents use `.agents/skills/contribution-preflight/SKILL.md` for implementation and handoff checks.

## Scope

Keep one purpose per PR. Split unrelated refactoring, formatting and dependency updates; explain necessary supporting refactors.

Propose an issue for discussion before materially changing product direction, responsibilities, or durable guarantees.
Small fixes/feature that restore an existing contract can go directly to a PR.
Changes must not break behaviors or user-authored extensions that work in Pi's native TUI (pure GUI presentation and editing ergonomics are unaffected).
A Pi tool proxy, global execution lock, provider credential store, custom TUI emulator or new persisted content requires an explicit product decision.

## Preserve ownership and code quality

- **One authoritative source.** Do not hand-maintain the same rule, default or independently writable state in multiple places. Modify the authoritative source; let consumers read or derive its result. Generated outputs, projections and caches need a concrete requirement, explicit source and refresh/rebuild path, not independent authority.
- **Fix the owning boundary.** Put shared parsing or repair at the producer's established boundary, not in every caller. Do not hide failures behind successful-looking empty results or guessed defaults.
- **One lifecycle owner.** Coordinate state transitions, cancellation and cleanup together; do not make callers manage another module's flags, hidden ordering or begin/finish pairs.
- **Justify mechanisms and abstractions.** Added mechanisms need a concrete requirement and responsible owner, including retries, fallbacks, recovery and compatibility paths. Extract helpers when they hide a rule or detail; keep clear single-use forwarding steps inline. Do not merge independent policies merely because their code looks alike.
- **Expose intent at call sites.** Use meaningful names, explicit states and named options instead of ambiguous positional flags. Keep non-obvious constraints and ordering consequences beside the code they govern.

## PR description and evidence

Fill `.github/pull_request_template.md` from the complete diff: affected layers, modules/products, before/after behavior and responsibility/contract changes. Disclose side effects outside the stated goal; a UI file path does not make a change presentation-only. Mark unresolved boundaries as uncertain rather than assuming the feature's goal authorizes them.

Choose adaptation and checks through `.agents/skills/dual-maintenance/SKILL.md` and `.dev/docs/testing.md`. VS Code-only integration must not require Desktop; packaging is for affected delivery paths. Behavior changes need behavior tests, bug fixes need reproduction evidence, and UI changes need visual/interaction evidence using `.dev/docs/design/ui-spec.md`. Test the changed logic rather than mocking it away or weakening existing guarantees.

Report observed results and what they establish; distinguish failed, environment-blocked and unrun checks. Do not claim untested native, GUI or packaged behavior works. Passing checks do not authorize merging or publishing.

## Durable documentation

Update the owning SPEC when an approved durable contract changes, not for routine UI values or implementation details. Do not weaken a contract to match broken code or remove a required guarantee merely because tests enforce it.

When writing or pruning contracts, use `.agents/skills/write-module-spec/SKILL.md`; for cross-module developer guidance, use `.agents/skills/write-dev-doc/SKILL.md`. Update existing owners rather than create parallel definitions.

Keep the three README.md files in sync. Write for FrostPi users, and do not overwhelm README with low-level technical details that are irrelevant to normal users.

## Leave release files to maintainers

Do not edit `CHANGELOG.md`, manifests' own `version` fields or synchronized package/product version values. Necessary dependency-version and lockfile updates are allowed.

Put suggested user-facing CHANGELOG entries in the PR without assigning a release version, or write `Not applicable`. Maintainers own release wording, batching and versions.

If a pull request conflicts with the main branch only in `CHANGELOG` and `README`, it's okay—let the maintainer handle it himself.
