import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { embedArtifactSiblingAssets } from "../../src/host/bridge/embedArtifactSiblingAssets.js";

describe("ordinary sibling resources in a preview", () => {
  let dir: string;
  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "frostpi-preview-")); });
  afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

  it("loads a classic script and stylesheet from disk and re-reads them after an edit", async () => {
    const script = join(dir, "app.js");
    await writeFile(script, "document.title = 'first';");
    await writeFile(join(dir, "style.css"), "body { color: red; }");
    const document = '<!doctype html><link href="./style.css" rel="stylesheet"><script src="app.js"></script>';
    const encode = (value: string) => Buffer.from(value).toString("base64");

    const first = await embedArtifactSiblingAssets(document, join(dir, "index.html"), readFile);
    expect(first).toContain(`src="data:text/javascript;charset=utf-8;base64,${encode("document.title = 'first';")}"`);
    expect(first).toContain(`href="data:text/css;charset=utf-8;base64,${encode("body { color: red; }")}"`);

    await writeFile(script, "document.title = 'updated';");
    const next = await embedArtifactSiblingAssets(document, join(dir, "index.html"), readFile);
    expect(next).toContain(encode("document.title = 'updated';"));
    expect(next).not.toContain(encode("document.title = 'first';"));
  });

  it("does not read modules, other directories, or remote resources", async () => {
    const read = vi.fn((path: string) => readFile(path));
    const html = [
      '<script src="./esm.js" type="module"></script>',
      '<link href="nested/style.css" rel="stylesheet">',
      '<script src="https://example.com/script.js"></script>',
      '<img src="diagram.svg">',
    ].join("");
    expect(await embedArtifactSiblingAssets(html, join(dir, "index.html"), read)).toBe(html);
    expect(read).not.toHaveBeenCalled();
  });
});
