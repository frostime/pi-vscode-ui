import { describe, expect, it } from "vitest";

import { filePreviewKind, preferFilePreviewForLink } from "../../src/shared/files/filePreview.js";

describe("artifact preview link policy", () => {
  it.each([
    ["./report.HTML", "html"],
    ["report.htm", "html"],
    ["figures\\map.svg", "svg"],
    ["poster.JPG", "image"],
    ["screen.png", "image"],
    ["icon.webp", "image"],
    ["report.html.txt", undefined],
    ["server.js", undefined],
    ["folder.svg/", undefined],
    ["report.pdf", undefined],
  ])("classifies %s", (path, expected) => {
    expect(filePreviewKind(path)).toBe(expected);
  });

  it("uses the host default until the user chooses a mode", () => {
    expect(preferFilePreviewForLink("hostDefault", true)).toBe(true);
    expect(preferFilePreviewForLink("hostDefault", false)).toBe(false);
    expect(preferFilePreviewForLink("native", true)).toBe(false);
    expect(preferFilePreviewForLink("preview", false)).toBe(true);
  });

  it("leaves an explicit source location on the normal navigation path", () => {
    expect(preferFilePreviewForLink("preview", true, 10)).toBe(false);
  });
});
