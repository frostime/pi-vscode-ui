# Provider usage presentation

## Boundary

This feature renders only safe `ProviderUsageDescriptor` and `ProviderUsageResult` values from `@frostime/provider-usage`. Its data-source interface accepts a provider scope and cancellation signal, never credentials, file paths, environment maps or transport hooks. Provider discovery, credential interpretation and request rules remain outside the browser. Selecting a Usage provider never changes Pi's active model.

## Requests

Each presentation owns its in-memory cache for one stable `ProviderUsageSource` and metrics mount; changing the source requires a new mount. Successful reports are cached per provider, surviving popover close/reopen. The original snapshot timestamp is preserved; there is no disk/browser persistence. Source-category changes, disappearance or unavailability invalidate relevant snapshots. Failed/cancelled requests are not cached. Manual and scheduled Refresh invalidate the selected scope before requesting it, so a failed refresh cannot revive an old success. Caches are keyed only by provider, not by Session or cwd; Host source selection belongs to `apps/pi-client/src/shared/bridge/webview-bridge.SPEC.md`.

Refresh belongs to the mounted browser presentation, not an always-running Host service. Destroying the presentation ends its refresh work. It adds no credential storage, OAuth refresh or process.

Replacement, selection change and destruction cancel pending work and replace or clear the scheduled refresh. Even if the source ignores cancellation, late results cannot replace the current view. Old results are cleared before refresh; failures must not present them as current. Unexpected source failures use generic messages rather than raw exceptions.

## Report meaning

- Preserve provider labels, quota groups, window durations, reset timestamps and account/plan notes. Capture time is milliseconds; quota reset timestamps are seconds.
- Distinguish unsupported providers from unavailable credentials using the complete catalog; an unavailable result does not prove no credentials were configured.
- Show only reported counters. Missing usage does not mean zero; draw a bar only with reported usage and an applicable scale. Clamp the visual bar, not the reported value.
- Preserve decimal strings without parsing or rounding them. Keep currencies and balances separate; do not derive subscription quota from spend or Session tokens.
- Reset availability is a plain metric, never a redemption control. Native ChatGPT's limited status/link result is not numerical quota.
