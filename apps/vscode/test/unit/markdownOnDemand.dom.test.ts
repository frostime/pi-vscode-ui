import common from "highlight.js/lib/common";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deferredFenceLanguages, highlightFence, upgradeMarkdownCode } from "$ui/features/conversation/markdown/codeHighlight";
import { renderMarkdownHtml, upgradeMarkdownMath } from "$ui/features/conversation/markdown/renderMarkdown";

function mount(markdown: string): HTMLDivElement {
  const root = document.createElement("div");
  root.innerHTML = renderMarkdownHtml(markdown);
  document.body.append(root);
  return root;
}

afterEach(() => document.body.replaceChildren());

describe("Markdown chunks", () => {
  it("does not mark plain text, currency, or code as pending math or known lazy syntax", () => {
    const fence = String.fromCharCode(96).repeat(3);
    const root = mount("The price is $20.00.\n\nLiteral code: "+fence.slice(0, 1)+"$x$"+fence.slice(0, 1)+".\n\n"+fence+"not-a-language\nhello\n"+fence);
    expect(root.querySelector("[data-math-pending], [data-highlight-language]")).toBeNull();
    upgradeMarkdownMath(root)();
    upgradeMarkdownCode(root)();
    expect(root.querySelector(".katex")).toBeNull();
  });

  it("loads inline and block math without replacing neighboring code controls or the article", async () => {
    const root = mount("Before $a^2$ after\n\n$$\\sqrt{\\frac{1}{2}}$$");
    const paragraph = root.querySelector("p");
    const block = root.querySelector(".math-block");
    expect(root.querySelectorAll("code[data-math-pending]")).toHaveLength(2);
    upgradeMarkdownMath(root);
    await vi.waitFor(() => expect(root.querySelectorAll(".katex")).toHaveLength(2));
    expect(root.querySelector("p")).toBe(paragraph);
    expect(root.querySelector(".math-block")).toBe(block);
    expect(root.querySelector(".math-block .katex-display svg[viewBox] path[d]")).not.toBeNull();
    expect(root.querySelector("[data-math-pending]")).toBeNull();
  });

  it("keeps all common languages and aliases, and upgrades selected code only after selection clears", async () => {
    const lang = [...common.listLanguages()].flatMap((n) => [n, ...(common.getLanguage(n)?.aliases ?? [])]);
    const allDeferred = lang.filter((name) => highlightFence("", name) === undefined);
    expect([...deferredFenceLanguages].sort()).toEqual([...new Set(allDeferred)].sort());
    expect(highlightFence("const x = 1", "js")).toContain("hljs-keyword");
    const fence = String.fromCharCode(96).repeat(3);
    const root = mount(fence+"c++\nint x = 1;\n"+fence+"\n\n"+fence+"swift\nlet x = 1\n"+fence);
    const [first, second] = root.querySelectorAll<HTMLElement>("code");
    const scroll = first!.parentElement;
    expect(first?.dataset.highlightLanguage).toBe("c++");
    const selection = document.getSelection()!;
    selection.selectAllChildren(first!);
    const cleanup = upgradeMarkdownCode(root);
    try {
      await vi.waitFor(() => expect(second?.querySelector(".hljs-keyword")).not.toBeNull());
      expect(first?.dataset.highlightLanguage).toBe("c++");
      expect(selection.toString()).toBe("int x = 1;\n");
      selection.removeAllRanges();
      document.dispatchEvent(new Event("selectionchange"));
      expect(first?.querySelector(".hljs-type")).not.toBeNull();
      expect(root.querySelector("code")).toBe(first);
      expect(first?.parentElement).toBe(scroll);
      expect(first?.textContent).toBe("int x = 1;\n");
      for (const name of lang) expect(highlightFence("x = 42", name), name).toBe(common.highlight("x = 42", { language: name }).value);
    } finally {
      cleanup();
      selection.removeAllRanges();
    }
  });
});
