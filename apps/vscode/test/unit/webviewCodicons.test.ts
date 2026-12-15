import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";

const builtinIcons = readFileSync(resolve(import.meta.dirname, "../../src/webview/webviewCodicons.css"), "utf8");
const vendorIcons = readFileSync(resolve(import.meta.dirname, "../../node_modules/@vscode/codicons/dist/codicon.css"), "utf8");

function codepoints(css: string): Map<string, string> {
  const icons = new Map<string, string>();
  for (const block of css.matchAll(/([^{}]+)\{\s*content:\s*"([\\\da-f]+)"\s*;?\s*\}/g)) {
    for (const icon of (block[1] ?? "").matchAll(/\.codicon-([\w-]+)::?before/g)) {
      icons.set(icon[1]!, block[2]!);
    }
  }
  return icons;
}

it("keeps upstream glyphs for built-in and dynamically composed webview icon names", () => {
  const packaged = codepoints(builtinIcons);
  const upstream = codepoints(vendorIcons);
  expect(upstream.size).toBeGreaterThan(packaged.size);
  expect(packaged.size).toBeGreaterThan(40);
  const roots = ["../../src/webview", "../../../pi-client/src/ui"];
  const names = new Set(["chevron-up", "chevron-down", "chevron-right", "collapse-all", "expand-all", "info", "screen-normal", "screen-full", "tools", "gear", "sync", "loading"]);
  for (const relative of roots) {
    const root = resolve(import.meta.dirname, relative);
    for (const file of readdirSync(root, { recursive: true, encoding: "utf8" }).filter((name) => /\.(ts|svelte)$/.test(name))) {
      const source = readFileSync(resolve(root, file), "utf8");
      for (const icon of source.matchAll(/\bcodicon-([a-z0-9-]+)\b/g)) {
        if (upstream.has(icon[1]!)) names.add(icon[1]!);
      }
    }
  }
  for (const name of names) {
    expect(upstream.get(name), name).toBeDefined();
    expect(packaged.get(name), name).toBe(upstream.get(name));
  }
});
