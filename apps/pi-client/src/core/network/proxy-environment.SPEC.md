# Proxy Environment Lifecycle

## Pi-process proxy policy

- **Start-time snapshot only:** Pi-process proxy policy and Host-supplied credentials (VS Code `SecretStorage`) are resolved only when starting a child process; never mutate a running Pi or interrupt an active turn (see `AGENTS.md`). Saving a change marks affected running sessions restart-required.
- **Pure calculation boundary:** `apps/pi-client/src/core/network/` owns proxy types/defaults and pure environment calculation; `apps/vscode/src/extension/network/` owns VS Code configuration and `SecretStorage`; `packages/pi-rpc` owns generic environment merging. `SessionRuntime` receives live host-proxy and read-only credential providers instead of importing VS Code storage or configuration.
- **Explicit modes & legacy key compatibility:** `direct` strips both upper- and lower-case proxy variables from the child environment; `custom` normalizes bare `host:port` to `http://host:port` and maps SOCKS endpoints to `ALL_PROXY` only. Readers preserve legacy `network.proxy.http` / `https` / `all` fallback when `endpoint` is empty; guided custom-mode writes store `endpoint` and clear those legacy keys.
- **Redaction & guarantee boundary:** Logged errors and exported diagnostics redact proxy credentials and omit Pi stderr text altogether. Proxy variables apply to Pi and inheriting child commands; third-party extensions that ignore them are outside FrostPi's guarantee.

## Host-initiated requests

- **Per-request workspace scope:** Provider Usage queries and explicitly loaded remote Markdown images read current workspace-scoped proxy settings and Host-supplied credentials per request—never the displayed Session's `cwd` or a running Pi's environment snapshot. They require no Pi restart and do not reconfigure in-flight requests.
- **Fail closed on unsupported proxies (`buildProviderUsageEnvironment` in `apps/pi-client/src/core/network/buildPiProcessEnvironment.ts`):** Explicit modes clear inherited proxy variables before applying policy; an empty explicit endpoint, invalid proxy, or SOCKS route fails before sending a request rather than falling back to inherited proxy settings or direct traffic. Neither flow mutates the global environment/dispatcher, and proxy URLs or credentials never cross the browser bridge.
