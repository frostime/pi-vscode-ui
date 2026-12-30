import type { RpcEvent, RpcModel, RpcSessionEntry } from "@frostime/pi-rpc";

import type { WebviewImageInput } from "../../shared/bridge/webviewToHost.js";
import type { ResponseMetricsView } from "../../shared/model/sessionViewModel.js";
import type {
  AgentActivityView,
  AgentTurnStatus,
  AgentTurnView,
  BranchControlView,
  BranchSummaryView,
  CompactionView,
  ConversationAnnotationView,
  ConversationItemView,
  ConversationMessageView,
  CustomMessageView,
  ImageAttachmentView,
  MessageBlockView,
  MessageStatus,
  QueuedPromptView,
  ResponseActivityView,
  SessionNoticeLevel,
  SessionNoticeView,
} from "../../shared/model/conversationModel.js";
import { validateProjectedImageAttachments } from "../attachments/normalizeImageAttachment.js";
import {
  ConversationItemStore,
  type AssistantMessageSource,
  type CompactionSource,
  type MessageCorrelationKey,
} from "./ConversationItemStore.js";
import {
  type AdaptedAssistantMessage,
  type AdaptedAssistantPart,
  assistantPartsFromMessage,
  PiAssistantMessageAdapter,
} from "./PiAssistantMessageAdapter.js";
import {
  advanceCacheAnalysis,
  CACHE_MISS_IDLE_TTL_MS,
  type CacheAnalysisState,
  type CacheMiss,
  emptyCacheAnalysis,
  isSignificantCacheMiss,
} from "./cacheMissDetection.js";
import { contentToBlocks, createToolView, extractToolOutput, extractToolDiff, isRecord, recordValue, stringValue } from "./messageAssembler.js";

export interface ActiveBranchEdge {
  branchPointId: string | null;
  activeChildEntryId: string;
  pathCount: number;
}

export interface ConversationProjectionSnapshot {
  items: readonly ConversationItemView[];
  queuedSteers: readonly QueuedPromptView[];
  queuedFollowUps: readonly QueuedPromptView[];
  contentRevision: number;
  responseMetrics?: ResponseMetricsView;
}

export type ConversationReconcileResult = "applied" | "reload";

interface PersistedTurnState {
  turnId: string;
  phase: "active" | "error-awaiting-continuation";
}

interface AssistantPlacement {
  turnId: string;
  viewMessageId: string;
  status: MessageStatus;
  timestamp: number;
}

interface ResponseMeter {
  /** Absent between turn_start and the first assistant message. */
  id?: string;
  metrics: ResponseMetricsView;
}

const CACHE_MISS_NOTICE_ID_PREFIX = "cache-miss-";

export class ConversationProjection {
  readonly #store = new ConversationItemStore();
  readonly #assistantMessageAdapter = new PiAssistantMessageAdapter();
  #queuedSteers: QueuedPromptView[] = [];
  #queuedFollowUps: QueuedPromptView[] = [];
  /** Queued prompts held only by FrostPi (manual compaction), never promotable by Pi events. */
  readonly #localOnlyQueuedIds = new Set<string>();
  #recoveringQueueContent = false;
  #activeTurnId: string | null = null;
  #persistedTurn: PersistedTurnState | null = null;
  #pendingLiveErrorTurnId: string | null = null;
  #sequence = 0;
  #contentRevision = 0;
  #responseMetrics: ResponseMeter | undefined;
  readonly #persistedEntryIds = new Set<string>();
  readonly #eligibleLiveTurnIds: string[] = [];
  readonly #eligibleLiveTurnIdSet = new Set<string>();
  #userEntryAlignmentLost = false;
  // The display FIFO starts at message_start. Fork may use it only while every slot
  // since the persisted checkpoint has a matching user message_end and no gaps.
  #liveForkTracking = true;
  #liveForkPendingTurnId: string | undefined;
  #userDeliveryVersion = 0;
  #maxImageBytes: number;
  #maxImages: number;
  #cacheMissNoticesEnabled = false;
  #cacheModels: readonly RpcModel[] = [];
  #cacheAnalysis: CacheAnalysisState = emptyCacheAnalysis();
  readonly #cacheAnalyzedAssistantIds = new Set<string>();
  readonly #cacheResetBoundaryIds = new Set<string>();

  constructor(maxImageBytes = 10 * 1024 * 1024, maxImages = 12) {
    this.#maxImageBytes = maxImageBytes;
    this.#maxImages = maxImages;
  }

  toolImage(toolCallId: string, imageId: string): ImageAttachmentView | undefined {
    return this.#store.toolImage(toolCallId, imageId);
  }

  read(): ConversationProjectionSnapshot {
    return {
      items: this.#store.read(),
      queuedSteers: this.#queuedSteers,
      queuedFollowUps: this.#queuedFollowUps,
      contentRevision: this.#contentRevision,
      ...(this.#responseMetrics ? { responseMetrics: this.#responseMetrics.metrics } : {}),
    };
  }

  replaceEntries(entries: readonly RpcSessionEntry[], branchEdges: readonly ActiveBranchEdge[], forkCheckpoint?: number): void {
    this.#liveForkTracking = forkCheckpoint !== undefined && forkCheckpoint === this.liveForkCheckpoint;
    this.#liveForkPendingTurnId = undefined;
    this.#userEntryAlignmentLost = false;
    this.#store.reset();
    this.#activeTurnId = null;
    this.#persistedTurn = null;
    this.#pendingLiveErrorTurnId = null;
    this.#resetStreamingAssistant();
    this.#responseMetrics = undefined;
    this.#persistedEntryIds.clear();
    this.#eligibleLiveTurnIds.length = 0;
    this.#eligibleLiveTurnIdSet.clear();
    this.#resetCacheAnalysis();

    this.#projectEntries(entries, branchEdges);
    this.#completePersistedTurn(true);
    this.#store.finalizeUnresolvedTools();
    this.#markContentChanged();
  }

  reconcileEntries(
    entries: readonly RpcSessionEntry[],
    branchEdges: readonly ActiveBranchEdge[],
    forkCheckpoint?: number,
  ): ConversationReconcileResult {
    // A user delivery without a display slot invalidates FIFO identity adoption.
    // Rebuild from Pi's history instead of attaching an entry to the next bubble.
    if (this.#userEntryAlignmentLost) return "reload";
    const newEntries = entries.filter((entry) => !this.#persistedEntryIds.has(entry.id));
    // Incremental compaction cannot safely adopt a live view without Pi's
    // structural correlation key. Full replacement clears provisional state and
    // projects the persisted entry independently.
    if (newEntries.some(hasCompactionWithoutCorrelationKey)) return "reload";
    const ownershipConflict = this.#store.preflightPersistedOwnership({
      assistantSources: newEntries.flatMap((entry) => persistedAssistantSource(entry) ?? []),
      compactionSources: newEntries.flatMap((entry) => persistedCompactionSource(entry) ?? []),
      customSources: newEntries.filter((entry) => entry.type === "custom_message").map((entry) => ({
        entryId: entry.id,
        customType: stringValue(entry.customType, "custom"),
      })),
    });
    if (ownershipConflict) return "reload";

    const appendedEntryIds = new Set(entries.map((entry) => entry.id));
    const appendedCustomIds = new Set(newEntries.filter((entry) => entry.type === "custom_message").map((entry) => entry.id));
    const existingControlIds = new Set(this.#conversationItems().filter(isBranchControl).map((control) => control.id));
    for (const edge of branchEdges) {
      if (existingControlIds.has(branchControlId(edge))) continue;
      if (!appendedEntryIds.has(edge.activeChildEntryId)) return "reload";
      // A new control must precede its custom child. Same-location live adoption
      // preserves the child's provisional index, so rebuild this branch edge.
      if (this.#store.hasLiveCustomMessages() && appendedCustomIds.has(edge.activeChildEntryId)) return "reload";
    }

    this.#refreshBranchControls(branchEdges);
    this.#projectEntries(entries, branchEdges);
    this.#completePersistedTurn(false);
    const canTrackLiveForks = forkCheckpoint !== undefined
      && forkCheckpoint === this.liveForkCheckpoint && this.#eligibleLiveTurnIds.length === 0;
    this.#disarmLiveForkTracking();
    this.#liveForkTracking = canTrackLiveForks;
    this.#markContentChanged();
    return "applied";
  }

  setImageLimits(maxImageBytes: number, maxImages: number): void {
    this.#maxImageBytes = maxImageBytes;
    this.#maxImages = maxImages;
  }

  /** Start a fresh process-scoped cache analysis using Pi's effective setting. */
  configureCacheMissNotices(enabled: boolean): void {
    this.#cacheMissNoticesEnabled = enabled;
    this.#cacheModels = [];
    this.#resetCacheAnalysis();
    this.#removeCacheMissNotices();
  }

  setCacheModels(models: readonly RpcModel[]): void {
    this.#cacheModels = [...models];
  }

  userMessage(sourceEntryId: string): ConversationMessageView | undefined {
    for (const item of this.#store.read()) {
      if (item.type === "turn" && item.userMessage?.sourceEntryId === sourceEntryId) return item.userMessage;
    }
    return undefined;
  }

  /** Invalidated FIFO identities need an authoritative snapshot before adoption resumes. */
  get requiresUserEntryReload(): boolean {
    return this.#userEntryAlignmentLost;
  }

  /** Capture before reading Pi entries. No checkpoint while a user delivery is open. */
  get liveForkCheckpoint(): number | undefined {
    return this.#liveForkPendingTurnId === undefined ? this.#userDeliveryVersion : undefined;
  }

  liveForkTarget(messageId: string): { slot: number; count: number; version: number } | undefined {
    if (!this.#liveForkTracking || this.#liveForkPendingTurnId !== undefined) return undefined;
    const slot = this.#eligibleLiveTurnIds.findIndex((id) => {
      const message = this.#findTurn(id)?.userMessage;
      return message?.id === messageId && message.forkEligible === true;
    });
    if (slot < 0) return undefined;
    return { slot, count: this.#eligibleLiveTurnIds.length, version: this.#userDeliveryVersion };
  }

  appendUserPrompt(text: string, images: WebviewImageInput[], timestamp = Date.now()): string {
    const turn = this.#createUserTurn(text, images, timestamp);
    this.#store.appendItem(turn);
    this.#activeTurnId = turn.id;
    this.#markContentChanged();
    return turn.id;
  }

  enqueueSteer(text: string, images: WebviewImageInput[], timestamp = Date.now()): string {
    const id = `queued-steer-${timestamp}-${++this.#sequence}`;
    this.#queuedSteers = [...this.#queuedSteers, queuedPrompt(id, text, images, timestamp)];
    this.#markContentChanged();
    return id;
  }

  enqueueFollowUp(text: string, images: WebviewImageInput[], timestamp = Date.now()): string {
    const id = `queued-follow-up-${timestamp}-${++this.#sequence}`;
    this.#queuedFollowUps = [...this.#queuedFollowUps, queuedPrompt(id, text, images, timestamp)];
    this.#markContentChanged();
    return id;
  }

  /** Marks a queued prompt as held locally by FrostPi so Pi events cannot promote it into a run. */
  holdQueuedPrompt(id: string): void {
    if (this.#queuedSteers.some((item) => item.id === id) || this.#queuedFollowUps.some((item) => item.id === id)) {
      this.#localOnlyQueuedIds.add(id);
    }
  }

  hasPromotableQueuedPrompts(): boolean {
    const promotable = (item: QueuedPromptView) => !this.#localOnlyQueuedIds.has(item.id);
    return this.#queuedSteers.some(promotable) || this.#queuedFollowUps.some(promotable);
  }

  /** Keep content authoritative after recovery invalidates optimistic queue correspondence. */
  beginQueueRecovery(): void {
    this.#recoveringQueueContent = true;
    const items = this.#store.read();
    this.#disarmLiveForkTracking();
    if (items !== this.#store.read()) this.#markContentChanged();
  }

  clearQueuedPrompts(): void {
    this.#recoveringQueueContent = false;
    this.#localOnlyQueuedIds.clear();
    if (this.#queuedSteers.length === 0 && this.#queuedFollowUps.length === 0) return;
    this.#queuedSteers = [];
    this.#queuedFollowUps = [];
    this.#markContentChanged();
  }

  removeQueuedPrompt(id: string): boolean {
    this.#localOnlyQueuedIds.delete(id);
    const nextSteers = this.#queuedSteers.filter((item) => item.id !== id);
    const nextFollowUps = this.#queuedFollowUps.filter((item) => item.id !== id);
    if (nextSteers.length === this.#queuedSteers.length && nextFollowUps.length === this.#queuedFollowUps.length) return false;
    this.#queuedSteers = nextSteers;
    this.#queuedFollowUps = nextFollowUps;
    this.#markContentChanged();
    return true;
  }

  appendNotice(text: string, level: SessionNoticeLevel = "info", timestamp = Date.now()): void {
    const notice: SessionNoticeView = {
      id: `notice-${timestamp}-${++this.#sequence}`,
      type: "notice",
      text,
      level,
      timestamp,
    };
    this.#appendLiveItem(notice);
    this.#markContentChanged();
  }

  completeTurn(turnId: string, status: AgentTurnStatus = "completed", endedAt = Date.now()): boolean {
    const turn = this.#findTurn(turnId);
    if (!turn || turn.status !== "running") return false;
    this.#setTurnStatus(turnId, status, endedAt);
    if (this.#activeTurnId === turnId) {
      this.#activeTurnId = null;
      this.#resetStreamingAssistant();
    }
    this.#markContentChanged();
    return true;
  }

  finalizeLiveState(): void {
    this.#disarmLiveForkTracking();
    this.#store.finalizeUnresolvedTools();
    this.#resetStreamingAssistant();
    this.#markContentChanged();
  }

  applyEvent(event: RpcEvent): void {
    const previousItems = this.#store.read();
    const previousQueuedSteers = this.#queuedSteers;
    const previousQueuedFollowUps = this.#queuedFollowUps;

    switch (event.type) {
      case "agent_start":
        this.#startAgentTurn();
        break;
      case "turn_start":
        // The provider can withhold message_start until its first output arrives.
        this.#responseMetrics = { metrics: { startedAt: Date.now() } };
        return;
      case "agent_end":
        this.#endAgentAttempt(event.willRetry === true);
        break;
      case "agent_settled":
        this.#settleAgentTurn(event.aborted === true);
        break;
      case "message_start": {
        const previousSlotCount = this.#eligibleLiveTurnIds.length;
        if (
          !this.#applyCustomMessageEvent(event)
          && !this.#applyRecoveredUserMessage(event)
          && !this.#alignActiveTurnAwaitingUserMessage(event)
          && !this.#tryPromoteQueuedUserMessage(event)
          && !this.#alignActiveUserMessage(event)
        ) {
          this.#applyAssistantMessageEvent(event);
        }
        if (isRecord(event.message) && event.message.role === "user") {
          this.#userDeliveryVersion += 1;
          const newSlot = this.#eligibleLiveTurnIds.length > previousSlotCount ? this.#eligibleLiveTurnIds.at(-1) : undefined;
          if (!newSlot) this.#userEntryAlignmentLost = true;
          if (!newSlot || this.#liveForkPendingTurnId !== undefined) this.#disarmLiveForkTracking();
          this.#liveForkPendingTurnId = newSlot;
        }
        break;
      }
      case "message_update":
        if (!this.#applyCustomMessageEvent(event)) this.#applyAssistantMessageEvent(event);
        break;
      case "message_end": {
        if (isRecord(event.message) && event.message.role === "user") {
          this.#finishLiveForkDelivery(event.message);
        }
        if (this.#applyCustomMessageEvent(event)) break;
        const placement = this.#applyAssistantMessageEvent(event);
        if (placement) this.#analyzeAssistantMessage(placement, event.message);
        break;
      }
      case "entry_appended": {
        const entry = event.entry;
        if (isRecord(entry) && entry.type === "message" && isRecord(entry.message) && entry.message.role === "user") {
          this.#userDeliveryVersion += 1;
          this.#disarmLiveForkTracking();
        }
        if (
          isRecord(entry)
          && entry.type === "custom_message"
          && typeof entry.id === "string"
          && (entry.parentId === null || typeof entry.parentId === "string")
          && !this.#persistedEntryIds.has(entry.id)
        ) {
          this.#placeCustomMessageEntry(
            { ...entry, type: entry.type, id: entry.id, parentId: entry.parentId },
            "entry-appended",
            this.#activeTurnId ?? undefined,
          );
        }
        break;
      }
      case "tool_execution_start":
        this.#applyToolStart(event);
        break;
      case "tool_execution_update":
        this.#applyToolUpdate(event);
        break;
      case "tool_execution_end":
        this.#applyToolEnd(event);
        break;
      case "extension_error":
        this.appendNotice(`Extension error: ${stringValue(event.error, "Unknown extension error")}`, "error");
        return;
      case "auto_retry_start":
        if (this.#activeTurnId) this.#setTurnStatus(this.#activeTurnId, "running");
        this.appendNotice(`Retrying after a transient provider error (attempt ${retryAttempt(event.attempt)}).`);
        return;
      case "auto_retry_end":
        if (event.success === false) this.appendNotice(`Automatic retry failed: ${stringValue(event.finalError, "Unknown error")}`, "error");
        return;
      case "compaction_end": {
        const boundaryId = this.#applyLiveCompaction(event);
        if (boundaryId) this.#applyCacheResetBoundary(boundaryId);
        break;
      }
      default:
        return;
    }
    if (
      this.#store.read() !== previousItems
      || this.#queuedSteers !== previousQueuedSteers
      || this.#queuedFollowUps !== previousQueuedFollowUps
    ) {
      this.#markContentChanged();
    }
  }

  #projectEntries(entries: readonly RpcSessionEntry[], branchEdges: readonly ActiveBranchEdge[]): void {
    const edgesByChildId = new Map(branchEdges.map((edge) => [edge.activeChildEntryId, edge]));
    for (const entry of entries) {
      if (this.#persistedEntryIds.has(entry.id)) continue;
      const edge = edgesByChildId.get(entry.id);
      if (edge) this.#appendPersistedItem(branchControlView(edge));
      this.#projectEntry(entry);
      this.#persistedEntryIds.add(entry.id);
    }
  }

  #projectEntry(entry: RpcSessionEntry): void {
    switch (entry.type) {
      case "message":
        this.#projectMessageEntry(entry);
        break;
      case "compaction": {
        const boundaryId = this.#projectCompactionEntry(entry);
        if (boundaryId) this.#applyCacheResetBoundary(boundaryId);
        break;
      }
      case "branch_summary":
        this.#appendPersistedItem(branchSummaryView(entry));
        this.#applyCacheResetBoundary(`branch-summary-${entry.id}`);
        break;
      case "custom_message":
        this.#placeCustomMessageEntry(entry, "persisted", this.#persistedTurn?.turnId);
        break;
      default:
        break;
    }
  }

  #projectMessageEntry(entry: RpcSessionEntry): void {
    const message = isRecord(entry.message) ? entry.message : undefined;
    if (!message || typeof message.role !== "string") return;
    const timestamp = entryTimestamp(entry, message);

    if (message.role === "user") {
      this.#completePersistedTurn(true, timestamp);
      const eligibleTurnId = this.#takeEligibleLiveTurnId();
      const eligibleTurn = eligibleTurnId ? this.#findTurn(eligibleTurnId) : undefined;
      if (eligibleTurn?.userMessage) {
        this.#replaceTurnAtEnd({
          ...eligibleTurn,
          userMessage: { ...withoutForkEligibility(eligibleTurn.userMessage), sourceEntryId: entry.id, timestamp },
          startedAt: timestamp,
        });
        this.#persistedTurn = { turnId: eligibleTurn.id, phase: "active" };
      } else {
        const turn = persistedUserTurn(
          entry,
          timestamp,
          this.#validatedBlocks(message.content, message.attachments, entry.id),
        );
        this.#store.appendItem(turn);
        this.#persistedTurn = { turnId: turn.id, phase: "active" };
      }
      return;
    }

    if (message.role === "assistant") {
      const turn = this.#persistedTurnFor(entry.id, timestamp);
      const source = persistedAssistantSource(entry);
      if (!source) return;
      const status = assistantMessageStatus(message.stopReason, message.errorMessage);
      this.#validatedBlocks(message.content, undefined, source.fallbackViewMessageId);
      const placement = this.#store.placeAssistant({
        turnId: turn.id,
        source,
        buildActivities: (viewMessageId) => assistantActivities(
          viewMessageId,
          assistantPartsFromMessage(message),
          typeof message.errorMessage === "string" ? message.errorMessage : undefined,
          status,
          timestamp,
          (content, idPrefix) => this.#validatedBlocks(content, undefined, idPrefix),
        ),
      });
      if (placement.kind === "conflict") throw new Error(`Persisted assistant placement conflict: ${placement.reason}`);
      this.#analyzeAssistantMessage({ turnId: turn.id, viewMessageId: placement.viewMessageId, status, timestamp }, message);
      if (status === "error") {
        this.#persistedTurn = { turnId: turn.id, phase: "error-awaiting-continuation" };
      } else if (!continuesWithTools(message.stopReason, assistantPartsFromMessage(message))) {
        this.#setTurnStatus(turn.id, statusToTurnStatus(status), timestamp);
        this.#persistedTurn = null;
      }
      return;
    }

    if (message.role === "toolResult" && typeof message.toolCallId === "string") {
      const turn = this.#persistedTurnFor(entry.id, timestamp);
      const diff = extractToolDiff(message);
      const durationMs = durationValue(message.durationMs);
      this.#store.upsertTool({
        source: { kind: "persisted", entryId: entry.id },
        fallbackTurnId: turn.id,
        toolCallId: message.toolCallId,
        name: stringValue(message.toolName, "tool"),
        args: {},
        status: message.isError === true ? "error" : "complete",
        ...extractToolOutput(message.content, message.toolCallId, 160_000, this.#maxImages, this.#maxImageBytes),
        ...(diff ? { diff } : {}),
        isError: message.isError === true,
        endedAt: timestamp,
        ...(durationMs === undefined ? {} : { durationMs }),
        timestamp,
      });
      return;
    }

    if (message.role === "bashExecution") {
      const command = stringValue(message.command, "command");
      const output = stringValue(message.output, "");
      this.#appendPersistedItem({
        id: entry.id,
        type: "notice",
        text: `Ran \`${command}\`${output ? `\n\n${output}` : ""}`,
        level: Number(message.exitCode ?? 0) === 0 ? "info" : "error",
        timestamp,
      });
    }
  }

  #projectCompactionEntry(entry: RpcSessionEntry): string | undefined {
    const timestamp = entryTimestamp(entry);
    const source = persistedCompactionSource(entry);
    if (!source) return undefined;
    const continuationTurnId = this.#persistedTurn?.phase === "error-awaiting-continuation"
      ? this.#persistedTurn.turnId
      : undefined;
    const placement = this.#store.placeCompaction({
      turnId: continuationTurnId,
      source,
      buildItem: (viewId): CompactionView => ({
        id: viewId,
        type: "compaction",
        summary: stringValue(entry.summary, ""),
        tokensBefore: numericValue(entry.tokensBefore) ?? 0,
        timestamp,
      }),
    });
    if (placement.kind === "conflict") throw new Error(`Persisted compaction placement conflict: ${placement.reason}`);
    return `compaction-${placement.viewId}`;
  }

  #startAgentTurn(): void {
    if (this.#recoveringQueueContent) {
      const active = this.#activeTurn();
      if (active) this.#setTurnStatus(active.id, "running");
      return;
    }
    let active = this.#activeTurn();
    const awaitingInitialUserEvent =
      active?.userMessage !== undefined
      && !active.userMessage.sourceEntryId
      && !this.#eligibleLiveTurnIdSet.has(active.id);
    if (
      this.hasPromotableQueuedPrompts()
      && active?.status === "running"
      && active.items.length === 0
      && !awaitingInitialUserEvent
    ) {
      this.#store.removeTopLevelItem(active.id);
      this.#activeTurnId = null;
      active = undefined;
    }
    const turn = active?.status === "running"
      ? active
      : this.#promoteNextQueuedPrompt() ?? active;
    if (!turn) {
      this.#activeTurnId = null;
      return;
    }
    this.#activeTurnId = turn.id;
    this.#setTurnStatus(turn.id, "running");
  }

  #endAgentAttempt(willRetry: boolean): void {
    if (!this.#pendingLiveErrorTurnId) return;
    // A failed attempt's emitted tool calls can never execute within it, so they
    // must not keep reporting "running" during a retry. If Pi still executes
    // one, a later live execution event restores "running".
    this.#store.finalizeUnresolvedTools();
    if (willRetry) {
      this.#setTurnStatus(this.#pendingLiveErrorTurnId, "running");
      return;
    }
    this.#setTurnStatus(this.#pendingLiveErrorTurnId, "error", Date.now());
    this.#pendingLiveErrorTurnId = null;
  }

  #settleAgentTurn(aborted: boolean): void {
    this.#recoveringQueueContent = false;
    this.#store.finalizeUnresolvedTools();
    if (this.#activeTurnId) {
      const turn = this.#turn(this.#activeTurnId);
      if (aborted && turn.status !== "aborted") {
        this.#setTurnStatus(turn.id, "aborted", Date.now());
      } else if (turn.status === "running") {
        this.#setTurnStatus(turn.id, this.#pendingLiveErrorTurnId === turn.id ? "error" : "completed", Date.now());
      }
    }
    this.#pendingLiveErrorTurnId = null;
    this.#activeTurnId = null;
    this.#resetStreamingAssistant();
  }

  #resetStreamingAssistant({ keepPendingResponse = false } = {}): void {
    this.#assistantMessageAdapter.reset();
    if (keepPendingResponse && this.#responseMetrics?.id === undefined) return;
    if (this.#responseMetrics?.metrics.durationMs === undefined) this.#responseMetrics = undefined;
  }

  #placeCustomMessageEntry(entry: RpcSessionEntry, kind: "entry-appended" | "persisted", turnId?: string): void {
    this.#store.placeCustomMessage({
      source: { kind, entryId: entry.id },
      turnId,
      customType: stringValue(entry.customType, "custom"),
      fallbackViewId: entry.id,
      ...(entry.display === true ? {
        buildItem: (viewId: string) => customMessageView(
          entry,
          this.#validatedBlocks(entry.content, undefined, viewId),
          viewId,
        ),
      } : {}),
    });
  }

  #applyCustomMessageEvent(event: RpcEvent): boolean {
    const message = event.message;
    if (!isRecord(message) || message.role !== "custom") return false;
    // Custom messages are complete at message_end and must never enter or reset
    // the assistant delta assembler, including when they are hidden.
    if (event.type !== "message_end") return true;
    if (typeof message.customType !== "string" || (typeof message.content !== "string" && !Array.isArray(message.content))) return true;

    const customType = message.customType;
    const timestamp = numericValue(message.timestamp) ?? Date.now();
    this.#store.placeCustomMessage({
      source: { kind: "live" },
      turnId: this.#activeTurnId ?? undefined,
      customType,
      fallbackViewId: `custom-live-${timestamp}-${++this.#sequence}`,
      ...(message.display === true ? {
        buildItem: (viewId: string): CustomMessageView => ({
          id: viewId,
          type: "customMessage",
          customType,
          blocks: this.#validatedBlocks(message.content, undefined, viewId),
          timestamp,
        }),
      } : {}),
    });
    return true;
  }

  #applyAssistantMessageEvent(event: RpcEvent): AssistantPlacement | undefined {
    const message = this.#assistantMessageAdapter.adapt(event);
    if (!message) return undefined;
    const correlationKey = adaptedCorrelationKey(message);
    if (!correlationKey || this.#store.hasPersistedAssistantOwnership(correlationKey)) return undefined;

    const timestamp = message.timestamp ?? Date.now();
    const turn = this.#activeTurn() ?? this.#ensureLiveTurn(timestamp);
    this.#activeTurnId = turn.id;
    const status: MessageStatus = message.phase === "final"
      ? assistantMessageStatus(message.stopReason, message.errorMessage)
      : message.legacyFailure ?? "streaming";
    const placement = this.#store.placeAssistant({
      turnId: turn.id,
      source: {
        kind: "live",
        correlationKey,
        fallbackViewMessageId: adaptedViewMessageId(message, `assistant-live-${timestamp}-${++this.#sequence}`),
      },
      buildActivities: (viewId) => assistantActivities(
        viewId,
        message.parts,
        message.errorMessage,
        status,
        timestamp,
        (content, idPrefix) => this.#validatedBlocks(content, undefined, idPrefix),
      ),
    });
    if (placement.kind !== "placed") return undefined;
    this.#updateResponseMetrics(placement.viewMessageId, message, event, status);
    if (status === "streaming") this.#setTurnStatus(turn.id, "running");
    else if (status === "error") {
      this.#pendingLiveErrorTurnId = turn.id;
      this.#setTurnStatus(turn.id, "running");
    } else if (status === "aborted") {
      this.#pendingLiveErrorTurnId = null;
      this.#setTurnStatus(turn.id, "aborted", Date.now());
    } else if (!continuesWithTools(message.stopReason, message.parts)) {
      this.#pendingLiveErrorTurnId = null;
      this.#setTurnStatus(turn.id, "completed", Date.now());
    }
    return { turnId: turn.id, viewMessageId: placement.viewMessageId, status, timestamp };
  }

  #updateResponseMetrics(id: string, message: AdaptedAssistantMessage, event: RpcEvent, status: MessageStatus): void {
    if (status === "error" || status === "aborted" || message.stopReason === "deferred") {
      this.#responseMetrics = undefined;
      return;
    }
    const meter = this.#responseMetrics;
    const observed = meter?.id === undefined || meter.id === id ? meter : undefined;
    // A turn begins before request preparation. Prefer Pi's request timestamp once known.
    const startedAt = observed?.id === id ? observed.metrics.startedAt : message.timestamp ?? observed?.metrics.startedAt;
    if (message.phase === "streaming") {
      // Some providers repeat the opening usage count in every delta.
      const outputTokens = estimateOutputTokens(message.parts);
      this.#responseMetrics = { id, metrics: {
        startedAt: startedAt ?? Date.now(),
        ...(outputTokens > 0 ? { outputTokens, estimated: true } : {}),
      } };
      return;
    }
    const rawMessage = recordValue(event.message);
    const output = recordValue(rawMessage.usage).output;
    const reported = typeof output === "number" && Number.isSafeInteger(output) && output > 0 ? output : undefined;
    const nativeDuration = rawMessage.durationMs;
    const observedDuration = observed && startedAt !== undefined ? Math.max(0, Date.now() - startedAt) : undefined;
    const durationMs = typeof nativeDuration === "number" && Number.isFinite(nativeDuration) && nativeDuration > 0
      ? nativeDuration : observedDuration;
    const outputTokens = reported ?? estimateOutputTokens(message.parts);
    this.#responseMetrics = outputTokens > 0 && startedAt !== undefined && durationMs ? { id, metrics: {
      startedAt, durationMs, outputTokens,
      ...(reported === undefined ? { estimated: true } : {}),
    } } : undefined;
  }

  #applyToolStart(event: RpcEvent): void {
    if (typeof event.toolCallId !== "string") return;
    const startedAt = Date.now();
    const turn = this.#liveToolTurnOrCreate(event.toolCallId);
    if (turn) this.#activeTurnId = turn.id;
    this.#store.upsertTool({
      source: { kind: "live" },
      fallbackTurnId: turn?.id,
      toolCallId: event.toolCallId,
      name: stringValue(event.toolName, "tool"),
      args: recordValue(event.args),
      status: "running",
      isError: false,
      startedAt,
      timestamp: startedAt,
    });
  }

  #applyToolUpdate(event: RpcEvent): void {
    if (typeof event.toolCallId !== "string") return;
    const turn = this.#liveToolTurnOrCreate(event.toolCallId);
    this.#store.upsertTool({
      source: { kind: "live" },
      fallbackTurnId: turn?.id,
      toolCallId: event.toolCallId,
      name: stringValue(event.toolName, "tool"),
      args: recordValue(event.args),
      status: "running",
      ...extractToolOutput(event.partialResult, event.toolCallId, 80_000, this.#maxImages, this.#maxImageBytes),
      isError: false,
      timestamp: Date.now(),
    });
  }

  #applyToolEnd(event: RpcEvent): void {
    if (typeof event.toolCallId !== "string") return;
    const endedAt = Date.now();
    const turn = this.#liveToolTurnOrCreate(event.toolCallId);
    const isError = event.isError === true;
    const diff = extractToolDiff(event.result);
    const durationMs = durationValue(event.durationMs);
    this.#store.upsertTool({
      source: { kind: "live" },
      fallbackTurnId: turn?.id,
      toolCallId: event.toolCallId,
      name: stringValue(event.toolName, "tool"),
      args: recordValue(event.args),
      status: isError ? "error" : "complete",
      ...extractToolOutput(event.result, event.toolCallId, 160_000, this.#maxImages, this.#maxImageBytes),
      ...(diff ? { diff } : {}),
      isError,
      endedAt,
      ...(durationMs === undefined ? {} : { durationMs }),
      timestamp: endedAt,
    });
  }

  #liveToolTurnOrCreate(toolCallId: string): AgentTurnView | undefined {
    return this.#activeTurn() ?? (this.#store.hasTool(toolCallId) ? undefined : this.#ensureLiveTurn(Date.now()));
  }

  #applyLiveCompaction(event: RpcEvent): string | undefined {
    const result = recordValue(event.result);
    if (
      typeof result.summary !== "string"
      || typeof result.tokensBefore !== "number"
      || typeof result.firstKeptEntryId !== "string"
    ) return undefined;
    const timestamp = Date.now();
    if (event.willRetry === true && this.#activeTurnId) {
      this.#setTurnStatus(this.#activeTurnId, "running");
    }
    const source: CompactionSource = {
      kind: "live",
      firstKeptEntryId: result.firstKeptEntryId,
      fallbackViewId: `compaction-live-${timestamp}-${++this.#sequence}`,
    };
    const placement = this.#store.placeCompaction({
      turnId: this.#activeTurnId ?? undefined,
      source,
      buildItem: (viewId): CompactionView => ({
        id: viewId,
        type: "compaction",
        summary: result.summary as string,
        tokensBefore: result.tokensBefore as number,
        timestamp,
      }),
    });
    return placement.kind === "conflict" ? undefined : `compaction-${placement.viewId}`;
  }

  #alignActiveTurnAwaitingUserMessage(event: RpcEvent): boolean {
    const turn = this.#activeTurn();
    if (
      !turn?.userMessage
      || turn.userMessage.sourceEntryId
      || this.#eligibleLiveTurnIdSet.has(turn.id)
    ) return false;
    return this.#alignActiveUserMessage(event);
  }

  #applyRecoveredUserMessage(event: RpcEvent): boolean {
    const message = event.message;
    if (!this.#recoveringQueueContent || !isRecord(message) || message.role !== "user") return false;
    const active = this.#activeTurn();
    const timestamp = numericValue(message.timestamp) ?? Date.now();
    // An initial optimistic prompt can still await its first user event. Adopt that
    // structural slot, never a queued prompt identified by content or timestamp.
    if (active?.userMessage && !active.userMessage.sourceEntryId && !this.#eligibleLiveTurnIdSet.has(active.id)) {
      this.#replaceTurn({
        ...active,
        startedAt: timestamp,
        userMessage: {
          ...active.userMessage,
          timestamp,
          blocks: this.#validatedBlocks(message.content, message.attachments, active.userMessage.id),
        },
      });
      this.#markLiveTurnEligible(active.id);
      return true;
    }
    // Keep existing display-queue bookkeeping, without claiming exact membership
    // in Pi's selected-but-undelivered race. It must not supply transcript content.
    this.#takeNextQueuedPrompt();
    if (active?.status === "running") this.#setTurnStatus(active.id, "completed", timestamp);
    this.#resetStreamingAssistant({ keepPendingResponse: true });
    const turn = this.#createUserTurn("", [], timestamp);
    turn.userMessage.blocks = this.#validatedBlocks(message.content, message.attachments, turn.userMessage.id);
    this.#store.appendItem(turn);
    this.#activeTurnId = turn.id;
    this.#markLiveTurnEligible(turn.id);
    return true;
  }

  #tryPromoteQueuedUserMessage(event: RpcEvent): boolean {
    if (!this.hasPromotableQueuedPrompts()) return false;
    const message = event.message;
    if (!isRecord(message) || message.role !== "user") return false;

    const promoted = this.#takeNextQueuedPrompt();
    if (!promoted) return false;
    if (this.#activeTurnId) {
      const prior = this.#turn(this.#activeTurnId);
      if (prior.status === "running") this.#setTurnStatus(prior.id, "completed", Date.now());
    }
    this.#resetStreamingAssistant({ keepPendingResponse: true });

    const timestamp = numericValue(message.timestamp) ?? promoted.timestamp;
    const turn = this.#createUserTurn(promoted.text, promoted.images, timestamp, promoted.id);
    this.#store.appendItem(turn);
    this.#activeTurnId = turn.id;
    this.#markLiveTurnEligible(turn.id);
    return true;
  }

  #alignActiveUserMessage(event: RpcEvent): boolean {
    const message = event.message;
    if (!isRecord(message) || message.role !== "user") return false;
    const turn = this.#activeTurn();
    if (!turn?.userMessage) return true;

    const timestamp = numericValue(message.timestamp) ?? turn.startedAt;
    this.#replaceTurn({
      ...turn,
      startedAt: timestamp,
      userMessage: { ...turn.userMessage, timestamp },
    });
    this.#markLiveTurnEligible(turn.id);
    return true;
  }

  #markLiveTurnEligible(turnId: string): void {
    if (this.#eligibleLiveTurnIdSet.has(turnId)) return;
    this.#eligibleLiveTurnIdSet.add(turnId);
    this.#eligibleLiveTurnIds.push(turnId);
  }

  #finishLiveForkDelivery(message: Record<string, unknown>): void {
    this.#userDeliveryVersion += 1;
    const turn = this.#activeTurn();
    const pendingTurnId = this.#liveForkPendingTurnId;
    this.#liveForkPendingTurnId = undefined;
    if (!this.#liveForkTracking) return;
    if (this.#recoveringQueueContent || !turn?.userMessage || turn.id !== pendingTurnId || turn.userMessage.sourceEntryId
      || !matchesDisplayedUserContent(turn.userMessage, message)) {
      this.#disarmLiveForkTracking();
      return;
    }
    this.#replaceTurn({ ...turn, userMessage: { ...turn.userMessage, forkEligible: true } });
  }

  #disarmLiveForkTracking(): void {
    if (this.#liveForkTracking) {
      for (const id of this.#eligibleLiveTurnIds) {
        const turn = this.#findTurn(id);
        if (!turn?.userMessage?.forkEligible) continue;
        this.#replaceTurn({ ...turn, userMessage: withoutForkEligibility(turn.userMessage) });
      }
    }
    this.#liveForkTracking = false;
  }

  #takeEligibleLiveTurnId(): string | undefined {
    while (this.#eligibleLiveTurnIds.length > 0) {
      const turnId = this.#eligibleLiveTurnIds.shift();
      if (!turnId) continue;
      this.#eligibleLiveTurnIdSet.delete(turnId);
      const turn = this.#findTurn(turnId);
      if (turn?.userMessage && !turn.userMessage.sourceEntryId) return turnId;
    }
    return undefined;
  }

  #promoteNextQueuedPrompt(): AgentTurnView | undefined {
    const next = this.#takeNextQueuedPrompt();
    if (!next) return undefined;
    const turn = this.#createUserTurn(next.text, next.images, next.timestamp, next.id);
    this.#store.appendItem(turn);
    return turn;
  }

  /** Takes the next prompt Pi has (steers first); prompts FrostPi still holds stay queued. */
  #takeNextQueuedPrompt(): QueuedPromptView | undefined {
    const steer = this.#queuedSteers.find((item) => !this.#localOnlyQueuedIds.has(item.id));
    if (steer) {
      this.#queuedSteers = this.#queuedSteers.filter((item) => item !== steer);
      return steer;
    }
    const followUp = this.#queuedFollowUps.find((item) => !this.#localOnlyQueuedIds.has(item.id));
    if (followUp) this.#queuedFollowUps = this.#queuedFollowUps.filter((item) => item !== followUp);
    return followUp;
  }

  #refreshBranchControls(branchEdges: readonly ActiveBranchEdge[]): void {
    const controls = new Map(branchEdges.map((edge) => [branchControlId(edge), branchControlView(edge)]));
    this.#store.mapItems((item) => {
      if (item.type === "branchControl") return controls.get(item.id) ?? item;
      if (item.type !== "turn") return item;
      return {
        ...item,
        items: item.items.map((turnItem) => turnItem.type === "branchControl" ? controls.get(turnItem.id) ?? turnItem : turnItem),
      };
    });
  }

  #appendPersistedItem(item: ConversationAnnotationView | BranchControlView): void {
    if (this.#persistedTurn) {
      this.#store.upsertTurnItem(this.#persistedTurn.turnId, item);
      return;
    }
    this.#store.appendItem(item);
  }

  #appendLiveItem(item: ConversationAnnotationView | BranchControlView): void {
    if (this.#activeTurnId) {
      this.#store.upsertTurnItem(this.#activeTurnId, item);
      return;
    }
    this.#store.appendItem(item);
  }

  #persistedTurnFor(entryId: string, timestamp: number): AgentTurnView {
    if (this.#persistedTurn) return this.#turn(this.#persistedTurn.turnId);
    const turn: AgentTurnView = {
      id: `turn-${entryId}`,
      type: "turn",
      items: [],
      status: "running",
      startedAt: timestamp,
    };
    this.#store.appendItem(turn);
    this.#persistedTurn = { turnId: turn.id, phase: "active" };
    return turn;
  }

  #completePersistedTurn(force: boolean, endedAt = Date.now()): void {
    if (!this.#persistedTurn) return;
    const turn = this.#findTurn(this.#persistedTurn.turnId);
    // An unfinished snapshot is not a turn boundary. Keep the persisted cursor
    // while live work continues, even when the current assistant ended toolUse.
    if (!force && this.#activeTurn()?.status === "running") return;
    // A pending error without a live-finalized failure may still continue.
    if (
      this.#persistedTurn.phase === "error-awaiting-continuation"
      && !force
      && turn?.status !== "error"
    ) return;
    if (turn?.status === "running") {
      const status = this.#persistedTurn.phase === "error-awaiting-continuation" ? "error" : "completed";
      this.#setTurnStatus(turn.id, status, endedAt);
    }
    this.#persistedTurn = null;
  }

  #ensureLiveTurn(timestamp: number): AgentTurnView {
    const turn: AgentTurnView = {
      id: `turn-orphan-live-${timestamp}-${++this.#sequence}`,
      type: "turn",
      items: [],
      status: "running",
      startedAt: timestamp,
    };
    this.#store.appendItem(turn);
    this.#activeTurnId = turn.id;
    return turn;
  }

  #createUserTurn(
    text: string,
    images: readonly WebviewImageInput[] | readonly ImageAttachmentView[],
    timestamp: number,
    promotedId?: string,
  ): AgentTurnView & { userMessage: ConversationMessageView } {
    const blocks: MessageBlockView[] = [];
    if (text) blocks.push({ type: "text", text });
    const resolvedImages = toImageViews(images);
    if (resolvedImages.length > 0) blocks.push({ type: "images", images: resolvedImages });
    const message: ConversationMessageView = {
      id: `local-user-${timestamp}-${++this.#sequence}`,
      role: "user",
      blocks,
      status: "complete",
      timestamp,
    };
    return {
      // Only an actual promotion transfers identity. Recovery consumes display slots without this guarantee.
      id: promotedId ?? `turn-${message.id}`,
      type: "turn",
      userMessage: message,
      items: [],
      status: "running",
      startedAt: timestamp,
    };
  }

  #setTurnStatus(turnId: string, status: AgentTurnStatus, endedAt?: number): void {
    this.#store.setTurnStatus(turnId, status, endedAt);
  }

  #activeTurn(): AgentTurnView | undefined {
    return this.#activeTurnId ? this.#findTurn(this.#activeTurnId) : undefined;
  }

  #findTurn(turnId: string): AgentTurnView | undefined {
    return this.#store.findTurn(turnId);
  }

  #turn(turnId: string): AgentTurnView {
    return this.#store.turn(turnId);
  }

  #replaceTurn(next: AgentTurnView): void {
    this.#store.replaceTurn(next);
  }

  #replaceTurnAtEnd(next: AgentTurnView): void {
    this.#store.replaceTurnAtEnd(next);
  }

  #conversationItems(): Array<ConversationAnnotationView | BranchControlView | AgentActivityView> {
    return this.#store.conversationItems();
  }

  #analyzeAssistantMessage(placement: AssistantPlacement, message: unknown): void {
    if (!this.#cacheMissNoticesEnabled || this.#cacheAnalyzedAssistantIds.has(placement.viewMessageId)) return;

    const result = advanceCacheAnalysis(this.#cacheAnalysis, message, this.#cacheModels);
    if (result.state === this.#cacheAnalysis) return;
    this.#cacheAnalysis = result.state;
    this.#cacheAnalyzedAssistantIds.add(placement.viewMessageId);

    if (
      result.miss
      && placement.status !== "error"
      && placement.status !== "aborted"
      && isSignificantCacheMiss(result.miss)
    ) {
      this.#store.upsertTurnItem(placement.turnId, cacheMissNotice(placement.viewMessageId, result.miss, placement.timestamp));
    }
  }

  #applyCacheResetBoundary(boundaryId: string): void {
    if (!this.#cacheMissNoticesEnabled || this.#cacheResetBoundaryIds.has(boundaryId)) return;
    this.#cacheResetBoundaryIds.add(boundaryId);
    this.#cacheAnalysis = emptyCacheAnalysis();
  }

  #resetCacheAnalysis(): void {
    this.#cacheAnalysis = emptyCacheAnalysis();
    this.#cacheAnalyzedAssistantIds.clear();
    this.#cacheResetBoundaryIds.clear();
  }

  #removeCacheMissNotices(): void {
    if (!this.#conversationItems().some((item) => item.id.startsWith(CACHE_MISS_NOTICE_ID_PREFIX))) return;
    this.#store.mapItems((item) => item.type === "turn"
      ? {
          ...item,
          items: item.items.filter((turnItem) => (
            turnItem.type !== "notice" || !turnItem.id.startsWith(CACHE_MISS_NOTICE_ID_PREFIX)
          )),
        }
      : item);
    this.#markContentChanged();
  }

  #validatedBlocks(content: unknown, attachments: unknown, idPrefix: string): MessageBlockView[] {
    const blocks = contentToBlocks(content, attachments, idPrefix);
    const images = blocks.flatMap((block) => block.type === "images" ? block.images : []);
    validateProjectedImageAttachments(images, this.#maxImages, this.#maxImageBytes);
    return blocks;
  }

  #markContentChanged(): void {
    this.#contentRevision += 1;
  }
}

function withoutForkEligibility(message: ConversationMessageView): ConversationMessageView {
  const copy = { ...message };
  delete copy.forkEligible;
  return copy;
}

/** Reject mismatched optimistic content; never use it to locate a slot or an entry. */
function matchesDisplayedUserContent(view: ConversationMessageView, delivery: Record<string, unknown>): boolean {
  const delivered = contentToBlocks(delivery.content, delivery.attachments, view.id);
  return view.blocks.length === delivered.length && view.blocks.every((block, index) => {
    const other = delivered[index];
    if (block.type === "text") return other?.type === "text" && block.text === other.text;
    return block.type === "images" && other?.type === "images" && block.images.length === other.images.length
      && block.images.every((image, i) => image.dataUrl === other.images[i]?.dataUrl);
  });
}

function estimateOutputTokens(parts: readonly AdaptedAssistantPart[]): number {
  let characters = 0;
  for (const part of parts) {
    if (part.type === "text" || part.type === "thinking") characters += part.text.length;
    if (part.type === "tool") {
      characters += part.tool.state === "preparing" ? part.tool.rawArguments.length
        : part.tool.name.length + JSON.stringify(part.tool.arguments).length;
    }
  }
  // Match Pi's characters-per-token heuristic.
  return Math.ceil(characters / 4);
}

function cacheMissNotice(viewMessageId: string, miss: CacheMiss, timestamp: number): SessionNoticeView {
  const cost = miss.missedCost >= 0.01 ? ` (~$${miss.missedCost.toFixed(2)})` : "";
  const reBilled = `${formatTokens(miss.missedTokens)} tokens re-billed${cost}`;
  const label = miss.modelChanged
    ? "Cache miss after model switch"
    : miss.idleMs >= CACHE_MISS_IDLE_TTL_MS
      ? `Cache miss after ${Math.round(miss.idleMs / 60_000)}m idle`
      : "Cache miss";
  return {
    id: `${CACHE_MISS_NOTICE_ID_PREFIX}${viewMessageId}`,
    type: "notice",
    text: `${label}: ${reBilled}`,
    level: "warning",
    timestamp,
  };
}

function formatTokens(count: number): string {
  if (count < 1_000) return count.toString();
  if (count < 10_000) return `${(count / 1_000).toFixed(1)}k`;
  if (count < 1_000_000) return `${Math.round(count / 1_000)}k`;
  if (count < 10_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  return `${Math.round(count / 1_000_000)}M`;
}

function persistedUserTurn(
  entry: RpcSessionEntry,
  timestamp: number,
  blocks: MessageBlockView[],
): AgentTurnView {
  return {
    id: `turn-${entry.id}`,
    type: "turn",
    userMessage: {
      id: `message-${entry.id}`,
      sourceEntryId: entry.id,
      role: "user",
      blocks,
      status: "complete",
      timestamp,
    },
    items: [],
    status: "running",
    startedAt: timestamp,
  };
}

function assistantActivities(
  messageId: string,
  parts: readonly AdaptedAssistantPart[],
  errorMessage: string | undefined,
  status: MessageStatus,
  timestamp: number,
  blocksFromContent: (content: unknown, idPrefix: string) => MessageBlockView[],
): AgentActivityView[] {
  const activities: AgentActivityView[] = [];
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index]!;
    if (part.type === "thinking") {
      const run = thinkingRunText(parts, index);
      index = run.lastIndex;
      // Trim only to detect empty runs: leading spaces can be Markdown code indentation.
      if (run.text.trim()) {
        activities.push({
          id: `${messageId}:reasoning:${part.contentIndex}`,
          type: "reasoning",
          text: run.text,
          status,
          timestamp,
        });
      }
    } else if (part.type === "text" && part.text) {
      activities.push(responseActivity(messageId, part.contentIndex, [{ type: "text", text: part.text }], status, timestamp));
    } else if (part.type === "image") {
      activities.push(responseActivity(
        messageId,
        part.contentIndex,
        blocksFromContent([part.content], `${messageId}-${part.contentIndex}`),
        status,
        timestamp,
      ));
    } else if (part.type === "tool") {
      const tool = part.tool.state === "preparing"
        ? {
            state: "preparing" as const,
            rawArguments: part.tool.rawArguments,
            status: "running" as const,
            isError: false,
            startedAt: timestamp,
          }
        : createToolView(part.tool.id, part.tool.name, part.tool.arguments, timestamp);
      activities.push({
        id: `${messageId}:tool:${part.contentIndex}`,
        type: "tool",
        tool,
        timestamp,
      });
    }
  }
  if (status === "error" && errorMessage) {
    const errorIndex = Math.max(-1, ...parts.map((part) => part.contentIndex)) + 1;
    activities.push(responseActivity(messageId, errorIndex, [{ type: "error", text: errorMessage }], status, timestamp));
  }
  if (status === "aborted" && !activities.some((activity) => activity.type === "response")) {
    const stoppedIndex = Math.max(-1, ...parts.map((part) => part.contentIndex)) + 1;
    activities.push(responseActivity(messageId, stoppedIndex, [], status, timestamp));
  }
  return activities;
}

/**
 * One reasoning activity covers a run of adjacent thinking blocks. A provider may split one answer's
 * reasoning into several blocks (the OpenAI Responses API emits one reasoning item per summary
 * part). Pi replays those blocks separately, so the projection joins only the run and keeps the
 * first block's content index as the activity identity. A text or tool part ends the run.
 */
function thinkingRunText(
  parts: readonly AdaptedAssistantPart[],
  startIndex: number,
): { text: string; lastIndex: number } {
  const start = parts[startIndex];
  if (start?.type !== "thinking") return { text: "", lastIndex: startIndex };
  let text = start.text;
  let lastIndex = startIndex;
  for (let next = startIndex + 1; next < parts.length; next += 1) {
    const adjacent = parts[next];
    if (adjacent?.type !== "thinking") break;
    text = joinThinking(text, adjacent.text);
    lastIndex = next;
  }
  return { text, lastIndex };
}

function joinThinking(left: string, right: string): string {
  if (!left.trim()) return right;
  if (!right.trim()) return left;
  return `${left}\n\n${right}`;
}

function responseActivity(
  messageId: string,
  partIndex: number,
  blocks: MessageBlockView[],
  status: MessageStatus,
  timestamp: number,
): ResponseActivityView {
  return {
    id: `${messageId}:response:${partIndex}`,
    type: "response",
    blocks,
    status,
    timestamp,
  };
}

function branchSummaryView(entry: RpcSessionEntry): BranchSummaryView {
  return {
    id: entry.id,
    type: "branchSummary",
    summary: stringValue(entry.summary, ""),
    timestamp: entryTimestamp(entry),
  };
}

function customMessageView(entry: RpcSessionEntry, blocks: MessageBlockView[], viewId = entry.id): CustomMessageView {
  return {
    id: viewId,
    type: "customMessage",
    customType: stringValue(entry.customType, "custom"),
    blocks,
    timestamp: entryTimestamp(entry),
  };
}

function branchControlView(edge: ActiveBranchEdge): BranchControlView {
  return {
    id: branchControlId(edge),
    type: "branchControl",
    branchPointId: edge.branchPointId,
    activeChildEntryId: edge.activeChildEntryId,
    pathCount: edge.pathCount,
  };
}

function branchControlId(edge: ActiveBranchEdge): string {
  return `branch-control:${edge.branchPointId ?? "root"}:${edge.activeChildEntryId}`;
}

function isBranchControl(
  item: ConversationAnnotationView | BranchControlView | AgentActivityView,
): item is BranchControlView {
  return item.type === "branchControl";
}

function queuedPrompt(
  id: string,
  text: string,
  images: WebviewImageInput[],
  timestamp: number,
): QueuedPromptView {
  return { id, text, images: toImageViews(images), timestamp };
}

function toImageViews(
  images: readonly WebviewImageInput[] | readonly ImageAttachmentView[],
): ImageAttachmentView[] {
  return images.map((image) => "dataUrl" in image ? image : {
    id: image.id,
    name: image.name,
    mimeType: image.mimeType,
    dataUrl: `data:${image.mimeType};base64,${image.data}`,
    size: image.size,
  });
}

function adaptedViewMessageId(message: AdaptedAssistantMessage, fallback: string): string {
  if (message.id !== undefined) return message.id;
  if (message.timestamp !== undefined) return `assistant-${message.timestamp}`;
  return fallback;
}

function adaptedCorrelationKey(message: AdaptedAssistantMessage): MessageCorrelationKey | undefined {
  if (message.id !== undefined) return `id:${message.id}`;
  if (message.timestamp !== undefined) return `timestamp:${message.timestamp}`;
  return undefined;
}

function messageCorrelationKey(message: Record<string, unknown>): MessageCorrelationKey | undefined {
  if (typeof message.id === "string") return `id:${message.id}`;
  if (typeof message.timestamp === "number" && Number.isFinite(message.timestamp)) {
    return `timestamp:${message.timestamp}`;
  }
  return undefined;
}

function persistedAssistantSource(
  entry: RpcSessionEntry,
): Extract<AssistantMessageSource, { kind: "persisted" }> | undefined {
  if (entry.type !== "message" || !isRecord(entry.message) || entry.message.role !== "assistant") return undefined;
  const correlationKey = messageCorrelationKey(entry.message);
  return {
    kind: "persisted",
    entryId: entry.id,
    ...(correlationKey ? { correlationKey } : {}),
    fallbackViewMessageId: `assistant-${entry.id}`,
  };
}

function hasCompactionWithoutCorrelationKey(entry: RpcSessionEntry): boolean {
  return entry.type === "compaction" && typeof entry.firstKeptEntryId !== "string";
}

function persistedCompactionSource(
  entry: RpcSessionEntry,
): Extract<CompactionSource, { kind: "persisted" }> | undefined {
  if (entry.type !== "compaction") return undefined;
  return {
    kind: "persisted",
    entryId: entry.id,
    // Full replacement has no provisional compaction to adopt, so an entry-local
    // fallback preserves distinct persisted records from newer session formats.
    firstKeptEntryId: typeof entry.firstKeptEntryId === "string"
      ? entry.firstKeptEntryId
      : `persisted-entry:${entry.id}`,
    fallbackViewId: entry.id,
  };
}

/**
 * Pi runs an assistant's tool calls and continues the turn whatever stop reason the provider
 * gave, unless the request failed or was aborted. Gemini behind an OpenAI-compatible endpoint
 * reports "stop" with tool calls, and Pi's openai-completions path keeps that reason.
 */
function continuesWithTools(stopReason: unknown, parts: readonly AdaptedAssistantPart[]): boolean {
  if (stopReason === "toolUse") return true;
  return stopReason !== "error" && stopReason !== "aborted" && parts.some((part) => part.type === "tool");
}

function assistantMessageStatus(stopReason: unknown, errorMessage: unknown): MessageStatus {
  // Pi can serialize a standard AbortError as an error when aborting in a tool.
  if (stopReason === "aborted" || (stopReason === "error" && errorMessage === "This operation was aborted")) return "aborted";
  if (stopReason === "error") return "error";
  return "complete";
}

function statusToTurnStatus(status: MessageStatus): AgentTurnStatus {
  if (status === "streaming") return "running";
  if (status === "aborted") return "aborted";
  if (status === "error") return "error";
  return "completed";
}

function entryTimestamp(entry: RpcSessionEntry, message?: Record<string, unknown>): number {
  if (typeof entry.timestamp === "number" && Number.isFinite(entry.timestamp)) return entry.timestamp;
  if (typeof entry.timestamp === "string") {
    const parsed = Date.parse(entry.timestamp);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (message && typeof message.timestamp === "number" && Number.isFinite(message.timestamp)) return message.timestamp;
  return 0;
}

function retryAttempt(value: unknown): string | number {
  return typeof value === "number" || typeof value === "string" ? value : "?";
}

function numericValue(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/**
 * Pi's recorded execution duration for one tool call. A missing or malformed value means the
 * session was written before Pi reported durations, so the caller keeps the timestamp estimate.
 */
function durationValue(value: unknown): number | undefined {
  const ms = numericValue(value);
  return ms !== undefined && ms >= 0 ? ms : undefined;
}
