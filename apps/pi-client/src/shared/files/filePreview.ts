import type { ClientUiCapabilities } from "../model/clientUiCapabilities.js";
import { isAllowedFileReferencePath } from "./fileReferences.js";

export type FilePreviewKind = "html" | "svg" | "image" | "text";
export type FileLinkOpenMode = "hostDefault" | "native" | "preview";
export type FilePreviewDestination = "image" | "text" | "tab";

const DOCUMENT_NAMES = new Set(["authors", "changelog", "code_of_conduct", "contributing", "copying", "license", "readme", "security"]);

/** Desktop's menu and native opener must agree. Never send scripts to an executing file association. */
export function usesDefaultApp(path: string, line?: number): boolean {
  const name = path.split(/[\\/]/).at(-1)!.toLowerCase();
  if (/\.(?:html?|svg)$/.test(name)) return line === undefined;
  return DOCUMENT_NAMES.has(name) || /\.(?:md|pdf|png|jpe?g|rst|txt|webp)$/.test(name);
}

/** A presentation hint only. The host validates the real target again before reading. */
export function filePreviewKind(path: string): FilePreviewKind | undefined {
  if (!isAllowedFileReferencePath(path)) return undefined;
  const name = path.split(/[\\/]/).at(-1)!.toLowerCase();
  if (name.startsWith(".") || name.endsWith(".pdf")) return undefined;
  if (/\.html?$/.test(name)) return "html";
  if (name.endsWith(".svg")) return "svg";
  if (/\.(?:png|jpe?g|webp)$/.test(name)) return "image";
  return "text";
}

export function filePreviewDestination(path: string, capabilities: ClientUiCapabilities): FilePreviewDestination | undefined {
  const kind = filePreviewKind(path);
  if (capabilities.filePreviewOverlay) {
    if (kind === "text") return "text";
    if (kind === "image" || kind === "svg") return "image";
  }
  if (capabilities.filePreviewTab && (kind === "html" || kind === "svg")) return "tab";
  return undefined;
}

export function preferFilePreviewForLink(
  mode: FileLinkOpenMode,
  destination: FilePreviewDestination,
  line?: number,
): boolean {
  // A rendered document can't show a source location. A read-only text view can.
  if (line !== undefined && destination !== "text") return false;
  return mode === "preview" || (mode === "hostDefault" && destination !== "tab");
}
