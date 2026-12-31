/** @vitest-environment jsdom */
import katex from "katex";
import { beforeAll, describe, expect, it } from "vitest";

import { absoluteFileReferencePath, parseFileReference } from "$shared/files/fileReferences.js";
import {
  ensureKatex,
  renderMarkdownHtml,
  sanitizeMermaidSvg,
} from "$ui/features/conversation/markdown/renderMarkdown.js";
import { markdownRasterImages } from "../../../pi-client/test/fixtures/markdownRasterImages.js";

describe("renderMarkdownHtml", () => {
  beforeAll(async () => {
    await ensureKatex();
  });

  it("renders dollar and slash math delimiters", () => {
    const inline = renderMarkdownHtml("area $a^2$ and \\(b^2\\)");
    expect(inline).toContain("katex");
    expect(inline).not.toContain("$a^2$");

    const block = renderMarkdownHtml("$$\\frac{1}{2}$$\n\n\\[x+y\\]");
    expect(block).toContain("math-block");
    expect(block).toContain("katex");
  });

  it.each([
    ["radicals", "\\sqrt{x}"],
    ["labelled arrows", "\\xrightarrow{f}"],
    ["arrows over symbols", "\\overrightarrow{AB}"],
    ["braces", "\\underbrace{abc}_{n}"],
    ["cancel lines", "\\cancel{x}"],
  ])("keeps the SVG shapes KaTeX draws for %s", (_name, source) => {
    const drawn = document.createElement("div");
    drawn.innerHTML = katex.renderToString(source, { output: "html" });
    const shapes = [...drawn.querySelectorAll("svg")].map((svg) => svg.outerHTML);
    expect(shapes).not.toHaveLength(0);

    const root = document.createElement("div");
    root.innerHTML = renderMarkdownHtml(`$${source}$`);
    // A shape shows only with its geometry, so its attributes must survive as well.
    expect([...root.querySelectorAll(".katex svg")].map((svg) => svg.outerHTML)).toEqual(shapes);
  });

  it("still highlights fenced code and ignores raw html", () => {
    const html = renderMarkdownHtml("```js\nconst x = 1\n```\n\n<script>alert(1)</script>");
    expect(html).toContain("hljs");
    expect(html).not.toContain("<script>");
  });

  it("highlights diff lines and the changed words of similar replacements", () => {
    const html = renderMarkdownHtml([
      "```diff",
      "@@ -1 +1 @@",
      "-const total = oldValue;",
      "+const total = newValue;",
      "```",
    ].join("\n"));
    const root = document.createElement("div");
    root.innerHTML = html;

    expect(root.querySelector("pre")?.classList.contains("language-diff")).toBe(true);
    expect(root.querySelectorAll(".hljs-diff-line")).toHaveLength(3);
    expect(root.querySelector(".hljs-deletion")?.textContent).toBe("-const total = oldValue;");
    expect(root.querySelector(".hljs-addition")?.textContent).toBe("+const total = newValue;");
    expect(root.querySelector(".hljs-deletion .hljs-diff-marker")?.textContent).toBe("-");
    expect(root.querySelector(".hljs-addition .hljs-diff-marker")?.textContent).toBe("+");
    expect(root.querySelector(".hljs-deletion .hljs-diff-emphasis")?.textContent).toBe("oldValue");
    expect(root.querySelector(".hljs-addition .hljs-diff-emphasis")?.textContent).toBe("newValue");
    expect(root.querySelector("code")?.textContent).toBe(
      "@@ -1 +1 @@\n-const total = oldValue;\n+const total = newValue;\n",
    );
  });

  it("keeps unrelated replacement lines at whole-line diff highlighting", () => {
    const html = renderMarkdownHtml("```diff\n-alpha\n+omega\n```");
    const root = document.createElement("div");
    root.innerHTML = html;

    expect(root.querySelectorAll(".hljs-deletion, .hljs-addition")).toHaveLength(2);
    expect(root.querySelector(".hljs-diff-emphasis")).toBeNull();
  });

  it("keeps code text intact inside the scroll wrapper", () => {
    const html = renderMarkdownHtml("```js\nconst x = 1\n```");
    const root = document.createElement("div");
    root.innerHTML = html;

    expect(root.querySelector("pre > .code-scroll > code")?.textContent).toBe("const x = 1\n");
  });

  it("gives indented code blocks the same fence chrome", () => {
    const html = renderMarkdownHtml("    indented code");
    expect(html).toContain('<pre class="hljs"><span class="code-scroll"><code>indented code');
  });

  it("wraps prose-like fences and scrolls code fences", () => {
    const prose = renderMarkdownHtml("```markdown\nlong prose line\n```");
    const plainText = renderMarkdownHtml("```text\nlong plain-text line\n```");
    expect(prose).toContain('<pre class="hljs wrap">');
    expect(plainText).toContain('<pre class="hljs wrap">');

    const code = renderMarkdownHtml("```ts\nconst x = 1;\n```");
    expect(code).toContain('<pre class="hljs">');
    expect(code).not.toContain("hljs wrap");
  });

  it("matches wrap languages case-insensitively but scrolls untagged fences", () => {
    expect(renderMarkdownHtml("```TeX\nx\n```")).toContain('<pre class="hljs wrap">');
    expect(renderMarkdownHtml("```\nplain text\n```")).not.toContain("hljs wrap");
  });

  it("does not treat currency-like dollars as math", () => {
    const html = renderMarkdownHtml("price $20.00 today");
    expect(html).toContain("$20.00");
    expect(html).not.toContain("katex");
  });

  it("marks Markdown file links with their source location", () => {
    const html = renderMarkdownHtml("[source](src/file.ts:42:5)");
    const root = document.createElement("div");
    root.innerHTML = html;
    const link = root.querySelector("a");

    expect(link?.getAttribute("href")).toBe("#");
    expect(link?.getAttribute("data-file-path")).toBe("src/file.ts");
    expect(link?.getAttribute("data-file-line")).toBe("42");
    expect(link?.getAttribute("data-file-column")).toBe("5");
  });

  it("routes explicit relative directory links without linkifying inline-code directories", () => {
    const root = document.createElement("div");
    root.innerHTML = renderMarkdownHtml("[directory](dir/) [nested](src/dir/) `.dev/`");

    expect([...root.querySelectorAll("a")].map((link) => ({
      href: link.getAttribute("href"), path: link.getAttribute("data-file-path"),
    }))).toEqual([
      { href: "#", path: "dir/" },
      { href: "#", path: "src/dir/" },
    ]);
    expect(root.querySelector("code")?.closest("a")).toBeNull();
  });

  it("leaves plain file references as text", () => {
    const html = renderMarkdownHtml("See AGENTS.md and src/file.ts:42.");
    const root = document.createElement("div");
    root.innerHTML = html;

    expect(root.textContent?.trim()).toBe("See AGENTS.md and src/file.ts:42.");
    expect(root.querySelector("a")).toBeNull();
  });

  it("marks colon and GitHub-style line ranges", () => {
    const html = renderMarkdownHtml("`src/file.ts:5-10` [source](src/file.ts#L12-L14)");
    const root = document.createElement("div");
    root.innerHTML = html;
    const links = root.querySelectorAll("a.file-link");

    expect(links[0]?.getAttribute("data-file-line")).toBe("5");
    expect(links[0]?.getAttribute("data-file-end-line")).toBe("10");
    expect(links[1]?.getAttribute("data-file-line")).toBe("12");
    expect(links[1]?.getAttribute("data-file-end-line")).toBe("14");
  });

  it("makes an exact inline-code file reference clickable without changing other code", () => {
    const html = renderMarkdownHtml("`src/file.ts:42` and `const value = 42`");
    const root = document.createElement("div");
    root.innerHTML = html;

    expect(root.querySelector("a.file-link")?.textContent).toBe("src/file.ts:42");
    expect(root.querySelector("a.file-link")?.getAttribute("data-file-line")).toBe("42");
    expect([...root.querySelectorAll("code")].map((code) => code.textContent)).toEqual([
      "src/file.ts:42",
      "const value = 42",
    ]);
    expect(root.querySelectorAll("a.file-link")).toHaveLength(1);
  });

  it("renders Markdown images as inert sanitized placeholders", () => {
    const html = renderMarkdownHtml('![diagram](./tmp/build.png "Build result")');
    const root = document.createElement("div");
    root.innerHTML = html;
    const image = root.querySelector("[data-markdown-image]");

    expect(image?.getAttribute("data-image-source")).toBe("./tmp/build.png");
    expect(image?.getAttribute("data-image-alt")).toBe("diagram");
    expect(image?.getAttribute("data-image-title")).toBe("Build result");
    expect(root.querySelector("img")).toBeNull();

    const formattedAlt = document.createElement("div");
    formattedAlt.innerHTML = renderMarkdownHtml("![a *formatted* label](./build.png)");
    expect(formattedAlt.querySelector("[data-image-alt]")?.getAttribute("data-image-alt")).toBe("a formatted label");

    const fileUri = document.createElement("div");
    fileUri.innerHTML = renderMarkdownHtml("![local](file:///C:/tmp/build.png)");
    expect(fileUri.querySelector("[data-image-source]")?.getAttribute("data-image-source"))
      .toBe("file:///C:/tmp/build.png");
  });

  it.each([
    ...markdownRasterImages.map(({ mimeType, base64 }) => ({ mimeType, source: `data:${mimeType};base64,${base64}` })),
    { mimeType: "image/svg+xml", source: "data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22/%3E" },
  ])("accepts $mimeType data only as an inert image, not an ordinary link", ({ source }) => {
    const root = document.createElement("div");
    root.innerHTML = renderMarkdownHtml(`![fixture](${source})\n\n[ordinary link](${source})`);

    expect(root.querySelector("[data-image-source]")?.getAttribute("data-image-source")).toBe(source);
    expect(root.querySelector("img")).toBeNull();
    expect(root.querySelector("a")).toBeNull();
  });

  it("preserves a link around an inert Markdown image", () => {
    const html = renderMarkdownHtml("[![diagram](./build.png)](https://example.com/details)");
    const root = document.createElement("div");
    root.innerHTML = html;

    expect(root.querySelector("a")?.getAttribute("href")).toBe("https://example.com/details");
    expect(root.querySelector("a > [data-markdown-image]")).not.toBeNull();
  });

  it("keeps HTTP links external rather than classifying them as files", () => {
    const html = renderMarkdownHtml("[docs](https://example.com/file.ts:42)");
    const root = document.createElement("div");
    root.innerHTML = html;
    const link = root.querySelector("a");

    expect(link?.getAttribute("href")).toBe("https://example.com/file.ts:42");
    expect(link?.hasAttribute("data-file-path")).toBe(false);
  });

  it("turns inline code with image and pdf extensions into a file link", () => {
    const html = renderMarkdownHtml("see `photo.jpg` and `report.pdf:3`");
    const root = document.createElement("div");
    root.innerHTML = html;
    const links = root.querySelectorAll("a.file-link");

    expect(links).toHaveLength(2);
    expect(links[0]?.getAttribute("data-file-path")).toBe("photo.jpg");
    expect(links[1]?.getAttribute("data-file-path")).toBe("report.pdf");
    expect(links[1]?.getAttribute("data-file-line")).toBe("3");
  });

  it("does not turn inline code with an unknown extension into a file link", () => {
    const html = renderMarkdownHtml("`data.bin:42` and `archive.zip`");
    const root = document.createElement("div");
    root.innerHTML = html;

    expect(root.querySelector("a.file-link")).toBeNull();
    expect(root.querySelectorAll("code")).toHaveLength(2);
  });

  it("turns inline code with known text-file extensions and common base names into file links", () => {
    const html = renderMarkdownHtml("`Makefile:10` `LICENSE` `main.tex:15` `config.yaml` `src/utils.py`");
    const root = document.createElement("div");
    root.innerHTML = html;
    const links = root.querySelectorAll("a.file-link");

    expect(links).toHaveLength(5);
    expect(links[0]?.getAttribute("data-file-line")).toBe("10");
    expect(links[1]?.getAttribute("data-file-path")).toBe("LICENSE");
    expect(links[2]?.getAttribute("data-file-line")).toBe("15");
    expect(links[3]?.getAttribute("data-file-path")).toBe("config.yaml");
    expect(links[4]?.getAttribute("data-file-path")).toBe("src/utils.py");
  });

  it("still treats Markdown links as links regardless of extension", () => {
    const html = renderMarkdownHtml("[data](data.bin) [src](src/file.unknown)");
    const root = document.createElement("div");
    root.innerHTML = html;
    const links = root.querySelectorAll("a");

    expect(links).toHaveLength(2);
    expect(links[0]?.getAttribute("data-file-path")).toBe("data.bin");
    expect(links[1]?.getAttribute("data-file-path")).toBe("src/file.unknown");
  });

  it.each([
    ["title", `[a]: /u "${"x\n".repeat(150_000)}`],
    ["label", `[${"x\n".repeat(150_000)}`],
  ])("renders a never-closed link reference %s in linear time", (_part, source) => {
    // markdown-it before 14.3.3 was quadratic here (GHSA-gfr2-rv44-r23c): this 300 KB
    // input blocked the Webview for many seconds on every streamed re-render. Linear
    // rendering takes a fraction of a second, so the bound has a wide margin both ways.
    const started = performance.now();
    renderMarkdownHtml(source);
    expect(performance.now() - started).toBeLessThan(2_500);
  });
});

describe("parseFileReference", () => {
  it.each([
    ["src/file.ts", { path: "src/file.ts" }],
    ["src/file.ts:42", { path: "src/file.ts", line: 42 }],
    ["src/file.ts:42:5", { path: "src/file.ts", line: 42, column: 5 }],
    ["src/file.ts:5-10", { path: "src/file.ts", line: 5, endLine: 10 }],
    ["src/file.ts#L12", { path: "src/file.ts", line: 12 }],
    ["src/file.ts#L12-L14", { path: "src/file.ts", line: 12, endLine: 14 }],
    ["/home/user/.bashrc", { path: "/home/user/.bashrc" }],
    ["C:\\work\\file.ts:7:2", { path: "C:\\work\\file.ts", line: 7, column: 2 }],
    ["README.md", { path: "README.md" }],
    ["Makefile", { path: "Makefile" }],
    ["LICENSE", { path: "LICENSE" }],
    [".env.local", { path: ".env.local" }],
    ["paper.bib", { path: "paper.bib" }],
    ["photo.jpg", { path: "photo.jpg" }],
    ["scan.jpeg", { path: "scan.jpeg" }],
    ["diagram.png", { path: "diagram.png" }],
    ["logo.svg", { path: "logo.svg" }],
    ["preview.webp", { path: "preview.webp" }],
    ["report.pdf:3", { path: "report.pdf", line: 3 }],
  ])("parses %s", (source, expected) => {
    expect(parseFileReference(source)).toEqual(expected);
  });

  it.each([
    "plain text",
    "const value = 42",
    "a / b",
    "package/name",
    "1.2.3",
    "https://example.com/file.ts",
    "file.ts:0",
    "file.ts:10-5",
    "file.ts#L10-L5",
    "data.bin",
    "archive.zip",
    "src/file.unknown",
    "/etc/hosts",
  ])(
    "does not classify %s as a file reference",
    (source) => {
      expect(parseFileReference(source)).toBeNull();
    },
  );
});

describe("sanitizeMermaidSvg", () => {
  it("keeps a simple svg root", () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>`;
    const cleaned = sanitizeMermaidSvg(svg);
    expect(cleaned).toContain("<svg");
    expect(cleaned).toContain("circle");
  });

  it("keeps non-breaking spaces in otherwise safe Mermaid SVG", () => {
    expect(sanitizeMermaidSvg('<svg xmlns="http://www.w3.org/2000/svg"><text>a b</text></svg>'))
      .toContain("a&nbsp;b");
  });

  it("removes implicit remote image loads from Mermaid SVG", () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://example.com/tracker.png"/><a href="https://example.com/docs"><text>Docs</text></a></svg>';
    const cleaned = sanitizeMermaidSvg(svg);

    expect(cleaned).not.toContain("tracker.png");
    expect(cleaned).toContain("https://example.com/docs");
  });

  it("removes every implicit resource attribute but keeps inline data and fragments", () => {
    const pixel = "data:image/png;base64,iVBORw0KGgo=";
    const svg = [
      '<svg xmlns="http://www.w3.org/2000/svg">',
      `<image href="${pixel}"/><text><textPath href="#curve">Along</textPath></text>`,
      '<a href="https://example.com/docs" ping="https://example.com/ping"><text>Docs</text></a>',
      '<foreignObject><div xmlns="http://www.w3.org/1999/xhtml">',
      '<img src="https://example.com/label.png" srcset="https://example.com/label-2x.png 2x" alt="label">',
      '<video poster="https://example.com/poster.png"></video>',
      '</div></foreignObject>',
      '</svg>',
    ].join("");
    const cleaned = sanitizeMermaidSvg(svg) ?? "";

    expect(cleaned).toContain(pixel);
    expect(cleaned).toContain('href="#curve"');
    expect(cleaned).toContain('href="https://example.com/docs"');
    for (const leaked of ["ping", "label.png", "label-2x.png", "poster.png"]) expect(cleaned).not.toContain(leaked);
  });

  it("neutralizes external CSS resources and keeps same-document references", () => {
    const svg = [
      '<svg xmlns="http://www.w3.org/2000/svg">',
      "<style>",
      '@import url("https://example.com/theme.css");',
      '@import "https://example.com/plain.css";',
      "#d .marker{marker-end:url(#arrowhead);fill:url( '#gradient' )}",
      "#d .node rect{background-image:url(https://example.com/sheet.png);cursor:URL( \"https://example.com/cursor.cur\" ),auto}",
      '#d .label{background:image-set("https://example.com/set.png" 1x);color:red}',
      "</style>",
      '<rect style="background-image: url(https://example.com/inline.png); stroke: blue" fill="url(#gradient)" filter="url(https://example.com/filter.svg#blur)"/>',
      '</svg>',
    ].join("");
    const cleaned = sanitizeMermaidSvg(svg) ?? "";

    expect(cleaned).not.toContain("example.com");
    expect(cleaned).not.toContain("@import");
    expect(cleaned).toContain("marker-end:url(#arrowhead)");
    expect(cleaned).toContain("fill:url( '#gradient' )");
    expect(cleaned).toContain('fill="url(#gradient)"');
    expect(cleaned).toContain("color:red");
    expect(cleaned).toContain("stroke: blue");
  });

  it("fails closed when a stylesheet hides a resource behind escapes or comments", () => {
    const sheet = (css: string): string => `<svg xmlns="http://www.w3.org/2000/svg"><style>${css}</style><rect/></svg>`;

    expect(sanitizeMermaidSvg(sheet("#d rect{background:u\\72l(https://example.com/escaped.png)}"))).toBeNull();
    expect(sanitizeMermaidSvg(sheet("#d rect{background:ur/**/l(https://example.com/commented.png)}"))).toBeNull();
    expect(sanitizeMermaidSvg(sheet("@\\69mport 'https://example.com/escaped.css';"))).toBeNull();

    const attribute = sanitizeMermaidSvg(
      '<svg xmlns="http://www.w3.org/2000/svg"><rect style="background:u\\72l(https://example.com/escaped.png)" width="2"/></svg>',
    ) ?? "";
    expect(attribute).not.toContain("example.com");
    expect(attribute).toContain('width="2"');
  });

  it("cannot be made to assemble markup by editing a label style sheet", () => {
    // Removing `@import …;` from an HTML-namespace <style> used to join "<" and
    // "/style>" into an end tag, releasing the text after it as live, unsanitized markup.
    const svg = [
      '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject width="10" height="10">',
      '<div xmlns="http://www.w3.org/1999/xhtml"><span>label</span>',
      '<style><@import ;/style><@import ;img src="https://example.com/x.png" onerror="alert(1)"></style>',
      '</div></foreignObject></svg>',
    ].join("");
    const cleaned = sanitizeMermaidSvg(svg);

    const host = document.createElement("div");
    host.innerHTML = cleaned ?? "";
    expect(host.querySelector("img")).toBeNull();
    expect(host.querySelector("[onerror]")).toBeNull();
    expect(host.querySelector("foreignObject style")).toBeNull();
    if (cleaned !== null) expect(cleaned).toContain("label");
  });

  it("drops URL lists and beacon targets whatever their first entry is", () => {
    const svg = [
      '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div xmlns="http://www.w3.org/1999/xhtml">',
      '<img src="data:image/png;base64,iVBORw0KGgo=" srcset="#a 1x, https://example.com/img-2x.png 2x">',
      '<picture><source srcset="data:image/png;base64,AA== 1x, https://example.com/source-2x.png 2x"></picture>',
      '<a href="https://example.com/docs" ping="#a https://example.com/beacon">docs</a>',
      '</div></foreignObject></svg>',
    ].join("");
    const cleaned = sanitizeMermaidSvg(svg) ?? "";

    for (const leaked of ["srcset", "ping", "img-2x.png", "source-2x.png", "beacon"]) expect(cleaned).not.toContain(leaked);
    expect(cleaned).toContain('src="data:image/png;base64,iVBORw0KGgo="');
    expect(cleaned).toContain('href="https://example.com/docs"');
  });

  it.each([
    ["whitespace inside url()", (size: number) => `background:url(${" ".repeat(size)}x)`],
    ["unterminated comments", (size: number) => "/* ".repeat(size / 3)],
    ["repeated url(", (size: number) => "url(".repeat(size / 4)],
  ])("sanitizes a style with %s in linear time", (_shape, make) => {
    // Mermaid passes label styles through unchanged, up to its 50 000 character limit.
    // Quadratic patterns took one to two seconds here; linear ones take milliseconds.
    const svg = `<svg xmlns="http://www.w3.org/2000/svg"><rect style="${make(48_000)}" width="2"/></svg>`;
    const started = performance.now();
    sanitizeMermaidSvg(svg);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it("keeps Mermaid label content inside foreignObject", () => {
    const svg = [
      '<svg xmlns="http://www.w3.org/2000/svg">',
      '<foreignObject><div xmlns="http://www.w3.org/1999/xhtml" class="labelBkg">',
      '<span class="nodeLabel"><p>User prompt</p></span>',
      '</div></foreignObject>',
      '</svg>',
    ].join("");
    const cleaned = sanitizeMermaidSvg(svg);

    expect(cleaned).toContain("nodeLabel");
    expect(cleaned).toContain("User prompt");
    expect(cleaned).toContain("<p>");
  });

  it("strips hostile markup inside foreignObject while keeping label text", () => {
    const svg = [
      '<svg xmlns="http://www.w3.org/2000/svg">',
      '<foreignObject><div xmlns="http://www.w3.org/1999/xhtml">',
      '<span class="nodeLabel"><p onclick="alert(1)">Bad</p><script>alert(2)<\\/script></span>',
      '</div></foreignObject>',
      '</svg>',
    ].join("");
    const cleaned = sanitizeMermaidSvg(svg);

    expect(cleaned).not.toContain("onclick");
    expect(cleaned).not.toContain("<script");
    expect(cleaned).toContain("Bad");
  });

  it("fails closed on non-svg payload", () => {
    expect(sanitizeMermaidSvg("<div onclick=\"alert(1)\">x</div>")).toBeNull();
    expect(sanitizeMermaidSvg("")).toBeNull();
  });
});

describe("absoluteFileReferencePath", () => {
  it("resolves relative references against the session cwd", () => {
    expect(absoluteFileReferencePath("src/a.ts", "C:\\repo")).toBe("C:\\repo\\src\\a.ts");
    expect(absoluteFileReferencePath("src/a.ts", "/home/user/repo")).toBe("/home/user/repo/src/a.ts");
  });

  it("normalizes dot segments", () => {
    expect(absoluteFileReferencePath("../b.ts", "C:\\repo\\src")).toBe("C:\\repo\\b.ts");
  });

  it("resolves against a UNC share without traversing above the share root", () => {
    expect(absoluteFileReferencePath("src/a.ts", "\\\\server\\share")).toBe("\\\\server\\share\\src\\a.ts");
    expect(absoluteFileReferencePath("../../a.ts", "\\\\server\\share\\src")).toBe("\\\\server\\share\\a.ts");
  });

  it("preserves literal backslashes in POSIX filenames", () => {
    expect(absoluteFileReferencePath("src\\a.ts", "/home/user/repo")).toBe("/home/user/repo/src\\a.ts");
  });

  it("leaves the reference as written without a usable cwd", () => {
    expect(absoluteFileReferencePath("src/a.ts", undefined)).toBe("src/a.ts");
    expect(absoluteFileReferencePath("src/a.ts", "relative-cwd")).toBe("src/a.ts");
  });
});
