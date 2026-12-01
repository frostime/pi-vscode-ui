---
status: locked
---

# PR #28 maintainer follow-up

Accepted on 2026-12-01. This is the immutable prediction for the patch on top of PR #28, not a description of the final diff. Split implementation into A (inheritance scope) and B (RPC failure semantics).

VS Code supports inherited models only with one workspace folder, including its authorized worktrees. With multiple roots, all ordinary and tab-new paths skip inheritance and keep Pi's startup choice. Desktop inherits from the selected Project's active Session regardless of registered Project count; existing Desktop navigation owns Project selection.

## Spatial diff

```text
apps/pi-client/
├── src/host/SessionRegistry.ts          modify +10–20/-0–3  local edit
│   A: finite inheritance policy; multi-root short-circuit before model selection
├── src/host/session-lifecycle.SPEC.md   modify +3–6/-1      local edit
│   A: product scope, Pi-only behavior, rejection versus timeout
├── test/host/SessionRegistry.test.ts    modify +25–45       additive
│   A: skipped multi-root inheritance and enabled multi-Project policy
├── src/core/sessions/SessionRuntime.ts  modify +8–16/-2–5   local edit
│   B: fallback only on explicit rejection; fail and stop this startup on uncertain errors
└── test/unit/SessionRuntime.test.ts     modify +40–80       additive
    B: stderr rejection fallback and timeout/late-selection regressions

apps/desktop/
└── src/main/createDesktopBackend.ts    modify +1–2         local edit
    A: explicitly enable inheritance instead of the default single-folder policy

packages/pi-rpc/
├── src/protocol/protocolErrors.ts      modify +2–5         additive
│   B: command-error reason distinguishes rejected from timeout
├── src/PiRpcConnection.ts              modify +4–10/-3–6   local edit
│   B: classify timeouts; stderr annotation preserves error type and fields
└── test/PiRpcConnection.test.ts         modify +15–30/-1–3  additive
    B: protect error classification and diagnostic identity
```

Nine source/test/SPEC files are predicted: five production files, three tests, one SPEC. Four already belong to the original five-file PR; the final PR-plus-follow-up surface is approximately ten files. Task records and batch progress are separate from this count. Line ranges are estimates; unexpected core modules, new mechanisms or a rewrite require renewed agreement.

## Boundary sketch

```ts
// apps/pi-client/src/host/SessionRegistry.ts
interface SessionRegistryOptions {
  // New internal host policy; default: single-workspace-folder.
  newSessionModelInheritance?: "single-workspace-folder" | "enabled";
}

// packages/pi-rpc/src/protocol/protocolErrors.ts
// PiRpcCommandError retains command and adds reason: "rejected" | "timeout".
// Existing explicit-rejection construction remains compatible.
```

## Cross-file guardrails and verification

- Do not add ClientHost methods, UI capabilities, user settings, bridge messages, persistence or provider credential storage.
- Desktop selects its policy at assembly; shared code does not infer product identity from UI flags.
- Explicit provider/model/key arguments, custom launches, resumed sessions and non-Pi runtime behavior remain unchanged.
- RPC owns timeout/rejection classification and stderr annotation. Runtime must not parse error text or unwrap guessed cause chains.
- Explicit rejection permits reading back actual state and continuing. Timeout or process failure must not publish a ready Session while a late model change can still complete; stop the connection owned by that startup and report failure.
- No retries, polling, automatic fallback-model searches or background reconciliation.
- First run regressions against the unmodified PR and observe failures. Then implement and run focused tests plus full `pnpm check`. Preserve ordinary startup, disposal and unrelated RPC error behavior.
- Finish with independent review and compare the actual diff with this locked shape. Record results in README and batch PLAN; never rewrite this prediction to match implementation.
