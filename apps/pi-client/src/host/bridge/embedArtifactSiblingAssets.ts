import { realpath, stat } from "node:fs/promises";
import { dirname, join, relative } from "node:path";

import { html, parse, serialize, type DefaultTreeAdapterTypes } from "parse5";

/**
 * Bundles just the classic script and stylesheet tags explicitly referring to
 * ordinary sibling files. No directory is exposed to the preview document.
 */
export async function embedArtifactSiblingAssets(
  html: string,
  documentPath: string,
  read: (path: string) => PromiseLike<Uint8Array>,
): Promise<string> {
  const tree = parse(html);
  const dir = dirname(documentPath);
  const pending = new Map<string, Promise<string | undefined>>();
  let changed = false;

  for (const element of elements(tree)) {
    const target = assetTarget(element);
    if (!target) continue;
    const name = siblingName(target.attribute.value, target.extension);
    if (!name) continue;
    const path = join(dir, name);
    let encoded = pending.get(path);
    if (!encoded) {
      encoded = readSibling(dir, path, target.extension, read);
      pending.set(path, encoded);
    }
    const data = await encoded;
    if (data === undefined) continue;
    target.attribute.value = `data:${target.extension === ".js" ? "text/javascript" : "text/css"};charset=utf-8;base64,${data}`;
    changed = true;
  }
  return changed ? serialize(tree) : html;
}

function* elements(root: DefaultTreeAdapterTypes.ParentNode): Generator<DefaultTreeAdapterTypes.Element> {
  for (const child of root.childNodes) {
    if (!("tagName" in child) || child.namespaceURI !== html.NS.HTML) continue;
    yield child;
    yield* elements(child);
  }
}

function assetTarget(element: DefaultTreeAdapterTypes.Element) {
  const get = (name: string) => element.attrs.find((entry) => entry.name === name);
  if (element.tagName === "script") {
    const type = get("type")?.value.trim().toLowerCase();
    const attribute = get("src");
    if (attribute && (!type || type === "text/javascript" || type === "application/javascript")) {
      return { attribute, extension: ".js" } as const;
    }
  }
  if (element.tagName === "link") {
    const rel = get("rel")?.value.toLowerCase().trim().split(/\s+/);
    const attribute = get("href");
    if (attribute && rel?.includes("stylesheet")) return { attribute, extension: ".css" } as const;
  }
  return undefined;
}

function siblingName(source: string, extension: string): string | undefined {
  if (source.includes("?") || source.includes("#")) return undefined;
  try {
    const name = decodeURIComponent(source.trim().replace(/^\.\//, ""));
    if (!name || name.startsWith(".") || /[<>:"/\\|?*]/.test(name)
      || [...name].some((character) => character.charCodeAt(0) < 32)
      || !name.toLowerCase().endsWith(extension)) return undefined;
    return name;
  } catch {
    return undefined;
  }
}

async function readSibling(
  dir: string,
  path: string,
  extension: string,
  read: (path: string) => PromiseLike<Uint8Array>,
): Promise<string | undefined> {
  try {
    const resolved = await realpath(path);
    if (relative(dir, dirname(resolved)) !== "" || !resolved.toLowerCase().endsWith(extension)
      || !(await stat(resolved)).isFile()) return undefined;
    return Buffer.from(await read(resolved)).toString("base64");
  } catch {
    // A missing optional asset does not make the rest of the preview unreadable.
    return undefined;
  }
}
