import { createReadStream } from "node:fs";
import { buffer } from "node:stream/consumers";

import type { SourcePreviewResult } from "../../shared/bridge/hostToWebview.js";
import { resolveArtifactPreviewFile } from "./resolveArtifactPreviewFile.js";

// Even a worst-case JSON-escaped string stays below Desktop's 32 MiB wire limit.
const MAX_SOURCE_BYTES = 1024 * 1024;

export async function readSourcePreview(source: string, cwd: string): Promise<SourcePreviewResult> {
  let data: Buffer;
  try {
    const { path } = await resolveArtifactPreviewFile(source, cwd, ["text"]);
    // Inclusive end: read one extra byte to distinguish a full file from a truncated preview.
    data = await buffer(createReadStream(path, { end: MAX_SOURCE_BYTES }));
  } catch {
    return { ok: false, error: "Could not read this file. Check its path and permissions." };
  }
  if (data.length > MAX_SOURCE_BYTES) return { ok: false, error: "This file exceeds the 1 MiB text preview limit." };
  const unsupported = { ok: false, error: "Only UTF-8 text files can be previewed." } as const;
  if (data.includes(0)) return unsupported;
  try {
    return { ok: true, text: new TextDecoder("utf-8", { fatal: true }).decode(data) };
  } catch {
    return unsupported;
  }
}
