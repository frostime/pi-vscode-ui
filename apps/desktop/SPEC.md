# Desktop contracts

## Session and presentation

Store Session-to-Project associations in Desktop navigation metadata. Reassigning a Session to another Project must not change that Session's id or cwd. After Project selection completes, `SessionRegistry.activeSessionId` must name one of that Project's Sessions or be null. Filtering the visible Session list cannot substitute for updating this Registry selection.

While the same Session remains selected, sidebar hide/resize, theme/zoom changes and Resume/transport-limit overlays must not remount ClientApp or Composer or discard its draft. Hiding the Resume overlay alone must not cancel the pending Resume request. Attribute any later result to the Project that initiated that request, even if another Project is now selected.

## Sidebar Sessions section

The Project list is the sidebar's primary body. Below it, a Sessions section lists every loaded Session, because the section is a Session list and not a notification queue: a Session must not appear while running and vanish when it settles. Urgency decides order only. Waiting for input ranks first, then `failed`, then `running`; calm Sessions keep the tail in registry order, which a renderer must not re-sort by guesswork, since the shared summary carries no timestamp. A Session the navigation metadata has not associated with a Project has no placement and is skipped rather than guessed.

The section is a projection of the shared `SessionSummaryView` collection the renderer already holds; it introduces no Session state, no timestamp and no persistence. A row states what needs you (`needs input`, `failed`, `running`); a calm row states only its Project, so no new status word enters the product vocabulary. Selecting a row uses the existing `activateSession` route, which resolves the owning Project itself, so a row of another Project must switch Project and active Session in one authorization-checked step. A row never reports the Project it happens to be displayed under.

Both sections share one skeleton: a fixed header with a disclosure control and the section's own actions, plus its own scroll area. Folding either section must not change project order, the selected Project, or any Session. With both open, the separator between them resizes Sessions from its rendered height; clicking without moving keeps content-fitting mode. The height is bounded by the Sessions header and the space left after reserving a minimum Project list area, separator, and footer, including after window or font-size changes. ArrowUp grows Sessions and moves the boundary upward; ArrowDown shrinks it. The separator exposes its measured height and current bounds to assistive technology only while both sections are open. Section height and folding are transient view preferences and are not persisted. With Projects open and Sessions folded, the Sessions header stays docked above the account footer; with both folded, the headers sit together at the top. With nothing to list the section and its separator are absent, leaving today's single-list sidebar.

## Projects, order and external tools

Project order is user-owned. It is the order of the `projects` array in `state.json`, changes only through an explicit move, and survives restart. Reordering must not change a Project's id, name, cwd, the selected Project, or any Session's Project association.

Removing a Project unregisters its metadata only and is allowed only when no registered Session belongs to it. Stopped, failed and temporary Sessions still count, and pending New/Resume discovery also blocks removal. Removal refuses with an error and closes nothing: the user must close each Session first. Removing an empty Project needs no confirmation and deletes neither its directory nor saved Pi history.

The Project action menu is projected from one main-process registry (`apps/desktop/src/main/projectActions.ts`). That registry owns built-in availability and combines saved command metadata with the detected tools; the renderer returns only `(projectId, actionId)`, never a command or root directory. Main resolves the clicked Project's cwd and checks a command's saved Project association again at execution, rather than trusting a stale menu. Tool detection is startup state, not persisted settings and never re-run from the renderer.

The sidebar Project menu contains Open In and Remove only. The main-panel Project menu adds one Actions section; global and Project commands differ by icon, not separate menu sections. Its settings gear opens the existing Settings Actions category. That category edits one list grouped by scope (Global first, then each Project that has commands), so scope is a row's property rather than a page mode: adding a command names its target group explicitly, and neither entering settings nor editing a Project may select a Project by navigation.

Terminal Actions deliberately hand execution to external PowerShell, preferring `pwsh.exe` over `powershell.exe`. Windows Terminal is optional: when available, new tabs share its named `FrostPi` window; otherwise the native host starts the chosen shell directly. Choose the route from startup availability, never retry a failed launch or command through another host or shell. A command that cannot run reports why in the existing error toast; the settings page does not mark entries as valid or invalid. FrostPi does not collect output, track lifetime, stop tasks or restart failures. The shell remains after command completion. User commands come only from Desktop settings and run only on an explicit click, never from repository configuration. `{{cwd}}` is a safely quoted complete PowerShell argument, not raw path interpolation or a general template language. Commands may contain credentials: keep them out of logs, error messages and settings change-summary text.

Opening a folder, file or URL uses the shell's default action (`native.rs::shell_execute`, verb and class unset). Never pass an explicit `open` verb, the `explore` verb, or `SHOpenFolderAndSelectItems`: each of them bypasses a replaced default handler, for example a third-party file manager registered as the default verb for folders.

External programs are started by the native shell, never by Node. The Node backend runs inside a `KILL_ON_JOB_CLOSE` job object, so any process it spawns dies with the application; a launched editor or terminal must outlive FrostPi.

## File and link navigation

A transcript link must not replace the application document. Native navigation and IPC authorization admit only the local entry paths `/` and `/index.html`, without a query; same-document fragments remain allowed. Other same-origin paths are rejected even if shared Markdown does not recognize the link.

A file reference resolves relative paths from the displayed Session's cwd. A relative reference without a cwd fails; Desktop never falls back to the foreground Project, the process cwd or a guessed base directory.

Right-clicking a transcript web or file link offers the shared Markdown copy menu, because `DESKTOP_CLIENT_UI_CAPABILITIES.nativeLinkContextMenu` is `false`: **Copy Link Address** or **Copy Path**, over the same path the link preview shows for the displayed Session. The item writes through the existing `copyText` route to the native clipboard service. Desktop adds no link menu of its own and never reads VS Code's `data-vscode-context`; the copy menu's interaction and dismissal rules belong to the [Markdown contract](../../pi-client/src/ui/features/conversation/markdown/markdown.SPEC.md).

A reference that does not exist as given gets one best-effort workspace search, shared with VS Code (`apps/pi-client/src/host/file-search/fallbackFileSearch.ts`): it queries the reference path as written, or its basename when the reference is absolute. No match, a directory match, a failed search, a search timeout and a missing search tool all keep the original "does not exist" error. The search never creates a file.

The whitelist (`isAllowedFileReferencePath`) checks both the requested path and its real path. It checks a searched match exactly like a direct reference: finding a file must never relax the type boundary or launch an executable through an alias.

Directories, common extension-less document names and documents/media (`.htm`, `.html`, `.md`, `.pdf`, `.png`, `.jpg`, `.jpeg`, `.rst`, `.svg`, `.txt`, `.webp`) open through the shell's default action for that program. HTML and SVG belong there although they can carry scripts: the default browser or viewer is a separate sandbox, unlike the Markdown SVG that FrostPi sanitizes for its own webview. FrostPi does not inspect what it hands to the default program.

Every other file opens only in VS Code through `vscode://file/<path>:<line>:<column>`; a line range keeps only its start. A failed external open reports that VS Code is required and must never fall back to the default association, which could run the file. Renderer-supplied application protocols never reach the OS.

## Window and application lifetime

Closing the main window hides it to the Windows tray; it must not dispose the backend, stop Pi children or remount ClientApp. The first close in each launch explains the tray behavior. Tray left-click and Show restore the same window and its drafts. Hidden windows report invisible to the backend so restoring them refreshes the shared presentation.

One Live process owns a data profile: a second launch over that profile wakes the owner (through the same restore path) and exits quietly, before creating backend state. The claim is decided before the tray or backend start and dies with the process, so an owner killed without cleanup does not block the next launch. Exclusion is scoped per profile, so differently profiled instances may run side by side; a duplicate instance never races over `state.json`, WebView2 storage or Pi children.

Only explicit Exit or user-requested installation of a downloaded update ends normal application lifetime. Node checks activity across all Projects, including pending input and process/session operations; the native shell asks for confirmation when that work would be interrupted. Cancelling leaves tasks running. Approval uses the same bounded stop/metadata-drain path as before; renderer/browser failure still terminates through that path rather than hiding a broken window. Exit checks travel over the private shell/backend wire, not the renderer bridge.

## Native notifications

Windows MSI installations support opt-in, display-only system notifications through `ClientHost.systemToast`. The shared Registry owns event selection, focus suppression and message text; Desktop adapts delivery without introducing another notification policy. The MSI shortcut's application identity must match the notification sender. Portable application registration and notification-click navigation are outside this contract.

A successful native submission means the notification API accepted the request, not that Windows displayed a banner. Windows notification settings may suppress display. Preparation failures return the shared Host's unavailable result and retain its existing message fallback; they must not reject out of the Registry's fire-and-forget notification path.

## Persistence

Only Session ids admitted by shared `SessionPersistence` may appear in persisted Desktop Session-to-Project mappings or last-viewed selections. Eligibility is defined in `apps/pi-client/src/host/session-lifecycle.SPEC.md`.

Report application shutdown as saved only after Registry session metadata and Desktop navigation metadata have been flushed to `state.json`. A load/validation failure for `settings.json` or `state.json` must preserve the file and block writes until a successful load; never initialize defaults over the failed file.

## Settings and initial import

The development launcher isolates only FrostPi-owned settings/state and WebView2 storage. It must not redirect Pi agent/session directories or copy credentials. Normal packaged launches keep the existing profile, and an explicit `FROSTPI_DESKTOP_USER_DATA` takes precedence in both normal launch paths. A profile must be an absolute Windows path: reject relative paths at native startup, before claiming or opening a profile, with a visible error and nonzero exit. Do not guess a base directory, normalize a relative override or fall back to another profile. The private MSI relaunch argument preserves the updated instance's selected absolute profile.

Global and Project command definitions share `desktop.actions` in the Desktop user settings. A missing `projectId` means global; an explicit id binds the command to that Desktop Project, not a path, Session cwd or current selection. Global commands remain usable in every Project and Project commands append without overriding global definitions. Save uses the existing settings draft/confirmation path, refreshes projected menus and never starts a command. Saving does not block on an unfinished command: an entry with no name or no command is stored as the user's draft. An unnamed Action shows as `Unnamed Action` and still runs; one without a command reports that when run. Only duplicate ids, which would make execution ambiguous, are rejected.

Store VS Code/FrostPi keys as flat dot-delimited names; reserve `desktop.*` for Desktop-only settings. Types/defaults come from `desktopSettingDefinitions` in `apps/desktop/src/shared/desktopSettings.ts`; UI labels/groups must not redefine them. When loading or saving, treat an invalid `frostpi.conversation.maxWidth` override as absent without relaxing validation of other settings. Loading does not rewrite the file. Saving settings must not stop or restart an existing Pi child.

## Application updates

Updates live inside Settings, not a separate shell entry. Their actions are independent of settings Save, and installing must preserve the existing unsaved-settings confirmation. Reading local update state is not a network check; checking and downloading are explicit user actions and must not interrupt Pi work.

Node owns installation admission: every registered Session across all Projects, including stopped Sessions, must be closed; pending New/Resume discovery and pickers also block admission. A UI hint or the normal Exit activity check is not authority. The synchronous empty-set check closes new Session admission for installation; do not add a cancellation/recovery protocol to resume operation after preparation fails. Updates must not close Sessions for the user.

Rust owns one persisted local installer and its version metadata, using the official updater Rust API. Cache writes must be atomic; partial downloads must not become installable. Never grant updater plugin permissions to the renderer: bypassing the finite Node route would bypass Session admission. Installation after restart must use the displayed local version without fetching latest or downloading another package. Validate external inputs, but do not add package audits or extra signature checks beyond the official tool's own behavior.

Wait for Node's successful metadata-drain acknowledgement before calling the updater's Windows `install`, which exits the process. Its synchronous `on_before_exit` is not a substitute for awaiting persistence. A failed save must not start MSI. The installer must outlive Node's kill-on-close Job and preserve the current absolute data profile on automatic relaunch. MSI uses all-user installation with UAC. Update failures must be explicit; do not add automatic recovery, retries or rollback. Process scanning and cross-instance update locks are outside this feature. Keep updater signing private keys outside the application and its data profiles; only the public key is embedded.

## Native authority and delivery

Build provenance is descriptive, not an attestation: a dirty commit does not identify the full source tree, and payload hashes do not prove source-to-binary correspondence. Keep native/GUI verification separate from the Rust-free JS gate so extension-only development does not acquire a Windows toolchain dependency.

Only the Node Desktop backend may request native operations from the Rust host. Before Desktop-specific dispatch, shared client messages must pass shared bridge-version/schema validation; requests targeting a Session must also pass shared Session authorization. The renderer must not gain a direct native-operation API.

The 32 MiB limit applies to Desktop private IPC's UTF-8 JSON body, excluding the newline. It must not change shared attachment validation or VS Code behavior. Reject an otherwise-valid oversized UI submission or generated view without disconnecting the backend or stopping Pi. For an oversized prompt, restore Composer text/images and release pending Send; a rejected snapshot/delta must leave the host's view-delivery cache at its last accepted state.

When an oversized view blocks conversation display, disable only the ClientApp region; Projects and New session remain usable. Remove this block only after a full snapshot is accepted for delivery. A delta or renderer reconnect must not clear it.
