import { writable } from "svelte/store";

import type { SourcePreviewResult } from "$shared/bridge/hostToWebview";
import type { FileReference } from "$shared/files/fileReferences";

export interface SourcePreviewTarget {
  kind: "text";
  sessionId: string;
  reference: FileReference;
  requestId: string;
  result?: SourcePreviewResult;
}

type FilePreviewTarget = SourcePreviewTarget | { kind: "image"; sessionId: string; path: string };
export const filePreviewTarget = writable<FilePreviewTarget | null>(null);
