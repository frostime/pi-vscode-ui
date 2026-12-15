import { cleanup, fireEvent, render } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BRIDGE_VERSION } from "$shared/bridge/bridgeVersion";
import type { HostToWebviewMessage, ToolImageLoadResult } from "$shared/bridge/hostToWebview";
import type { WebviewToHostMessage } from "$shared/bridge/webviewToHost";
import type { AgentTurnView, ToolActivityView } from "$shared/model/conversationModel";
import type { SessionViewModel } from "$shared/model/sessionViewModel";
import AgentTurn from "$ui/features/conversation/AgentTurn.svelte";
import ToolActivity from "$ui/features/conversation/ToolActivity.svelte";
import { connectHostBridge } from "$ui/bridge/hostBridge";

const listeners = new Set<(message: HostToWebviewMessage) => void>();
const posted: WebviewToHostMessage[] = [];
let disconnect: () => void;
let sequence = 0;
const createUrl = vi.fn(() => `blob:recorded-${++sequence}`);
const revokeUrl = vi.fn();
beforeEach(() => {
  posted.length = 0; createUrl.mockClear(); revokeUrl.mockClear();
  vi.stubGlobal("URL", class extends URL { static override createObjectURL = createUrl; static override revokeObjectURL = revokeUrl; });
  disconnect = connectHostBridge({ postMessage: (message) => posted.push(message), onMessage: (listener) => {
    listeners.add(listener); return () => listeners.delete(listener);
  } });
});
afterEach(() => { cleanup(); disconnect(); listeners.clear(); vi.unstubAllGlobals(); });
function activity(): ToolActivityView {
  return { type: "tool", id: "step", timestamp: 2, tool: {
    state: "bound", id: "call", name: "browser", label: "Capture page", args: { action: "screenshot" }, output: "Captured", startedAt: 2, status: "complete", isError: false,
    images: [1, 2].map((i) => ({ id: `ref-${i}`, name: `Image ${i}`, mimeType: "image/png", size: 8 })),
  } };
}
function request(index = posted.length - 1) {
  const message = posted[index];
  if (message?.type !== "loadToolImage") throw new Error("Expected a lazy image request");
  return message;
}
async function deliver(message = request(), result: ToolImageLoadResult = { ok: true, dataUrl: "data:image/png;base64,iVBORw0KGgo=" }) {
  for (const listener of [...listeners]) listener({ type: "toolImageResult", bridgeVersion: BRIDGE_VERSION, sessionId: message.sessionId, requestId: message.requestId, result });
  await tick();
}
async function open(view: { getByRole: (role: "button", options: { name: RegExp }) => HTMLElement }) { await fireEvent.click(view.getByRole("button", { name: /browser Capture page/ })); }
it("loads no bytes while collapsed or reading Input and Output", async () => {
  const view = render(ToolActivity, { activity: activity(), sessionId: "session" });
  expect(view.getByLabelText("2 images")).toBeTruthy(); expect(view.queryByRole("img")).toBeNull(); expect(posted).toHaveLength(0);
  await open(view); expect(request()).toMatchObject({ sessionId: "session", toolCallId: "call", imageId: "ref-1" });
  await deliver(); expect(view.getByRole("img").getAttribute("src")).toMatch(/^blob:/);
  await fireEvent.click(view.getByRole("tab", { name: "Input" }));
  expect(view.queryByRole("img")).toBeNull(); expect(revokeUrl).toHaveBeenCalledTimes(1);
  await fireEvent.click(view.getByRole("tab", { name: "Output" }));
  expect(view.getByText("Captured")).toBeTruthy(); expect(posted).toHaveLength(1);
  await fireEvent.click(view.getByRole("tab", { name: "Images" })); expect(posted).toHaveLength(2);
});
it("loads only the selected image and ignores late or wrong-session replies", async () => {
  const view = render(ToolActivity, { activity: activity(), sessionId: "session" });
  await open(view); const first = request();
  await fireEvent.click(view.getByRole("button", { name: "Next image" })); const second = request(); expect(second.imageId).toBe("ref-2");
  await deliver(first); expect(createUrl).not.toHaveBeenCalled();
  await deliver({ ...second, sessionId: "another" }); expect(createUrl).not.toHaveBeenCalled();
  await deliver(second);
  await fireEvent.click(view.getByRole("button", { name: "Enlarge Image 2" })); expect(await view.findByRole("dialog", { name: "Image 2" })).toBeTruthy(); expect(posted).toHaveLength(2);
  await fireEvent.keyDown(window, { key: "Escape" }); expect(view.queryByRole("dialog")).toBeNull();
  await fireEvent.click(view.getByRole("button", { name: "Previous image" })); expect(revokeUrl).toHaveBeenCalledTimes(1); expect(request().imageId).toBe("ref-1");
  await deliver(); await fireEvent.click(view.getByRole("button", { name: "Enlarge Image 1" }));
  await fireEvent.click(view.getByRole("tab", { name: "Input" })); expect(view.queryByRole("dialog")).toBeNull(); expect(revokeUrl).toHaveBeenCalledTimes(2);
});
it("cancels pending loads on collapse and retries structured failures", async () => {
  const view = render(ToolActivity, { activity: activity(), sessionId: "session" });
  await open(view); const pending = request(); await open(view); expect(listeners.size).toBe(0);
  await deliver(pending); expect(createUrl).not.toHaveBeenCalled(); await open(view);
  await deliver(request(), { ok: false, error: "Recorded image exceeds the Desktop 32 MiB message limit." }); expect(view.getByRole("alert").textContent).toContain("32 MiB");
  await fireEvent.click(view.getByRole("button", { name: "Retry" })); expect(view.queryByRole("alert")).toBeNull();
  await deliver(); expect(view.getByRole("img")).toBeTruthy(); view.unmount(); expect(revokeUrl).toHaveBeenCalledTimes(1); expect(listeners.size).toBe(0);
});
it("preserves Worked folding and releases an image when a running turn finishes", async () => {
  const tool = activity(); const turn: AgentTurnView = { type: "turn", id: "turn", startedAt: 1, status: "running", items: [{ type: "reasoning", id: "thinking", timestamp: 1, text: "Inspecting page", status: "complete" }, tool] };
  const session = { id: "session", collapseTurnTrace: true, collapseRunningTurnTrace: false } as SessionViewModel;
  const view = render(AgentTurn, { turn, session }); await open(view); await deliver();
  await view.rerender({ turn: { ...turn, status: "completed", items: [...turn.items, { type: "response", id: "reply", timestamp: 3, status: "complete", blocks: [{ type: "text", text: "Done" }] }] }, session });
  expect(view.getByRole("button", { name: /Expand work trace:/ }).getAttribute("aria-expanded")).toBe("false");
  expect(view.queryByLabelText("2 images")).toBeNull(); expect(view.queryByRole("img")).toBeNull(); expect(revokeUrl).toHaveBeenCalledTimes(1); expect(listeners.size).toBe(0);
});
it("isolates concurrent cards and cancels old requests on session or result changes", async () => {
  const first = render(ToolActivity, { activity: activity(), sessionId: "session" });
  const other = activity(); if (other.tool.state === "bound") { other.tool.id = "other-call"; other.tool.label = "Other page"; }
  const second = render(ToolActivity, { activity: other, sessionId: "session" });
  await open(first); const a = request(); await fireEvent.click(second.getByRole("button", { name: /browser Other page/ })); const b = request();
  await deliver(a); expect(createUrl).toHaveBeenCalledTimes(1); first.unmount(); expect(listeners.size).toBe(1);
  await second.rerender({ activity: other, sessionId: "new-session" }); const c = request(); expect(c.sessionId).toBe("new-session");
  await deliver(b); expect(createUrl).toHaveBeenCalledTimes(1); await deliver(c); expect(createUrl).toHaveBeenCalledTimes(2);
  const changed = activity(); if (changed.tool.state === "bound") changed.tool.images = [];
  await second.rerender({ activity: changed, sessionId: "new-session" }); expect(second.queryByRole("tab", { name: "Images" })).toBeNull(); expect(listeners.size).toBe(0);
});
it("keeps the displayed image on metadata-only refreshes and clamps selection after a result shrinks", async () => {
  const initial = activity();
  const view = render(ToolActivity, { activity: initial, sessionId: "session" });
  await open(view); await deliver();
  await view.rerender({ activity: structuredClone(initial), sessionId: "session" });
  expect(posted).toHaveLength(1); expect(revokeUrl).not.toHaveBeenCalled();
  await fireEvent.click(view.getByRole("button", { name: "Next image" })); await deliver();
  const shrunk = activity(); if (shrunk.tool.state === "bound") shrunk.tool.images = [shrunk.tool.images![0]!];
  await view.rerender({ activity: shrunk, sessionId: "session" });
  expect(request().imageId).toBe("ref-1"); expect(view.getByText("1 / 1")).toBeTruthy();
  expect(view.queryByRole("button", { name: "Previous image" })).toBeNull();
});
it("keeps image tools inside a folded running tool group", () => {
  const tool = activity();
  const turn: AgentTurnView = { type: "turn", id: "turn", startedAt: 1, status: "running", items: [
    { type: "reasoning", id: "thinking", timestamp: 1, text: "Inspecting", status: "complete" }, tool,
  ] };
  const view = render(AgentTurn, { turn, session: { id: "session", collapseTurnTrace: true, collapseRunningTurnTrace: true } as SessionViewModel });
  expect(view.getByRole("button", { name: /Expand .*steps/ })).toBeTruthy();
  expect(view.queryByLabelText("2 images")).toBeNull(); expect(posted).toHaveLength(0);
});

it("opens the image of a successful image-only write tool without inventing an Input section", async () => {
  const tool = activity();
  if (tool.tool.state === "bound") { tool.tool.name = "write"; tool.tool.args = {}; delete tool.tool.output; }
  const view = render(ToolActivity, { activity: tool, sessionId: "session" });
  await fireEvent.click(view.getByRole("button", { name: /write Capture page/ }));
  expect(request().imageId).toBe("ref-1"); await deliver();
  expect(view.getByRole("img")).toBeTruthy(); expect(view.queryByRole("tab", { name: "Input" })).toBeNull();
});

it("opens Images first for image-bearing writes and errors, matching the prototype", async () => {
  for (const name of ["write", "browser"]) {
    const tool = activity();
    if (tool.tool.state === "bound") { tool.tool.name = name; tool.tool.status = "error"; tool.tool.isError = true; }
    const view = render(ToolActivity, { activity: tool, sessionId: "session" });
    await fireEvent.click(view.getByRole("button", { name: new RegExp(name + " Capture page") }));
    expect(view.getByRole("tab", { name: "Images" }).getAttribute("aria-selected")).toBe("true");
    expect(request().imageId).toBe("ref-1"); view.unmount();
  }
});
it("reports a missing Session without sending an invalid bridge request", async () => {
  const view = render(ToolActivity, { activity: activity(), sessionId: "" });
  await open(view); expect(view.getByRole("alert").textContent).toContain("not attached to a Session");
  expect(posted).toHaveLength(0); expect(listeners.size).toBe(0);
});
it("reports decode and display errors, closes enlargement, and permits retry", async () => {
  const view = render(ToolActivity, { activity: activity(), sessionId: "session" });
  await open(view); await deliver(request(), { ok: true, dataUrl: "data:image/png;base64," });
  expect(view.getByRole("alert").textContent).toContain("could not be decoded");
  await fireEvent.click(view.getByRole("button", { name: "Retry" })); await deliver();
  await fireEvent.click(view.getByRole("button", { name: "Enlarge Image 1" }));
  await fireEvent.error(view.container.querySelector(".image-preview img")!);
  expect(view.queryByRole("dialog")).toBeNull(); expect(view.getByRole("alert").textContent).toContain("could not be displayed");
  await fireEvent.click(view.getByRole("button", { name: "Retry" })); await deliver();
  expect(view.getByRole("button", { name: "Enlarge Image 1" })).toBeTruthy();
});
it("keeps a removed selection reset after images grow again", async () => {
  const original = activity(); const view = render(ToolActivity, { activity: original, sessionId: "session" });
  await open(view); await fireEvent.click(view.getByRole("button", { name: "Next image" }));
  const shrunk = activity(); if (shrunk.tool.state === "bound") shrunk.tool.images = [shrunk.tool.images![0]!];
  await view.rerender({ activity: shrunk, sessionId: "session" });
  const count = posted.length;
  await view.rerender({ activity: original, sessionId: "session" });
  expect(view.getByText("1 / 2")).toBeTruthy(); expect(posted).toHaveLength(count);
});
it("loads only after opening a folded running group and releases the preview on refold", async () => {
  const turn: AgentTurnView = { type: "turn", id: "turn", startedAt: 1, status: "running", items: [
    { type: "reasoning", id: "thinking", timestamp: 1, text: "Inspecting", status: "complete" }, activity(),
  ] };
  const view = render(AgentTurn, { turn, session: { id: "session", collapseRunningTurnTrace: true } as SessionViewModel });
  await fireEvent.click(view.getByRole("button", { name: /Expand .*steps/ }));
  await open(view); expect(request().sessionId).toBe("session"); await deliver();
  await fireEvent.click(view.getByRole("button", { name: /Collapse .*steps/ }));
  expect(view.queryByRole("img")).toBeNull(); expect(revokeUrl).toHaveBeenCalledTimes(1);
});
