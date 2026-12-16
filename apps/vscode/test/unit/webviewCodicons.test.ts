import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { parse, type AST } from "svelte/compiler";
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

type IconExpression = AST.ExpressionTag["expression"];

function literalIconNames(expression: IconExpression): string[] | undefined {
  if (expression.type === "Literal" && typeof expression.value === "string") {
    return [expression.value];
  }
  if (expression.type !== "ConditionalExpression") return undefined;
  const yes = literalIconNames(expression.consequent);
  const no = literalIconNames(expression.alternate);
  return yes && no ? [...yes, ...no] : undefined;
}

function collectIconButtonNames(source: string, file: string): string[] {
  const root = parse(source, { modern: true });
  const componentNames = new Set<string>();
  for (const statement of root.instance?.content.body ?? []) {
    if (statement.type !== "ImportDeclaration" || typeof statement.source.value !== "string"
      || !statement.source.value.endsWith("/IconButton.svelte")) continue;
    for (const specifier of statement.specifiers) {
      if (specifier.type === "ImportDefaultSpecifier") componentNames.add(specifier.local.name);
    }
  }
  if (!componentNames.size) return [];

  const icons: string[] = [];
  function visit(node: unknown): void {
    if (!node || typeof node !== "object") return;
    if ("type" in node && node.type === "Component") {
      const component = node as AST.Component;
      if (componentNames.has(component.name)) {
        const attribute = component.attributes.find((attribute) => attribute.type === "Attribute" && attribute.name === "icon");
        const value = attribute?.type === "Attribute" ? attribute.value : undefined;
        const part = Array.isArray(value) ? value.length === 1 ? value[0] : undefined : value;
        const names = part && typeof part === "object" && (part.type === "Text"
          ? [part.data]
          : literalIconNames(part.expression));
        if (!names) {
          const line = source.slice(0, component.start).split("\n").length;
          throw new Error(file + ":" + line + ": IconButton icon is not a literal or a conditional of literals; declare its runtime choices in this test.");
        }
        icons.push(...names);
      }
    }
    for (const child of Object.values(node as Record<string, unknown>)) visit(child);
  }
  visit(root.fragment);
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
      if (file.endsWith(".svelte") && source.includes("IconButton.svelte")) {
        for (const icon of collectIconButtonNames(source, file)) names.add(icon);
      }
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
