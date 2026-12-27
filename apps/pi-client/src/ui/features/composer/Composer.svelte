<script lang="ts">
  import type { RpcModel, StreamingBehavior } from "@frostime/pi-rpc";
  import type { SessionViewModel } from "$shared/model/sessionViewModel";

  import { postToHost } from "../../bridge/hostBridge";
  import { composerDrafts, getDraft, type DraftImage, type SessionDraft } from "../../features/composer/composerDraftStore.svelte";
  import { clearDraft, clearDraftForSubmission, setDraft, setDraftText, updateDraft } from "./composerDraftSync";
  import { promptSubmissionResult } from "../../features/composer/promptSubmissionStore.svelte";
  import { queuedPromptRecoveryRequests } from "./queuedPromptRecoveryStore.svelte";
  import { composerStreamingBehaviors, setComposerStreamingBehavior } from "../../features/composer/composerStreamingBehaviorStore.svelte";
  import { composerFocusTick, showToast } from "../../state/sessionViewStore.svelte";
  import { createId } from "../../utils/createId";
  import type { LocalComposerCommands } from "./frostPiCommands";
  import ModelPicker from "../models/ModelPicker.svelte";
  import ThinkingLevelPicker from "../models/ThinkingLevelPicker.svelte";

  import AttachmentStrip from "./AttachmentStrip.svelte";
  import PromptEditor from "./PromptEditor.svelte";
  import StreamingSendButton from "./StreamingSendButton.svelte";

  let {
    session,
    localCommands,
    restoreFailedSubmissionLocally,
    draftAuthority,
    onpendingsubmissionchange,
  }: {
    session: SessionViewModel;
    localCommands: LocalComposerCommands;
    restoreFailedSubmissionLocally: boolean;
    draftAuthority: "webview" | "host";
    /** Tracks the accepted-but-unanswered submission whose draft was already cleared. */
    onpendingsubmissionchange?: ((pending: boolean) => void) | undefined;
  } = $props();
  let editor: PromptEditor;
  let pendingRequestId = $state<string | null>(null);
  let pendingRequestSessionId = $state<string | null>(null);
  let pendingSubmittedDraft = $state<SessionDraft | null>(null);
  let pendingClearedRevision: number | null = null;
  let expanded = $state(false);
  let expandedSessionId: string | null = null;

  const draft = $derived($composerDrafts[session.id] ?? { revision: 0, text: "", images: [] });
  const commands = $derived(localCommands.completions(session.commands));
  const promptHistory = $derived(session.isNavigatingTree ? [] : session.conversationItems.flatMap((item) => {
    if (item.type !== "turn" || !item.userMessage) return [];
    const text = item.userMessage.blocks.flatMap((block) => block.type === "text" ? [block.text] : []).join("");
    return text.trim() ? [text] : [];
  }));
  const sendShortcut = $derived(session.composerSendOnEnter ? "Enter" : "Ctrl+Enter");
  const streamingBehavior = $derived($composerStreamingBehaviors[session.id] ?? session.composerStreamingBehavior);
  const composerUnavailable = $derived(
    session.status === "queued" || session.status === "starting" || session.status === "stopping" || session.status === "failed"
    || session.historyStatus === "queued" || session.historyStatus === "loading" || session.isForking || session.isNavigatingTree,
  );
  const pickerDisabled = $derived(composerUnavailable || session.isCompacting);
  // Keep the draft unchanged from request admission through result application.
  const recoveryBusy = $derived(
    $queuedPromptRecoveryRequests[session.id] !== undefined || session.queuedPromptRecovery.state === "recovering",
  );
  const canSend = $derived((draft.text.trim().length > 0 || draft.images.length > 0) && !composerUnavailable && !pendingRequestId && !recoveryBusy);
  const supportsImages = $derived(modelSupportsImages(session.model));

  export function focusAtEnd(): void {
    requestAnimationFrame(() => editor?.focusAtEnd());
  }

  $effect(() => {
    const currentSessionId = session.id;
    if (expandedSessionId === null) {
      expandedSessionId = currentSessionId;
      return;
    }
    if (currentSessionId === expandedSessionId) return;
    expandedSessionId = currentSessionId;
    expanded = false;
  });

  $effect(() => {
    $composerFocusTick;
    requestAnimationFrame(() => editor?.focus());
  });

  $effect(() => {
    if (!expanded) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      setExpanded(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  $effect(() => {
    // Only the Session that owns the unresolved submission is blocked from recovery.
    onpendingsubmissionchange?.(pendingRequestId !== null && pendingRequestSessionId === session.id);
  });

  $effect(() => {
    const result = $promptSubmissionResult;
    if (!result || result.requestId !== pendingRequestId) return;
    const submitted = pendingSubmittedDraft;
    const clearedRevision = pendingClearedRevision;
    pendingRequestId = null;
    pendingRequestSessionId = null;
    pendingSubmittedDraft = null;
    pendingClearedRevision = null;
    if (result.ok || !restoreFailedSubmissionLocally || !submitted || clearedRevision === null) return;
    const current = getDraft(session.id);
    if (current.revision !== clearedRevision || current.text || current.images.length) return;
    setDraft(session.id, "webview", submitted);
  });

  function setText(text: string): void {
    if (!recoveryBusy) setDraftText(session.id, draftAuthority, text);
  }

  function removeImage(id: string): void {
    if (recoveryBusy) return;
    updateDraft(session.id, draftAuthority, (current) => ({ ...current, images: current.images.filter((image) => image.id !== id) }));
  }

  function setExpanded(next: boolean): void {
    expanded = next;
    requestAnimationFrame(() => editor?.focus());
  }

  function submit(requestedStreamingBehavior: StreamingBehavior = streamingBehavior): void {
    if (!canSend) return;
    const localCommand = localCommands.handle({ sessionId: session.id, text: draft.text, hasImages: draft.images.length > 0 });
    if (localCommand) {
      if (localCommand.draft === "clear") clearDraft(session.id, draftAuthority);
      else if (localCommand.draft !== "keep") setText(localCommand.draft.text);
      localCommand.execute();
      return;
    }
    const requestId = createId("prompt");
    pendingRequestId = requestId;
    pendingRequestSessionId = session.id;
    pendingSubmittedDraft = {
      revision: draft.revision,
      text: draft.text,
      images: draft.images.map((image) => ({ ...image })),
    };
    const text = draft.text;
    const images = draft.images.map(({ id, name, mimeType, data, size }) => ({ id, name, mimeType, data, size }));
    // Clear on send. Do not clear again on promptResult(ok): extension commands may fill the draft first.
    pendingClearedRevision = clearDraftForSubmission(session.id);
    postToHost({
      type: "sendPrompt",
      requestId,
      sessionId: session.id,
      text,
      images,
      draftRevision: draft.revision,
      streamingBehavior: requestedStreamingBehavior,
    });
  }

  async function handlePastedImages(files: File[]): Promise<void> {
    if (recoveryBusy) {
      showToast("info", "Wait for pending message recovery to finish before adding images.");
      return;
    }
    const accepted: DraftImage[] = [];
    for (const file of files) {
      if (!isSupportedMime(file.type)) {
        showToast("warning", `Unsupported image type: ${file.type}`);
        continue;
      }
      if (file.size > session.attachmentLimits.maxImageBytes) {
        showToast("warning", `${file.name || "Pasted image"} is larger than ${formatBytes(session.attachmentLimits.maxImageBytes)}.`);
        continue;
      }
      const dataUrl = await readDataUrl(file);
      accepted.push({
        id: createId("image"),
        name: file.name || `pasted-image-${Date.now()}.${extensionForMime(file.type)}`,
        mimeType: file.type as DraftImage["mimeType"],
        data: dataUrl.slice(dataUrl.indexOf(",") + 1),
        dataUrl,
        size: file.size,
      });
    }
    if (!accepted.length) return;
    // Reading files is asynchronous: recovery may have started while this paste was in flight.
    if (recoveryBusy) {
      showToast("info", "Wait for pending message recovery to finish before adding images.");
      return;
    }
    updateDraft(session.id, draftAuthority, (current) => {
      const images = [...current.images, ...accepted].slice(0, session.attachmentLimits.maxImages);
      if (current.images.length + accepted.length > session.attachmentLimits.maxImages) {
        showToast("warning", `A prompt can include at most ${session.attachmentLimits.maxImages} images.`);
      }
      return { ...current, images };
    });
  }
</script>

<div class="composer-shell" class:composer-expanded={expanded}>
  <AttachmentStrip images={draft.images} disabled={recoveryBusy} onremove={removeImage} />
  {#if recoveryBusy}
    <div class="composer-warning" role="status">Restoring pending messages… Editing resumes when the draft is ready.</div>
  {/if}
  {#if draft.images.length && session.model && !supportsImages}
    <div class="composer-warning"><span class="codicon codicon-warning"></span> The selected model may not accept images.</div>
  {/if}
  <div class="composer-box" class:composer-running={session.isStreaming}>
    <button
      class="composer-expand-button"
      type="button"
      aria-label={expanded ? "Minimize composer" : "Expand composer"}
      aria-pressed={expanded}
      title={expanded ? "Minimize composer (Esc)" : "Expand composer"}
      onclick={() => setExpanded(!expanded)}
    >
      <span class={`codicon codicon-screen-${expanded ? "normal" : "full"}`}></span>
    </button>
    <PromptEditor
      bind:this={editor}
      sessionId={session.id}
      value={draft.text}
      {promptHistory}
      readOnly={recoveryBusy}
      {commands}
      placeholder={session.isNavigatingTree
        ? "Switching conversation branch…"
        : session.isCompacting && !session.isStreaming
          ? "Queue a message for after compaction…"
          : session.isStreaming || session.queuedSteers.length > 0 || session.queuedFollowUps.length > 0
            ? "Steer or queue a message…"
            : "Ask Pi about this workspace…"}
      onchange={setText}
      sendOnEnter={session.composerSendOnEnter}
      currentStreamingBehavior={streamingBehavior}
      onsubmit={submit}
      onpasteimages={handlePastedImages}
    />
    <div class="composer-toolbar">
      <div class="composer-toolbar-left">
        <ModelPicker
          sessionId={session.id}
          model={session.model}
          models={session.availableModels}
          scopedModelIds={session.scopedModelIds}
          disabled={pickerDisabled}
        />
        <ThinkingLevelPicker sessionId={session.id} model={session.model} level={session.thinkingLevel} disabled={pickerDisabled} />
      </div>
      <div class="composer-toolbar-right">
        <span class="send-hint">{session.composerSendOnEnter ? "↵" : "Ctrl ↵"}</span>
        {#if session.isForking}
          {@const operationId = session.forkOperationId}
          {#if operationId}
            <button class="send-button stop-button" type="button" aria-label="Cancel Fork" title="Cancel Fork and restore the original session" onclick={() => postToHost({ type: "cancelFork", sessionId: session.id, operationId })}>
              <span class="codicon codicon-debug-stop"></span>
            </button>
          {/if}
        {:else if session.isStreaming || session.isCompacting}
          {#if canSend}
            <StreamingSendButton
              selected={streamingBehavior}
              shortcut={sendShortcut}
              onselect={(behavior) => setComposerStreamingBehavior(session.id, behavior)}
              onsubmit={submit}
            />
          {/if}
          <button
            class="send-button stop-button"
            type="button"
            aria-label={session.isCompacting && !session.isStreaming ? "Stop compaction" : "Stop response"}
            title={session.isCompacting && !session.isStreaming ? "Stop context compaction" : "Stop the current response"}
            onclick={() => postToHost({ type: "abort", sessionId: session.id })}
          >
            <span class="codicon codicon-debug-stop"></span>
          </button>
        {:else}
          <button class="send-button" type="button" aria-label="Send to Pi" title={`Send (${sendShortcut})`} disabled={!canSend} onclick={() => submit()}>
            <span class="codicon codicon-arrow-up"></span>
          </button>
        {/if}
      </div>
    </div>
  </div>
</div>

<script lang="ts" module>
  function modelSupportsImages(model: RpcModel | null): boolean {
    return Boolean(model && (model.supportsImages === true || (Array.isArray(model.input) && model.input.includes("image"))));
  }

  function isSupportedMime(mime: string): boolean {
    return ["image/png", "image/jpeg", "image/webp"].includes(mime);
  }

  function formatBytes(bytes: number): string {
    const megabytes = bytes / 1024 / 1024;
    return `${Number.isInteger(megabytes) ? megabytes.toFixed(0) : megabytes.toFixed(1)} MB`;
  }

  function extensionForMime(mime: string): string {
    return mime === "image/jpeg" ? "jpg" : mime.split("/")[1] ?? "png";
  }

  function readDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error ?? new Error("Unable to read pasted image"));
      reader.readAsDataURL(file);
    });
  }
</script>
