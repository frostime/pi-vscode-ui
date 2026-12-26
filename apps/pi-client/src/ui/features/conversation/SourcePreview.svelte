<script lang="ts">
  import { selectAll } from "@codemirror/commands";
  import { closeSearchPanel, openSearchPanel, search } from "@codemirror/search";
  import { Compartment, EditorState, Text } from "@codemirror/state";
  import { Decoration, EditorView, keymap, lineNumbers } from "@codemirror/view";
  import { onMount } from "svelte";

  import { highlightSourcePreview } from "./sourcePreviewHighlight";

  let { text, path, line, column, endLine }: {
    text: string;
    path: string;
    line?: number | undefined;
    column?: number | undefined;
    endLine?: number | undefined;
  } = $props();

  let root: HTMLDivElement;
  let editor: HTMLDivElement;
  let view: EditorView;
  const wrapping = new Compartment();
  let wrap = $state(false);

  function toggleWrap(): void {
    wrap = !wrap;
    view.dispatch({ effects: wrapping.reconfigure(wrap ? EditorView.lineWrapping : []) });
  }

  function handleShortcut(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      if (!closeSearchPanel(view)) return;
    } else if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f") {
      openSearchPanel(view);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }

  onMount(() => {
    const doc = Text.of(text.split(/\r\n?|\n/));
    const start = doc.line(Math.min(doc.lines, Math.max(1, line ?? 1)));
    const last = Math.min(doc.lines, Math.max(start.number, endLine ?? start.number));
    const anchor = start.from + Math.min(start.length, Math.max(0, (column ?? 1) - 1));
    const highlight = Decoration.line({ class: "cm-source-reference" });
    view = new EditorView({
      parent: editor,
      doc,
      selection: { anchor },
      scrollTo: EditorView.scrollIntoView(anchor, { y: "center" }),
      extensions: [
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        EditorView.contentAttributes.of({ tabindex: "0", "aria-label": path, "aria-readonly": "true" }),
        keymap.of([{ key: "Mod-a", run: selectAll }]),
        lineNumbers(),
        search({ top: true }),
        wrapping.of([]),
        EditorView.decorations.of(({ viewport }) => {
          if (line === undefined) return Decoration.none;
          const firstVisible = Math.max(start.number, doc.lineAt(viewport.from).number);
          const lastVisible = Math.min(last, doc.lineAt(viewport.to).number);
          const ranges = [];
          for (let n = firstVisible; n <= lastVisible; n++) ranges.push(highlight.range(doc.line(n).from));
          return Decoration.set(ranges);
        }),
      ],
    });
    const cancelHighlight = highlightSourcePreview(view, path);
    view.focus();
    root.addEventListener("keydown", handleShortcut, true);
    return () => {
      root.removeEventListener("keydown", handleShortcut, true);
      cancelHighlight?.();
      view.destroy();
    };
  });
</script>

<div class="source-preview" bind:this={root}>
  <div class="controls">
    <button type="button" onclick={() => openSearchPanel(view)}>Find</button>
    <button type="button" aria-pressed={wrap} onclick={toggleWrap}>Wrap lines</button>
  </div>
  <div class="editor" bind:this={editor}></div>
</div>

<style>
  .source-preview {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
    color: var(--frost-text);
    background: var(--frost-bg-alt);
  }
  .controls {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-1);
    padding: var(--space-1) var(--space-2);
    border-bottom: 1px solid var(--frost-border);
  }
  .controls button, .editor :global(.cm-search .cm-button) {
    background: transparent;
    border: 1px solid transparent;
    border-radius: var(--radius-xs);
    padding: 2px 6px;
    font: inherit;
    font-size: var(--font-size-compact);
    color: var(--frost-text);
    cursor: pointer;
  }
  .controls button:hover, .editor :global(.cm-search .cm-button:hover) { background: var(--frost-hover); }
  .controls button[aria-pressed="true"] { border-color: var(--frost-focus); }
  .editor { flex: 1; min-height: 0; }
  .editor :global(.cm-editor) { height: 100%; }
  .editor :global(.cm-scroller) { overflow: auto; font-family: var(--font-mono); }
  .editor :global(.cm-gutters), .editor :global(.cm-panels) {
    background: var(--frost-surface);
    color: var(--frost-muted);
    border-color: var(--frost-border);
  }
  .editor :global(.cm-source-reference) {
    background: color-mix(in srgb, var(--frost-focus) 18%, transparent);
    box-shadow: inset 2px 0 var(--frost-focus);
  }
  .editor :global(.cm-search .cm-textfield) {
    max-width: 100%;
    background: var(--frost-input-bg);
    border-color: var(--frost-input-border);
    color: var(--frost-text);
  }
  .editor :global(.cm-searchMatch) { background: color-mix(in srgb, var(--frost-warning) 35%, transparent); }
  .editor :global(.cm-searchMatch-selected) { outline: 1px solid var(--frost-warning); }
</style>
