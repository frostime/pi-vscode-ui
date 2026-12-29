<script lang="ts">
  import {
    acceptCompletion,
    autocompletion,
    completionKeymap,
    completionStatus,
    startCompletion,
  } from "@codemirror/autocomplete";
  import { defaultKeymap, history, historyKeymap, insertNewlineAndIndent } from "@codemirror/commands";
  import { Annotation, Compartment, EditorState } from "@codemirror/state";
  import { EditorView, keymap, placeholder as editorPlaceholder, tooltips } from "@codemirror/view";
  import type { RpcCommandDescriptor, StreamingBehavior } from "@frostime/pi-rpc";
  import { onMount } from "svelte";

  import { promptCompletionConfigurationKey, shouldStartPromptCompletion } from "./completionPolicy";
  import { indentPromptWithTab, insertPromptNewline, outdentPromptWithShiftTab } from "./promptEditing";
  import { promptSyntax } from "./promptSyntax";
  import { referenceChips } from "./referenceChips";
  import { commandCompletion } from "./commandCompletion";
  import { workspaceFileCompletion } from "./workspaceFileCompletion";

  let {
    sessionId,
    value,
    commands,
    placeholder,
    onchange,
    sendOnEnter,
    currentStreamingBehavior,
    onsubmit,
    onpasteimages,
    readOnly = false,
    promptHistory = [],
  }: {
    sessionId: string;
    value: string;
    commands: RpcCommandDescriptor[];
    placeholder: string;
    onchange: (value: string) => void;
    sendOnEnter: boolean;
    currentStreamingBehavior: StreamingBehavior;
    onsubmit: (streamingBehavior: StreamingBehavior) => void;
    onpasteimages: (files: File[]) => void | Promise<void>;
    readOnly?: boolean;
    promptHistory?: readonly string[];
  } = $props();

  let host: HTMLDivElement;
  let view: EditorView | null = null;
  let applyingExternal = false;
  let configuredCompletionKey: string | null = null;
  const syntaxCompartment = new Compartment();
  const completionCompartment = new Compartment();
  const editingCompartment = new Compartment();
  const recalledPrompt = Annotation.define<boolean>();
  let browsing: {
    sessionId: string;
    entries: readonly string[];
    index: number;
    originalDraft: string;
  } | null = null;

  export function focus(): void {
    view?.focus();
  }

  export function focusAtEnd(): void {
    const editor = view;
    if (!editor) return;
    const end = editor.state.doc.length;
    editor.dispatch({ selection: { anchor: end }, scrollIntoView: true });
    editor.focus();
  }

  onMount(() => {
    view = createEditor();
    return () => view?.destroy();
  });

  $effect(() => {
    const editor = view;
    if (!editor) return;
    const current = editor.state.doc.toString();
    if (current === value) return;
    browsing = null;
    applyingExternal = true;
    editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: value } });
    applyingExternal = false;
  });

  $effect(() => {
    // The product's Composer adapter already selected the available local/runtime commands.
    const currentCommands = commands;
    const activeSessionId = sessionId;
    const editor = view;
    if (!editor) return;
    const completionKey = promptCompletionConfigurationKey(activeSessionId, currentCommands);
    if (completionKey === configuredCompletionKey) return;
    configuredCompletionKey = completionKey;
    editor.dispatch({
      effects: [
        syntaxCompartment.reconfigure(promptSyntax(currentCommands)),
        completionCompartment.reconfigure(completionExtension(currentCommands, activeSessionId)),
      ],
    });
  });

  $effect(() => {
    view?.dispatch({ effects: editingCompartment.reconfigure(editingExtensions(readOnly)) });
  });

  $effect(() => {
    const activeSessionId = sessionId;
    const entries = promptHistory;
    const navigation = browsing;
    // Assistant output can re-project an equal history; keep browsing until its content changes.
    if (navigation && (
      navigation.sessionId !== activeSessionId
      || entries.length !== navigation.entries.length
      || entries.some((text, index) => text !== navigation.entries[index])
    )) browsing = null;
  });

  function recallPrompt(editor: EditorView, direction: -1 | 1): boolean {
    const selection = editor.state.selection;
    if (readOnly || editor.compositionStarted || completionStatus(editor.state) !== null
      || selection.ranges.length !== 1 || !selection.main.empty || selection.main.head !== 0) return false;

    if (!browsing) {
      if (direction === 1 || promptHistory.length === 0) return false;
      browsing = {
        sessionId,
        entries: promptHistory,
        index: promptHistory.length,
        originalDraft: editor.state.doc.toString(),
      };
    }

    browsing.index = Math.max(0, Math.min(browsing.index + direction, browsing.entries.length));
    const restored = browsing.index === browsing.entries.length;
    const text = restored ? browsing.originalDraft : browsing.entries[browsing.index]!;
    if (text !== editor.state.doc.toString()) {
      editor.dispatch({
        changes: { from: 0, to: editor.state.doc.length, insert: text },
        selection: { anchor: 0 },
        scrollIntoView: true,
        annotations: recalledPrompt.of(true),
      });
    }
    if (restored) browsing = null;
    return true;
  }

  function editingExtensions(locked: boolean) {
    return [
      EditorState.readOnly.of(locked),
      EditorView.editable.of(!locked),
      EditorView.contentAttributes.of({ "aria-readonly": String(locked) }),
    ];
  }

  function createEditor(): EditorView {
    return new EditorView({ state: createState(value), parent: host });
  }

  function createState(doc: string): EditorState {
    return EditorState.create({
      doc,
      extensions: [
        history(),
        referenceChips(),
        editingCompartment.of(editingExtensions(readOnly)),
        // Keep returned drafts writable by the Host, but reject user-originated changes
        // from undo, completion or an already queued input transaction while locked.
        EditorState.changeFilter.of(() => applyingExternal || !readOnly),
        // Mount completion outside the editor so composer/editor geometry cannot clip long lists.
        tooltips({ parent: document.body }),
        keymap.of([
          ...completionKeymap,
          // Recall follows completion but must precede default cursor movement.
          { key: "ArrowUp", run: (editor) => recallPrompt(editor, -1) },
          { key: "ArrowDown", run: (editor) => recallPrompt(editor, 1) },
          { key: "Tab", run: acceptCompletion },
          { key: "Tab", run: indentPromptWithTab, shift: outdentPromptWithShiftTab },
          { key: "Alt-Enter", run: () => { onsubmit("followUp"); return true; } },
          {
            key: "Enter",
            run: (editor) => {
              if (!sendOnEnter) return insertPromptNewline(editor);
              if (editor.compositionStarted) return false;
              onsubmit(currentStreamingBehavior);
              return true;
            },
            shift: (editor) => insertPromptNewline(editor) || insertNewlineAndIndent(editor),
          },
          ...historyKeymap,
          { key: "Mod-Enter", run: () => { onsubmit(currentStreamingBehavior); return true; } },
          ...defaultKeymap,
        ]),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ "aria-label": "Message Pi" }),
        editorPlaceholder(placeholder),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged || applyingExternal) return;
          const isRecall = update.transactions.some((transaction) => transaction.annotation(recalledPrompt));
          if (!isRecall) browsing = null;
          onchange(update.state.doc.toString());
          if (isRecall) return;
          const cursor = update.state.selection.main.head;
          if (shouldStartPromptCompletion(update.state.doc.toString(), cursor)) {
            queueMicrotask(() => {
              const editor = update.view;
              const currentCursor = editor.state.selection.main.head;
              if (shouldStartPromptCompletion(editor.state.doc.toString(), currentCursor)) startCompletion(editor);
            });
          }
        }),
        EditorView.domEventHandlers({
          paste: (event) => {
            const files = [...(event.clipboardData?.files ?? [])].filter((file) => file.type.startsWith("image/"));
            if (!files.length) return false;
            event.preventDefault();
            void onpasteimages(files);
            return true;
          },
        }),
        syntaxCompartment.of(promptSyntax(commands)),
        completionCompartment.of(completionExtension(commands, sessionId)),
        EditorView.theme({
          "&": { backgroundColor: "transparent", color: "var(--frost-text)" },
          ".cm-scroller": {
            fontFamily: "var(--frostpi-chat-composer-font-family, var(--font-ui))",
            fontSize: "var(--frostpi-chat-composer-font-size, var(--font-size))",
            lineHeight: "1.48",
            overflowX: "hidden",
            overflowY: "auto",
          },
          ".cm-content": {
            minHeight: "72px", /* keep in sync with --composer-editor-min-height */
            padding: "13px 14px 11px",
            caretColor: "var(--frost-text)",
          },
          ".cm-line": { padding: "0" },
          ".cm-gutters": { display: "none" },
          ".cm-activeLine": { backgroundColor: "transparent" },
          ".cm-selectionBackground, ::selection": { backgroundColor: "var(--vscode-editor-selectionBackground) !important" },
        }),
      ],
    });
  }
</script>

<div class="prompt-editor" bind:this={host}></div>

<script lang="ts" module>
  function completionExtension(commands: RpcCommandDescriptor[], sessionId: string) {
    return autocompletion({
      activateOnTyping: true,
      activateOnTypingDelay: 40,
      maxRenderedOptions: 100,
      optionClass: (completion) => completion.type === "frostpi-status" ? "frostpi-completion-status" : "",
      override: [commandCompletion(commands), workspaceFileCompletion(sessionId)],
    });
  }

</script>
