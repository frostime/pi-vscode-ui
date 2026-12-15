import { describe, expect, it } from "vitest";

import { artifactPreviewKind, preferArtifactPreviewForLink } from "../../src/shared/files/artifactPreview.js";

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
    expect(artifactPreviewKind(path)).toBe(expected);
  });

  it("uses the host default until the user chooses a mode", () => {
    expect(preferArtifactPreviewForLink("hostDefault", true)).toBe(true);
    expect(preferArtifactPreviewForLink("hostDefault", false)).toBe(false);
    expect(preferArtifactPreviewForLink("native", true)).toBe(false);
    expect(preferArtifactPreviewForLink("preview", false)).toBe(true);
  });

  it("leaves an explicit source location on the normal navigation path", () => {
    expect(preferArtifactPreviewForLink("preview", true, 10)).toBe(false);
  });
});
