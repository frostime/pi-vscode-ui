# Changelog

All notable changes to this project will be documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/2.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.19.2] - 2026-12-31

### Changed

- The slash command menu now groups commands by source. Select a group to jump to its first command without leaving the editor. ([#58](https://github.com/frostime/pi-vscode-ui/pull/58))
- Desktop no longer shows New and Resume in the top bar when the sidebar is hidden. Open Projects to find both actions in the Sessions header. ([#60](https://github.com/frostime/pi-vscode-ui/pull/60))

## [0.19.1] - 2026-12-25

### Fixed

- Session Context now shows the system prompt, tools, and skills while Pi is still generating a response.
- The Desktop sidebar’s Project `+` button no longer stays visible just because its Project is selected.

## [0.19.0] - 2026-12-25

### Added

- Direct per-Project `+` new-session button on Desktop Project rows, inline Stop/Restart and Close controls on Desktop sidebar Session rows, and a centered New/Resume Project picker (from the sidebar Sessions header or the top bar when collapsed).
- Opt-in `frostpi.composer.fileMentions.indexCache` setting: keeps a Host-shared list of the workspace's file paths in memory across the sidebar and Session Tabs to speed up `@` path completion in large workspaces (off by default; newly created or moved files may take a moment to appear). ([#21](https://github.com/frostime/pi-vscode-ui/pull/21)).
- Inspect session context such as system prompt, skills, available tools in context popover panel.

### Changed

- Desktop sidebar Sessions list now leaves one empty row of breathing room at the bottom and caps automatic sizing at half the available sidebar height before manual resizing (previously capped at a fixed 240px with tight bottom padding).

### Fixed

- `@` path completion no longer misses files whose names contain what you typed in large workspaces: when the first fuzzy `fd` run hits its 500-result cap, a second substring pass searches within the remaining timeout budget, and Windows backslash queries (e.g. `src\co`) now rank consistently with slash queries. ([#21](https://github.com/frostime/pi-vscode-ui/pull/21))

## [0.18.2] - 2026-12-20

### Added

- Reopen Session Tabs after VS Code restarts in their previous groups and positions, without bypassing each Session's `startOnOpen` setting. ([#37](https://github.com/frostime/pi-vscode-ui/pull/37))

### Changed

- Reduce lag in long conversations while Pi is replying and when switching back to a session tab. ([#35](https://github.com/frostime/pi-vscode-ui/pull/35))

## [0.18.1] - 2026-12-17

### Added

- Add an isolated VS Code GUI test runner and project skill for driving the real command palette and Webview with fake Pi (`pnpm --silent gui:vscode open` / `smoke`). ([#55](https://github.com/frostime/pi-vscode-ui/pull/55))

### Changed

- Consolidate shared Webview styles, ship only the Codicon mappings the VS Code Webview uses, and load mathematical notation and extended code highlighting only when the transcript needs them, so plain conversations no longer load KaTeX; the first formula or extended-language code block may briefly show readable source before it is formatted. ([#56](https://github.com/frostime/pi-vscode-ui/pull/56), [#57](https://github.com/frostime/pi-vscode-ui/pull/57))

### Fixed

- Restore missing Windows login PATH entries when an in-app MSI update relaunches Desktop, so Pi installed on the machine resolves again and new sessions can start it without quitting and reopening the app.

## [0.18.0] - 2026-12-15

### Added

- Editable file and selection reference tags in the Composer and clickable file links in sent user messages via explicit `` ref:`path:start-end` `` markers, leaving ordinary inline code plain without reading file contents. ([#47](https://github.com/frostime/pi-vscode-ui/pull/47))
- Prompt queueing while Pi compacts context: `/compact` frees the Composer once compaction begins, prompts sent during manual compaction wait until it ends and can be withdrawn with images via **Restore all**, and prompts during automatic compaction queue directly into Pi. ([#19](https://github.com/frostime/pi-vscode-ui/pull/19))

### Changed

- Desktop ships only as the signed MSI: portable ZIP builds and their archive checksum, build-information and extraction-verification files are gone, and packaged checks run against the build output instead. Install the MSI once if you were running a portable build.
- Pending **Steer** and **Queue** messages now dock in a compact, collapsible panel above the Composer with click-to-expand rows instead of sitting at the bottom of the scrolling transcript. (layout inspired by [#30](https://github.com/frostime/pi-vscode-ui/pull/30))
- Change default theme of Desktop App from VsCode Dark/Light to Github theme

## [0.17.5] - 2026-12-12

### Changed

- Extension request titles now keep a 3.5-line preview with an expand toggle instead of clipping to one ellipsized line.
- The start page now groups **New session** with an attached temporary-session button and sets **Resume session** beside them; the temporary-session tooltip states that the session is never saved.

### Fixed

- Desktop fails to invoke system notification on agent settled.

## [0.17.4] - 2026-12-09

### Changed

- Align the output-speed, **Usage** and context indicators on one baseline and tighten the row above the Composer.
- The green lamp indicator of a ready(idle) session is dimmed to make it read clearly against the brighter pulsing lamp of a running Session.

### Fixed

- Keep the VS Code session list on the remote machine, so another computer opening the same remote workspace can see it. ([#45](https://github.com/frostime/pi-vscode-ui/pull/45))

## [0.17.3] - 2026-12-07

### Added

- Recall earlier prompts from the current conversation branch with Up/Down when the cursor is at the start of the Composer. Returning past the newest prompt restores the original draft. ([#52](https://github.com/frostime/pi-vscode-ui/issues/52))

### Changed

- Make the output-speed icon smaller, soften its dial outline and increase the gap before its value to match the adjacent Usage and context indicators.

### Fixed

- Match Desktop sidebar Session lamps to the conversation header: green when ready, pulsing green while running, yellow while queued, starting or stopping, and gray when stopped. Input requests retain yellow warning icons, and failures retain red error icons. Hover over a Session to see its status.

## [0.17.2] - 2026-12-06

### Added

- View images from tool results inside tool cards under an **Images** tab. Normal conversation updates carry only image references; each recorded image loads on demand when viewed, and leaving **Images** or folding the card releases its resources. ([#27](https://github.com/frostime/pi-vscode-ui/pull/27))
- Send Windows system notifications from Desktop MSI installations while the experimental `frostpi.notifications.experimental.enabled` setting is on and the window is unfocused when a turn completes, a session fails, or FrostPi waits for input. Notifications are display-only and off by default; portable installations do not register for them.
- View the current or last model request's average output speed in a compact badge beside **Usage**, with output tokens and elapsed time in its details. The details mark streaming estimates with `≈`. ([#26](https://github.com/frostime/pi-vscode-ui/pull/26))
- Reuse the source session's Pi provider and model when creating regular or temporary chats in a single-folder VS Code workspace or Desktop Project. New chats opened from a Session Tab use that tab's model. ([#28](https://github.com/frostime/pi-vscode-ui/pull/28))

### Changed

- Apply **Focus View** step grouping to finished turns and opened **Worked** summaries, not only running turns. The settings for step grouping and the finished-turn summary now work independently. ([#44](https://github.com/frostime/pi-vscode-ui/pull/44))
- Let VS Code conversations, Composer and supporting panels fill the available Webview width instead of stopping at 960px. Desktop keeps its existing content-width limit. ([#46](https://github.com/frostime/pi-vscode-ui/pull/46))
- Let model names use the remaining Composer toolbar space instead of a fixed text-width cap, while leaving room for adjacent controls. ([#46](https://github.com/frostime/pi-vscode-ui/pull/46))
- Cap the conversation content column with the new `frostpi.conversation.maxWidth` setting.
- Automatically refresh the selected provider usage after **Usage** is first opened, including while its popover is closed. Refresh waits five minutes after each query finishes; reopening keeps the selection and latest result.

## [0.17.1] - 2026-11-29

### Added

- Enable `frostpi.composer.sendOnEnter` to send prompts with Enter. It is off by default; Shift+Enter inserts a newline, and Ctrl/Cmd+Enter sends in either mode. ([#31](https://github.com/frostime/pi-vscode-ui/pull/31), [#32](https://github.com/frostime/pi-vscode-ui/issues/32))
- Close a session from the command palette or a custom shortcut with **FrostPi: Close Session**, keeping its saved history. ([#22](https://github.com/frostime/pi-vscode-ui/issues/22))
- Right-click a link in a message to copy it: **Copy Link Address** for a web link, **Copy Path** for a file link, which copies the full path with its line. VS Code's own **Copy** only copies selected text, so it copied nothing from a link. Desktop offers the same two actions in its own link menu, with the path resolved from the session's working directory.

### Changed

- Label restart commands and confirmation buttons as restarting Pi processes, not closing sessions. ([#48](https://github.com/frostime/pi-vscode-ui/pull/48))
- Always confirm Close with the session's name and consequences, including when idle or closing an editor tab with session-close enabled. Permanent-delete fallback confirmations also name the session.
- Require all sessions in a Desktop Project to be closed before removing the Project, instead of closing them during removal.

### Fixed

- Prevent Desktop from turning blank when clicking a relative directory link such as `dir/`. Directory links now use the normal local-path opener, and other links cannot navigate the application window to a different document.
- Keep cache-miss notices in step with Pi 1.6.1, which renamed the `showCacheMissNotices` setting to `notices.cacheMisses`. FrostPi reads the new key and falls back to the old one, so the notices follow Pi whether or not Pi has already rewritten your `settings.json`.
- Show Pi tool interruptions as stopped instead of failed, both live and when reopening the conversation. ([#51](https://github.com/frostime/pi-vscode-ui/pull/51))
- Open a message's web link through one host path instead of both FrostPi and the VS Code Webview opener. VS Code's trust policy decides whether to ask for confirmation; trusted destinations may open directly. ([#20](https://github.com/frostime/pi-vscode-ui/pull/20))
- Make Desktop action and session-command test fixtures portable across operating systems. ([#50](https://github.com/frostime/pi-vscode-ui/pull/50))

## [0.17.0] - 2026-11-25

### Added

- Start new or temporary sessions in VS Code editor tabs without changing the sidebar selection, or open existing sessions directly from the session list. Enable `frostpi.session.closeWithEditorTab` to stop Pi when its tab closes. ([#13](https://github.com/frostime/pi-vscode-ui/pull/13))
- Rename sessions from their editor tabs or with `/name` and `/alias` in the Composer ([#13](https://github.com/frostime/pi-vscode-ui/pull/13)). FrostPi follows names set in Pi and restores saved names for sessions still labeled `New session`.
- Use `/new` to start a conversation in place and keep the previous one available to resume. ([#13](https://github.com/frostime/pi-vscode-ui/pull/13))
- Fork a saved message while Pi is responding, without interrupting the original reply. You can cancel the fork before it joins the session list. To keep a new fork in the list after restarting FrostPi, send a message in it or rename it. ([#13](https://github.com/frostime/pi-vscode-ui/pull/13))
- Stop or restart Pi without closing the session or losing saved history. **Stop Pi Process** warns that queued messages will be discarded. Use `/reload` to refresh Pi extensions, skills, and other resources without restarting. ([#13](https://github.com/frostime/pi-vscode-ui/pull/13))
- Delete a saved session without deleting its forks. VS Code tries the trash first; Desktop deletes the file permanently after confirmation. ([#13](https://github.com/frostime/pi-vscode-ui/pull/13))
- Focus View folds tool calls and reasoning by default while a reply runs, leaving reply text visible. Afterward, open **Worked** to read interim replies without expanding every tool call. Running and finished turns have separate folding settings. ([#13](https://github.com/frostime/pi-vscode-ui/pull/13))

### Changed

- `@` file search no longer searches inside symlinked directories by default. Type the linked directory explicitly to search inside it, or set `frostpi.composer.fileMentions.followSymlinks` to `true` to include links in ordinary searches. ([#34](https://github.com/frostime/pi-vscode-ui/pull/34))

### Fixed

- Resume sessions with their saved model and thinking level. When a prompt restarts a stopped or failed session, wait for its history to load before sending the prompt. ([#13](https://github.com/frostime/pi-vscode-ui/pull/13))
- Keep the **Stop Response** button available when a new reply starts before the previous reply's status update arrives. Fork and `/new` now recognize that Pi is still busy. ([#24](https://github.com/frostime/pi-vscode-ui/pull/24))
- Keep tool calls and the final answer in one turn even when a provider returns `stop` with its tool calls. ([#33](https://github.com/frostime/pi-vscode-ui/pull/33))

## [0.16.7] - 2026-11-16

### Fixed

- Render PowerShell tool calls as shell commands: the collapsed card shows the terminal icon and the command itself instead of repeating the tool name.
- Preserve selected transcript text when copying with `Ctrl+C` or the native Copy menu in VS Code and VSCodium versions that restore input focus before copying.
- Prevent hidden code-block and message action buttons from intercepting clicks and text-selection drags.
- Display AVIF and BMP conversation images from local files, inline data, and explicit HTTPS loads, alongside PNG, JPEG, WebP, GIF, and SVG. Prompt-attachment formats are unchanged.

### Security

- Update Mermaid to 11.16.1, markdown-it to 14.3.3, DOMPurify to 3.4.17 and KaTeX to 0.18.2 for rendering security fixes.
- Block implicit remote image requests from rendered diagrams. Explicit `Load image` actions fetch HTTPS Markdown images through the Host and configured FrostPi proxy, with download time and size limits.
- Store `/editor` drafts in a private temporary directory and clean it up when the draft is closed or the extension shuts down.
- Omit Pi stderr content from FrostPi diagnostic exports and expand credential redaction in the remaining text. Session error displays remain available for local troubleshooting.
- Block automatic Markdown image reads from Windows network shares other than the Session's own share, and reject device-namespace paths.

## [0.16.6] - 2026-11-14

### Added

- Add a Desktop sidebar Sessions section across Projects, with waiting, failed, and running Sessions first. Sessions stay listed after a turn completes, and selecting one also selects its Project. Projects and Sessions fold independently, and their separator resizes the Sessions section.
- Preview Markdown link targets after a one-second hover or immediately on keyboard focus. File references show their path resolved against the Session directory and their line/column details; external links show the full URL.

### Fixed

- Show one Reasoning entry for adjacent thinking blocks in the same assistant reply instead of repeated rows. Skip blank thinking blocks and preserve the original Markdown whitespace.

## [0.16.5] - 2026-11-08

### Changed

- Configure Desktop Actions in one list instead of switching to a scope and choosing a Project first. The list groups Global commands, then each Project's, a row expands into its own editor, and Move up/Move down set the order they appear in the Project menu.
- Save an unfinished Action instead of blocking the whole settings change. An Action with no name appears as `Unnamed Action` and still runs; one with no command reports that when clicked.

## [0.16.4] - 2026-11-05

### Added

- Run custom global or Project-specific PowerShell commands from Desktop's Project menu. Configure them in Settings → Actions, use `{{cwd}}` for the Project directory, and open lazygit directly when installed. Actions prefer PowerShell 7 and reuse a dedicated Windows Terminal window when available.
- Open a Desktop file link that does not exist as given by searching the Session working directory once, matching how VS Code already resolves a moved or stale path. The whitelist still checks the file that was found.

### Changed

- Open linked HTML and SVG files in the program the system associates with them instead of a plain-text editor, matching how other documents and images already open.

## [0.16.3] - 2026-11-04

### Changed

- Widen the conversation column from 820px to 960px in Session Tabs, the sidebar and Desktop, so wide code blocks and tables need less horizontal scrolling. The Composer and the context row keep sharing the same center line.

### Fixed

- Stop Desktop Settings category names from wrapping onto a second line. The category column now sizes to its labels instead of a fixed 190px, which kept "Conversation & Pi" and "Network & files" on one line at larger interface text sizes.
- Let the Desktop theme toggle work before Desktop settings have been initialized. Switching the palette now writes `desktop.theme` and ends first-run setup instead of leaving the button disabled.

## [0.16.2] - 2026-11-03

### Added

- Install Desktop with a Windows MSI and manage updates in Settings → Updates. Check, download and install separately; downloading leaves sessions running, while installation requires all sessions to be closed and reopens Desktop after updating.
- Reorder Desktop Projects by dragging a row, and open a Project's folder, VS Code, Zed or Windows Terminal from its new action menu. Only installed programs appear in the menu, and the full Project path moved from the top bar into a hover tooltip.

### Changed

- Opening folders, files and links with the default program no longer starts a PowerShell process first, so these opens appear immediately; a replaced default file manager is still honoured.
- Limit Resume session discovery to the current workspace and its Git worktrees' effective Pi session directories instead of scanning all projects' default session storage. Sessions in previous configuration locations remain accessible through **Browse for a session file…**.

## [0.16.1] - 2026-11-02

### Added

- Restore all queued Steer and Queue messages into the Composer without stopping the running turn. (#10)

### Fixed

- Show provider usage in Session Tabs, not only the sidebar, and display the context percentage beside its ring again instead of only inside the popover. (#11)
- Allow one Desktop instance per data profile: a second launch brings the existing window forward instead of starting a competing backend and tray, while development and packaged builds keep separate profiles.

## [0.16.0] - 2026-10-28

### Added

- A Windows Desktop app for using FrostPi outside VS Code.

### Changed

- Share the chat interface and Pi integration between the VS Code extension and Desktop, while keeping platform-specific features separate.

## [0.15.5] - 2026-10-15

### Added

- View supported providers' quotas, balances, credits and available usage-reset counts in a compact Usage popover beside Context.

## [0.15.4] - 2026-10-13

### Added

- Read each tool call's own duration from Pi's recorded execution measurement (Pi 1.1.0 or later): `bash`, `powershell`, and `codemode` cards now keep the same duration across a Session reopen, and calls sharing one assistant response each report their own time instead of a span that includes the earlier calls. The measured figure excludes queuing and hooks, so it can settle slightly below the last tick. Sessions and runtimes that record no duration keep the previous estimate unchanged.

## [0.15.3] - 2026-10-10

### Fixed

- Normalize Windows working-directory casing before starting Pi so FrostPi-created sessions remain discoverable in Pi's resume picker. Keep FrostPi's session discovery and resume working through symbolic-link and junction paths while preserving workspace-scoped configuration.

## [0.15.2] - 2026-10-06

### Fixed

- Open linked images, PDFs, and other binary files through their default viewer instead of failing with "file seems to be binary"; only the existing text-only open error still applies to missing files, and line/column targeting is skipped for non-text content.

## [0.15.1] - 2026-10-06

### Added

- Support slash completion and submission for Oh My Pi's discovered Markdown commands and `/skill:<name>`, including Steer/Queue delivery. Skill invocations remain visible in live and restored conversations instead of expanded instructions. Unsupported runtime commands and skill submissions with images are rejected; separate `prompts/` templates remain unsupported.

### Fixed

- Show custom extension messages, including pi-mail, when Pi delivers them during a running turn instead of waiting for completion-time history refresh. Keep boundary-generated messages and ordinary deliveries distinct during history loading and reconciliation, preventing duplicates, disappearing live messages, and misplaced branch controls.
- Keep the first tool-assisted reply in its original user turn when startup history refresh finishes while the agent is still running.

## [0.15.0] - 2026-10-03

### Fixed

- Render Mermaid node and edge labels again: sanitization stripped every HTML label inside `foreignObject`, leaving diagrams as boxes and arrows without text; label subtrees are now sanitized separately and spliced back, keeping scripts and event handlers removed.

### Added

- Show how long a long-running tool call takes: cards for `bash`, `powershell`, and `codemode` replace the breathing status dot with a ticking elapsed readout while the call runs, and keep the final wall-clock duration beside the status icon or change size once it ends — including failed calls; interrupted calls without a final result show no duration, and tools outside that list keep their existing quiet presentation.
- Add a limited Oh My Pi compatibility profile through `frostpi.pi.runtimeCompatibility`. Selecting `oh-my-pi` uses the OMP executable and session-directory defaults for RPC conversations, model switching, and session discovery/resume; explicit executable, `--session-dir`, and `--models` overrides remain supported. The profile does not read Pi settings or map OMP configuration and runtime-specific features into FrostPi. Running sessions retain their launched compatibility profile for model projection until restart.

## [0.14.5] - 2026-09-28

### Added

- Toggle soft wrapping on a tool card's change preview via a Wrap button pinned to its top-right corner, matching the per-fence wrap control on Markdown code blocks.

### Changed

- Emphasize intra-line changes at word level inside `diff`/`patch` fenced blocks and tool-card change previews: a line with several separate edits now shows each changed word instead of one band spanning between them, unequal deletion/addition runs get precise emphasis too, CJK text is emphasized per character, and near-complete line rewrites fall back to calm whole-line highlighting.

## [0.14.4] - 2026-09-25

### Added

- Show the change size of file-mutating tool calls in the card header, taking the completion slot from the check icon: any tool whose result carries a diff reports `+N` / `−N` from it (a no-op change reads as `+0 −0`), and `write` calls report `+N` from the number of written lines; failed, cancelled, and running calls keep their existing status indicators.
## [0.14.3] - 2026-09-16

### Added

- Highlight `diff` and `patch` fenced Markdown code blocks with theme-aware full-line additions and removals, plus changed-substring emphasis for similar replacement lines; edit-tool change previews use the same presentation.
- Toggle soft wrapping independently on each fenced Markdown code block while preserving the default wrapped behavior for prose-like languages.

### Changed

- Present an expanded tool call as one section at a time — Changes, Input, or Output — behind a single-row switcher that also carries its file action, and open the card on the section that explains the outcome: the diff for a successful change, the written content for a successful `write` call, the result otherwise. The section is fixed when the card is first expanded, so a tool that streams in its diff or result cannot move the reader.
- Narrow the left inset reserved by reasoning and tool cards, and align an expanded body with the row's leading icon instead of its title text.

## [0.14.2] - 2026-09-11

### Added

- Show significant Pi prompt-cache misses as warning notices in live and restored conversations when Pi's `showCacheMissNotices` setting is enabled.

### Changed

- Honor Pi's global and project settings, project trust, and `PI_CODING_AGENT_DIR` when resolving model scope and discovering existing sessions.

## [0.14.1] - 2026-09-11

### Added

- Open file links whose path does not resolve — a bare filename or a stale path — by jumping to the best fd workspace match with the referenced line and column applied; the original error remains when nothing plausible matches.
- Show each Pi tool result's provided diff inside its expanded activity card, including restored history, with themed additions and removals that cover the full horizontally scrollable width.
- Support rendering Markdown images in conversations.

## [0.14.0] - 2026-09-05

### Added

- Show a compact timestamp in the hover action rows of user prompts and assistant responses: time only for today, a locale "yesterday" marker for the previous day, and the date (plus year) for older messages. Streaming responses and malformed timestamps render no label.
- Annotate finalized assistant responses in a temporary review workspace, collect source-linked notes, and insert the resulting annotation block before the existing Composer draft without sending it automatically.

### Fixed

- Render midnight on the running-turn timing bar as 00:xx instead of 24:xx in locales where the previous 24-hour formatting produced that.

## [0.13.2] - 2026-08-29
### Added

- Add a hover Copy button to fenced code blocks that copies the block's raw code to the clipboard.
- Add a "New session with arguments…" launcher variant that prompts for extra Pi CLI arguments and appends them to that launch as-is; they are not validated, logged, or persisted, survive session restarts, and are dropped after a window reload.

### Changed

- Wrap prose-like code fences (plain text, Markdown, TeX) by default so long lines stay readable; other code blocks keep horizontal scrolling.
- Rework the session launcher menu: "New session" now creates a session immediately, and an expandable variant section with "New temporary session" replaces the one-shot Temporary mode checkbox.
- Drop the standalone response streaming spinner; streaming progress is already conveyed by growing text, the thinking pulse, and the tool status dot.
- Always play UI animations on systems reporting reduced motion; the previous suppression only froze small fades and pulses into misleading static states.

### Fixed

- Fix the tool-call "in progress" indicator freezing after one turn on systems reporting reduced motion: the rotating arc is now a small breathing status dot.
- Stop tool calls from failed agent attempts from keeping an endless "in progress" indicator; they now show as cancelled while Pi retries.

## [0.13.1] - 2026-08-25

### Added

- Show the active Agent turn's start time and live elapsed duration while streaming; settled turns keep their total duration in the collapsed work trace.

### Fixed

- Keep Session Tab Webviews alive while hidden so returning to a conversation no longer briefly shows the workspace onboarding screen.

## [0.13.0] - 2026-08-24

### Added

- Support opening any Session in an editor tab and keeping several conversations visible side by side, with the sidebar remaining the single place to manage them.

### Changed

- Rework the single Webview bridge into per-presentation connections owned by a session coordinator, so each Session Tab projects its own conversation independently.

## [0.12.0] - 2026-08-23

### Changed

- Present the extension as **Pi VS Code UI — FrostPi**, migrate the canonical repository to `frostime/pi-vscode-ui`, and refresh the Marketplace and Activity Bar branding while preserving the `frostime.frostpi` extension identity and `frostpi.*` settings.

## [0.11.4] - 2026-08-20

### Fixed

- Keep the selected `@` workspace and `/` command completion visible when results refresh, and avoid restarting completion for equivalent session updates.
- Place the cursor after the closing backtick when accepting a directory completion.
- Keep the expanded Composer open across session-state updates and collapse it only when switching sessions or explicitly minimizing it.

## [0.11.3] - 2026-08-17

### Fixed

- Prevent stats and other session-state refreshes from being counted as new conversation updates.

## [0.11.2] - 2026-08-16

### Fixed

- Keep long Pi extension confirmation messages in a scrollable card while leaving the No and Yes actions visible and reachable.

## [0.11.1] - 2026-08-15

### Added

- Choose Steer or Queue for each prompt submitted while Pi is streaming, with per-session delivery memory, dedicated shortcuts, and visible pending states for both queues.

## [0.11.0] - 2026-08-10

### Added

- Support Pi 0.84 assistant streaming events, rendering text, thinking, and tool-call arguments as they arrive.
- Keep each streamed tool call as one activity while it moves from argument preparation to execution and persisted result.

### Fixed

- Reconcile live streamed assistant messages with final and persisted history without duplicating content or allowing late updates to overwrite the final response.

## [0.10.4] - 2026-08-08

### Added

- Mirror Pi's `--models`/`enabledModels` model scope in the picker with a read-only default `Scoped` view and an `All`-models toggle.

### Changed

- Improve model picker scope spacing and make the provider control default to collapsing expanded providers.

### Fixed

- Stop unresolved tool cards from remaining or returning to a running state after history restoration or session termination; preserve partial output and indicate that the final tool result was not recorded.
- Prevent invalid project `enabledModels` values from falling through to global scope, resolve relative `PI_CODING_AGENT_DIR` paths from the session directory, and keep picker scope labels synchronized when scoped models disappear.

## [0.10.3] - 2026-08-06

### Added

- Add a Temporary mode launcher switch that creates ephemeral Pi conversations started with `--no-session`: Pi writes no session file, FrostPi persists no record, and the conversation is gone when VS Code closes. Temporary sessions show a badge, cannot be restarted or forked, and closing one that contains a prompt asks for confirmation.
- Show the prompt-cache hit rate for the latest assistant response in the session usage panel.

### Fixed

- Show a warning, rather than a failed command, when a Pi extension command has not confirmed completion before FrostPi's prompt-response deadline; clarify that Pi may still be waiting for input or finish later.
- Clear the cache hit rate when the latest assistant response does not provide cache usage data instead of retaining an older value.

### Changed

- Expand slash-command completion to render up to 100 options and raise workspace `@` file candidates to 32, making larger skill and file lists easier to browse.
- Reorganize the context and session usage panel into compact, grouped sections with clearer hierarchy and more readable values.

## [0.10.2] - 2026-08-03

### Changed

- Optimize Resume discovery with ripgrep when available, recovering titles from `session_info` records anywhere in a Pi session file while retaining bounded metadata fallback.
- File path completion now inserts relative paths as Markdown code spans (`` `path` `` / `` `path:start-end` ``) instead of `@`-prefixed mentions; `@` remains only as the completion trigger. The built-in `Selection`/`CurrentFile` rows and the editor context commands use the same format. Paths with whitespace stay inside one code span.

### Fixed

- Keep a Pi request and its automatic retries in one conversation turn, preserve failed attempts in the expandable work trace, and prevent the final response from appearing twice during history reconciliation or reload.

## [0.10.1] - 2026-07-28

### Changed

- REFACTOR: Reorganize source ownership by feature without user-visible behavior changes. Session catalog data and picker UI split into separate modules; proxy and executable configuration move into their owning `network`/`configuration` modules; proxy types and defaults consolidate in one place. Commands, settings, session behavior, and the proxy workflow are unchanged. Documentation contracts move into `docs/architecture/overview.md` and the nearest module `*.SPEC.md` files.

## [0.10.0] - 2026-07-27

### Added

- Copy the active Pi session file's absolute path from Session actions for use with Pi's terminal `--session` option.
- Show a native Windows notification when an agent turn completes, a session fails, or FrostPi waits for user input while the VS Code window is unfocused or minimized. Disabled by default; enable with `frostpi.notifications.experimental.enabled`. FrostPi reuses the system-registered PowerShell AUMID by now, only windows is supported now.
- Render Pi branch summaries and every displayable custom message, including text and images, at their persisted positions on the selected session path.

### Changed

- REFACTOR: Rebuild conversation history from Pi's complete session-entry tree and active leaf instead of its compaction-aware model context. The Extension Host now supplies one authoritative order for turns, tool activity, branch controls, summaries, compaction boundaries, and custom messages.

### Fixed

- Keep pre-compaction history scrollable after resume or reload, and preserve live turn identity and order as optimistic and queued prompts reconcile with persisted entries without matching text or timestamps.

## [0.9.0] - 2026-07-25

### Added

- Add an optional FrostPi-bundled Pi `question` tool (off by default via `frostpi.questionTool.enabled`) that renders clarification prompts inside the Webview and returns structured answers through the standard Pi Extension UI response. The bundled extension is injected only into newly started or restarted Pi processes; project/global `question` registrations keep Pi's load-order priority. Document that third-party question extensions can inspect `PI_INSIDE_FROSTPI` to skip their own registration when users prefer FrostPi's bundled tool.
- Inject `PI_INSIDE_FROSTPI` and `PI_INSIDE_FROSTPI_VERSION` environment variables into every Pi child process so Pi extensions can detect they are running under FrostPi.

### Changed

- Extract shared content max-width and composer editor size constants into CSS variables.
- Densify the Question tool panel (header, tabs, options, review rows, and action bar) and limit its expanded height so more conversation remains visible while answering; custom-answer and overall-note textareas now start at a single line and can still be resized vertically.
- Collapse the work trace of settled turns that ended abnormally: aborted turns now use a "Stopped" header and error turns use a "Failed" header (previously stayed fully expanded). Also fold turns that were interrupted mid-tool or before the assistant produced a final response; in that case the last activity is treated as the visible outcome and the break label is "Last step". The running turn remains flat.

### Fixed

- Keep the composer width constrained when expanded so it grows upward instead of stretching to full viewport width.

## [0.8.0] - 2026-07-24

### Added

- Branch a conversation from any completed user message with **Branch here**, which edits and resubmits the prompt in the same Pi session and FrostPi session file.
- Switch existing branches through a grouped VS Code QuickPick that shows current/other paths, message count, last update, and a bounded ending preview.
- Represent branch points as centered timeline milestones in the conversation view.
- Show Pi session-tree adapter availability in the Session actions menu; activating it performs a fresh capability probe.
- Package the private session-tree Pi extension as `dist/pi-extensions/session-tree.js` and inject it per Runtime with an isolated token and temporary result directory.
- Constrain Markdown inline-code file links to known text extensions so unrelated code tokens are not treated as file references.

### Changed

- Keep **Fork** as a distinct workflow that creates an independent FrostPi/Pi session while reusing the same composer seed extraction.

### Fixed

- Refresh context and session stats during active turns instead of only when a turn settles.

## [0.7.2] - 2026-07-24

### Added

- Open Markdown file links and exact inline-code file references in VS Code, including line, column, and line-range navigation resolved from the active session working directory.

### Changed

- Keep plain-text filenames as text instead of automatically rendering them as links.

## [0.7.1] - 2026-07-23

### Added

- Follow VS Code Chat `fontFamily`, `fontSize`, `editor.fontFamily`, and `editor.fontSize` settings for conversation messages and the composer.

### Changed

- Make composer `Tab` and `Shift+Tab` indent and outdent by two spaces, and continue simple `-` and `*` Markdown lists when pressing `Enter`.

## [0.7.0] - 2026-07-22

### Added

- Run Pi sessions in existing same-repository Git worktrees from one VS Code window. New offers a worktree picker when more than one is available; Resume discovers sessions across those worktrees. FrostPi does not create, delete, or manage worktrees.

### Changed

- Mark sessions outside the open workspace folders with a compact directory capsule on the status line.
- In Resume, list linked-worktree groups before the current workspace, ordered by recent activity, and use a branch icon on worktree rows.

### Fixed

- Show Pi provider and authentication errors in live and restored conversations when the failed assistant message contains no response text.
- Keep user-message code blocks inside the Webview while preserving horizontal scrolling within the code block.

## [0.6.2] - 2026-07-21

### Added

- Complete workspace files and directories through `@` using bounded, query-driven `fd` searches; selecting a directory continues completion within it.

### Changed

- Replace the cached 50,000-path mention catalog with cancellable per-query searches that respect ignore files, VS Code excludes, and configurable symlink handling.

### Fixed

- Keep file completion available with fd versions older than 10 while disabling unsupported directory rows, warn once about upgrading, and stop searches that exceed seven seconds.

## [0.6.1] - 2026-07-21

### Changed

- Let `Tab` accept the highlighted `/` and `@` completion option in the composer.
- Move Extension UI dismiss from a bottom Cancel button to a top-right close control on `select`, `input`, and `editor` cards.

### Fixed

- Keep the open-session dropdown order stable while multiple sessions stream; stop re-sorting by high-frequency view updates, and pick the most recently opened remaining session when the active one closes.
- Keep turn traces visible while Pi continues through tool iterations; collapse them only after the agent run settles, with the full turn duration.
- Honor Pi extension `set_editor_text` by replacing the session composer draft instead of appending through the selection-insert path.
- Keep composer text filled by extension commands such as `/input-file` after submit: clear the draft on send, and do not clear it again when `promptResult` succeeds.

## [0.6.0] - 2026-07-20

### Added

- Add a local `/editor` command that opens the composer draft in a temporary markdown tab and writes the saved buffer back when the tab closes.
- Add a composer expand control that fills the FrostPi panel for long drafts; Escape or the same control restores the normal layout.
- Collapse completed-turn tool, reasoning, and interim replies into one "Worked" summary above the final reply, with a labeled Reply break (`frostpi.conversation.collapseTurnTrace`, default on).

### Changed

- Move single-owner Webview styles into component-scoped Svelte stylesheets, and split remaining global CSS into `tokens`, `sessions`, `composer`, and `pickers` sheets for clearer ownership.

## [0.5.0] - 2026-07-20

### Added

- Render KaTeX math (`$…$`, `$$…$$`, `\(…\)`, `\[…\]`) and complete Mermaid fences in conversation messages. Incomplete Mermaid fences stay as source text while streaming.
- Copy the original Markdown text from user messages and individual assistant responses.
- Fork a conversation from any completed user message using its exact Pi session entry. FrostPi keeps the original session and Composer draft, opens a temporary named fork, and restores the selected text and images for editing before submission.

### Fixed

- Keep ModelPicker and Thinking Level menus compact and anchored within narrow VS Code sidebars, and keep the current model visible when opening ModelPicker.
- Keep the composer within the available Webview width when multiple images are pasted; compact attachment cards now keep filenames, sizes, and remove actions visible.

## [0.4.2] - 2026-07-19

### Fixed

- Prevent the model picker from auto-scrolling back to the current model when expanding or collapsing other provider groups; the initial scroll now only happens on first open.

## [0.4.1] - 2026-07-18

### Changed

- Custom proxy now uses one endpoint in Settings and the guided wizard. `host:port` or `http(s)://…` covers both HTTP and HTTPS traffic; `socks5://…` sets the SOCKS proxy. Older split `http` / `https` / `all` values are still read when the new endpoint is empty.

### Fixed

- Extension slash commands with arguments (for example `/toggle-web-proxy status`) run instead of being sent to the model when the separator after the command is a special space such as a non-breaking space.
- Resume discovers sessions when Pi `sessionDir` is a workspace-relative path such as `.pi/sessions`.
- Early auto-generated session titles stay visible after long follow-up turns; later renames still win.
- The model picker opens on the current model and keeps that row in view when space allows.

## [0.4.0] - 2026-07-18

### Added

- Show an ephemeral "Compacting context" status while `/compact` runs.
- Show follow-up prompts accepted during an active run as temporary "Queued" bubbles, then promote them into the conversation when Pi accepts them. Clear the queue on abort, stop, or process failure.
- Add `@Selection` and `@CurrentFile` as top mention completion items that insert path/line references only.

### Changed

- Open FrostPi on the onboarding home when no session is selected instead of auto-creating a new session.
- Remove the composer Add Context (+) menu; use `@` mentions for editor path/line references.
- Insert editor selection as `@path:start-end` without embedding selected code.
- Tighten the context usage hover card layout and labels.
- Keep a single root `CHANGELOG.md`; packaging copies it into the extension VSIX.
- License the product as AGPL-3.0-only and mark the VS Code extension package as publishable.
- Simplify proxy setup: accept bare `host:port`, default local loopback in `NO_PROXY`, and apply a single HTTP proxy to HTTPS when HTTPS is unset.

### Fixed

- Extension slash commands with arguments complete cleanly without waiting for a model turn.
- Keep `/` and `@` completion selection in view by scrolling the option list.
- Accept bare `host:port` values in the guided proxy wizard, matching Settings.

## [0.3.0] - 2026-07-17

### Added

- Add a compact, hideable session bar with session switching, closing, background activity, and required-input indicators.
- Add explicit loading for large or previously failed conversation histories.
- Add Pi-compatible `/compact [instructions]` handling with expandable compaction records in the conversation timeline.

### Changed

- Keep running sessions active in the background when creating, resuming, or selecting another session.
- Serialize Pi process startup and conversation-history loading to limit Extension Host resource spikes, and defer automatic loading for histories larger than 8 MiB.
- Treat unused new sessions as temporary until they accept a prompt or are renamed.
- Consolidate session actions in the Webview instead of duplicating them in the VS Code View title menu.

### Fixed

- Preserve Pi events received while prior conversation history is being loaded and replaced.
- Preserve the selected Pi session file while a resumed session waits to start.
- Keep the composer anchored to the bottom when the session bar is hidden.
- Correct code-block horizontal banding by preventing double translucent background stacking in `pre > code`.
- Correct composer text flush against the edge by reclaiming padding control from the VS Code Webview default reset.
- Correct CI failure in the `Verify VSIX` job by adding the missing `pnpm build` step.

## [0.2.2] - 2026-07-17

### Changed

- Display Pi extension notifications as severity-aware, multiline notices in the owning session conversation instead of transient Webview toasts.
- Present tool input arguments as compact inline values or readable blocks, and increase composer spacing.

### Fixed

- Preserve the first-observed order of notices within active turns so retries and extension messages appear between the surrounding thinking, tool, and response activity.
- Restore the context-usage detail card on hover by preventing metrics-row clipping and removing conflicting click toggling.

## [0.2.1] - 2026-07-17

### Added

- Add turn-based streaming conversation projection, pause-aware output following, and compact reasoning, tool, and response activity views.
- Add a CodeMirror composer with slash-command highlighting, text-only `@file` completion, and workspace file indexing.
- Add compact model and thinking-level pickers, detailed context usage, and process-start proxy modes with guided configuration.

### Changed

- Use incremental Webview bridge updates with explicit compatibility validation.
- Remove hover-driven model-row reflow and normalize model, thinking-level, and command typography.

### Fixed

- Correct `@file` completion activation and expose no-result and search-error states.
- Add a Webview-safe ID fallback for environments without `crypto.randomUUID`.
- Correct CodeMirror height, scrolling, focus-border, and hidden live-region behavior.
- Correct provider collapse and expansion state, including global expand and collapse controls.

## [0.1.1] - 2026-07-16

### Added

- Add model-aware thinking-level options and a dedicated selector.
- Add existing-session discovery, resume selection, `/resume` completion, and direct JSONL browsing.

### Changed

- Rework the header, conversation, composer, menus, and popovers for narrow sidebars.
- Consolidate editor selection and current-file actions into the Add Context menu.

### Fixed

- Correct Codicon font asset resolution inside VS Code Webviews.
- Strip ANSI terminal escape sequences from extension status, widget, title, and notification text.
- Avoid using generated Pi session filenames as FrostPi titles unless Pi or the user supplies a name.

## [0.1.0] - 2026-07-16

### Added

- Add the Pi RPC subprocess client with strict JSONL framing and failure recovery.
- Add the multi-session VS Code interface with restoration, streaming conversation, tool activity, images, models, thinking levels, commands, and extension UI.
- Add editor context capture, file navigation, Git-base diffs, diagnostics export, CSP, and trusted-workspace constraints.
- Add production builds, tests, VSIX verification, release scripts, and maintenance documentation.

[Unreleased]: https://github.com/frostime/pi-vscode-ui/compare/v0.19.2...HEAD
[0.19.2]: https://github.com/frostime/pi-vscode-ui/compare/v0.19.1...v0.19.2
[0.19.1]: https://github.com/frostime/pi-vscode-ui/compare/v0.19.0...v0.19.1
[0.19.0]: https://github.com/frostime/pi-vscode-ui/compare/v0.18.2...v0.19.0
[0.18.2]: https://github.com/frostime/pi-vscode-ui/compare/v0.18.1...v0.18.2
[0.18.1]: https://github.com/frostime/pi-vscode-ui/compare/v0.18.0...v0.18.1
[0.18.0]: https://github.com/frostime/pi-vscode-ui/compare/v0.17.5...v0.18.0
[0.17.5]: https://github.com/frostime/pi-vscode-ui/compare/v0.17.4...v0.17.5
[0.17.4]: https://github.com/frostime/pi-vscode-ui/compare/v0.17.3...v0.17.4
[0.17.3]: https://github.com/frostime/pi-vscode-ui/compare/v0.17.2...v0.17.3
[0.17.1]: https://github.com/frostime/pi-vscode-ui/compare/v0.17.0...v0.17.1
[0.17.0]: https://github.com/frostime/pi-vscode-ui/compare/v0.16.7...v0.17.0
[0.16.7]: https://github.com/frostime/pi-vscode-ui/compare/v0.16.6...v0.16.7
[0.16.6]: https://github.com/frostime/pi-vscode-ui/compare/v0.16.5...v0.16.6
[0.16.5]: https://github.com/frostime/pi-vscode-ui/compare/v0.16.4...v0.16.5
[0.16.4]: https://github.com/frostime/pi-vscode-ui/compare/v0.16.3...v0.16.4
[0.16.3]: https://github.com/frostime/pi-vscode-ui/compare/v0.16.2...v0.16.3
[0.16.2]: https://github.com/frostime/pi-vscode-ui/compare/v0.16.1...v0.16.2
[0.16.1]: https://github.com/frostime/pi-vscode-ui/compare/v0.16.0...v0.16.1
[0.16.0]: https://github.com/frostime/pi-vscode-ui/compare/v0.15.5...v0.16.0
[0.15.5]: https://github.com/frostime/pi-vscode-ui/compare/v0.15.4...v0.15.5
[0.15.4]: https://github.com/frostime/pi-vscode-ui/compare/v0.15.3...v0.15.4
[0.15.3]: https://github.com/frostime/pi-vscode-ui/compare/v0.15.2...v0.15.3
[0.15.2]: https://github.com/frostime/pi-vscode-ui/compare/v0.15.1...v0.15.2
[0.15.1]: https://github.com/frostime/pi-vscode-ui/compare/v0.15.0...v0.15.1
[0.15.0]: https://github.com/frostime/pi-vscode-ui/compare/v0.14.5...v0.15.0
[0.14.5]: https://github.com/frostime/pi-vscode-ui/compare/v0.14.4...v0.14.5
[0.14.4]: https://github.com/frostime/pi-vscode-ui/compare/v0.14.3...v0.14.4
[0.14.3]: https://github.com/frostime/pi-vscode-ui/compare/v0.14.2...v0.14.3
[0.14.2]: https://github.com/frostime/pi-vscode-ui/compare/v0.14.1...v0.14.2
[0.14.1]: https://github.com/frostime/pi-vscode-ui/compare/v0.14.0...v0.14.1
[0.13.2]: https://github.com/frostime/pi-vscode-ui/compare/v0.13.1...v0.13.2
[0.13.1]: https://github.com/frostime/pi-vscode-ui/compare/v0.13.0...v0.13.1
[0.13.0]: https://github.com/frostime/pi-vscode-ui/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/frostime/pi-vscode-ui/compare/v0.11.4...v0.12.0
[0.11.4]: https://github.com/frostime/pi-vscode-ui/compare/v0.11.3...v0.11.4
[0.11.3]: https://github.com/frostime/pi-vscode-ui/compare/v0.11.2...v0.11.3
[0.11.2]: https://github.com/frostime/pi-vscode-ui/compare/v0.11.1...v0.11.2
[0.11.1]: https://github.com/frostime/pi-vscode-ui/compare/v0.11.0...v0.11.1
[0.11.0]: https://github.com/frostime/pi-vscode-ui/compare/v0.10.4...v0.11.0
[0.10.4]: https://github.com/frostime/pi-vscode-ui/compare/v0.10.3...v0.10.4
[0.10.3]: https://github.com/frostime/pi-vscode-ui/compare/v0.10.2...v0.10.3
[0.10.2]: https://github.com/frostime/pi-vscode-ui/compare/v0.10.1...v0.10.2
[0.10.1]: https://github.com/frostime/pi-vscode-ui/compare/v0.10.0...v0.10.1
[0.10.0]: https://github.com/frostime/pi-vscode-ui/compare/v0.9.0...v0.10.0
[0.7.2]: https://github.com/frostime/pi-vscode-ui/compare/v0.7.1...v0.7.2
[0.7.1]: https://github.com/frostime/pi-vscode-ui/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/frostime/pi-vscode-ui/compare/v0.6.2...v0.7.0
[0.6.2]: https://github.com/frostime/pi-vscode-ui/compare/v0.6.1...v0.6.2
[0.6.1]: https://github.com/frostime/pi-vscode-ui/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/frostime/pi-vscode-ui/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/frostime/pi-vscode-ui/compare/v0.4.2...v0.5.0
[0.4.2]: https://github.com/frostime/pi-vscode-ui/compare/v0.4.1...v0.4.2
[0.4.1]: https://github.com/frostime/pi-vscode-ui/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/frostime/pi-vscode-ui/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/frostime/pi-vscode-ui/compare/v0.2.2...v0.3.0
[0.2.2]: https://github.com/frostime/pi-vscode-ui/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/frostime/pi-vscode-ui/compare/v0.1.1...v0.2.1
[0.1.1]: https://github.com/frostime/pi-vscode-ui/compare/10ca43a728ae697fe5b6fbfbf1bb40b607e5edcb...v0.1.1
[0.1.0]: https://github.com/frostime/pi-vscode-ui/commit/10ca43a728ae697fe5b6fbfbf1bb40b607e5edcb

