export type FilePreviewKind = "html" | "svg" | "image";
export type FileLinkOpenMode = "hostDefault" | "native" | "preview";

/** A presentation hint only. The host validates the real target again before reading. */
export function filePreviewKind(path: string): FilePreviewKind | undefined {
  const extension = /\.([a-z]+)$/i.exec(path)?.[1]?.toLowerCase();
  switch (extension) {
    case "html":
    case "htm":
      return "html";
    case "svg":
      return "svg";
    case "png":
    case "jpg":
    case "jpeg":
    case "webp":
      return "image";
    default:
      return undefined;
  }
}

/** Whether an ordinary click should preview an eligible file link. Source line references remain navigation. */
export function preferFilePreviewForLink(
  mode: FileLinkOpenMode,
  hostPrefersPreview: boolean,
  line?: number,
): boolean {
  return line === undefined && (mode === "preview" || (mode === "hostDefault" && hostPrefersPreview));
}
