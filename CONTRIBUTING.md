# Contributing

FrostPi is a Pi GUI with a primary VS Code extension and a Desktop App maintained alongside it. This guide defines contribution requirements for humans and Agents. Agents can use [contribution-preflight](.agents/skills/contribution-preflight/SKILL.md) to check their work; contributors do not need an Agent to contribute.

## Agree on scope before implementation

Read [AGENTS.md](AGENTS.md) for project boundaries. Locate the feature through [.dev/docs/feature-map.md](.dev/docs/feature-map.md), then read the affected module's SPEC and code. Use [.dev/docs/index.md](.dev/docs/index.md) for task-specific guidance and inspect a comparable implementation before introducing a new pattern.

Small, clear fixes within an existing contract can go directly to a PR. Discuss changes to product direction, responsibility boundaries or long-term contracts with maintainers before implementation. Explain the problem, proposed behavior and affected owners; a full implementation is not needed to ask for that decision.

Do not add a Pi tool proxy, global session execution lock, provider credential store, custom TUI emulator or new persisted content without an explicit product decision and the corresponding contract change.

Keep one purpose per PR. Split unrelated formatting, refactoring and dependency updates. Explain why any supporting refactor is needed for the stated goal. New mechanisms such as retries, fallbacks, caches or extension hooks must address a concrete requirement or failure and belong to the module taking responsibility for them.

## Describe the actual impact

Use the [PR template](.github/pull_request_template.md) and describe the complete diff, not just the intended feature. Separate the purpose (fix, feature or refactor) from these three dimensions:

| Dimension | What to report |
|---|---|
| Affected layers | Documentation, UI presentation, interaction/logic, data/interfaces, or engineering/delivery; select all that apply. Documentation-only means no executable, generated configuration or build behavior changes. UI-presentation-only means interaction, state and data behavior stay unchanged. |
| Responsibility and contracts | State whether existing responsibilities and contracts are preserved or changed. A change includes moving state ownership or adding guarantees, lifecycle duties, public settings/defaults or persisted formats. If uncertain, name the unresolved question rather than claiming no impact. |
| Reach | Name the affected components/modules, their callers and products: VS Code, Desktop or shared implementation. Distinguish a local change, an internally contained feature and cross-module coordination or lifecycle changes. |

Judge impact by behavior and dependencies, not file count or directory names. Editing a core module to restore its specified cleanup behavior can preserve its contract; adding automatic recovery can expand that contract even in a small diff.

For changed responsibilities or contracts, explain the before/after behavior, ownership, caller impact and compatibility or migration needs. Link the maintainer discussion. Update the affected SPEC in the same PR; restoring an existing contract does not require a ceremonial SPEC edit. Small changes can answer briefly; do not omit required sections or substitute unsupported claims of "no impact."

## Provide proportionate evidence

Choose checks by the responsibility being changed. [.agents/skills/dual-maintenance/SKILL.md](.agents/skills/dual-maintenance/SKILL.md) routes source ownership, Desktop adaptation and first checks; [.dev/docs/testing.md](.dev/docs/testing.md) defines broader gates and evidence limits. VS Code-only integration does not require running Desktop. Packaging is needed for affected delivery paths, not every documentation or component-local style edit.

RPC framing, session lifecycle, UI interaction, persistence and Host–UI synchronization changes need behavior tests. For bug fixes, provide reproduction steps and evidence that the fix addresses them. Tests must exercise changed behavior rather than mock it away or weaken existing assertions. Pure documentation or presentation changes need the relevant content or visual checks, not invented behavior tests.

For UI changes, provide screenshots or recordings and check affected keyboard/focus behavior, narrow layouts, themes and reduced motion using [.dev/docs/design/ui-spec.md](.dev/docs/design/ui-spec.md).

Report executed commands or manual steps, results and what they establish. Distinguish failed checks, checks not run and environment-blocked checks. A passing unit test does not prove native interaction, GUI appearance or packaged startup.

## Leave release files to maintainers

Contribution PRs must not edit `CHANGELOG.md`, package manifests' own `version` fields or synchronized package/product version values. This does not prohibit necessary dependency-version and lockfile updates.

Put suggested user-facing CHANGELOG entries in the PR description without assigning a release version, or write `Not applicable`. Maintainers choose the final wording, release batch and versions, then update release files together to avoid conflicts between parallel PRs and release iterations. Maintainer release operations follow [.dev/docs/release.md](.dev/docs/release.md).

## Review expectations

Maintainers may request missing impact/evidence information or split unrelated changes before deep review. Unapproved responsibility or contract changes need a direction decision first. The description and passing checks are evidence to verify, not approval to merge or publish.
