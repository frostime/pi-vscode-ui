import { chromium } from "playwright-core";
import { waitFor } from "./launcher.mjs";

export async function connectGui({ cdpEndpoint, windowHint }, { signal } = {}) {
  if (!/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(cdpEndpoint ?? "") || !/^frostpi-vscode-gui-[A-Za-z0-9]+$/.test(windowHint ?? "")) {
    throw new Error("Expected the loopback endpoint and windowHint from gui:vscode open");
  }
  signal?.throwIfAborted();
  const browser = await chromium.connectOverCDP(cdpEndpoint, { timeout: 10_000 });
  try {
    const workbench = await waitFor("the owned Extension Development Host", async () => {
      const candidates = [];
      for (const context of browser.contexts()) {
        for (const page of context.pages()) {
          if (page.url().startsWith("vscode-file://vscode-app/") && page.url().includes("/workbench.html")) {
            const title = await page.title();
            if (title.includes("[Extension Development Host]") && title.includes(windowHint)) candidates.push(page);
          }
        }
      }
      if (candidates.length > 1) throw new Error("More than one workbench matched the test window");
      return candidates[0];
    }, { signal, timeout: 15_000 });
    workbench.setDefaultTimeout(8000);
    return { workbench, disconnect: () => browser.close() };
  } catch (error) {
    await browser.close();
    throw error;
  }
}

export async function commandPalette(workbench, title) {
  await workbench.keyboard.press("F1");
  const input = workbench.locator(".quick-input-widget input").filter({ visible: true });
  await input.waitFor({ state: "visible" });
  await workbench.keyboard.insertText(title);
  // The palette appends keybindings and source text; match the command label itself.
  const row = workbench.locator(".quick-input-list").getByRole("option", { name: title, exact: true });
  await row.waitFor({ state: "visible" });
  await row.click();
  await input.waitFor({ state: "hidden" });
}

export async function frostPiFrame(workbench, { signal } = {}) {
  return waitFor("the FrostPi sidebar frame", async () => {
    const views = [];
    for (const frame of workbench.frames()) {
      if (!frame.url().startsWith("vscode-webview://")) continue;
      try {
        // "pending-frame" can survive in the frame name after mounting. Identify the document by content.
        if (await frame.locator(".frostpi-root").count() === 1) views.push(frame);
      } catch (error) {
        if (!frame.isDetached()) throw error;
      }
    }
    if (views.length > 1) throw new Error("Multiple FrostPi frames are open; select the intended frame by its content");
    return views[0];
  }, { signal });
}
