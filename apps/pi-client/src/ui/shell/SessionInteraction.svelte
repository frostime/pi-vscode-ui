<script lang="ts">
  import type { SessionViewModel } from "$shared/model/sessionViewModel";
  import { tick } from "svelte";

  import ResponseAnnotationWorkspace from "../features/annotation-review/ResponseAnnotationWorkspace.svelte";
  import { annotationReviewDrafts, discardAnnotationReview } from "../features/annotation-review/annotationReviewStore.svelte";
  import Composer from "../features/composer/Composer.svelte";
  import type { LocalComposerCommands } from "../features/composer/frostPiCommands";
  import type { ProviderUsageSource } from "../features/provider-usage/providerUsageSource";
  import { prefixDraftText } from "../features/composer/composerDraftSync";
  import { isQueuedPromptRecoveryPending, requestQueuedPromptRecovery } from "../features/composer/queuedPromptRecoveryStore.svelte";
  import ConversationView from "../features/conversation/ConversationView.svelte";
  import ExtensionUiHost from "../features/extension-ui/ExtensionUiHost.svelte";
  import { showToast } from "../state/sessionViewStore.svelte";
  import ExtensionWidgets from "./ExtensionWidgets.svelte";
  import SessionMetrics from "./SessionMetrics.svelte";

  let {
    session,
    localCommands,
    providerUsageSource,
    restoreFailedSubmissionLocally,
    draftAuthority,
  }: {
    session: SessionViewModel;
    localCommands: LocalComposerCommands;
    providerUsageSource?: ProviderUsageSource | undefined;
    restoreFailedSubmissionLocally: boolean;
    draftAuthority: "webview" | "host";
  } = $props();
  let composer = $state<Composer>();
  let submissionPending = $state(false);

  const review = $derived($annotationReviewDrafts[session.id] ?? null);
  const aboveWidgets = $derived(session.extensionWidgets.filter((widget) => widget.placement === "above"));
  const belowWidgets = $derived(session.extensionWidgets.filter((widget) => widget.placement === "below"));

  // [SPEC] Inserting annotations mutates only the Composer draft, preserves existing text/attachments, and never auto-sends.
  async function insertAnnotations(prompt: string): Promise<void> {
    if (isQueuedPromptRecoveryPending(session.id) || session.queuedPromptRecovery.state === "recovering") {
      showToast("info", "Wait for pending message recovery to finish before inserting annotations.");
      return;
    }
    prefixDraftText(session.id, draftAuthority, prompt);
    discardAnnotationReview(session.id);
    await tick();
    composer?.focusAtEnd();
    showToast("info", "Annotations inserted into Composer. Nothing was sent.");
  }

  function restoreQueuedPrompts(): void {
    requestQueuedPromptRecovery(session, submissionPending);
  }

  function trackPendingSubmission(pending: boolean): void {
    submissionPending = pending;
  }
</script>

{#snippet extensionActions()}
  {#key session.id}
    <ExtensionUiHost
      sessionId={session.id}
      requests={session.pendingExtensionUi}
      pendingFork={session.pendingFork}
      idleForkOperationId={review ? session.forkOperationId : undefined}
    />
  {/key}
{/snippet}

{#if review}
  {#key session.id}
    <ResponseAnnotationWorkspace sessionId={session.id} {review} oninsert={insertAnnotations} />
  {/key}
  <!-- [SPEC] Annotation review must never hide blocking Host-owned Extension UI. -->
  {#if session.pendingExtensionUi.length > 0 || session.pendingFork || session.forkOperationId}
    <div class="composer-region annotation-extension-ui">
      {@render extensionActions()}
    </div>
  {/if}
{:else}
  {#key session.id}<ConversationView {session} onrestore={restoreQueuedPrompts} {submissionPending} />{/key}
  <div class="composer-region">
    <SessionMetrics {session} {providerUsageSource} />
    <ExtensionWidgets widgets={aboveWidgets} />
    {@render extensionActions()}
    <Composer bind:this={composer} {session} {localCommands} {restoreFailedSubmissionLocally} {draftAuthority} onpendingsubmissionchange={trackPendingSubmission} />
    <ExtensionWidgets widgets={belowWidgets} />
  </div>
{/if}

<style>
  .annotation-extension-ui { padding-top: 7px; }
</style>
