import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { embedArtifactSiblingAssets, PreviewAssetLimitError } from "../../src/host/bridge/embedArtifactSiblingAssets.js";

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

  it("rejects oversized assets both before reading and after a size change", async () => {
    const page = join(dir, "index.html");
    const html = '<link rel="stylesheet" href="style.css">';
    const style = join(dir, "style.css");
    const oversized = new Uint8Array(4 * 1024 * 1024 + 1);
    const read = vi.fn(() => Promise.resolve(oversized));
    await writeFile(style, oversized);
    await expect(embedArtifactSiblingAssets(html, page, read)).rejects.toThrow(PreviewAssetLimitError);
    expect(read).not.toHaveBeenCalled();

    await writeFile(style, "body {}");
    await expect(embedArtifactSiblingAssets(html, page, read)).rejects.toThrow(PreviewAssetLimitError);
    expect(read).toHaveBeenCalledOnce();
  });

  it("charges the encoded size of every occurrence, even for a cached script", async () => {
    await writeFile(join(dir, "app.js"), new Uint8Array(3 * 1024 * 1024));
    const html = '<script src="app.js"></script>'.repeat(2);
    const read = vi.fn((path: string) => readFile(path));
    await expect(embedArtifactSiblingAssets(html, join(dir, "index.html"), read)).rejects.toThrow(PreviewAssetLimitError);
    expect(read).toHaveBeenCalledOnce();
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
