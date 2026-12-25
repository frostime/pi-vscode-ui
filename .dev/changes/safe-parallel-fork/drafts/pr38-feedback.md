<!-- Draft PR #38 Notice (maintainer-led integration on a dev branch — no rework requested from author).
Before posting: replace <TRACKING_ISSUE_REF> with the real GitHub issue reference (plain #123, no backticks) and confirm maintainer approval. -->

Thanks for putting these fork improvements together—the user scenarios behind all four changes make a lot of sense, especially keeping the source model and thinking level and opening the forked tab in the same editor group.

While reviewing this PR, we also uncovered a few underlying Fork lifecycle and concurrent-writer issues on `main` (some tracing back to the busy-session Fork path in #13)—for example, the helper process opening the live source JSONL directly, hidden `session_before_fork` confirmation prompts in the helper process, and timestamp-matching edge cases for in-progress turns. Because of that, parts of this PR need to be reworked together with the underlying Fork runtime rather than landing as-is.

Since you've already gone through multiple rebases and consolidated these changes here, we don't want to ask you to split and rework this PR again. Instead, we plan to integrate your contribution on a separate development branch off `quasi-main` (keeping your attribution):

- **Keep and adapt right away:** preserving the source model & thinking level (with a small guard so a failed model switch leaves Pi's fallback model and thinking level untouched, without changing `/new`) and opening the forked tab in the source tab's editor group.
- **Address through the upcoming Fork refactor:** keeping idle Fork in-process for now, isolating the busy-session helper process, surfacing helper extension prompts, and reworking live-turn message Fork on top of our FIFO entry tracking.

We've documented the technical background, reproduced edge cases, and refactoring plan in <TRACKING_ISSUE_REF> for reference—feel free to follow along or share any thoughts there. No further changes are needed from you on this PR; we'll update this PR's status once the integration work reaches `main`.
