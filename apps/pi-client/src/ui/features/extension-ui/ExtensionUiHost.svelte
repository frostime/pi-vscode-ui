<script lang="ts">
  import type { PendingExtensionUiView, PendingQuestionUiView, PendingStandardExtensionUiView } from "$shared/model/extensionUiModel";
  import type { PendingProcessForkView } from "$shared/model/sessionViewModel";

  import { postToHost } from "../../bridge/hostBridge";
  import QuestionToolHost from "../question-tool/QuestionToolHost.svelte";
  import ExtensionUiRequestCard from "./ExtensionUiRequestCard.svelte";

  let { sessionId, requests, pendingFork, idleForkOperationId }: {
    sessionId: string;
    requests: PendingExtensionUiView[];
    pendingFork?: PendingProcessForkView | undefined;
    /** Used only when annotation review replaces the Composer's in-process cancel button. */
    idleForkOperationId?: string | undefined;
  } = $props();
  const questionRequests = $derived(requests.filter((request): request is PendingQuestionUiView => request.method === "question"));
  const standardRequests = $derived(requests.filter(isStandardRequest));
  // Only the source Pi runs turns and can own Question Tool requests.
  const forkRequests = $derived(pendingFork?.pendingExtensionUi.filter(isStandardRequest) ?? []);

  const forkPhaseLabels: Record<PendingProcessForkView["phase"], string> = {
    preparing: "Preparing snapshot…",
    starting: "Starting helper Pi…",
    loading: "Loading history…",
    forking: "Creating fork…",
    finishing: "Finishing fork…",
  };

  function isStandardRequest(request: PendingExtensionUiView): request is PendingStandardExtensionUiView {
    return request.method !== "question";
  }
</script>

<QuestionToolHost {sessionId} requests={questionRequests} />

{#if pendingFork || idleForkOperationId}
  {@const operationId = pendingFork ? pendingFork.operationId : idleForkOperationId}
  <div class="fork-operation">
    <div class="fork-operation-row">
      <div class="fork-operation-status" role="status">
        <span class="codicon codicon-git-branch" aria-hidden="true"></span>
        {#if pendingFork}
          <strong>Parallel Fork</strong>
          <span class="fork-phase">{forkPhaseLabels[pendingFork.phase]}</span>
        {:else}
          <strong>Forking session…</strong>
        {/if}
      </div>
      {#if operationId && pendingFork?.phase !== "finishing"}
        <button type="button" onclick={() => postToHost({ type: "cancelFork", sessionId, operationId })}>Cancel Fork</button>
      {/if}
    </div>
    {#if pendingFork?.phase === "starting" && forkRequests.length}
      <p class="fork-startup-warning" role="status">Pi may not read answers until startup finishes. If it is waiting for an answer to finish starting, cancel this Fork.</p>
    {/if}
  </div>
{/if}

{#if standardRequests.length || forkRequests.length}
  <div class="extension-ui-host">
    {#if pendingFork && forkRequests.length}
      {#key pendingFork.operationId}
        <div class="fork-requests" role="group" aria-label="Parallel Fork extension requests">
          {#each forkRequests as request (request.id)}
            <ExtensionUiRequestCard {sessionId} {request} operationId={pendingFork.operationId} />
          {/each}
        </div>
      {/key}
    {/if}
    {#each standardRequests as request (request.id)}
      <ExtensionUiRequestCard {sessionId} {request} />
    {/each}
  </div>
{/if}

<style>
.extension-ui-host { width: 100%; max-width: var(--content-max-width); max-height: min(40vh, 360px); min-height: 0; margin: 0 auto 7px; display: grid; gap: 6px; overflow-y: auto; }
.fork-operation {
  width: 100%; max-width: var(--content-max-width); margin: 0 auto 7px; padding: 4px 7px;
  border: 1px solid var(--frost-border); border-radius: 6px; background: var(--frost-surface);
  font-size: var(--font-size-detail); overflow-wrap: anywhere;
}
.fork-operation-row, .fork-operation-status { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 7px; }
.fork-operation-status { flex: 1 1 auto; }
.fork-operation-status > :global(.codicon) { color: var(--frost-link); }
.fork-phase { color: var(--frost-muted); }
.fork-operation-row button { margin-left: auto; padding: 3px 7px; border-radius: 5px; background: var(--frost-secondary-bg); cursor: pointer; }
.fork-operation-row button:hover { background: var(--frost-secondary-hover); }
.fork-startup-warning { margin: 4px 0 0; color: var(--frost-warning); }
.fork-requests { display: grid; gap: 6px; border-left: 2px solid var(--frost-link); padding-left: 5px; }
</style>
