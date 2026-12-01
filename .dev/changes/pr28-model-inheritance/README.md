# PR #28 model inheritance follow-up

Status: done. Created/updated: 2026-12-01 (UTC+08:00). Uses `change-based-development`.

PR #28 (`c341889`) was merged locally into `quasi-main` at `7c65ca0`. Maintainer commits `46304b9` (host inheritance policy) and `f49f614` (RPC failure semantics) were merged at `c0c3d3b`. The retained branch is `fix/pr28-model-inheritance`. Both were included in `main` by `09abf45`; no version or release was published, and 0.17.2 remains the planned release. Batch continuation belongs in `.dev/changes/merge-0.17.2/PLAN.md`.

The [locked SHAPE](pr28-model-inheritance.SHAPE.md) remains unchanged. All nine predicted source/test/SPEC files were used, with no new runtime mechanism or unpredicted source module. The follow-up is +210/−8: production +20/−5, tests +187/−2, SPEC +3/−1. Tests exceeded the rough line estimates because the real-child failure regressions need a local synthetic Pi fixture; the production boundary did not expand.

## Verification

- Before production changes, the scope regressions failed for ordinary and tab-new multi-root inheritance. RPC tests failed on missing timeout classification and stderr-lost error identity. Runtime regressions reproduced explicit rejection failing startup and timeout allowing a late model change after readiness.
- After fixes: focused RPC tests 15 passed; Runtime and Registry tests 54 passed; Desktop navigation/backend tests 33 passed.
- Full `pnpm check` passed at `f49f614`: lint, types, tests, both JS builds and bundle limits. Package tests: RPC 45, provider usage 162, pi-client 468, VS Code 508 passed/1 skipped, Desktop 229. The source trees in the final merge match that checked commit; full `pnpm check` also passed on the `main` merge `09abf45`. Real GUI/native behavior was not exercised.
- Independent read-only review found no blocking issue in this delta. A pre-existing prompt-timeout message heuristic was left outside this task.

[Feedback posted to PR #28](https://github.com/frostime/pi-vscode-ui/pull/28#issuecomment-7306496780): described the multi-root limit and startup error fixes, stated that maintainers handled them and no contributor changes are needed, and confirmed planned inclusion in 0.17.2.
