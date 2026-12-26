import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { readSourcePreview } from "../../src/host/bridge/readSourcePreview.js";

it("rejects binary, malformed, unsupported and oversized source files without returning partial contents", async ({ onTestFinished }) => {
  const cwd = await mkdtemp(join(tmpdir(), "frostpi-source-"));
  onTestFinished(() => rm(cwd, { recursive: true, force: true }));
  const examples = [
    ["binary.ts", Buffer.from([65, 0, 66])],
    ["invalid.txt", Buffer.from([0xff])],
    ["page.html", "<script>alert(1)</script>"],
    ["large.log", "x".repeat(1024 * 1024 + 1)],
  ] as const;
  for (const [path, data] of examples) {
    await writeFile(join(cwd, path), data);
    const result = await readSourcePreview(path, cwd);
    expect(result.ok).toBe(false);
    expect(result).not.toHaveProperty("text");
  }
});
