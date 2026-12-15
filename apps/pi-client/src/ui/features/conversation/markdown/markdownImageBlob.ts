import { sanitizeMarkdownSvg } from "./sanitizeMarkdownSvg";

export const UNSUPPORTED_IMAGE_TYPE = "Unsupported image type. Supported: PNG, JPEG, WebP, GIF, AVIF, BMP, SVG.";

export function decodeImageBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

/** The inline and explicit preview paths use the same browser-only SVG sanitization. */
export function markdownImageBlob(mimeType: string, bytes: Uint8Array):
  | { ok: true; blob: Blob; removedScripts: boolean }
  | { ok: false; error: string } {
  if (mimeType === "image/svg+xml") {
    const result = sanitizeMarkdownSvg(new TextDecoder().decode(bytes));
    return result.ok
      ? { ok: true, blob: new Blob([result.svg], { type: mimeType }), removedScripts: result.removedScripts }
      : { ok: false, error: "Unable to parse SVG" };
  }
  if (["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif", "image/bmp"].includes(mimeType)) {
    return { ok: true, blob: new Blob([Uint8Array.from(bytes).buffer], { type: mimeType }), removedScripts: false };
  }
  return { ok: false, error: UNSUPPORTED_IMAGE_TYPE };
}
