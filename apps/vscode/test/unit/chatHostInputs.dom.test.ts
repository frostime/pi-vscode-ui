import { EditorView } from "@codemirror/view";
import { currentCompletions, startCompletion } from "@codemirror/autocomplete";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionViewModel } from "$shared/model/sessionViewModel";
import type { WebviewToHostPayload } from "$shared/bridge/webviewToHost";
import Composer from "$ui/features/composer/Composer.svelte";
import { composerDrafts, getDraft, type DraftImage } from "$ui/features/composer/composerDraftStore.svelte";
import { composerStreamingBehaviors } from "$ui/features/composer/composerStreamingBehaviorStore.svelte";
import { setDraft } from "$ui/features/composer/composerDraftSync";
import { promptSubmissionResult } from "$ui/features/composer/promptSubmissionStore.svelte";
import type { LocalComposerCommands } from "$ui/features/composer/frostPiCommands";
import { EMPTY_PRESENTATION, presentationStore, toastStore } from "$ui/state/sessionViewStore.svelte";
import { createVsCodeComposerCommands } from "../../src/webview/shell/vscodeComposerCommands";
import SessionMetrics from "$ui/shell/SessionMetrics.svelte";
import type { ProviderUsageSource } from "$ui/features/provider-usage/providerUsageSource";
import type { ProviderUsageResult } from "@frostime/provider-usage";

const bridge = vi.hoisted(() => ({ post: vi.fn<(message: WebviewToHostPayload) => void>() }));
vi.mock("$ui/bridge/hostBridge", () => ({ postToHost: bridge.post }));

function session(id = "session", provider = "example"): SessionViewModel {
  return {
    id, title: "Synthetic session", cwd: "/synthetic", status: "ready", isEphemeral: false,
    isStreaming: false, isCompacting: false, isForking: false, historyStatus: "loaded",
    model: { id: "model", provider, supportsImages: true }, thinkingLevel: "off",
    availableModels: [], scopedModelIds: [], commands: [], attachmentLimits: { maxImages: 4, maxImageBytes: 1_000 },
    collapseTurnTrace: false, collapseRunningTurnTrace: false, composerSendOnEnter: false, composerStreamingBehavior: "steer",
    networkProxy: { mode: "direct", label: "Direct", restartRequired: false },
    questionTool: { configuredEnabled: false, appliedEnabled: false, restartRequired: false },
    conversationItems: [], queuedSteers: [], queuedFollowUps: [], queuedPromptRecovery: { state: "ready" }, pendingExtensionUi: [], extensionStatuses: [], extensionWidgets: [],
    sessionTreeAvailable: false, isNavigatingTree: false, isSummarizingTree: false, conversationContentRevision: 0,
    stats: {
      userMessages: 0, assistantMessages: 0, toolCalls: 0, toolResults: 0, totalMessages: 0,
      tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }, cost: 0,
    },
  };
}

const image: DraftImage = { id: "image", name: "synthetic.png", mimeType: "image/png", data: "AA==", dataUrl: "data:image/png;base64,AA==", size: 1 };

function composer(panel = false, localCommands = createVsCodeComposerCommands(), overrides: Partial<SessionViewModel> = {}) {
  return render(Composer, {
    session: { ...session(), ...overrides }, localCommands, draftAuthority: panel ? "host" : "webview", restoreFailedSubmissionLocally: !panel,
  });
}

function lastSubmission(): { requestId: string; text: string; images: unknown[] } {
  const message = bridge.post.mock.calls.map(([value]) => value).reverse().find((value) => value.type === "sendPrompt");
  if (message?.type !== "sendPrompt") throw new Error("Expected a synthetic prompt submission");
  return message;
}

beforeEach(() => {
  composerDrafts.set({});
  composerStreamingBehaviors.set({});
  promptSubmissionResult.set(null);
  toastStore.set([]);
  presentationStore.set(EMPTY_PRESENTATION);
  bridge.post.mockReset();
});
afterEach(() => cleanup());

describe("response metrics", () => {
  it("keeps the badge compact and displays estimates and elapsed time in the open panel", async () => {
    vi.useFakeTimers();
    try {
      const startedAt = Date.now();
      const current = { ...session(), extensionStatuses: [{ key: "build", text: "Build running" }] };
      const providerUsageSource: ProviderUsageSource = { listProviders: () => Promise.resolve([]), queryUsage: () => Promise.resolve([]) };
      const view = render(SessionMetrics, { session: { ...current, responseMetrics: { startedAt } }, providerUsageSource });
      const trigger = view.getByRole("button", { name: /Model request/ });
      expect(trigger.textContent?.trim()).toBe("---");
      expect(view.getAllByRole("button")).toEqual([trigger, view.getByRole("button", { name: "Provider usage" }), view.getByRole("button", { name: /Context usage/ })]);
      expect(view.queryByText("Average speed")).toBeNull();
      await fireEvent.click(trigger);
      expect(view.getByRole("dialog", { name: "Model request" })).toBeTruthy();
      expect(document.activeElement).toBe(view.getByRole("button", { name: "Close request metrics" }));
      vi.advanceTimersByTime(2_000);
      await tick();
      expect(view.getByText("2.0 s")).toBeTruthy();
      await view.rerender({ session: { ...current, responseMetrics: { startedAt, outputTokens: 279, estimated: true } }, providerUsageSource });
      expect(trigger.textContent?.trim()).toBe("139");
      expect(view.getByText("≈139.5 tok/s")).toBeTruthy();
      expect(view.getByText("≈279")).toBeTruthy();
      await view.rerender({ session: { ...current, responseMetrics: { startedAt, outputTokens: 600, durationMs: 4_000 } }, providerUsageSource });
      expect(trigger.textContent?.trim()).toBe("150");
      expect(view.getByText("150.0 tok/s")).toBeTruthy();
      expect(view.getByText("600")).toBeTruthy();
      expect(view.getByText("4.0 s")).toBeTruthy();
      expect(vi.getTimerCount()).toBe(0);
      await fireEvent.keyDown(window, { key: "Escape" });
      expect(view.queryByRole("dialog")).toBeNull();
      expect(document.activeElement).toBe(trigger);
      await fireEvent.click(trigger);
      await fireEvent.pointerDown(document.body);
      expect(view.queryByRole("dialog")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("averages newly delivered output at its arrival time between clock ticks", async () => {
    vi.useFakeTimers();
    const clock = vi.spyOn(globalThis, "setInterval");
    try {
      const startedAt = Date.now();
      const view = render(SessionMetrics, { session: { ...session(), responseMetrics: { startedAt } } });
      const trigger = view.getByRole("button", { name: /Model request/ });
      await fireEvent.click(trigger);
      const clocksBeforeOutput = clock.mock.calls.length;
      vi.advanceTimersByTime(2_430);
      await view.rerender({ session: { ...session(), responseMetrics: { startedAt, outputTokens: 420, estimated: true } } });
      expect(trigger.textContent?.trim()).toBe("172");
      expect(view.getByText("≈172.8 tok/s")).toBeTruthy();
      expect(view.getByText("2.4 s")).toBeTruthy();
      expect(clock.mock.calls.length).toBe(clocksBeforeOutput);
    } finally {
      clock.mockRestore();
      vi.useRealTimers();
    }
  });

  it.each([false, true])("limits live footer changes to once per second and publishes the final result immediately (estimated=%s)", async (estimated) => {
    vi.useFakeTimers();
    try {
      const startedAt = Date.now();
      const current = session();
      const view = render(SessionMetrics, { session: { ...current, responseMetrics: { startedAt } } });
      const trigger = view.getByRole("button", { name: /Model request/ });
      await fireEvent.click(trigger);
      vi.advanceTimersByTime(2_430);
      await view.rerender({ session: { ...current, responseMetrics: { startedAt, outputTokens: 420, estimated: true } } });
      expect(trigger.textContent?.trim()).toBe("172");
      const label = trigger.getAttribute("aria-label");
      for (const [delay, outputTokens, detail] of [[150, 800, "≈310.1 tok/s"], [550, 1000, "≈319.5 tok/s"]] as const) {
        vi.advanceTimersByTime(delay);
        await view.rerender({ session: { ...current, responseMetrics: { startedAt, outputTokens, estimated: true } } });
        expect(trigger.textContent?.trim()).toBe("172");
        expect(trigger.getAttribute("aria-label")).toBe(label);
        expect(trigger.getAttribute("title")).toBe(label);
        expect(view.getByText(detail)).toBeTruthy();
      }
      vi.advanceTimersByTime(370);
      await tick();
      expect(trigger.textContent?.trim()).toBe("285");
      expect(trigger.getAttribute("aria-label")).toBe("Model request: 285 tokens per second");
      vi.advanceTimersByTime(50);
      await view.rerender({ session: { ...current, responseMetrics: { startedAt, outputTokens: 1200, durationMs: 4000, ...(estimated ? { estimated: true as const } : {}) } } });
      expect(trigger.textContent?.trim()).toBe("300");
      expect(view.getByText((estimated ? "≈" : "") + "300.0 tok/s")).toBeTruthy();
      expect(vi.getTimerCount()).toBe(0);
      vi.advanceTimersByTime(2000);
      await tick();
      expect(trigger.textContent?.trim()).toBe("300");
      await view.rerender({ session: { ...current, responseMetrics: { startedAt: Date.now() } } });
      expect(trigger.textContent?.trim()).toBe("---");
      expect(trigger.getAttribute("aria-label")).toBe("Model request: waiting for output speed");
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([[999.9, "999"], [1_000, "1.0K"], [1_299, "1.2K"], [9_999, "9.9K"], [10_000, "10K"], [19_999, "19K"]])(
    "truncates %s tokens per second to %s", (rate, badge) => {
      const view = render(SessionMetrics, { session: { ...session(), responseMetrics: {
        startedAt: 0, outputTokens: Number(rate) * 10, durationMs: 10_000,
      } } });
      expect(view.getByRole("button", { name: /Last model request/ }).textContent?.trim()).toBe(badge);
    },
  );

  it("removes the live clock and disclosure on reset, session change and unmount", async () => {
    const startClock = vi.spyOn(globalThis, "setInterval");
    const stopClock = vi.spyOn(globalThis, "clearInterval");
    try {
      const responseMetrics = { startedAt: Date.now() };
      const view = render(SessionMetrics, { session: { ...session(), responseMetrics } });
      const initialClock: unknown = startClock.mock.results.at(-1)?.value;
      expect(initialClock).toBeDefined();
      await fireEvent.click(view.getByRole("button", { name: /Model request/ }));
      await view.rerender({ session: { ...session("next"), responseMetrics } });
      expect(view.queryByRole("dialog")).toBeNull();
      expect(stopClock).toHaveBeenCalledWith(initialClock);
      const nextClock: unknown = startClock.mock.results.at(-1)?.value;
      expect(nextClock).not.toBe(initialClock);
      await view.rerender({ session: session("next") });
      expect(view.queryByRole("button", { name: /Model request/ })).toBeNull();
      expect(stopClock).toHaveBeenCalledWith(nextClock);
      await view.rerender({ session: { ...session(), responseMetrics } });
      const finalClock: unknown = startClock.mock.results.at(-1)?.value;
      expect(finalClock).not.toBe(nextClock);
      view.unmount();
      expect(stopClock).toHaveBeenCalledWith(finalClock);
    } finally {
      startClock.mockRestore();
      stopClock.mockRestore();
    }
  });
});

describe("explicit Composer host inputs", () => {
  it("keeps Composer sendable with Steer/Queue and Stop compaction while disabling pickers during compaction", async () => {
    setDraft("session", "webview", { text: "queued during compact", images: [] });
    const view = composer(false, undefined, {
      status: "ready",
      isStreaming: false,
      isCompacting: true,
      model: { id: "model", provider: "example", reasoning: true },
    });
    expect(view.getByRole("button", { name: "Send as Steer" })).toBeTruthy();
    expect(view.getByRole("button", { name: "Stop compaction" })).toBeTruthy();
    expect(view.container.querySelector<HTMLButtonElement>(".model-picker-trigger")?.disabled).toBe(true);
    expect(view.container.querySelector<HTMLButtonElement>(".thinking-trigger-button")?.disabled).toBe(true);
    await fireEvent.click(view.getByRole("button", { name: "Stop compaction" }));
    expect(bridge.post).toHaveBeenCalledWith({ type: "abort", sessionId: "session" });
  });

  it("submits the exact reference marker and path, and restores its chip after a failed send", async () => {
    const text = "Review ref:`reports/Long report.tex:23-23` without inserting its contents";
    setDraft("session", "webview", { text, images: [] });
    const view = composer();
    await waitFor(() => expect(view.container.querySelector(".cm-file-reference")).not.toBeNull());
    await fireEvent.click(view.getByRole("button", { name: "Send to Pi" }));
    expect(lastSubmission().text).toBe(text);
    expect(lastSubmission().images).toEqual([]);
    await waitFor(() => expect(getDraft("session").text).toBe(""));
    promptSubmissionResult.set({ requestId: lastSubmission().requestId, ok: false, error: "Synthetic send failure" });
    await waitFor(() => expect(getDraft("session").text).toBe(text));
    await waitFor(() => expect(view.container.querySelector(".cm-file-reference")?.textContent).toBe("Long report.tex:23-23"));
  });

  it("sends with Enter and inserts a newline with Shift+Enter when enabled", async () => {
    setDraft("session", "webview", { text: "First line", images: [] });
    const view = composer(false, undefined, { composerSendOnEnter: true });
    const input = view.getByRole("textbox", { name: "Message Pi" });
    const editor = EditorView.findFromDOM(view.container.querySelector(".cm-editor")!)!;
    editor.dispatch({ selection: { anchor: editor.state.doc.length } });
    await fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    expect(editor.state.doc.toString()).toBe("First line\n");
    expect(bridge.post).not.toHaveBeenCalled();
    await fireEvent.keyDown(input, { key: "Enter" });
    expect(lastSubmission().text).toBe("First line\n");
  });

  it("keeps Enter for editing by default", async () => {
    setDraft("session", "webview", { text: "First line", images: [] });
    const view = composer();
    const input = view.getByRole("textbox", { name: "Message Pi" });
    const editor = EditorView.findFromDOM(view.container.querySelector(".cm-editor")!)!;
    editor.dispatch({ selection: { anchor: editor.state.doc.length } });
    await fireEvent.keyDown(input, { key: "Enter" });
    expect(editor.state.doc.toString()).toBe("First line\n");
    expect(bridge.post).not.toHaveBeenCalled();
    await fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    expect(editor.state.doc.toString()).toBe("First line\n\n");
    expect(bridge.post).not.toHaveBeenCalled();
    await fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });
    expect(lastSubmission().text).toBe("First line\n\n");
  });

  it.each([false, true])("keeps Ctrl+Enter sending in either mode (sendOnEnter=%s)", async (sendOnEnter) => {
    setDraft("session", "webview", { text: "Send this prompt", images: [] });
    const view = composer(false, undefined, { composerSendOnEnter: sendOnEnter });
    await fireEvent.keyDown(view.getByRole("textbox", { name: "Message Pi" }), { key: "Enter", ctrlKey: true });
    expect(lastSubmission().text).toBe("Send this prompt");
  });

  it.each([false, true])("keeps Alt+Enter queuing in either mode (sendOnEnter=%s)", async (sendOnEnter) => {
    setDraft("session", "webview", { text: "Queue this prompt", images: [] });
    const view = composer(false, undefined, { composerSendOnEnter: sendOnEnter, isStreaming: true, status: "running" });
    await fireEvent.keyDown(view.getByRole("textbox", { name: "Message Pi" }), { key: "Enter", altKey: true });
    expect(bridge.post).toHaveBeenLastCalledWith(expect.objectContaining({
      type: "sendPrompt", text: "Queue this prompt", streamingBehavior: "followUp",
    }));
  });

  it.each([false, true])("shows the selected shortcut in idle and streaming controls (sendOnEnter=%s)", async (sendOnEnter) => {
    setDraft("session", "webview", { text: "A prompt", images: [] });
    const view = composer(false, undefined, { composerSendOnEnter: sendOnEnter });
    const shortcut = sendOnEnter ? "Enter" : "Ctrl+Enter";
    expect(view.container.querySelector(".send-hint")?.textContent).toBe(sendOnEnter ? "↵" : "Ctrl ↵");
    expect(view.getByRole("button", { name: "Send to Pi" }).title).toBe(`Send (${shortcut})`);
    await view.rerender({
      session: { ...session(), composerSendOnEnter: sendOnEnter, isStreaming: true, status: "running" },
    });
    expect(view.getByRole("button", { name: "Send as Steer" }).title).toBe(`Send as Steer (${shortcut})`);
    await fireEvent.click(view.getByRole("button", { name: "Choose streaming delivery" }));
    await fireEvent.click(view.getByRole("option", { name: /Queue/ }));
    expect(view.getByRole("button", { name: "Send as Queue" }).title).toBe(`Send as Queue (${shortcut})`);
  });

  it.each([false, true])("accepts an active completion before Enter can send (sendOnEnter=%s)", async (sendOnEnter) => {
    setDraft("session", "webview", { text: "/", images: [] });
    const view = composer(false, undefined, { composerSendOnEnter: sendOnEnter });
    const editor = EditorView.findFromDOM(view.container.querySelector(".cm-editor")!)!;
    editor.dispatch({ selection: { anchor: 1 } });
    startCompletion(editor);
    await waitFor(() => expect(view.queryByRole("option", { name: /compact/ })).not.toBeNull());
    // CodeMirror deliberately ignores acceptance immediately after a menu opens.
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 1000);
    try {
      await fireEvent.keyDown(view.getByRole("textbox", { name: "Message Pi" }), { key: "Enter" });
    } finally {
      now.mockRestore();
    }
    expect(editor.state.doc.toString()).toBe("/compact ");
    expect(bridge.post).not.toHaveBeenCalled();
  });

  it("applies a supplied local command result before its action without guessing the command name", async () => {
    setDraft("session", "webview", { text: "/custom", images: [image] });
    const observed: string[] = [];
    const localCommands: LocalComposerCommands = {
      completions: (commands) => commands,
      handle: ({ text }) => text === "/custom"
        ? { draft: { text: "replacement" }, execute: () => observed.push(getDraft("session").text) }
        : undefined,
    };
    const view = composer(false, localCommands);
    await fireEvent.click(view.getByRole("button", { name: "Send to Pi" }));
    expect(observed).toEqual(["replacement"]);
    expect(getDraft("session").images).toEqual([image]);
    expect(bridge.post).not.toHaveBeenCalled();
  });

  it("clears sidebar resume before opening it and keeps panel rejection local", async () => {
    setDraft("session", "webview", { text: " /resume ", images: [] });
    const draftsAtResume: string[] = [];
    bridge.post.mockImplementation((message) => {
      if (message.type === "resumeSession") draftsAtResume.push(getDraft("session").text);
    });
    const sidebar = composer(false, createVsCodeComposerCommands({ allowResume: () => true }));
    await fireEvent.click(sidebar.getByRole("button", { name: "Send to Pi" }));
    expect(draftsAtResume).toEqual([""]);
    expect(bridge.post).toHaveBeenCalledWith({ type: "resumeSession" });
    sidebar.unmount();
    bridge.post.mockClear();
    setDraft("session", "webview", { text: "/resume", images: [] });
    const panel = composer(true, createVsCodeComposerCommands({ allowResume: () => false }));
    await fireEvent.click(panel.getByRole("button", { name: "Send to Pi" }));
    expect(getDraft("session").text).toBe("/resume");
    expect(bridge.post).not.toHaveBeenCalled();
  });

  it.each([true, false])("keeps VS Code command ownership and ordering with resume allowed: %s", (allowResume) => {
    const commands = createVsCodeComposerCommands({ allowResume: () => allowResume }).completions([
      { name: "compact", source: "extension" },
      { name: "editor", source: "extension" },
      { name: "resume", source: "extension" },
      { name: "inspect", source: "prompt" },
    ]);
    expect(commands.map(({ name, source }) => ({ name, source }))).toEqual([
      { name: "compact", source: "frostpi" },
      { name: "editor", source: "frostpi" },
      ...(allowResume ? [{ name: "resume", source: "frostpi" }] : []),
      { name: "inspect", source: "prompt" },
    ]);
  });

  it.each([false, true])("keeps the actual editor completion list selected by its product adapter (panel=%s)", async (panel) => {
    setDraft("session", "webview", { text: "/", images: [] });
    const view = composer(panel, createVsCodeComposerCommands({ allowResume: () => !panel }));
    const editor = EditorView.findFromDOM(view.container.querySelector(".cm-editor")!)!;
    editor.dispatch({ selection: { anchor: 1 } });
    startCompletion(editor);
    await waitFor(() => expect(currentCompletions(editor.state).map((item) => item.label))
      .toEqual(panel ? ["/compact", "/editor"] : ["/compact", "/editor", "/resume"]));
  });

  it("derives panel resume rejection from the presentation surface without test overrides", () => {
    presentationStore.set({ ...EMPTY_PRESENTATION, surface: { kind: "panel", sessionId: "session" } });
    const commands = createVsCodeComposerCommands();
    const handled = commands.handle({ sessionId: "session", text: "/resume", hasImages: false });
    expect(handled?.draft).toEqual("keep");
    handled?.execute();
    expect(bridge.post).not.toHaveBeenCalled();
  });

  it.each([false, true])("replaces editor text before dispatch and retains images in panel: %s; image resume stays a prompt", async (panel) => {
    setDraft("session", "webview", { text: "/editor\u2003replacement", images: [image] });
    let draftAtOpen: unknown;
    bridge.post.mockImplementation((message) => {
      if (message.type === "openComposerEditor") draftAtOpen = getDraft("session");
    });
    const view = composer(panel);
    await fireEvent.click(view.getByRole("button", { name: "Send to Pi" }));
    expect(draftAtOpen).toMatchObject({ text: "replacement", images: [image] });
    expect(bridge.post.mock.calls.map(([message]) => message.type)).toEqual(
      panel ? ["updateComposerDraft", "openComposerEditor"] : ["openComposerEditor"],
    );
    expect(bridge.post).toHaveBeenLastCalledWith({ type: "openComposerEditor", sessionId: "session", text: "replacement" });
    setDraft("session", "webview", { text: "/resume", images: [image] });
    await tick();
    await fireEvent.click(view.getByRole("button", { name: "Send to Pi" }));
    expect(lastSubmission()).toMatchObject({ text: "/resume", images: [{ id: "image", data: "AA==" }] });
    expect(getDraft("session")).toMatchObject({ text: "", images: [] });
  });

  it("restores only correlated local failures and does not overwrite newer edits, even an empty edit", async () => {
    setDraft("session", "webview", { text: "submitted", images: [image] });
    const view = composer();
    await fireEvent.click(view.getByRole("button", { name: "Send to Pi" }));
    const first = lastSubmission();
    promptSubmissionResult.set({ requestId: "unrelated", ok: false });
    await tick();
    expect(getDraft("session")).toMatchObject({ text: "", images: [] });
    promptSubmissionResult.set({ requestId: first.requestId, ok: false });
    await tick();
    expect(getDraft("session")).toMatchObject({ text: "submitted", images: [image] });
    await fireEvent.click(view.getByRole("button", { name: "Send to Pi" }));
    const second = lastSubmission();
    const editor = EditorView.findFromDOM(view.container.querySelector(".cm-editor")!)!;
    editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: "newer" } });
    editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: "" } });
    promptSubmissionResult.set({ requestId: second.requestId, ok: false });
    await tick();
    expect(getDraft("session")).toMatchObject({ text: "", images: [] });
  });

  it("leaves host-owned failure recovery to the host and never clears later text on success", async () => {
    setDraft("session", "webview", { text: "host draft", images: [] });
    const view = composer(true);
    await fireEvent.click(view.getByRole("button", { name: "Send to Pi" }));
    promptSubmissionResult.set({ requestId: lastSubmission().requestId, ok: false });
    await tick();
    expect(getDraft("session").text).toBe("");
    setDraft("session", "webview", { text: "retry", images: [] });
    await tick();
    await fireEvent.click(view.getByRole("button", { name: "Send to Pi" }));
    setDraft("session", "webview", { text: "later host replacement", images: [image] });
    promptSubmissionResult.set({ requestId: lastSubmission().requestId, ok: true });
    await tick();
    expect(getDraft("session")).toMatchObject({ text: "later host replacement", images: [image] });
  });
});

function snapshot(providerId: string): ProviderUsageResult {
  return {
    providerId, source: "auth.json", status: "ready", report: {
      providerId, providerName: providerId, capturedAt: 1_700_000_000_000, source: "synthetic",
      semantics: { kind: "api-key", label: "Synthetic" }, buckets: [], notes: [],
      metrics: [{ id: "balance", label: "Balance", value: `snapshot-${providerId}` }],
    },
  };
}

describe("metrics source injection", () => {
  it("retains provider-keyed snapshots across close, session/model changes, but not a new metrics mount", async () => {
    const queryUsage = vi.fn<ProviderUsageSource["queryUsage"]>((scope) => Promise.resolve([snapshot(scope)]));
    const providerUsageSource: ProviderUsageSource = {
      listProviders: () => Promise.resolve(["example", "other"].map((providerId) => ({
        providerId, displayName: providerId, availability: "ready", source: "auth.json", reason: "",
      }))),
      queryUsage,
    };
    const view = render(SessionMetrics, { session: session(), providerUsageSource });
    await fireEvent.click(view.getByRole("button", { name: "Provider usage" }));
    await waitFor(() => expect(view.queryByText("snapshot-example")).not.toBeNull());
    await fireEvent.click(view.getByRole("button", { name: "Close provider usage" }));
    await view.rerender({ session: session("second"), providerUsageSource });
    await fireEvent.click(view.getByRole("button", { name: "Provider usage" }));
    await waitFor(() => expect(view.queryByText("snapshot-example")).not.toBeNull());
    expect(queryUsage).toHaveBeenCalledTimes(1);
    await view.rerender({ session: session("second", "other"), providerUsageSource });
    await waitFor(() => expect(view.queryByText("snapshot-other")).not.toBeNull());
    await view.rerender({ session: session("third"), providerUsageSource });
    await waitFor(() => expect(view.queryByText("snapshot-example")).not.toBeNull());
    expect(queryUsage).toHaveBeenCalledTimes(2);
    view.unmount();
    const remounted = render(SessionMetrics, { session: session(), providerUsageSource });
    await fireEvent.click(remounted.getByRole("button", { name: "Provider usage" }));
    await waitFor(() => expect(remounted.queryByText("snapshot-example")).not.toBeNull());
    expect(queryUsage).toHaveBeenCalledTimes(3);
  });

  it("omits Usage without a source and keeps work on popover close but cancels it on destruction", async () => {
    const restricted = render(SessionMetrics, { session: session() });
    expect(restricted.queryByRole("button", { name: "Provider usage" })).toBeNull();
    restricted.unmount();
    let signal: AbortSignal | undefined;
    const providerUsageSource: ProviderUsageSource = {
      listProviders: () => Promise.resolve([{ providerId: "example", displayName: "Example", availability: "ready", source: "auth.json", reason: "" }]),
      queryUsage: (_scope, nextSignal) => { signal = nextSignal; return new Promise(() => {}); },
    };
    const view = render(SessionMetrics, { session: session(), providerUsageSource });
    await fireEvent.click(view.getByRole("button", { name: "Provider usage" }));
    await waitFor(() => expect(signal).toBeDefined());
    await fireEvent.click(view.getByRole("button", { name: "Close provider usage" }));
    expect(view.queryByRole("dialog", { name: "Provider usage" })).toBeNull();
    expect(signal!.aborted).toBe(false);
    view.unmount();
    expect(signal!.aborted).toBe(true);
  });
});
