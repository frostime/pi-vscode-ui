import { describe, expect, it } from "vitest";

import { filePreviewKind, preferFilePreviewForLink } from "../../src/shared/files/filePreview.js";

describe("file preview link policy", () => {
  it.each([
    ["./report.HTML", "html"],
    ["report.htm", "html"],
    ["figures\\map.svg", "svg"],
    ["poster.JPG", "image"],
    ["screen.png", "image"],
    ["icon.webp", "image"],
    ["report.html.txt", "text"],
    ["server.js", "text"],
    ["Makefile", "text"],
    ["README.md", "text"],
    [".env", undefined],
    ["file.exe", undefined],
    ["folder.svg/", undefined],
    ["report.pdf", undefined],
  ])("classifies %s", (path, expected) => {
    expect(filePreviewKind(path)).toBe(expected);
  });

  it("uses the host default until the user chooses a mode", () => {
    expect(preferFilePreviewForLink("hostDefault", "image")).toBe(true);
    expect(preferFilePreviewForLink("hostDefault", "tab")).toBe(false);
    expect(preferFilePreviewForLink("native", "text")).toBe(false);
    expect(preferFilePreviewForLink("preview", "tab")).toBe(true);
  });

  it("only previews a source location in a text viewer", () => {
    expect(preferFilePreviewForLink("preview", "tab", 10)).toBe(false);
    expect(preferFilePreviewForLink("hostDefault", "image", 10)).toBe(false);
    expect(preferFilePreviewForLink("hostDefault", "text", 10)).toBe(true);
  });
});
