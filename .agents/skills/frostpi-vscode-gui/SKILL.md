---
name: frostpi-vscode-gui
description: "Explore or regress FrostPi in the real VS Code workbench. Use for command-palette, sidebar Webview, editor Webview, or custom-dialog interaction that unit tests or Extension Host API calls do not exercise."
---

# FrostPi VS Code GUI

Use the isolated VS Code launcher for real workbench input and rendering. It loads the extension built from this checkout and uses a fake Pi process. Do not connect to the user's VS Code instance or start a real Pi session. The runner requires Windows, an installed VS Code, and the repository's workspace dependencies. If needed, set `FROSTPI_VSCODE_EXECUTABLE` to the absolute path to its `Code.exe`; no browser download is needed.

From the repository root, build with `pnpm build:vscode` before testing, and rebuild after any source change you intend to verify. The GUI runner does not build for you.

## Repeat the Close Session regression

Run `pnpm --silent gui:vscode smoke`. It opens a test window, creates a session through the command palette, and types a draft in the sidebar. Cancel must keep the original fake Pi process, session, and draft. Confirming from the sidebar must remove the session and draft and stop the original process before teardown.

Use the final JSON result, not window closure, as evidence. `ok: false` returns a nonzero exit status; inspect its `stage` and the result and screenshot, if captured, in its `evidence` directory. An environment blocker leaves GUI behavior unverified.

## Explore a different UI path

Start `pnpm --silent gui:vscode open` in a shell session you can keep running. It prints one JSON object with `cdpEndpoint`, `windowHint`, and `expiresInSeconds`. Use only this target. Keep the launcher alive while exploring; close the test window or interrupt the launcher with Ctrl+C when done. It also expires after ten minutes by default; set `--ttl SECONDS` to shorten or extend the run within the allowed range.

For a blocking Bash tool, use a short-lived background launcher instead of waiting for the whole window lifetime. Run this from the repository root and read the JSON from the exact log path it prints:

```bash
log=$(mktemp) || exit 1
node apps/vscode/test/gui/cli.mjs open --ttl 120 </dev/null >"$log" 2>&1 &
printf '%s\n' "$log"
```

Wait for the ready JSON if the log is empty. Once finished, close the owned workbench or let its TTL expire; the launcher cleans the window and its temporary data. Remove the temporary log separately.

In a Playwright client, import `connectGui`, `commandPalette`, and `frostPiFrame` from `apps/vscode/test/gui/driver.mjs`. Pass the JSON target to `connectGui(target)`. It returns `{workbench, disconnect}` for the test window. If no FrostPi session is visible, run `await commandPalette(workbench, "FrostPi: New Session")`, then use `await frostPiFrame(workbench)` to get the rendered FrostPi frame. If several FrostPi frames are open, inspect `workbench.frames()` and select the one containing the view you intend to test. Disconnect the client and stop the launcher after inspecting the outcome.

**Cold-start troubleshooting:** If the first Command Palette search for `FrostPi: New Session` has no exact match, press `Esc`, reopen the palette with `F1`, and search again. Select only the exact match. Don't add a fixed delay to the old list or remove `--disable-extensions` for this symptom. If it still fails after reopening, check the extension build and the isolated window's Extension Host log. This is an interactive workaround; `gui:vscode smoke` does not retry the palette.

Drive the visible UI, then verify the resulting state. For example, assert that a draft is still present after canceling Close Session, not merely that the dialog disappeared. Record which UI path and state you actually observed.

The Close Session smoke uses VS Code's `custom` confirmation rendered inside the real workbench. Playwright exercises the choice and its FrostPi outcome, not a Windows-native confirmation or the operating system's Open/Save file pickers. Do not report native coverage, real model flows, or Desktop results from this runner. Use `.dev/docs/testing.md` when deciding whether another test layer is needed.

## UI and style changes

When the task changes UI or styling, capture named screenshots of the affected states in the Playwright script and view them before concluding. Screenshots supplement DOM and interaction assertions.
