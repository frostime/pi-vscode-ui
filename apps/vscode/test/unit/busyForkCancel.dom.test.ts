import { cleanup, fireEvent, render, within } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ConversationMessageView } from "$shared/model/conversationModel";
import type { PendingProcessForkView, SessionViewModel } from "$shared/model/sessionViewModel";
import type { WebviewToHostMessage } from "$shared/bridge/webviewToHost";
import { BRIDGE_VERSION } from "$shared/bridge/bridgeVersion";
import { connectHostBridge } from "$ui/bridge/hostBridge";
import { annotationReviewDrafts, beginAnnotationReview } from "$ui/features/annotation-review/annotationReviewStore.svelte";
import { composerDrafts } from "$ui/features/composer/composerDraftStore.svelte";
import { setDraftText } from "$ui/features/composer/composerDraftSync";
import type { LocalComposerCommands } from "$ui/features/composer/frostPiCommands";
import { resolveForkResult } from "$ui/features/conversation/forkMessageClient";
import UserMessage from "$ui/features/conversation/UserMessage.svelte";
import SessionInteraction from "$ui/shell/SessionInteraction.svelte";

const postMessage = vi.fn<(message: WebviewToHostMessage) => void>();
let disconnectHost: () => void;

beforeEach(() => {
  postMessage.mockClear();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  disconnectHost = connectHostBridge({ postMessage, onMessage: () => () => undefined });
});

afterEach(() => {
  cleanup();
  annotationReviewDrafts.set({});
  composerDrafts.set({});
  vi.unstubAllGlobals();
  disconnectHost();
});

function session(overrides: Partial<SessionViewModel> = {}): SessionViewModel {
  return {
    id: "session", title: "Parser work", cwd: "/workspace", status: "running", isEphemeral: false,
    isStreaming: true, isCompacting: false, isForking: false, historyStatus: "loaded",
    model: null, thinkingLevel: "off", availableModels: [], scopedModelIds: [], commands: [],
    attachmentLimits: { maxImageBytes: 1, maxImages: 1 }, collapseTurnTrace: true, collapseRunningTurnTrace: true, composerSendOnEnter: true,
    composerStreamingBehavior: "steer", networkProxy: { mode: "inherit", label: "Inherited", restartRequired: false },
    questionTool: { configuredEnabled: false, appliedEnabled: false, restartRequired: false },
    conversationItems: [], queuedSteers: [], queuedFollowUps: [], queuedPromptRecovery: { state: "unavailable" },
    pendingExtensionUi: [], extensionStatuses: [], extensionWidgets: [], sessionTreeAvailable: true,
    isNavigatingTree: false, isSummarizingTree: false, conversationContentRevision: 0,
    ...overrides,
  };
}

const message: ConversationMessageView = {
  id: "m1", role: "user", status: "complete", sourceEntryId: "entry-1", timestamp: 0, blocks: [{ type: "text", text: "earlier prompt" }],
};

const localCommands: LocalComposerCommands = { completions: (commands) => commands, handle: () => undefined };

function mountInteraction(view: SessionViewModel) {
  return render(SessionInteraction, { session: view, localCommands, restoreFailedSubmissionLocally: false, draftAuthority: "webview" });
}

function pendingFork(overrides: Partial<PendingProcessForkView> = {}): PendingProcessForkView {
  return { operationId: "helper-fork-1", phase: "loading", targetKey: "entry-1", pendingExtensionUi: [], ...overrides };
}

function posted(): WebviewToHostMessage[] {
  return postMessage.mock.calls.map(([sent]) => sent);
}

describe("Fork from a busy session", () => {
  it("requests the saved entry and shows activity only after the Host publishes it", async () => {
    const view = render(UserMessage, { message, session: session() });
    const forkButton = () => view.getByRole("button", { name: "Fork session from this message" }) as HTMLButtonElement;

    await fireEvent.click(forkButton());
    const request = posted().find((sent) => sent.type === "forkMessage")!;
    expect(request).toMatchObject({ sessionId: "session", entryId: "entry-1" });
    expect(forkButton().disabled).toBe(true);
    expect(forkButton().textContent).not.toContain("Forking");
    expect(view.queryByRole("button", { name: "Cancel Fork" })).toBeNull();

    await view.rerender({ message, session: session({ pendingFork: pendingFork() }) });
    expect(forkButton().textContent).toContain("Forking…");
    resolveForkResult({ type: "forkResult", bridgeVersion: BRIDGE_VERSION, requestId: request.requestId, ok: true, cancelled: true });
    expect(forkButton().disabled).toBe(true);

    await view.rerender({ message, session: session() });
    expect(forkButton().disabled).toBe(false);
  });

  it("offers only Fork, not Branch here, after Pi confirms a live user delivery", async () => {
    const live = { ...message };
    delete live.sourceEntryId;
    const view = render(UserMessage, { message: live, session: session() });
    expect(view.queryByRole("button", { name: "Fork session from this message" })).toBeNull();
    await view.rerender({ message: { ...live, forkEligible: true } });
    expect(view.queryByRole("button", { name: /Branch from/ })).toBeNull();
    const button = view.getByRole("button", { name: "Fork session from this message" });
    expect(button.textContent).not.toContain("Forking");
    await fireEvent.click(button);
    const request = posted().find((item) => item.type === "forkMessage")!;
    expect(request).toMatchObject({ messageId: live.id, sessionId: "session" });
    expect(request).not.toHaveProperty("entryId");
    resolveForkResult({ type: "forkResult", bridgeVersion: BRIDGE_VERSION, requestId: request.requestId, ok: true, cancelled: true });
  });

  it("restores Cancel Fork on remount without replacing Stop response or locking Composer", async () => {
    const active = session({ pendingFork: pendingFork() });
    mountInteraction(active).unmount();
    setDraftText(active.id, "webview", "Keep working in the source session");
    const view = mountInteraction(active);

    expect(view.getByText("Loading history…")).toBeTruthy();
    await fireEvent.click(view.getByRole("button", { name: "Cancel Fork" }));
    expect(posted().at(-1)).toMatchObject({ type: "cancelFork", sessionId: active.id, operationId: "helper-fork-1" });
    await fireEvent.click(view.getByRole("button", { name: "Stop response" }));
    expect(posted().at(-1)).toMatchObject({ type: "abort", sessionId: active.id });
    await fireEvent.click(view.getByRole("button", { name: "Send as Steer" }));
    expect(posted().at(-1)).toMatchObject({ type: "sendPrompt", sessionId: active.id, text: "Keep working in the source session" });
  });

  it("keeps helper requests and cancellation visible in annotation review even when request ids collide", async () => {
    const helper = pendingFork({
      phase: "starting",
      pendingExtensionUi: [{ id: "shared-id", method: "editor", title: "Helper note", receivedAt: 1 }],
    });
    const active = session({
      pendingFork: helper,
      pendingExtensionUi: [{ id: "shared-id", method: "confirm", title: "Source confirmation", receivedAt: 1 }],
    });
    beginAnnotationReview(active.id, "Content to review");
    const view = mountInteraction(active);
    expect(view.getByText("Content to review")).toBeTruthy();
    expect(view.getByText(/Pi may not read answers until startup finishes/)).toBeTruthy();

    await fireEvent.click(view.getByRole("button", { name: "Cancel Fork" }));
    expect(posted().at(-1)).toMatchObject({ type: "cancelFork", sessionId: active.id, operationId: helper.operationId });

    await fireEvent.click(view.getByRole("button", { name: "No" }));
    expect(posted().at(-1)).toEqual({
      bridgeVersion: BRIDGE_VERSION, type: "respondExtensionUi", sessionId: active.id, requestId: "shared-id", response: { confirmed: false },
    });

    const helperGroup = within(view.getByRole("group", { name: "Parallel Fork extension requests" }));
    await fireEvent.input(helperGroup.getByRole("textbox", { name: "Helper note" }), { target: { value: "line one\nline two" } });
    await view.rerender({ session: { ...active, pendingFork: { ...helper, phase: "forking" } } });
    expect(view.queryByText(/Pi may not read answers until startup finishes/)).toBeNull();
    await fireEvent.click(helperGroup.getByRole("button", { name: "Submit" }));
    expect(posted().at(-1)).toEqual({
      bridgeVersion: BRIDGE_VERSION, type: "respondExtensionUi", sessionId: active.id, operationId: helper.operationId,
      requestId: "shared-id", response: { value: "line one\nline two" },
    });

    await view.rerender({ session: { ...active, pendingFork: { ...helper, phase: "finishing", pendingExtensionUi: [] } } });
    expect(view.queryByRole("button", { name: "Cancel Fork" })).toBeNull();
    expect(view.getByText("Finishing fork…")).toBeTruthy();
  });
});

it("cancels an in-process Fork with the operation id from the Host", async () => {
  const active = session({ status: "ready", isStreaming: false, isForking: true, forkOperationId: "in-process-fork-1" });
  const view = mountInteraction(active);
  await fireEvent.click(view.getByRole("button", { name: "Cancel Fork" }));
  expect(posted().at(-1)).toMatchObject({ type: "cancelFork", sessionId: active.id, operationId: "in-process-fork-1" });
});
