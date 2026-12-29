import { completionStatus, startCompletion } from "@codemirror/autocomplete";
import { EditorView } from "@codemirror/view";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { RpcCommandDescriptor } from "@frostime/pi-rpc";

import type {
  ConversationItemView,
  ConversationMessageView,
  ImageAttachmentView,
  QueuedPromptView,
} from "$shared/model/conversationModel";
import type { SessionViewModel } from "$shared/model/sessionViewModel";
import Composer from "$ui/features/composer/Composer.svelte";
import PromptEditor from "$ui/features/composer/PromptEditor.svelte";
import { composerDrafts, getDraft, type DraftImage } from "$ui/features/composer/composerDraftStore.svelte";
import { setDraft } from "$ui/features/composer/composerDraftSync";
import type { LocalComposerCommands } from "$ui/features/composer/frostPiCommands";

const bridge = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("$ui/bridge/hostBridge", () => ({ postToHost: bridge.post }));

afterEach(() => {
  cleanup();
  composerDrafts.set({});
  bridge.post.mockReset();
});

interface PromptEditorOptions {
  value?: string;
  history?: readonly string[];
  readOnly?: boolean;
  sessionId?: string;
  commands?: RpcCommandDescriptor[];
}

function editorProps(current: {
  value: string;
  history: readonly string[] | undefined;
  readOnly: boolean;
  sessionId: string;
  commands: RpcCommandDescriptor[];
}) {
  return {
    sessionId: current.sessionId,
    value: current.value,
    commands: current.commands,
    placeholder: "Message Pi",
    readOnly: current.readOnly,
    sendOnEnter: false,
    currentStreamingBehavior: "steer" as const,
    onsubmit: vi.fn(),
    onpasteimages: vi.fn(),
    ...(current.history === undefined ? {} : { promptHistory: current.history }),
  };
}

function renderEditor(options: PromptEditorOptions = {}) {
  let current = {
    value: options.value ?? "",
    history: options.history,
    readOnly: options.readOnly ?? false,
    sessionId: options.sessionId ?? "session",
    commands: options.commands ?? [],
  };
  // The product Composer writes recalled text back into the draft, so the value prop follows it.
  const onchange = vi.fn<(value: string) => void>((value) => { current.value = value; });
  const view = render(PromptEditor, { ...editorProps(current), onchange });
  const editor = EditorView.findFromDOM(view.container.querySelector(".cm-editor")!)!;
  return {
    editor,
    onchange,
    press: (key: "ArrowUp" | "ArrowDown", modifiers: KeyboardEventInit = {}) =>
      fireEvent.keyDown(view.getByRole("textbox", { name: "Message Pi" }), { key, ...modifiers }),
    rerender: (next: PromptEditorOptions) => {
      current = { ...current, ...next };
      return view.rerender({ ...editorProps(current), onchange });
    },
  };
}

describe("prompt history recall", () => {
  it("recalls newest to oldest at cursor 0 and restores the original draft", async () => {
    const { editor, onchange, press } = renderEditor({ value: "current draft", history: ["first prompt", "second prompt"] });

    await press("ArrowUp");
    expect(editor.state.doc.toString()).toBe("second prompt");
    expect(editor.state.selection.main.head).toBe(0);
    expect(onchange).toHaveBeenLastCalledWith("second prompt");

    await press("ArrowUp");
    expect(editor.state.doc.toString()).toBe("first prompt");
    expect(editor.state.selection.main.head).toBe(0);

    const atOldest = onchange.mock.calls.length;
    await press("ArrowUp");
    expect(editor.state.doc.toString()).toBe("first prompt");
    expect(editor.state.selection.main.head).toBe(0);
    expect(onchange).toHaveBeenCalledTimes(atOldest);

    await press("ArrowDown");
    expect(editor.state.doc.toString()).toBe("second prompt");

    await press("ArrowDown");
    expect(editor.state.doc.toString()).toBe("current draft");
    expect(editor.state.selection.main.head).toBe(0);
    expect(onchange).toHaveBeenLastCalledWith("current draft");

    const settled = onchange.mock.calls.length;
    await press("ArrowDown");
    expect(editor.state.doc.toString()).toBe("current draft");
    expect(onchange).toHaveBeenCalledTimes(settled);
  });

  it("recalls into an empty draft and does nothing until browsing starts", async () => {
    const { editor, onchange, press } = renderEditor({ value: "", history: ["recent prompt"] });

    await press("ArrowDown");
    expect(editor.state.doc.toString()).toBe("");
    expect(onchange).not.toHaveBeenCalled();

    await press("ArrowUp");
    expect(editor.state.doc.toString()).toBe("recent prompt");
    expect(editor.state.selection.main.head).toBe(0);

    await press("ArrowDown");
    expect(editor.state.doc.toString()).toBe("");
    expect(editor.state.selection.main.head).toBe(0);
  });

  it("steps through adjacent identical prompts before restoring the draft", async () => {
    const { editor, onchange, press } = renderEditor({ value: "draft", history: ["older", "same", "same"] });

    await press("ArrowUp");
    expect(editor.state.doc.toString()).toBe("same");
    await press("ArrowUp");
    expect(editor.state.doc.toString()).toBe("same");

    await press("ArrowDown");
    expect(editor.state.doc.toString()).toBe("same");

    await press("ArrowDown");
    expect(editor.state.doc.toString()).toBe("draft");
    expect(editor.state.selection.main.head).toBe(0);
    expect(onchange).toHaveBeenLastCalledWith("draft");
  });

  it("ends browsing after a normal edit or an externally applied value", async () => {
    const { editor, press, rerender } = renderEditor({ value: "draft", history: ["older", "newer"] });

    await press("ArrowUp");
    editor.dispatch({ changes: { from: 0, insert: "typed " } });
    editor.dispatch({ selection: { anchor: 0 } });
    await press("ArrowUp");
    expect(editor.state.doc.toString()).toBe("newer");

    await press("ArrowUp");
    expect(editor.state.doc.toString()).toBe("older");

    await rerender({ value: "external" });
    expect(editor.state.doc.toString()).toBe("external");
    editor.dispatch({ selection: { anchor: 0 } });
    await press("ArrowUp");
    expect(editor.state.doc.toString()).toBe("newer");
  });

  it("keeps browsing across an equal history array but resets on new history text or session", async () => {
    const { editor, press, rerender } = renderEditor({ value: "draft", history: ["a", "b"], sessionId: "one" });

    await press("ArrowUp");
    await press("ArrowUp");
    expect(editor.state.doc.toString()).toBe("a");

    // Live re-rendering reprojects an equal list; that must not restart browsing.
    await rerender({ history: ["a", "b"] });
    await press("ArrowUp");
    expect(editor.state.doc.toString()).toBe("a");

    await rerender({ history: ["a", "b", "c"] });
    await press("ArrowUp");
    expect(editor.state.doc.toString()).toBe("c");

    await press("ArrowUp");
    await press("ArrowUp");
    expect(editor.state.doc.toString()).toBe("a");

    await rerender({ sessionId: "two" });
    await press("ArrowUp");
    expect(editor.state.doc.toString()).toBe("c");
  });

  it("does not recall from a selection, a nonzero cursor or a modified arrow", async () => {
    const { editor, onchange, press } = renderEditor({ value: "draft", history: ["older"] });

    editor.dispatch({ selection: { anchor: 2 } });
    await press("ArrowUp");
    expect(editor.state.doc.toString()).toBe("draft");

    editor.dispatch({ selection: { anchor: 0, head: 3 } });
    await press("ArrowUp");
    expect(editor.state.doc.toString()).toBe("draft");

    editor.dispatch({ selection: { anchor: 0 } });
    await press("ArrowUp", { shiftKey: true });
    expect(editor.state.doc.toString()).toBe("draft");

    editor.dispatch({ selection: { anchor: 0 } });
    await press("ArrowUp", { ctrlKey: true });
    expect(editor.state.doc.toString()).toBe("draft");
    expect(onchange).not.toHaveBeenCalled();
  });

  it("does not start browsing while read-only", async () => {
    const { editor, onchange, press, rerender } = renderEditor({
      value: "", history: ["oldest", "newest"], readOnly: true,
    });

    await press("ArrowUp");
    await press("ArrowUp");
    expect(editor.state.doc.toString()).toBe("");
    expect(onchange).not.toHaveBeenCalled();

    await rerender({ readOnly: false });
    await press("ArrowUp");
    expect(editor.state.doc.toString()).toBe("newest");
  });

  it("leaves Up to a pending completion query before recall works", async () => {
    const { editor, press } = renderEditor({
      value: "/", history: ["recalled prompt"], commands: [{ name: "compact", source: "extension" }],
    });
    editor.dispatch({ selection: { anchor: 0 } });
    startCompletion(editor);
    expect(completionStatus(editor.state)).toBe("pending");

    await press("ArrowUp");
    expect(editor.state.doc.toString()).toBe("/");
    expect(editor.state.selection.main.head).toBe(0);

    await waitFor(() => expect(completionStatus(editor.state)).toBeNull());
    await press("ArrowUp");
    expect(editor.state.doc.toString()).toBe("recalled prompt");
    expect(editor.state.selection.main.head).toBe(0);
  });
});

const draftImage: DraftImage = {
  id: "draft-image", name: "draft.png", mimeType: "image/png", data: "AA==", dataUrl: "data:image/png;base64,AA==", size: 1,
};
const attachedImage: ImageAttachmentView = {
  id: "attached-image", name: "attached.png", mimeType: "image/png", dataUrl: "data:image/png;base64,AA==", size: 1,
};

function userTurn(id: string, blocks: ConversationMessageView["blocks"]): ConversationItemView {
  return {
    id, type: "turn", status: "completed", startedAt: 0, items: [],
    userMessage: { id: `${id}-user`, role: "user", blocks, status: "complete", timestamp: 0 },
  };
}

function queuedPrompt(id: string, text: string): QueuedPromptView {
  return { id, text, images: [], timestamp: 0 };
}

function session(conversationItems: ConversationItemView[], queued: QueuedPromptView[]): SessionViewModel {
  return {
    id: "session", title: "Synthetic session", cwd: "/synthetic", status: "ready", isEphemeral: false,
    isStreaming: false, isCompacting: false, isForking: false, historyStatus: "loaded",
    model: { id: "model", provider: "example", supportsImages: true }, thinkingLevel: "off",
    availableModels: [], scopedModelIds: [], commands: [],
    attachmentLimits: { maxImages: 4, maxImageBytes: 1_000 },
    collapseTurnTrace: false, collapseRunningTurnTrace: false,
    composerSendOnEnter: false, composerStreamingBehavior: "steer",
    networkProxy: { mode: "direct", label: "Direct", restartRequired: false },
    questionTool: { configuredEnabled: false, appliedEnabled: false, restartRequired: false },
    conversationItems,
    queuedSteers: queued.slice(0, 1),
    queuedFollowUps: queued.slice(1),
    queuedPromptRecovery: { state: "ready" },
    pendingExtensionUi: [], extensionStatuses: [], extensionWidgets: [],
    sessionTreeAvailable: false, isNavigatingTree: false, isSummarizingTree: false,
    conversationContentRevision: 0,
  };
}

const localCommands: LocalComposerCommands = { completions: (commands) => commands, handle: () => undefined };

describe("Composer prompt history", () => {
  it("resets browsing while navigating the tree, even when the resulting texts are unchanged", async () => {
    const current = session([
      userTurn("first", [{ type: "text", text: "first prompt" }]),
      userTurn("second", [{ type: "text", text: "second prompt" }]),
    ], []);
    const view = render(Composer, {
      session: current, localCommands, restoreFailedSubmissionLocally: true, draftAuthority: "webview",
    });
    const pressUp = () => fireEvent.keyDown(view.getByRole("textbox", { name: "Message Pi" }), { key: "ArrowUp" });
    await pressUp();
    await pressUp();
    expect(getDraft("session").text).toBe("first prompt");

    await view.rerender({ session: { ...current, isNavigatingTree: true } });
    await pressUp();
    expect(getDraft("session").text).toBe("first prompt");

    await view.rerender({ session: current });
    await pressUp();
    expect(getDraft("session").text).toBe("second prompt");
  });

  it("offers user prompt texts only and keeps the current attachments", async () => {
    setDraft("session", "webview", { text: "", images: [draftImage] });
    const view = render(Composer, {
      session: session([
        userTurn("first", [{ type: "text", text: "first prompt" }]),
        { id: "assistant-turn", type: "turn", status: "completed", startedAt: 0, items: [] },
        { id: "note", type: "customMessage", customType: "note", blocks: [{ type: "text", text: "annotation" }], timestamp: 0 },
        userTurn("blank", [{ type: "text", text: "   " }]),
        userTurn("image-only", [{ type: "images", images: [attachedImage] }]),
        userTurn("second", [{ type: "text", text: "second prompt" }]),
      ], [queuedPrompt("steer-1", "queued steer"), queuedPrompt("queue-1", "queued follow-up")]),
      localCommands,
      restoreFailedSubmissionLocally: true,
      draftAuthority: "webview",
    });
    const press = (key: "ArrowUp" | "ArrowDown") =>
      fireEvent.keyDown(view.getByRole("textbox", { name: "Message Pi" }), { key });

    await press("ArrowUp");
    expect(getDraft("session").text).toBe("second prompt");
    expect(getDraft("session").images).toEqual([draftImage]);

    await press("ArrowUp");
    expect(getDraft("session").text).toBe("first prompt");
    expect(getDraft("session").images).toEqual([draftImage]);

    await press("ArrowUp");
    expect(getDraft("session").text).toBe("first prompt");
    expect(getDraft("session").images).toEqual([draftImage]);
  });
});
