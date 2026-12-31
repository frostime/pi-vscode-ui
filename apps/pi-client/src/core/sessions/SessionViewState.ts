import { isDeepStrictEqual } from "node:util";

import type { RpcEvent, RpcSessionState } from "@frostime/pi-rpc";

import type { ConversationProjectionSnapshot } from "../conversation/ConversationProjection.js";
import { UNAVAILABLE_QUEUED_PROMPT_RECOVERY, type QueuedPromptRecoveryView } from "../../shared/model/queuedPromptRecoveryModel.js";
import type {
  AttachmentLimitsView,
  SessionRuntimeStatus,
  SessionViewModel,
} from "../../shared/model/sessionViewModel.js";

type SessionScalarView = Omit<
  SessionViewModel,
  "conversationItems" | "queuedSteers" | "queuedFollowUps" | "conversationContentRevision" | "queuedPromptRecovery" | "responseMetrics"
>;

export class SessionViewState {
  readonly #view: SessionScalarView;

  constructor(
    id: string,
    cwd: string,
    title: string,
    attachmentLimits: AttachmentLimitsView = { maxImageBytes: 10 * 1024 * 1024, maxImages: 12 },
    collapseTurnTrace = true,
    isEphemeral = false,
    collapseRunningTurnTrace = true,
  ) {
    this.#view = {
      id,
      title,
      cwd,
      status: "stopped",
      isEphemeral,
      isStreaming: false,
      isCompacting: false,
      isForking: false,
      historyStatus: "loaded",
      model: null,
      thinkingLevel: "off",
      availableModels: [],
      scopedModelIds: [],
      commands: [],
      attachmentLimits,
      collapseTurnTrace,
      collapseRunningTurnTrace,
      composerSendOnEnter: false,
      composerStreamingBehavior: "followUp",
      networkProxy: { mode: "inherit", label: "Inherited", restartRequired: false },
      questionTool: { configuredEnabled: false, appliedEnabled: false, restartRequired: false },
      pendingExtensionUi: [],
      extensionStatuses: [],
      extensionWidgets: [],
      sessionTreeAvailable: false,
      isNavigatingTree: false,
      isSummarizingTree: false,
    };
  }

  queueRecoveryAvailability(): "ready" | "compacting" | "unavailable" {
    if (this.#view.isCompacting) return "compacting";
    if ((this.#view.status !== "ready" && this.#view.status !== "running")
      || this.#view.historyStatus !== "loaded" || this.#view.isForking || this.#view.isNavigatingTree) return "unavailable";
    return "ready";
  }

  read(conversation: ConversationProjectionSnapshot, recovery: QueuedPromptRecoveryView = UNAVAILABLE_QUEUED_PROMPT_RECOVERY): SessionViewModel {
    return {
      ...this.#view,
      queuedPromptRecovery: recovery,
      conversationItems: [...conversation.items],
      queuedSteers: [...conversation.queuedSteers],
      queuedFollowUps: [...conversation.queuedFollowUps],
      conversationContentRevision: conversation.contentRevision,
      ...(conversation.responseMetrics ? { responseMetrics: conversation.responseMetrics } : {}),
    };
  }

  rebindSessionId(id: string): void {
    this.#view.id = id;
  }

  setStatus(status: SessionRuntimeStatus, error?: string): void {
    this.#view.status = status;
    if (status === "stopped" || status === "failed") {
      this.#view.isStreaming = false;
      this.#view.isCompacting = false;
    }
    if (error) this.#view.error = error;
    else delete this.#view.error;
  }

  applyState(state: RpcSessionState): void {
    this.#view.model = state.model;
    this.#view.thinkingLevel = state.thinkingLevel;
    this.#view.isStreaming = state.isStreaming;
    this.#view.isCompacting = state.isCompacting;
    if (state.sessionFile) this.#view.sessionFile = state.sessionFile;
    if (state.sessionId) this.#view.sessionId = state.sessionId;
    if (state.sessionName) this.#view.title = state.sessionName;
    this.#view.status = state.isStreaming ? "running" : "ready";
  }

  applyEvent(event: RpcEvent): void {
    switch (event.type) {
      case "agent_start":
        this.#view.status = "running";
        this.#view.isStreaming = true;
        break;
      case "agent_settled":
        this.#view.status = "ready";
        this.#view.isStreaming = false;
        break;
      case "compaction_start":
        this.#view.isCompacting = true;
        break;
      case "compaction_end":
        this.#view.isCompacting = false;
        break;
      case "session_info_changed":
        // Pi reports a cleared name as an absent field; only a real name moves the title.
        if (typeof event.name === "string" && event.name) this.setTitle(event.name);
        break;
      default:
        return;
    }
  }

  setForking(isForking: boolean): void {
    this.#view.isForking = isForking;
  }

  setComposerSeed(seed: NonNullable<SessionViewModel["composerSeed"]>): void {
    this.#view.composerSeed = seed;
  }

  clearComposerSeed(): void {
    if (!this.#view.composerSeed) return;
    delete this.#view.composerSeed;
  }

  setSessionTreeAvailable(available: boolean): void {
    this.#view.sessionTreeAvailable = available;
  }

  setNavigatingTree(isNavigatingTree: boolean, isSummarizingTree = false): void {
    this.#view.isNavigatingTree = isNavigatingTree;
    this.#view.isSummarizingTree = isNavigatingTree && isSummarizingTree;
  }

  /** `deferredReason` says why a deferred history was not loaded; any other status clears it. */
  setHistoryStatus(status: SessionViewModel["historyStatus"], deferredReason?: string): void {
    this.#view.historyStatus = status;
    if (status === "deferred" && deferredReason) this.#view.historyDeferredReason = deferredReason;
    else delete this.#view.historyDeferredReason;
  }

  setPartialHistory(partial: boolean): void {
    if (partial) this.#view.partialHistory = true;
    else delete this.#view.partialHistory;
  }

  setModels(models: SessionViewModel["availableModels"]): void {
    this.#view.availableModels = models;
  }

  setScopedModelIds(scopedModelIds: SessionViewModel["scopedModelIds"]): void {
    this.#view.scopedModelIds = [...scopedModelIds];
  }

  setCommands(commands: SessionViewModel["commands"]): void {
    this.#view.commands = commands;
  }

  updateStats(stats: NonNullable<SessionViewModel["stats"]>): boolean {
    if (isDeepStrictEqual(this.#view.stats, stats)) return false;
    this.#view.stats = stats;
    return true;
  }

  setCacheHitPercent(cacheHitPercent: number | undefined): void {
    if (cacheHitPercent === undefined) delete this.#view.cacheHitPercent;
    else this.#view.cacheHitPercent = cacheHitPercent;
  }

  setTitle(title: string): void {
    this.#view.title = title || "Untitled session";
  }

  setNetworkProxy(networkProxy: SessionViewModel["networkProxy"]): void {
    this.#view.networkProxy = networkProxy;
  }

  setQuestionTool(questionTool: SessionViewModel["questionTool"]): void {
    this.#view.questionTool = questionTool;
  }

  setAttachmentLimits(attachmentLimits: AttachmentLimitsView): void {
    this.#view.attachmentLimits = attachmentLimits;
  }

  setCollapseTurnTrace(collapseTurnTrace: boolean): void {
    this.#view.collapseTurnTrace = collapseTurnTrace;
  }

  setCollapseRunningTurnTrace(collapseRunningTurnTrace: boolean): void {
    this.#view.collapseRunningTurnTrace = collapseRunningTurnTrace;
  }

  /** A replaced conversation keeps the process, model catalogue and settings, and nothing of the old transcript. */
  resetForNewConversation(title: string): void {
    this.#view.title = title;
    delete this.#view.sessionFile;
    delete this.#view.sessionId;
    delete this.#view.stats;
    delete this.#view.cacheHitPercent;
    delete this.#view.composerSeed;
    delete this.#view.error;
  }

  setComposerPreferences(sendOnEnter: boolean, streamingBehavior: SessionViewModel["composerStreamingBehavior"]): void {
    this.#view.composerSendOnEnter = sendOnEnter;
    this.#view.composerStreamingBehavior = streamingBehavior;
  }

  setExtensionUi(
    pending: SessionViewModel["pendingExtensionUi"],
    statuses: SessionViewModel["extensionStatuses"],
    widgets: SessionViewModel["extensionWidgets"],
  ): void {
    this.#view.pendingExtensionUi = pending;
    this.#view.extensionStatuses = statuses;
    this.#view.extensionWidgets = widgets;
  }
}
