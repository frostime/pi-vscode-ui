import { get, readonly, writable } from "svelte/store";

import type { HostToWebviewMessage } from "$shared/bridge/hostToWebview";
import type { ConversationMessageView } from "$shared/model/conversationModel";
import type { SessionViewModel } from "$shared/model/sessionViewModel";

import { postToHost } from "../../bridge/hostBridge";
import { showToast } from "../../state/sessionViewStore.svelte";
import { createId } from "../../utils/createId";

// Only correlates requests from this Webview. Fork progress and cancellation come from the Host view.
const requests = writable<ReadonlyMap<string, { requestId: string; targetKey: string }>>(new Map());
export const forkMessageRequests = readonly(requests);

export function requestMessageFork(session: SessionViewModel, message: ConversationMessageView): void {
  const entryId = message.sourceEntryId;
  const current = get(requests);
  if ((!entryId && !message.forkEligible) || current.has(session.id)) return;

  const requestId = createId("fork");
  requests.set(new Map(current).set(session.id, { requestId, targetKey: entryId ?? message.id }));
  const target = entryId ? { entryId } : { messageId: message.id };
  postToHost({ type: "forkMessage", requestId, sessionId: session.id, ...target });
}

export function resolveForkResult(message: Extract<HostToWebviewMessage, { type: "forkResult" }>): void {
  const current = get(requests);
  const source = [...current].find(([, request]) => request.requestId === message.requestId);
  if (!source) return;
  const [sessionId] = source;
  const remaining = new Map(current);
  remaining.delete(sessionId);
  requests.set(remaining);
  if (!message.ok) showToast("error", message.error ?? "Unable to fork this message.");
}
