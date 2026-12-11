# Desktop Contracts

## Session, Project & presentation invariants

- **Session-to-Project boundary:** Store Session-to-Project associations in Desktop navigation metadata; reassigning a Session must never mutate its id or `cwd`. After Project selection completes, `SessionRegistry.activeSessionId` must belong to that Project or be `null` (list filtering cannot substitute for updating Registry selection).
- **Non-destructive UI toggles:** While the same Session stays selected, hiding/resizing the sidebar, changing theme/zoom, or toggling Resume/transport-limit overlays must not remount `ClientApp`/`Composer` or discard drafts. Hiding Resume does not cancel an in-flight Resume request; attribute late results to the initiating Project even after switching Projects.
- **Project reorder & removal red lines:** Reordering Projects (`projects` order in `state.json`) must not alter Project id, name, `cwd`, selected Project, or Session associations. Project removal unregisters metadata only—refuse with an error (closing nothing) while **any** registered Session (including stopped, failed, or temporary) or pending New/Resume belongs to it, and never delete directories or saved Pi history.

## External tools & Windows OS premises

- **Rust-only external process launch (`src-tauri/src/process_tree.rs`, `native.rs`):** The Node backend runs inside a `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` job object, so any process Node spawns dies with FrostPi. External editors, terminals, and installers must launch from Rust so they outlive FrostPi.
- **Default shell verb unset (`native.rs::shell_execute`):** Leave verb and class unset when opening folders, files, or URLs—never pass `open`, `explore`, or `SHOpenFolderAndSelectItems`, which bypass replaced default handlers (e.g. third-party file managers).
- **Action execution trust boundary (`projectActions.ts`, `desktopActions.ts`):** Renderer sends only `(projectId, actionId)`, never a command or `cwd`. Main re-validates Project `cwd` and saved command association at execution; tool detection runs at startup only (never persisted or re-triggered from renderer). User commands come solely from Desktop settings (never repo config), run only on explicit click, hand off to external PowerShell without retries/output collection/lifecycle tracking, quote `{{cwd}}` as a single argument, and stay out of logs, error messages, and change summaries (may contain credentials).

## File & link navigation security

- **Document navigation allowlist:** Native navigation and IPC admit only local `/` and `/index.html` without query strings (same-document fragments allowed); reject all other same-origin paths so transcript links cannot replace the app document.
- **Displayed-Session resolution & whitelist (`openReferencedLocation.ts`):** Relative references resolve solely from the displayed Session's `cwd` (never foreground Project, process `cwd`, or guessed base). Shared fallback search (`apps/pi-client/src/host/file-search/fallbackFileSearch.ts`) never creates files, keeps the original missing error on failure/directory match, and must pass `isAllowedFileReferencePath` on **both** requested and resolved real paths so aliases cannot relax type boundaries or launch executables.
- **No fallback to OS default association:** Only directories and `DEFAULT_APP_EXTENSIONS` / `DEFAULT_APP_FILENAMES` use the shell's default action (HTML/SVG open externally, never injected into FrostPi's DOM). All other files open exclusively via `vscode://file/<path>:<line>:<column>`; a failed open reports VS Code is required and must **never** fall back to OS default file association. Renderer-supplied OS protocols never reach the shell.

## Window, profile & shutdown lifetime

- **Tray hide vs explicit exit:** Closing the main window hides to the Windows tray without disposing the backend, stopping Pi children, or remounting `ClientApp`, and marks the window invisible so restore refreshes presentation. Only explicit Exit, update Install, or renderer/browser failure terminates the app; Exit activity checks span all Projects (including pending input/operations) over the private shell/backend wire, never the renderer bridge.
- **Per-profile single-instance lock (`single_instance.rs`):** Claim the per-profile lock before starting tray or backend so a second launch wakes the owner and exits before touching `state.json`, WebView2 storage, or Pi children; the lock dies with the process so crashes never block relaunch.
- **Strict absolute profile paths:** `start` isolates only FrostPi settings/state and WebView2 storage (never redirecting Pi agent/session dirs or copying credentials). Reject relative paths in `FROSTPI_DESKTOP_USER_DATA` at native startup—before claiming or opening any profile—with a visible error and nonzero exit; never normalize or substitute a fallback. MSI relaunch preserves the active absolute profile via private `--frostpi-user-data=`.

## Persistence, settings & notifications

- **Fail-closed JSON stores (`DesktopSettingsStore.ts`, `DesktopStateStore.ts`):** Only Sessions admitted by `SessionPersistence` may appear in persisted Project mappings or last-viewed selections. Report shutdown saved only after flushing both Registry and Desktop metadata to `state.json`. If `settings.json` or `state.json` fails load/validation, preserve the file and block writes until a valid load—never overwrite with defaults. Loading never rewrites files, and saving settings never stops or restarts a running Pi child.
- **Native notifications (`ClientHost.systemToast`):** Windows MSI supports opt-in display-only notifications; shared Registry owns event selection, focus suppression, and text. MSI shortcut AppUserModelID must match the sender. Preparation failures return the Host unavailable result rather than rejecting out of Registry's fire-and-forget path.

## Application updates

- **Backend admission authority (`createDesktopBackend.ts`):** Node owns install admission: every registered Session across all Projects (including stopped) plus pending New/Resume discovery must be empty; UI hints and Exit checks are not authority. The synchronous empty-set check closes new Session admission permanently for that install attempt (no cancel/recover protocol; never auto-close user Sessions). Never grant updater plugin permissions to the renderer.
- **Atomic cache & drain-before-install (`src-tauri/src/updates/`):** Rust persists one downloaded installer atomically (partial downloads never become installable); post-restart installs use the cached local version without fetching latest. Rust must await Node's metadata-drain acknowledgement before calling `tauri-plugin-updater`'s Windows `install` (which exits the process—its synchronous `on_before_exit` cannot await async persistence); a failed save aborts install. Installer runs outside Node's kill-on-close Job (all-user MSI with UAC) and preserves the active absolute profile on relaunch. Failures stay explicit with no auto-retry/rollback or cross-instance process scanning. Keep private signing keys outside app/profiles (only public key embedded).

## Native authority & 32 MiB wire limit

- **Backend-only native authority:** Only Node backend invokes Rust native operations; shared client messages must pass bridge version/schema validation and Session authorization before Desktop dispatch.
- **32 MiB transport failure semantics (`DesktopWire.ts`, `desktopTransport.ts`):** The 32 MiB UTF-8 JSON body limit (excluding newline) must not alter shared attachment validation or VS Code behavior. Reject oversized UI submissions or views without disconnecting the backend or stopping Pi (restore Composer text/images on oversized prompt; leave view-delivery cache at last accepted state on rejected snapshot/delta). When an oversized view blocks conversation display, disable only the `ClientApp` region (keeping Projects and New usable) and clear the block only on an accepted **full snapshot**—never a delta or reconnect.
