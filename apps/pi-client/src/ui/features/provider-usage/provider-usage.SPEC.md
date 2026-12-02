# Provider usage presentation

## Boundary

This feature renders only safe `ProviderUsageDescriptor` and `ProviderUsageResult` values from `@frostime/provider-usage`. Its data-source interface accepts a provider scope and cancellation signal, never credentials, file paths, environment maps or transport hooks. Provider discovery, credential interpretation and request rules remain outside the browser.

The shell supplies a stable `ProviderUsageSource` for each SessionMetrics mount; absent source means no Usage entry. Metrics wraps that source with its per-mount cache once, independent of the displayed Session/model. Swapping a source requires a new metrics mount. Sidebar and Session Tab assembly supply the same bridge source; each presentation keeps its own cache, pending requests and refresh lifecycle. Usage stays unmounted until its first click, then remains mounted when its popover is closed so background updates can continue. Metrics destruction ends that lifecycle; reloading the UI requires another click.

Both presentations place the chart-icon Usage trigger immediately left of the context ring and percentage, with matched compact transparent button styling. Unavailable context reads “—”, not zero; only the visual ring is clamped. Session cost remains in the Context popover. Clicking opens a compact non-modal popover above the row without unmounting conversation or Composer. Closing/Escape restores the Usage trigger's focus. Outside pointer actions dismiss without stealing focus from their target.

## Requests

The source lists the full supported catalog, including entries without configured credentials. The first opening selects the active provider and automatically queries it when ready. Closing and reopening preserves the selected scope. Changing the active provider replaces the Usage panel state and selects that provider, including while the popover is closed. If absent from the complete catalog, the current Provider remains selected with an explicit unsupported message and no usage query. If present but unavailable, show “Could not obtain credentials” rather than asserting the user configured no credentials. The selector offers configured Providers plus the current Provider; it does not list every unconfigured definition. `all` includes configured Providers only. Selecting another ready Provider or `all` queries that scope without switching Pi models.

Unavailable credentials expose a subdued Details toggle containing the safe package reason, supported credential sources (auth.json, provider-level models.json and Host environment), and the limitation on dynamically injected extension credentials. The explanation states that this feature uses credentials only for usage queries, does not log them or send them to an LLM, and does not save additional copies. Do not show a general About this data disclosure or credential-source implementation details on successful reports.

Successful reports are cached per provider for the metrics component/data-source lifetime, surviving popover close/reopen. The original snapshot timestamp is preserved; there is no disk/browser persistence. Source-category changes, disappearance or unavailability invalidate relevant snapshots. Failed/cancelled requests are not cached. Manual and scheduled Refresh invalidate the selected scope before requesting it, so a failed refresh cannot revive an old success. The Host uses the workspace-level Pi source; caches are keyed only by provider, not by Session or cwd.

After activation, Usage periodically rediscovers providers and refreshes only the selected scope, bypassing cached reports. It waits a full interval after each completed attempt, including failures, instead of overlapping requests or retrying immediately. Unsupported or unavailable single-provider scopes are rediscovered without a usage query until ready; `all` retains its configured-provider semantics. Background work uses the existing safe source and Host query path; it adds no credential storage, OAuth refresh or process. Browser suspension can delay timers; this is not an always-running Host service.

Replacement, selection change and destruction cancel pending work and replace or clear the scheduled refresh. Closing the popover leaves requests and scheduling active, without capturing keyboard/pointer input or moving focus while hidden. Even if the source ignores cancellation, late results cannot replace the current view. Old results are cleared before refresh; failures must not present them as current. Unexpected source failures use generic messages rather than raw exceptions.

## Visual language

Usage and Context share the `--metrics-popover-width` target (256px), viewport-clamped width, 8px corners, 10px padding, raised surface, subtle border/shadow and 11px base type. Use natural height, capped at `min(480px, 70vh)`, rather than a fixed aspect ratio or padding short states to match quota reports. Overflow stays inside the popover. The Provider selector is the Usage heading; refresh and close are compact labelled icon actions, not a separate query form.

The heading opens a custom compact listbox, not a native select. Use a check for the current choice, separate subdued status text for unavailable/unsupported Providers, and a divider after the aggregate scope. The empty placeholder is never an option. Opening focuses the current choice; arrow keys, Home/End and type-ahead move focus without querying. Enter/Space commits; selecting the existing scope only dismisses. Escape first dismisses the picker and restores its trigger, without closing the Usage panel. Tab leaves the picker; outside pointer/focus dismisses without stealing focus. The menu spans the positioned header, flips above when below-space is insufficient, and scrolls within viewport bounds. The outer Panel allows menu overflow so short states do not crop choices; results remain independently scrollable.

Report layout follows data, never Provider IDs: quota groups use rounded bars and monospaced counters; monetary/count metrics use label/value rows; unitless text values wrap in full-width rows using the UI font. Group currencies separately when multiple currencies are reported. Preserve decimal strings exactly; do not parse, round, add or convert balances to create a highlight. Notes, account labels, snapshot time and official links remain secondary but readable. No status, text-only or incomplete-limit result receives a fabricated quota bar.

## Report meaning

- Preserve provider labels, quota groups, window durations, reset timestamps and account/plan notes. Capture time is milliseconds; quota reset timestamps are seconds.
- Official-page navigation comes from optional descriptor `links` populated by the package’s predefined Provider metadata. Render labels and send URLs through the existing `openExternal` action. Do not infer links from notes or Provider IDs. A selected Provider’s links remain accessible without a successful query; `all` displays links with each result.
- Show only reported counters. Missing usage does not mean zero; draw a bar only with reported usage and an applicable scale. Clamp the visual bar, not the reported value.
- Keep currencies and balances separate. Do not derive subscription quota from spend or Session tokens.
- Reset availability is a plain metric, never a redemption control. Native ChatGPT's limited status/link result is not numerical quota.
- Quota rows show the window and used value once, with reset time and remaining value underneath. Full snapshot/reset timestamps remain available through time attributes/tooltips.

All private chrome is component-scoped. Preserve keyboard reachability, close/Escape, independent result scrolling and usability at 280px in VS Code light/dark/high-contrast themes. See the cross-feature [UI specification](../../../../../../.dev/docs/design/ui-spec.md).
