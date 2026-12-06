# Proxy environment lifecycle

Pi-process proxy policy is resolved only when that process starts. New and restarted sessions use current settings plus `SecretStorage` credentials; a running process is never mutated.

- Saving a change marks affected running sessions restart-required and never interrupts an active turn. The user chooses current-session restart, all-session restart, or later; credential changes remain pending until restart.
- `inherit` preserves the Extension Host environment. `direct` deletes upper- and lower-case proxy variables from the child environment.
- `vscode` maps VS Code `http.proxy` to `HTTP_PROXY` and `HTTPS_PROXY` and reports an empty setting.
- `custom` accepts one endpoint; bare `host:port` is normalized to `http://host:port`. HTTP(S)/bare endpoints set `HTTP_PROXY` and `HTTPS_PROXY`; SOCKS endpoints set `ALL_PROXY` only.
- Empty `noProxy` in `custom` or `vscode` mode uses the contributed setting default, exposed as `DEFAULT_NO_PROXY` in `apps/pi-client/src/core/network/proxyConfiguration.ts`.
- Proxy variables apply to Pi and inheriting child commands; third-party extensions that ignore them are outside FrostPi's guarantee.
- Credentials remain in VS Code `SecretStorage`. Logged errors and exported diagnostics redact them, and an export omits Pi's stderr text altogether.
- Readers preserve legacy `network.proxy.http` / `https` / `all` fallback when `endpoint` is empty; guided custom-mode writes store `endpoint` and clear those legacy keys.

`apps/pi-client/src/core/network` owns proxy types/defaults and pure environment calculation; `extension/network` owns VS Code configuration and credential storage/policy, and `packages/pi-rpc` owns generic environment merging. Runtime receives a live host-proxy reader and a read-only credential provider rather than importing VS Code storage or configuration.

## Host-initiated requests

Provider Usage queries and explicitly loaded remote Markdown images read current workspace-scoped proxy settings and Host-supplied credentials for each request, not the displayed Session's cwd or a running Pi's environment snapshot. VS Code supplies credentials from SecretStorage. These requests need no Pi restart and do not reconfigure in-flight work.

`buildProviderUsageEnvironment` in `apps/pi-client/src/core/network/buildPiProcessEnvironment.ts` owns the local environment copy for both flows. Inherit preserves Host proxy variables; explicit modes clear inherited proxy variables before applying their policy. An empty explicit endpoint fails before a request. These HTTP clients support HTTP(S) proxies, not Pi's SOCKS route: an invalid or unsupported proxy fails rather than falling back to inherited proxy settings or direct traffic. Neither flow changes the global environment/dispatcher or a running Pi, and proxy URLs and credentials never cross the browser bridge.

Image consent and fetch constraints belong to `apps/pi-client/src/ui/features/conversation/markdown/markdown.SPEC.md`; Usage caching and refresh belong to `apps/pi-client/src/ui/features/provider-usage/provider-usage.SPEC.md`.
