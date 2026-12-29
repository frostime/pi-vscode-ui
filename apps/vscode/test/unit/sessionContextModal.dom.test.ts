import { cleanup, fireEvent, render, within } from "@testing-library/svelte";
import { tick } from "svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BRIDGE_VERSION } from "$shared/bridge/bridgeVersion";
import type { HostToWebviewMessage } from "$shared/bridge/hostToWebview";
import type { WebviewToHostMessage } from "$shared/bridge/webviewToHost";
import type { SessionContextInspectResult } from "$shared/model/sessionContextModel";
import type { SessionViewModel } from "$shared/model/sessionViewModel";
import { applyHostMessage } from "$ui/bridge/applyHostMessage";
import { connectHostBridge } from "$ui/bridge/hostBridge";
import SessionContextModal from "$ui/features/context-inspector/SessionContextModal.svelte";
import { closeContextInspector, contextInspectorSessionId } from "$ui/features/context-inspector/sessionContextClient";
import ContextUsagePopover from "$ui/features/usage/ContextUsagePopover.svelte";

const listeners = new Set<(message: HostToWebviewMessage) => void>();
const posted: WebviewToHostMessage[] = [];
let disconnect: () => void;

beforeEach(() => {
  posted.length = 0;
  closeContextInspector();
  disconnect = connectHostBridge({
    postMessage: (message) => posted.push(message),
    onMessage: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  });
});

afterEach(() => {
  cleanup();
  disconnect();
  listeners.clear();
  closeContextInspector();
});

function createSession(): SessionViewModel {
  return {
    id: "session-1",
    title: "Inspect test",
    cwd: "/repo",
    status: "ready",
    isCompacting: false,
    model: { provider: "anthropic", id: "claude-sonnet-4-5", name: "Claude Sonnet" },
    stats: {
      cost: 0.214,
      contextUsage: { percent: 62, tokens: 124_000, contextWindow: 200_000 },
      tokens: { input: 18_400, output: 4_920, cacheRead: 96_200, cacheWrite: 4_480, total: 124_000 },
      userMessages: 8,
      assistantMessages: 8,
      toolCalls: 14,
    },
  } as unknown as SessionViewModel;
}

function lastInspectRequest() {
  const message = [...posted].reverse().find((item) => item.type === "inspectSessionContext");
  if (!message || message.type !== "inspectSessionContext") throw new Error("Expected inspectSessionContext request");
  return message;
}

async function deliverContext(result: SessionContextInspectResult, request = lastInspectRequest()): Promise<void> {
  applyHostMessage({
    bridgeVersion: BRIDGE_VERSION,
    type: "sessionContextResult",
    requestId: request.requestId,
    sessionId: request.sessionId,
    result,
  });
  await tick();
}

describe("ContextUsagePopover inspect entry", () => {
  it("opens the context inspector only from the popover link, not by clicking the ring itself", async () => {
    const view = render(ContextUsagePopover, { session: createSession() });
    const trigger = view.getByRole("button", { name: "Context usage: 62%" });

    await fireEvent.click(trigger);
    expect(get(contextInspectorSessionId)).toBeNull();

    await fireEvent.focus(trigger);
    const popover = view.getByRole("dialog", { name: "Context and session usage" });
    await fireEvent.click(within(popover).getByRole("button", { name: /Inspect context/ }));
    expect(get(contextInspectorSessionId)).toBe("session-1");
  });
});

describe("SessionContextModal", () => {
  it("loads and renders prompt, tools, and skills tabs with search, expand, copy, and close", async () => {
    const onclose = vi.fn();
    const view = render(SessionContextModal, { session: createSession(), onclose });

    expect(view.getByText("Reading session context…")).toBeTruthy();
    const firstRequest = lastInspectRequest();
    expect(firstRequest.sessionId).toBe("session-1");

    await deliverContext({
      ok: true,
      snapshot: {
        capturedAt: 1_000,
        systemPrompt: "Line 1: AGENTS.md\nLine 2: <available_skills>alpha</available_skills>",
        systemPromptAvailable: true,
        promptOrigin: "effective",
        toolsAvailable: true,
        tools: [
          { name: "read", active: true, source: "built-in", description: "Read file contents", parameters: { type: "object", required: ["path"] } },
          { name: "web_search", active: false, source: "extension", sourcePath: "/ext/web.ts", description: "Search the web" },
        ],
        skills: [
          { name: "pi-parity-check", scope: "project", description: "Check Pi parity", path: "/repo/.agents/skills/pi-parity-check/SKILL.md" },
        ],
      },
    }, firstRequest);

    expect(view.getByText(/Line 1: AGENTS\.md/)).toBeTruthy();
    expect(view.getByText(/Effective prompt \(last run\)/)).toBeTruthy();

    // Search prompt and highlight safely without raw HTML injection.
    const promptSearch = view.getByRole("searchbox", { name: "Search system prompt" });
    await fireEvent.input(promptSearch, { target: { value: "available_skills" } });
    expect(view.container.querySelector(".context-match-count")?.textContent?.trim()).toBe("1/2");
    expect(view.container.querySelectorAll("mark")).toHaveLength(2);

    // Copy prompt through host bridge.
    await fireEvent.click(view.getByRole("button", { name: /Copy/ }));
    expect(posted.at(-1)).toMatchObject({ type: "copyText", text: "Line 1: AGENTS.md\nLine 2: <available_skills>alpha</available_skills>" });

    // Switch to Tools tab, filter active only, and expand schema.
    await fireEvent.click(view.getByRole("tab", { name: /Tools/ }));
    expect(view.getByText("read")).toBeTruthy();
    expect(view.getByText("web_search")).toBeTruthy();
    await fireEvent.click(view.getByRole("button", { name: "Active only" }));
    expect(view.queryByText("web_search")).toBeNull();
    await fireEvent.click(view.getByRole("button", { name: /read/ }));
    expect(view.getByText(/"required"/)).toBeTruthy();

    // Switch to Skills tab and expand path.
    await fireEvent.click(view.getByRole("tab", { name: /Skills/ }));
    expect(view.getByText("pi-parity-check")).toBeTruthy();
    await fireEvent.click(view.getByRole("button", { name: /pi-parity-check/ }));
    expect(view.getByText("/repo/.agents/skills/pi-parity-check/SKILL.md")).toBeTruthy();

    // Escape closes the modal.
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(onclose).toHaveBeenCalledOnce();
  });

  it("shows host errors and allows retrying", async () => {
    const onclose = vi.fn();
    const view = render(SessionContextModal, { session: createSession(), onclose });

    await deliverContext({ ok: false, error: "Start or restart this session to inspect its live Pi context." });
    expect(view.getByText("Context unavailable")).toBeTruthy();
    expect(view.getByText("Start or restart this session to inspect its live Pi context.")).toBeTruthy();

    await fireEvent.click(view.getByRole("button", { name: "Try again" }));
    expect(posted.filter((item) => item.type === "inspectSessionContext")).toHaveLength(2);
  });
});
