import assert from "node:assert/strict";
import { commandPalette, frostPiFrame } from "./driver.mjs";
import { processIsAlive, waitFor } from "./launcher.mjs";

export async function runSmoke({ workbench, fixturePid, signal, step }) {
  step("create a session from the command palette");
  await commandPalette(workbench, "FrostPi: New Session");
  const pid = await waitFor("a running fake Pi", async () => {
    const candidate = await fixturePid();
    return processIsAlive(candidate) ? candidate : undefined;
  }, { signal });
  const frame = await frostPiFrame(workbench, { signal });
  const composer = frame.getByRole("textbox", { name: "Message Pi" });
  const draft = "frostpi-isolated-draft";
  const session = frame.getByRole("button", { name: /ready E2E session/ });
  await session.waitFor({ state: "visible" });
  await composer.click();
  await workbench.keyboard.insertText(draft);
  await waitFor("the draft in the real sidebar", async () => await composer.textContent() === draft, { signal });

  step("cancel Close Session from the command palette");
  const dialog = workbench.getByRole("dialog").filter({ hasText: 'Close session "E2E session"?' });
  await commandPalette(workbench, "FrostPi: Close Session");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.equal(await composer.textContent(), draft, "the original draft must survive Cancel");
  assert.equal(await fixturePid(), pid, "the fake Pi must not have restarted");
  assert.ok(processIsAlive(pid), "the original fake Pi must survive Cancel");
  assert.ok(await session.isVisible(), "the session must remain after Cancel");

  step("confirm Close session from the sidebar");
  await frame.getByRole("button", { name: "Session actions", exact: true }).click();
  // Codicon glyphs can be included in the accessible name of the menu button.
  await frame.locator(".session-menu button").filter({ hasText: /^\s*Close session\s*$/ }).click();
  await dialog.getByRole("button", { name: "Close session", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await frame.getByText("Start or resume a Pi session").waitFor({ state: "visible" });
  await waitFor("the original fake Pi to exit before teardown", () => !processIsAlive(pid), { signal });
  assert.equal(await session.count(), 0, "the session must disappear after confirmation");
  assert.equal(await frame.getByText(draft, { exact: true }).count(), 0, "the confirmed close must discard the draft");

  return { cancelRetainedSessionDraftAndProcess: true, confirmRemovedSessionDraftAndStoppedProcess: true };
}
