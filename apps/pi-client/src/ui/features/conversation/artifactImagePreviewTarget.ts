import { writable } from "svelte/store";

export const artifactImagePreviewTarget = writable<{ sessionId: string; path: string } | null>(null);
