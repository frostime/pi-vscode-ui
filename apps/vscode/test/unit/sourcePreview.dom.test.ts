import { EditorView } from "@codemirror/view";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";

import SourcePreview from "$ui/features/conversation/SourcePreview.svelte";

afterEach(cleanup);

describe("source preview", () => {
  it("shows selectable, non-editable code and highlights the inclusive reference without rendering file markup", async () => {
    const { container, getByRole } = render(SourcePreview, {
      path: "demo.ts", text: 'const html = "<img src=x>";\r\nlet x = 1;\r\nx++;', line: 2, column: 5, endLine: 90,
    });
    const content = getByRole("textbox", { name: "demo.ts" });
    const view = EditorView.findFromDOM(content)!;
    expect(document.activeElement).toBe(content);
    expect(content.getAttribute("contenteditable")).toBe("false");
    expect(view.state.readOnly).toBe(true);
    expect(content.querySelector("img")).toBeNull();
    expect(content.querySelector(".hljs-keyword")?.textContent).toBe("const");
    expect(content.textContent).toContain("<img src=x>");
    expect(container.querySelector(".cm-lineNumbers")).not.toBeNull();
    expect([...content.querySelectorAll(".cm-source-reference")].map(node => node.textContent)).toEqual(["let x = 1;", "x++;"]);
    expect(view.state.selection.main.head).toBe(view.state.doc.line(2).from + 4);
    await fireEvent.keyDown(content, { key: "a", ctrlKey: true });
    expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe(view.state.doc.toString());
  });

  it("loads Rust syntax without a Markdown fence and retains the current selection", async ({ onTestFinished }) => {
    // JSDOM has no Range layout metrics for CodeMirror's next-frame measurements.
    const frame = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(0);
    onTestFinished(() => { frame.mockRestore(); });
    const { getByRole } = render(SourcePreview, { path: "main.rs", text: "fn main() {}" });
    const content = getByRole("textbox");
    const view = EditorView.findFromDOM(content)!;
    view.dispatch({ selection: { anchor: 3, head: 7 } });
    await waitFor(() => expect(content.querySelector(".hljs-keyword")?.textContent).toBe("fn"));
    expect(getByRole("textbox")).toBe(content);
    expect(view.state.selection.main).toMatchObject({ anchor: 3, head: 7 });
  });

  it("clamps a stale single location and toggles wrapping without losing the location", async () => {
    const { getByRole } = render(SourcePreview, { path: "log.txt", text: "first\nlast", line: 99, column: 99 });
    const content = getByRole("textbox");
    const view = EditorView.findFromDOM(content)!;
    expect(content.querySelector(".cm-source-reference")?.textContent).toBe("last");
    const wrap = getByRole("button", { name: "Wrap lines" });
    await fireEvent.click(wrap);
    expect(content.classList.contains("cm-lineWrapping")).toBe(true);
    expect(view.state.selection.main.head).toBe(view.state.doc.length);
    await fireEvent.click(wrap);
    expect(content.classList.contains("cm-lineWrapping")).toBe(false);
  });

  it("opens a find-only panel and consumes only the first Escape before the dialog", async () => {
    const { container, getByRole, queryByRole } = render(SourcePreview, { path: "data.json", text: "[1,2,3]" });
    const content = getByRole("textbox");
    await fireEvent.keyDown(content, { key: "f", ctrlKey: true });
    const field = getByRole("textbox", { name: "Find" });
    expect(queryByRole("textbox", { name: "Replace" })).toBeNull();
    const dialogKey = vi.fn();
    container.addEventListener("keydown", dialogKey);
    await fireEvent.keyDown(field, { key: "Escape" });
    expect(queryByRole("textbox", { name: "Find" })).toBeNull();
    expect(dialogKey).not.toHaveBeenCalled();
    await fireEvent.keyDown(content, { key: "Escape" });
    expect(dialogKey).toHaveBeenCalledOnce();
  });
});
