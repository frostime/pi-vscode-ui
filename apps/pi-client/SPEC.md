# FrostPi shared client contract

## Ownership and environment boundaries

This is FrostPi's shared application implementation, not a generic host SDK. VS Code remains the reference environment and behavior. The VS Code product binds real services thinly; Desktop adapts the finite [ClientHost](src/host/clientHost.ts) surface. Unsupported optional operations fail explicitly. Client runtime code must not import `vscode`, Electron, or a product entry; adding a dependency requires extending the concentrated interface rather than bypassing it.

Separate entries preserve execution environments: `core` owns one-session process policy/projection, `host` owns common Registry/bridge/interaction flows, `shared` contains serializable definitions and pure helpers, and `ui` contains browser/Svelte implementation. No combined browser/Node root barrel. Shared definitions have no Node/core/host runtime dependency; UI has no backend/Node dependency. Both products consume the same source, not copies. Default backend exports use built JS/declarations; browser consumers compile the exported Svelte/CSS source. Type/bundler/test mappings must not select stale parallel implementations.

One `SessionRuntime` owns one Pi child. Its identity, cwd and configuration scope never follow the foreground Project. The shared Registry owns collection/lifecycle rules; injected workspace services supply stable allowed roots and an explicit New/Resume anchor. Project navigation does not remove sessions, stop children or release drafts. Session identity, retention, recovery and execution concurrency follow `apps/pi-client/src/host/session-lifecycle.SPEC.md`. Registry's default restored selection retains Native's saved-or-first behavior; Desktop explicitly requests `restoreSelection: "saved-only"`, so an absent/invalid saved selection cannot auto-start a different entry. A host may clear foreground selection without stopping or discarding any Runtime. The optional `onSessionOpened` metadata hook runs inside the originating New/Resume operation before its identity is presented (also for an already-open resumed file); derived Fork identities name their source. It must not grow Project semantics or change default lifecycle policy. Registry shutdown admission and metadata drain follow that lifecycle contract.

## Configuration and process lifecycle

[Shared configuration parsing](src/host/readConfiguration.ts) retains VS Code key/default semantics. The VS Code manifest's `contributes.configuration` is the setting-definition authority; shared runtime defaults and browser-safe setting definitions are generated from it, never maintained by hand. Builds reject stale generated defaults. See the [settings workflow](../../.dev/docs/development.md#setting-definitions). Hosts provide configuration reads and storage, not a second parser/default table. Native setting writes and VS Code proxy reading remain adapter responsibilities. Desktop may reject environment-specific settings explicitly; it must not silently reinterpret `vscode` proxy mode.

Abort stops a turn, not its child; presentation disposal alone must not stop Runtime. Readiness, stop and history-failure behavior follow the lifecycle contract. Persisted-entry authority, live reconciliation and tool finalization belong to `apps/pi-client/src/core/conversation/conversation-projection.SPEC.md`.

## Presentation and integration

One ClientApp/store/transport serves one browser document. A Desktop sidebar may navigate all live sessions but must not mount an independent shared chat root per Project. Existing Header/New/Resume, conversation, Composer and interaction behavior are shared. An optional `ClientApp.sidebarSessions` roster narrows only Header navigation; the complete presentation/store still carries all live identities for draft, review and other UI lifetime bookkeeping. Never filter the authoritative presentation or forge snapshots merely to group navigation. Omitting the roster preserves the full shared list. Product-local command adapters and declared UI capabilities supply environment differences; there are no host-name conditionals in shared components.

Each product's Host and ClientApp consume the same static capability declaration. Required capability fields expose new presentation choices to both real hosts; `false` can represent inapplicability, a product decision or an unimplemented operation, not a demand for feature parity. Capabilities govern the affected UI affordances, not authorization. Keep real method checks and session-target validation in dispatch. Session-tab execution belongs to coordinator/dispatcher inputs, not Host editor methods.

## Delivery

Both product builds must consume this implementation; VSIX/Desktop artifacts must not depend on workspace source paths at runtime.
