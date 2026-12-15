import { realpath, stat } from "node:fs/promises";
import { posix, win32 } from "node:path";

import { artifactPreviewKind, type ArtifactPreviewKind } from "../../shared/files/artifactPreview.js";

const URI_SCHEME = /^[a-z][a-z\d+.-]*:/i;
const WINDOWS_DRIVE_PATH = /^[a-z]:[\\/]/i;

export class InvalidArtifactPathError extends Error {
  constructor() {
    super("This path is not supported for preview.");
  }
}

/** Preview obtains exactly one ordinary local file, never a URL or a best-effort workspace match. */
export async function resolveArtifactPreviewFile(
  source: string,
  sessionCwd: string,
  kinds: readonly ArtifactPreviewKind[],
): Promise<{ path: string; kind: ArtifactPreviewKind }> {
  const kind = artifactPreviewKind(source);
  const paths = process.platform === "win32" ? win32 : posix;
  if (!kind || !kinds.includes(kind) || !source.trim() || /[\0\r\n]/.test(source)
    || (URI_SCHEME.test(source) && !(paths === win32 && WINDOWS_DRIVE_PATH.test(source)))
    || (paths === win32 && source.replace(/^[a-z]:/i, "").includes(":"))
    || (!paths.isAbsolute(source) && !paths.isAbsolute(sessionCwd))) {
    throw new InvalidArtifactPathError();
  }
  const requestedPath = paths.resolve(sessionCwd, source);
  if (paths === win32 && /^[\\/]{2}/.test(requestedPath)) throw new InvalidArtifactPathError();

  const path = await realpath(requestedPath);
  if ((paths === win32 && /^[\\/]{2}/.test(path)) || artifactPreviewKind(path) !== kind) {
    throw new InvalidArtifactPathError();
  }
  if (!(await stat(path)).isFile()) throw new InvalidArtifactPathError();
  return { path, kind };
}
