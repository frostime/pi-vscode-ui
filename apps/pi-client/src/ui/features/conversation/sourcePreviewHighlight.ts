import { StateEffect, type Range } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";
import DOMPurify from "dompurify";

import { deferredFenceLanguages, ensureExtendedHighlighting, highlightFence } from "./markdown/codeHighlight";

// Unlike CodeMirror's viewport, the fence highlighter processes the entire document synchronously.
const MAX_HIGHLIGHT_CHARS = 64 * 1024;

export function highlightSourcePreview(view: EditorView, path: string): (() => void) | undefined {
  const { doc } = view.state;
  if (doc.length > MAX_HIGHLIGHT_CHARS) return;
  const extension = path.split(/[\\/.]/).at(-1)!.toLowerCase();
  const source = doc.toString();
  const language = extension === "vue" || extension === "svelte" ? "xml" : extension;
  function applyHighlight(): void {
    const markup = highlightFence(source, language);
    if (!markup) return;
    const decorations = EditorView.decorations.of(tokenDecorations(source, markup));
    view.dispatch({ effects: StateEffect.appendConfig.of(decorations) });
  }

  if (!deferredFenceLanguages.has(language)) {
    applyHighlight();
    return;
  }
  let disposed = false;
  void ensureExtendedHighlighting().then(loaded => {
    if (loaded && !disposed) applyHighlight();
  });
  return () => { disposed = true; };
}

function tokenDecorations(source: string, markup: string): DecorationSet {
  // Read only token classes and offsets from the detached fragment. The displayed text always
  // comes from CodeMirror's document, never from the highlighter's HTML.
  const fragment = DOMPurify.sanitize(markup, {
    RETURN_DOM_FRAGMENT: true, ALLOWED_TAGS: ["span"], ALLOWED_ATTR: ["class"],
  });
  if (fragment.textContent !== source) return Decoration.none;
  const marks: Range<Decoration>[] = [];
  let offset = 0;
  function visit(node: Node): void {
    if (node.nodeType === Node.TEXT_NODE) {
      offset += node.nodeValue!.length;
      return;
    }
    const from = offset;
    node.childNodes.forEach(visit);
    if (node instanceof Element && node.className && offset > from) {
      marks.push(Decoration.mark({ class: node.className }).range(from, offset));
    }
  }
  visit(fragment);
  return Decoration.set(marks, true);
}
