import { writable } from "svelte/store";

import type { SessionContextInspectResult } from "$shared/model/sessionContextModel";

import { postToHost } from "../../bridge/hostBridge";
import { createId } from "../../utils/createId";

interface PendingContextRequest {
  sessionId: string;
  resolve(result: SessionContextInspectResult): void;
  timer: ReturnType<typeof setTimeout>;
}

const CONTEXT_INSPECT_TIMEOUT_MS = 15_000;
const pending = new Map<string, PendingContextRequest>();

export const contextInspectorSessionId = writable<string | null>(null);

export function openContextInspector(sessionId: string): void {
  contextInspectorSessionId.set(sessionId);
}

export function closeContextInspector(): void {
  contextInspectorSessionId.set(null);
}

export function requestSessionContext(
  sessionId: string,
): { requestId: string; promise: Promise<SessionContextInspectResult>; cancel(): void } {
  const requestId = createId("context-inspect");
  const promise = new Promise<SessionContextInspectResult>((resolve) => {
    const timer = setTimeout(
      () => finish(requestId, { ok: false, error: "Timed out while reading session context from Pi." }),
      CONTEXT_INSPECT_TIMEOUT_MS,
    );
    pending.set(requestId, { sessionId, resolve, timer });
    postToHost({ type: "inspectSessionContext", requestId, sessionId });
  });
  return {
    requestId,
    promise,
    cancel: () => {
      const request = pending.get(requestId);
      if (!request) return;
      pending.delete(requestId);
      clearTimeout(request.timer);
    },
  };
}

export function deliverSessionContextResult(
  requestId: string,
  sessionId: string,
  result: SessionContextInspectResult,
): void {
  const request = pending.get(requestId);
  if (!request || request.sessionId !== sessionId) return;
  finish(requestId, result);
}

function finish(requestId: string, result: SessionContextInspectResult): void {
  const request = pending.get(requestId);
  if (!request) return;
  pending.delete(requestId);
  clearTimeout(request.timer);
  request.resolve(result);
}
