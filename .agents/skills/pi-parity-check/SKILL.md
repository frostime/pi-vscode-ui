---
name: pi-parity-check
description: "Use when designing, implementing, or reviewing FrostPi changes that touch Pi session state, message flow, queueing, compaction, tools, commands, or RPC boundaries. Verify the change does not break behaviors or user-authored extensions that work in Pi's native TUI."
---

# Pi Native Parity & Adversarial Check

**Core principle:** FrostPi must not cause features, behaviors, or user-authored extensions that work normally in Pi's native TUI to break or behave unexpectedly under FrostPi.

Run this check before committing to a design or merging a PR that touches Pi session lifecycle, message submission/queueing, compaction, retries, tools, commands, or RPC boundaries. Skip it for pure GUI presentation, styling, layout, and editing ergonomics that leave Pi's runtime semantics intact.

## Adversarial check

1. **Identify what Pi observes differently.** Ground the check in Pi's actual TUI/RPC behavior and extension docs/source when available (never invent or guess hooks). Pinpoint any change to event timing, queue visibility, lifecycle boundaries, or input/hook execution order.
2. **Test against real Pi usage and extensions.** Think as a normal Pi user: would an everyday native TUI workflow, or a realistic extension a user would naturally write against Pi's documented contracts (including patterns in Pi's official examples), break under this change? Discard artificial strawman scenarios contrived just to trigger a bug.
3. **Decide cleanly:**
   - **Breaks normal TUI behavior or a realistic Pi extension:** Reject by default. Keep runtime ownership in Pi (or wait for upstream native RPC support), and separately extract any pure-GUI subset that has standalone value.
   - **Differs only where Pi itself refuses input or native TUI uses the same client-side mechanism:** Acceptable when proportionate; document the visibility or timing boundary honestly in the owning module SPEC.
   - **No realistic breakage found:** Report none and move on—never fabricate a counterexample.
