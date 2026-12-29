<script lang="ts">
  import type { SessionViewModel } from "$shared/model/sessionViewModel";
  import { onDestroy, onMount } from "svelte";

  import { postToHost } from "../../bridge/hostBridge";
  import NewUpdatesButton from "./scrolling/NewUpdatesButton.svelte";
  import { INITIAL_SCROLL_FOLLOW_STATE, reduceScrollFollow } from "./scrolling/scrollFollowState";
  import { composerDrafts } from "../composer/composerDraftStore.svelte";
  import { queuedPromptRecoveryAction, queuedPromptRecoveryRequests } from "../composer/queuedPromptRecoveryStore.svelte";
  import AgentTurn from "./AgentTurn.svelte";
  import BranchPointControl from "./BranchPointControl.svelte";
  import BranchSummaryBlock from "./BranchSummaryBlock.svelte";
  import CompactionBlock from "./CompactionBlock.svelte";
  import CustomBlock from "./CustomBlock.svelte";
  import SessionNotice from "./SessionNotice.svelte";

  let { session, onrestore, submissionPending = false }: {
    session: SessionViewModel;
    onrestore: () => void;
    /** The displayed Composer has an accepted submission whose result is still outstanding. */
    submissionPending?: boolean;
  } = $props();
  let scroller: HTMLDivElement;
  let content: HTMLDivElement;
  let followState = $state({ ...INITIAL_SCROLL_FOLLOW_STATE });
  let lastConversationContentRevision = 0;
  let lastTurnCount = 0;
  let programmaticScroll = false;
  let resizeObserver: ResizeObserver | null = null;
  let pendingCollapsed = $state(false);
  let expandedPendingId = $state<string | null>(null);
  let pendingSessionId = "";

  const turnCount = $derived(session.conversationItems.filter((item) => item.type === "turn").length);
  const queuedPrompts = $derived([
    ...session.queuedSteers.map((item) => ({ item, delivery: "Steer" as const })),
    ...session.queuedFollowUps.map((item) => ({ item, delivery: "Queue" as const })),
  ]);
  const recoveryPending = $derived($queuedPromptRecoveryRequests[session.id] !== undefined);
  const recoveryAction = $derived(queuedPromptRecoveryAction(
    session,
    $composerDrafts[session.id]?.images.length ?? 0,
    recoveryPending,
    submissionPending,
  ));

  $effect(() => {
    const currentSessionId = session.id;
    const count = queuedPrompts.length;
    if (currentSessionId !== pendingSessionId || count === 0) {
      pendingSessionId = currentSessionId;
      pendingCollapsed = false;
      expandedPendingId = null;
    } else if (expandedPendingId && !queuedPrompts.some((queued) => queued.item.id === expandedPendingId)) {
      expandedPendingId = null;
    }
  });

  onMount(() => {
    resizeObserver = new ResizeObserver(() => {
      if (followState.mode === "following") scrollToBottom(false);
    });
    resizeObserver.observe(content);
    requestAnimationFrame(() => scrollToBottom(false));
  });

  onDestroy(() => resizeObserver?.disconnect());

  $effect(() => {
    const contentRevision = session.conversationContentRevision;
    if (!scroller || contentRevision === lastConversationContentRevision) return;
    const isNewTurn = turnCount > lastTurnCount;
    lastConversationContentRevision = contentRevision;
    lastTurnCount = turnCount;
    if (isNewTurn) {
      followState = reduceScrollFollow(followState, { type: "contentUpdate", newTurn: true });
      requestAnimationFrame(() => scrollToBottom(false));
    } else {
      followState = reduceScrollFollow(followState, { type: "contentUpdate", newTurn: false });
      if (followState.mode === "following") requestAnimationFrame(() => scrollToBottom(false));
    }
  });

  function handleScroll(): void {
    if (!scroller) return;
    followState = reduceScrollFollow(followState, {
      type: "userScroll",
      distanceFromBottom: distanceFromBottom(),
      threshold: 64,
      programmatic: programmaticScroll,
    });
  }

  function resumeFollowing(): void {
    followState = reduceScrollFollow(followState, { type: "resume" });
    scrollToBottom(true);
  }

  function scrollToBottom(smooth: boolean): void {
    if (!scroller) return;
    programmaticScroll = true;
    scroller.scrollTo({ top: scroller.scrollHeight, behavior: smooth ? "smooth" : "auto" });
    window.setTimeout(() => { programmaticScroll = false; }, smooth ? 220 : 0);
  }

  function distanceFromBottom(): number {
    return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
  }
</script>

<div class="conversation-frame">
  <!-- [SPEC] Some VS Code webview hosts restore Composer focus before copying when the body has
       focus, clearing the transcript selection. Keep tabindex="-1" so a selection drag focuses
       this scroller without adding a Tab stop. -->
  <div class="conversation" bind:this={scroller} onscroll={handleScroll} tabindex="-1">
    <div class="conversation-inner" bind:this={content}>
      {#if session.conversationItems.length === 0}
        <div class="conversation-empty">
          <div class="empty-orbit"><span>π</span></div>
          <h2>What are you working on?</h2>
          <p>Ask Pi to inspect code, make changes, run commands, or explain the current project.</p>
        </div>
      {:else}
        {#if session.partialHistory || session.historyStatus === "deferred"}
          {@const loading = session.historyStatus === "loading"}
          <div class="partial-history" role="note">
            <span class="codicon codicon-history" aria-hidden="true"></span>
            <span>{session.partialHistory
              ? "This long conversation is shown from its latest prompt. Earlier history is not loaded."
              : `This long conversation's history was not loaded.${session.historyDeferredReason ? ` ${session.historyDeferredReason}` : ""}`}</span>
            <button type="button" disabled={loading} onclick={() => postToHost({ type: "loadHistory", sessionId: session.id })}>
              {loading ? "Loading full history…" : "Load full history"}
            </button>
          </div>
        {/if}
        {#each session.conversationItems as item (item.id)}
          {#if item.type === "turn"}
            <AgentTurn turn={item} {session} />
          {:else if item.type === "branchControl"}
            <BranchPointControl control={item} {session} />
          {:else if item.type === "compaction"}
            <CompactionBlock compaction={item} />
          {:else if item.type === "branchSummary"}
            <BranchSummaryBlock summary={item} />
          {:else if item.type === "customMessage"}
            <CustomBlock message={item} />
          {:else}
            <SessionNotice notice={item} />
          {/if}
        {/each}
      {/if}
      {#if session.isCompacting || session.isNavigatingTree}
        <div class="session-progress" role="status" aria-live="polite">
          <span class={`codicon ${session.isCompacting ? "codicon-fold" : "codicon-git-branch"}`} aria-hidden="true"></span>
          <span class="session-progress-label">
            {session.isCompacting ? "Compacting context" : session.isSummarizingTree ? "Summarizing branch" : "Switching branch"}
          </span>
          <span class="thinking-pulse" aria-hidden="true"></span>
        </div>
      {/if}
      <div class="conversation-tail" aria-hidden="true"></div>
    </div>
  </div>
  <div class="new-updates-anchor">
    {#if followState.mode === "paused"}<NewUpdatesButton count={followState.unseenUpdates} onclick={resumeFollowing} />{/if}
  </div>
  {#if queuedPrompts.length}
    <section class="queued-follow-ups" aria-label="Queued prompts">
      <div class="pending-head">
        <button
          class="pending-toggle"
          type="button"
          aria-expanded={!pendingCollapsed}
          aria-controls="pending-queue-list"
          title={pendingCollapsed ? "Expand queued messages" : "Collapse queued messages"}
          onclick={() => { pendingCollapsed = !pendingCollapsed; }}
        >
          <span class={`codicon codicon-chevron-${pendingCollapsed ? "right" : "down"}`} aria-hidden="true"></span>
          <span class="pending-label">Pending · {queuedPrompts.length}</span>
        </button>
        <button
          class="pending-restore"
          type="button"
          aria-busy={recoveryAction.busy}
          disabled={!recoveryAction.canRestore}
          title={recoveryAction.busy
            ? "Restoring pending messages…"
            : recoveryAction.disabledReason ?? "Restore all pending content into the Composer without stopping this run"}
          onclick={onrestore}
        >
          <span class="codicon codicon-history" aria-hidden="true"></span>
          <span>{recoveryAction.busy ? "Restoring…" : "Restore all"}</span>
        </button>
      </div>
      {#if recoveryAction.disabledReason}
        <p class="pending-reason">{recoveryAction.disabledReason}</p>
      {/if}
      {#if !pendingCollapsed}
        <ol id="pending-queue-list" class="pending-list">
          {#each queuedPrompts as queued (queued.item.id)}
            {@const expanded = expandedPendingId === queued.item.id}
            <li class="pending-row">
              <button
                class="pending-row-button"
                class:expanded
                type="button"
                aria-expanded={expanded}
                title={queued.item.text || undefined}
                onclick={() => { expandedPendingId = expanded ? null : queued.item.id; }}
              >
                <span class:queued-badge-steer={queued.delivery === "Steer"} class="queued-badge">{queued.delivery}</span>
                {#if queued.item.text}<span class="queued-text">{queued.item.text}</span>{/if}
                {#if queued.item.images.length}
                  <span class="queued-images">{queued.item.images.length} image{queued.item.images.length === 1 ? "" : "s"}</span>
                {/if}
              </button>
            </li>
          {/each}
        </ol>
      {/if}
    </section>
  {/if}
</div>

<style>
.partial-history {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin: 0 0 12px;
  padding: 6px 8px;
  border: 1px dashed var(--frost-border);
  border-radius: 6px;
  color: var(--frost-muted);
  font-size: calc(var(--font-size-ui) - 2px);
}
.partial-history button {
  margin-left: auto;
  padding: 2px 8px;
  border: 1px solid var(--frost-border);
  border-radius: 4px;
  background: transparent;
  color: var(--frost-link);
  cursor: pointer;
}
.partial-history button:hover:not(:disabled) { background: var(--frost-hover); }
.partial-history button:disabled { color: var(--frost-muted); cursor: default; }
.conversation-inner { width: 100%; max-width: var(--content-max-width); min-height: 100%; margin: 0 auto; padding: 18px 14px 28px; }
.conversation-tail { height: 8px; }
.conversation-empty {
  min-height: min(430px, 65vh);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  color: var(--frost-muted);
  padding: 30px 12px;
}
.conversation-empty :global(h2) { margin: 15px 0 4px; color: var(--frost-text); font-size: calc(var(--font-size-ui) + 4px); font-weight: 600; }
.conversation-empty :global(p) { max-width: 360px; margin: 0; font-size: var(--font-size-compact); }
.empty-orbit {
  width: 52px;
  height: 52px;
  display: grid;
  place-items: center;
  border: 1px solid var(--frost-border);
  border-radius: 16px;
  background: linear-gradient(145deg, color-mix(in srgb, var(--frost-surface) 80%, transparent), color-mix(in srgb, var(--frost-bg-alt) 90%, transparent));
  box-shadow: inset 0 1px rgba(255,255,255,.05), 0 10px 25px rgba(0,0,0,.12);
}
.empty-orbit :global(span) {
  font-family: Georgia, serif;
  font-size: 24px;
  color: color-mix(in srgb, var(--frost-text) 88%, var(--frost-link));
}
.conversation-inner { padding-top: 14px; padding-bottom: 34px; }
.conversation-frame { display: flex; flex-direction: column; }
.conversation-frame > .conversation { flex: 1; height: auto; min-height: 0; }
.new-updates-anchor { position: relative; flex: none; }
.queued-follow-ups {
  flex: none;
  width: calc(100% - 28px);
  max-width: var(--content-max-width);
  margin: 0 auto 6px;
  padding: 3px 6px;
  border: 1px solid var(--frost-border-soft);
  border-radius: 7px;
  background: var(--frost-surface);
}
.pending-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 22px; }
.pending-toggle, .pending-restore {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
  padding: 2px 5px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--frost-muted);
  font: inherit;
  font-size: var(--font-size-detail);
  line-height: 1.4;
  white-space: nowrap;
  cursor: pointer;
}
.pending-toggle { padding-left: 2px; font-weight: 600; }
.pending-toggle:hover, .pending-restore:hover:not(:disabled) { background: var(--frost-hover); color: var(--frost-text); }
.pending-restore:disabled { opacity: .45; cursor: default; }
.pending-toggle:focus-visible, .pending-restore:focus-visible, .pending-row-button:focus-visible {
  outline: 1px solid var(--frost-link);
  outline-offset: -1px;
}
.pending-toggle :global(.codicon), .pending-restore :global(.codicon) { font-size: 12px; }
.pending-restore[aria-busy="true"] :global(.codicon) { animation: pending-spin 1s linear infinite; }
@keyframes pending-spin { to { transform: rotate(360deg); } }
.pending-reason { margin: 0 3px 4px; color: var(--frost-muted); font-size: var(--font-size-detail); line-height: 1.35; overflow-wrap: anywhere; }
.pending-list {
  display: grid;
  max-height: min(32vh, 160px);
  overflow-y: auto;
  margin: 2px 0 0;
  padding: 0;
  list-style: none;
}
.pending-row { border-top: 1px solid var(--frost-border-soft); }
.pending-row-button {
  width: 100%;
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
  padding: 4px 3px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--frost-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.pending-row-button:hover { background: var(--frost-hover); }
.queued-badge {
  flex: none;
  padding: 0 4px;
  border: 1px solid var(--frost-border-soft);
  border-radius: 3px;
  color: var(--frost-muted);
  font-size: calc(var(--font-size-ui) - 3px);
  font-weight: 600;
}
.queued-badge-steer {
  color: var(--frost-link);
  border-color: color-mix(in srgb, var(--frost-link) 40%, transparent);
}
.queued-text {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: var(--font-size-ui);
  line-height: 1.4;
}
.pending-row-button.expanded .queued-text {
  white-space: pre-wrap;
  overflow: visible;
  text-overflow: unset;
  overflow-wrap: anywhere;
}
.queued-images { flex: none; color: var(--frost-muted); font-size: var(--font-size-detail); }
.session-progress {
  margin: 5px 0 12px;
  min-height: 34px;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 6px 8px;
  border: 1px solid var(--frost-border-soft);
  border-radius: 7px;
  background: color-mix(in srgb, var(--frost-surface) 56%, transparent);
  color: var(--frost-muted);
  font-size: var(--font-size-detail);
}
.session-progress > :global(.codicon) { color: var(--frost-link); font-size: 13px; }
.session-progress-label { color: var(--frost-text); font-weight: 600; }
.session-progress :global(.thinking-pulse) { margin-left: 1px; }

@media (max-width: 330px) {
  .conversation-inner { padding-left: 8px; padding-right: 8px; }
  .queued-follow-ups { width: calc(100% - 16px); }
}

@media (max-width: 560px) {
  .conversation-inner { padding-left: 11px; padding-right: 11px; }
  .queued-follow-ups { width: calc(100% - 22px); }
  .conversation-empty { min-height: min(380px, 58vh); padding-left: 8px; padding-right: 8px; }
  .conversation-empty :global(h2) { max-width: 100%; font-size: calc(var(--font-size-ui) + 3px); }
  .conversation-empty :global(p) { max-width: min(330px, 100%); }
}
</style>
