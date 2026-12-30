import { stat } from "node:fs/promises";

import {
  PiRpcApi,
  PiRpcCommandError,
  PiRpcConnection,
  createRpcDialect,
  isExtensionUiRequest,
  type RpcCommandDescriptor,
  type RpcEvent,
  type RpcExtensionUiRequest,
  type RpcExtensionUiResponse,
  type RpcModel,
  type RpcSessionEntry,
  type StreamingBehavior,
  type ThinkingLevel,
} from "@frostime/pi-rpc";

import type { WebviewImageInput } from "../../shared/bridge/webviewToHost.js";
import type { QuestionDraftSubmission } from "../../shared/question-tool/questionToolProtocol.js";
import type { AgentTurnView, ImageAttachmentView } from "../../shared/model/conversationModel.js";
import type { ComposerSeedView, SessionViewModel } from "../../shared/model/sessionViewModel.js";
import type { SessionContextSkillView, SessionContextSnapshot } from "../../shared/model/sessionContextModel.js";
import type { QueuedPromptRecoveryOutcome } from "../../shared/model/queuedPromptRecoveryModel.js";
import { canonicalPath } from "../_shared/canonicalPath.js";
import { cacheMissNoticesEnabled, loadPiSettings } from "../_shared/pi-settings/loadPiSettings.js";
import { normalizeImageAttachments, validateProjectedImageAttachments } from "../attachments/normalizeImageAttachment.js";
import type { FrostPiConfiguration } from "../configuration/configurationTypes.js";
import { assistantCacheHitPercent } from "../conversation/cacheMissDetection.js";
import { ConversationProjection } from "../conversation/ConversationProjection.js";
import { diagnosticErrorText } from "../diagnostics/diagnosticRedaction.js";
import type { RuntimeLogger } from "../diagnostics/RuntimeLogger.js";
import { ExtensionUiCoordinator } from "../extension-ui/ExtensionUiCoordinator.js";
import { QuestionToolExtensionBridge } from "../question-tool/QuestionToolExtensionBridge.js";
import { InspectSessionExtensionBridge } from "./inspect/InspectSessionExtensionBridge.js";
import { answersHostCommand, withHostCommands, type HostCommand, type HostCommandSupport } from "./hostCommands.js";
import { commandName, normalizePiSlashPrompt } from "./normalizePiSlashPrompt.js";
import { configuredPiInvocation } from "../configuration/configuredPiInvocation.js";
import { runtimeCompatibilityProfile, type RuntimeCompatibility } from "../configuration/runtimeCompatibility.js";
import { configuredLaunchArguments } from "../configuration/resumeLaunchArguments.js";
import { buildPiProcessEnvironment, proxyFingerprint, proxyModeLabel } from "../network/buildPiProcessEnvironment.js";
import type { ProxyCredentialsProvider } from "../network/proxyCredentials.js";
import { SessionTreeExtensionBridge, type SessionTreeSummaryOptions } from "./tree/SessionTreeExtensionBridge.js";
import {
  buildSessionTreeIndex,
  projectActiveBranchEdges,
  projectBranchEndChoices,
  projectEditableTarget,
  type BranchEndChoiceProjection,
} from "./tree/sessionTreeProjection.js";
import { SessionEntryState } from "./SessionEntryState.js";
import { resolvePiModelScope } from "../models/resolvePiModelScope.js";
import { SessionViewState } from "./SessionViewState.js";
import { OmpPromptCompatibility } from "./OmpPromptCompatibility.js";
import { QueuedPromptRecovery, type HeldQueuedPrompt } from "./QueuedPromptRecovery.js";

export type SessionModelReference = Pick<RpcModel, "provider" | "id">;

export interface ModelChoice {
  model: SessionViewModel["model"];
  thinkingLevel: ThinkingLevel;
}

export interface SessionRuntimeHost {
  readonly clientVersion: string;
  /** Read current host proxy settings for both restart-required state and process launch. */
  readHostProxy(): string | undefined;
}

export interface SessionRuntimeHooks {
  onChange(runtime: SessionRuntime): void;
  onEditorText(runtime: SessionRuntime, text: string): void;
  /** Last turn only, once the run (including queued OMP work) has settled. */
  onAgentRunSettled?(runtime: SessionRuntime, outcome: "completed" | "error"): void;
  onExtensionCommandCompletionUnconfirmed?(runtime: SessionRuntime, message: string): void;
}

/** Only failures after dispatch may have switched the process to another session. */
export class ForkOutcomeUnknown extends Error {}

export type ForkExecutionResult =
  | { cancelled: true }
  | { cancelled: false; text: string; images: ImageAttachmentView[] };

export class SessionRuntime {
  readonly #conversation: ConversationProjection;
  readonly #entries = new SessionEntryState();
  readonly #viewState: SessionViewState;
  readonly #configurationProvider: () => FrostPiConfiguration;
  readonly #proxySecrets: ProxyCredentialsProvider;
  readonly #logger: RuntimeLogger;
  readonly #hooks: SessionRuntimeHooks;
  readonly #host: SessionRuntimeHost;

  #id: string;
  #connection: PiRpcConnection | null = null;
  #api: PiRpcApi | null = null;
  #ompPrompts: OmpPromptCompatibility | null = null;
  #queuedPromptRecovery: QueuedPromptRecovery | null = null;
  #extensionUi: ExtensionUiCoordinator | null = null;
  #starting: Promise<void> | null = null;
  #historyLoading: Promise<void> | null = null;
  #historyEventBuffer: RpcEvent[] | null = null;
  #disposed = false;
  #lifecycleVersion = 0;
  #liveStatsRefreshTimer: ReturnType<typeof setTimeout> | null = null;
  #liveStatsRefreshVersion = 0;
  #appliedProxyFingerprint: string | null = null;
  #proxyRestartForced = false;
  #appliedQuestionToolEnabled: boolean | null = null;
  #appliedRuntimeCompatibility: RuntimeCompatibility = "pi";
  #abortRequested = false;
  /** Counts `agent_start` events, so a state read before the latest one is known to be stale. */
  #agentStarts = 0;
  /** Counts optimistic prompt admissions still awaiting `api.prompt` (e.g., async `input` hooks). */
  #pendingPromptAdmissions = 0;
  /** Monotonic counter incremented on each optimistic `appendUserPrompt`. */
  #promptSubmissions = 0;
  #heldForCompaction: HeldQueuedPrompt[] = [];
  #compactionReason: string | null = null;
  readonly #compactionStartWaiters = new Set<() => void>();
  #flushingHeldPrompts: Promise<void> | null = null;
  readonly #sessionTreeBridge: SessionTreeExtensionBridge | null;
  readonly #questionToolBridge: QuestionToolExtensionBridge | null;
  readonly #inspectSessionBridge: InspectSessionExtensionBridge | null;
  /** False until a command list from this process has shown which bundled adapters it loaded. */
  #adaptersDiscovered = false;
  /** True from the `/new` request until its new conversation is loaded or the request fails. */
  #startingNewConversation = false;

  constructor(
    id: string,
    readonly cwd: string,
    title: string,
    configurationProvider: () => FrostPiConfiguration,
    proxySecrets: ProxyCredentialsProvider,
    logger: RuntimeLogger,
    hooks: SessionRuntimeHooks,
    host: SessionRuntimeHost,
    sessionTreeArtifactPath?: string,
    questionToolArtifactPath?: string,
    readonly isEphemeral = false,
    /** Extra CLI tokens appended verbatim to every launch of this runtime; never persisted or logged. */
    readonly customLaunchArguments: readonly string[] = [],
    inspectSessionArtifactPath?: string,
  ) {
    this.#id = id;
    const initialConfiguration = configurationProvider();
    this.#conversation = new ConversationProjection(initialConfiguration.maxImageBytes, 12);
    this.#viewState = new SessionViewState(id, cwd, title, {
      maxImageBytes: initialConfiguration.maxImageBytes,
      maxImages: 12,
    }, initialConfiguration.collapseTurnTrace, isEphemeral, initialConfiguration.collapseRunningTurnTrace);
    this.#viewState.setComposerPreferences(initialConfiguration.sendOnEnter, initialConfiguration.streamingBehavior);
    this.#viewState.setQuestionTool({
      configuredEnabled: initialConfiguration.questionToolEnabled,
      appliedEnabled: initialConfiguration.questionToolEnabled,
      restartRequired: false,
    });
    this.#configurationProvider = configurationProvider;
    this.#proxySecrets = proxySecrets;
    this.#logger = logger;
    this.#hooks = hooks;
    this.#host = host;
    this.#sessionTreeBridge = sessionTreeArtifactPath ? new SessionTreeExtensionBridge(sessionTreeArtifactPath) : null;
    this.#questionToolBridge = questionToolArtifactPath ? new QuestionToolExtensionBridge(questionToolArtifactPath) : null;
    this.#inspectSessionBridge = inspectSessionArtifactPath ? new InspectSessionExtensionBridge(inspectSessionArtifactPath) : null;
  }

  get id(): string {
    return this.#id;
  }

  get view(): Readonly<SessionViewModel> {
    return this.#viewState.read(this.#conversation.read(), this.#queuedPromptRecovery?.view);
  }

  toolImage(toolCallId: string, imageId: string) {
    return this.#conversation.toolImage(toolCallId, imageId);
  }

  get snapshot(): SessionViewModel {
    return structuredClone(this.view);
  }

  get sessionFile(): string | undefined {
    return this.view.sessionFile;
  }

  markWaitingToStart(): void {
    if (this.#disposed || this.#connection?.started || this.#starting) return;
    this.#viewState.setStatus("queued");
    this.#notifyChange();
  }

  async start(
    sessionFile?: string,
    inheritedModel?: SessionModelReference,
    options?: { parallelForkHelper?: boolean },
  ): Promise<void> {
    if (this.#disposed) throw new Error("Session runtime is disposed");
    if (this.#starting) return this.#starting;
    if (this.#connection?.started) return;

    const lifecycleVersion = ++this.#lifecycleVersion;
    this.#viewState.setHistoryStatus(sessionFile ? "queued" : "loaded");
    if (sessionFile) this.#entries.reset();
    else this.#entries.replace([], null);
    this.#starting = this.#startInternal(sessionFile, lifecycleVersion, inheritedModel, options?.parallelForkHelper === true).finally(() => {
      this.#starting = null;
    });
    return this.#starting;
  }

  async stop(): Promise<void> {
    this.#lifecycleVersion += 1;
    this.#queuedPromptRecovery?.dispose();
    this.#conversation.finalizeLiveState();
    this.#viewState.setStatus("stopping");
    this.#stopLiveStatsRefresh();
    this.#notifyChange();
    await this.#extensionUi?.cancelAll();
    await this.#connection?.stop();
    await Promise.all([
      this.#sessionTreeBridge?.dispose(),
      this.#questionToolBridge?.dispose(),
      this.#inspectSessionBridge?.dispose(),
    ]);
    this.#connection = null;
    this.#api = null;
    this.#ompPrompts = null;
    this.#queuedPromptRecovery = null;
    this.#extensionUi = null;
    this.#historyEventBuffer = null;
    this.#entries.reset();
    this.#appliedProxyFingerprint = null;
    this.#proxyRestartForced = false;
    this.#appliedQuestionToolEnabled = null;
    this.#adaptersDiscovered = false;
    this.#resetCompactionState();
    // Local queue bubbles are ephemeral; a dead process cannot promote them.
    this.#conversation.clearQueuedPrompts();
    this.#viewState.setForking(false);
    this.#viewState.setStatus("stopped");
    this.refreshConfigurationState(false);
  }

  async dispose(): Promise<void> {
    this.#disposed = true;
    await this.stop();
  }

  async sendPrompt(text: string, images: WebviewImageInput[], requestedStreamingBehavior?: StreamingBehavior): Promise<void> {
    if (this.view.isForking) throw new Error("Wait for the session fork to finish before sending a prompt.");
    this.#assertNotStartingNewConversation();
    if (this.#flushingHeldPrompts) await this.#flushingHeldPrompts;
    await this.#submitPrompt(text, images, { streamingBehavior: requestedStreamingBehavior });
  }

  async #submitPrompt(
    text: string,
    images: WebviewImageInput[],
    options: {
      streamingBehavior?: StreamingBehavior | undefined;
      forceQueue?: boolean;
      attachStreamingBehavior?: boolean;
    } = {},
  ): Promise<void> {
    const api = this.#requireApi();
    const configuration = this.#configurationProvider();
    const normalizedImages = normalizeImageAttachments(images, configuration.maxImageBytes);
    // Pi extension matching requires a leading "/" and splits the name only on ASCII space (indexOf(" ")).
    // Normalize so composer/completion/paste whitespace cannot turn "/cmd args" into a model prompt.
    const message = normalizePiSlashPrompt(text);
    if (!message && normalizedImages.length === 0) return;
    if (message.startsWith("/") && !this.#runtimeCapabilities().slashCommands) {
      throw new Error("Slash commands are not supported by the selected runtime.");
    }

    const ompPrompts = this.#ompPrompts;
    if (ompPrompts && message.startsWith("/")) {
      // Refresh before admission, not just on completion selection: manually typed
      // commands and changed registrations must obey the same bounded surface.
      const commands = await api.getCommands();
      if (api !== this.#api || this.#disposed) throw new Error("The session process changed before submission.");
      this.#viewState.setCommands(commands);
      this.#notifyChange();
      ompPrompts.assertSupported(message, normalizedImages.length, commands);
    }
    let requestId: string | undefined;
    const extensionCommand = await this.#resolveImmediateExtensionCommand(message);
    if (api !== this.#api || this.#disposed) throw new Error("The session process changed before submission.");
    if (this.view.isForking) throw new Error("Wait for the session fork to finish before sending a prompt.");
    const streamingBehavior = options.streamingBehavior ?? configuration.streamingBehavior;

    // Pi refuses prompts during a manual compaction, so FrostPi holds them locally until
    // compaction_end. Mark them local-only so an extension run triggered meanwhile cannot claim them.
    if (!extensionCommand && this.view.isCompacting && this.#compactionHoldsPrompts()) {
      const queuedId = streamingBehavior === "steer"
        ? this.#conversation.enqueueSteer(message, images)
        : this.#conversation.enqueueFollowUp(message, images);
      this.#conversation.holdQueuedPrompt(queuedId);
      this.#heldForCompaction.push({ queuedId, text: message, images, streamingBehavior });
      this.#notifyChange();
      return;
    }

    // Park while streaming, while an earlier prompt still awaits promotion, or during an automatic
    // compaction inside a run; otherwise an idle-gap appendUserPrompt can steal the next agent_start.
    const hasPromotableQueued = this.#conversation.hasPromotableQueuedPrompts();
    const queuePrompt = !extensionCommand
      && (options.forceQueue === true || this.view.isStreaming || hasPromotableQueued || this.view.isCompacting);

    if (queuePrompt) {
      const recovery = this.#queuedPromptRecovery;
      if (!recovery) throw new Error("The session is not ready to accept queued messages.");
      const queuedId = streamingBehavior === "steer"
        ? this.#conversation.enqueueSteer(message, images)
        : this.#conversation.enqueueFollowUp(message, images);
      this.#notifyChange();
      try {
        await recovery.admitQueuedPrompt(() => api.prompt(message, {
          ...(normalizedImages.length ? { images: normalizedImages } : {}),
          streamingBehavior,
          ...(ompPrompts ? { onRequestId: (id: string) => {
            requestId = id;
            ompPrompts.track(id, { queuedId });
          } } : {}),
        }));
      } catch (error) {
        if (requestId) ompPrompts?.forget(requestId);
        this.#conversation.removeQueuedPrompt(queuedId);
        this.#conversation.appendNotice(errorMessage(error), "error");
        this.#notifyChange();
        throw error;
      }
      return;
    }

    const startedWhileCompacting = this.view.isCompacting;
    this.#promptSubmissions += 1;
    const turnId = this.#conversation.appendUserPrompt(message, images);
    this.#notifyChange();

    try {
      this.#pendingPromptAdmissions += 1;
      try {
        await api.prompt(message, {
          ...(normalizedImages.length ? { images: normalizedImages } : {}),
          ...(options.attachStreamingBehavior ? { streamingBehavior } : {}),
          ...(ompPrompts ? { onRequestId: (id: string) => {
            requestId = id;
            ompPrompts.track(id, { turnId });
          } } : {}),
        });
      } finally {
        this.#pendingPromptAdmissions -= 1;
      }
      if (extensionCommand) await this.#finishImmediateExtensionCommand(turnId, startedWhileCompacting);
    } catch (error) {
      if (requestId) ompPrompts?.forget(requestId);
      if (extensionCommand && isExtensionCommandCompletionUnconfirmed(error)) {
        const warning = extensionCommandCompletionUnconfirmedMessage(extensionCommand);
        this.#conversation.appendNotice(warning, "warning");
        this.#conversation.completeTurn(turnId);
        this.#hooks.onExtensionCommandCompletionUnconfirmed?.(this, warning);
        this.#notifyChange();
        return;
      }
      const messageText = errorMessage(error);
      this.#conversation.appendNotice(messageText, "error");
      if (!this.view.isStreaming) this.#conversation.completeTurn(turnId, "error");
      this.#notifyChange();
      throw error;
    }
  }

  /** Pi refuses prompts during manual compaction; automatic compaction runs inside an active run. */
  #compactionHoldsPrompts(): boolean {
    return this.#compactionReason === "manual" || (this.#compactionReason === null && !this.view.isStreaming);
  }

  #resetCompactionState(): void {
    this.#heldForCompaction = [];
    this.#compactionReason = null;
    for (const resolve of this.#compactionStartWaiters) resolve();
    this.#compactionStartWaiters.clear();
  }

  #dropHeldPrompts(): void {
    const held = this.#heldForCompaction.splice(0);
    for (const item of held) this.#conversation.removeQueuedPrompt(item.queuedId);
  }

  /** Drains prompts held through manual compaction serially, preserving order and real Pi turn anchoring. */
  async #sendHeldPrompts(): Promise<void> {
    if (this.#flushingHeldPrompts) return this.#flushingHeldPrompts;
    const drain = this.#drainHeldPrompts().finally(() => {
      if (this.#flushingHeldPrompts === drain) this.#flushingHeldPrompts = null;
    });
    this.#flushingHeldPrompts = drain;
    return drain;
  }

  async #drainHeldPrompts(): Promise<void> {
    const api = this.#api;
    if (!api || this.#heldForCompaction.length === 0) return;
    let startedIdleRun = false;

    while (this.#heldForCompaction.length > 0) {
      if (
        this.#disposed
        || api !== this.#api
        || this.#abortRequested
        || (this.view.status !== "ready" && this.view.status !== "running")
      ) {
        this.#dropHeldPrompts();
        this.#notifyChange();
        return;
      }

      const item = this.#heldForCompaction.shift()!;
      const stillPending = this.#conversation.removeQueuedPrompt(item.queuedId);
      if (!stillPending) continue;
      this.#notifyChange();

      const startIdleTurn = !startedIdleRun && !this.view.isStreaming && !this.#conversation.hasPromotableQueuedPrompts();
      try {
        if (startIdleTurn) {
          startedIdleRun = true;
          await this.#submitPrompt(item.text, item.images, {
            streamingBehavior: item.streamingBehavior,
            attachStreamingBehavior: true,
          });
        } else {
          await this.#submitPrompt(item.text, item.images, {
            streamingBehavior: item.streamingBehavior,
            forceQueue: true,
          });
        }
      } catch {
        // The error notice is already recorded by #submitPrompt; avoid cascading duplicate failures.
        if (this.#heldForCompaction.length > 0) {
          this.#dropHeldPrompts();
          this.#conversation.appendNotice("Stopped sending remaining queued messages after an error.", "warning");
          this.#notifyChange();
        }
        return;
      }
    }
  }

  async restoreQueuedPrompts(): Promise<QueuedPromptRecoveryOutcome> {
    if (!this.#queuedPromptRecovery) throw new Error("The session is not available for pending-message recovery.");
    return this.#queuedPromptRecovery.recoverAll();
  }

  async compact(customInstructions?: string): Promise<void> {
    await (await this.beginCompaction(customInstructions)).done;
  }

  /**
   * Starts a manual compaction and resolves once Pi emits `compaction_start` (or once the RPC
   * settles first). Real Pi emits `compaction_start` before preflight checks such as "Nothing to
   * compact", so post-start failures surface through `compaction_end`'s error notice while `done`
   * settles at compaction completion.
   */
  async beginCompaction(customInstructions?: string): Promise<{ done: Promise<void> }> {
    this.#assertNotStartingNewConversation();
    const done = this.#requireApi().compact(customInstructions).then(() => undefined);
    let started!: () => void;
    const start = new Promise<void>((resolve) => { started = resolve; });
    this.#compactionStartWaiters.add(started);
    try {
      await Promise.race([start, done]);
    } finally {
      this.#compactionStartWaiters.delete(started);
    }
    return { done };
  }

  async abort(): Promise<void> {
    await this.#extensionUi?.cancelAll();
    this.#abortRequested = true;
    this.#dropHeldPrompts();
    try {
      await this.#requireApi().abort();
    } catch (error) {
      this.#abortRequested = false;
      throw error;
    }
    // Abort cancels the active run or compaction; pending local queue UI is no longer trustworthy.
    this.#dropHeldPrompts();
    this.#conversation.clearQueuedPrompts();
    if (!this.view.isStreaming && !this.view.isCompacting) this.#abortRequested = false;
    this.#notifyChange();
  }

  async listBranchEnds(branchPointId: string | null): Promise<BranchEndChoiceProjection[]> {
    if (!this.#runtimeCapabilities().sessionTree) throw new Error("Session tree navigation is not supported by the selected runtime.");
    if (!this.#sessionTreeBridge?.available) throw new Error("Session tree navigation is unavailable in this Pi process. Update Pi, restart the session, and check FrostPi diagnostics.");
    if (this.view.historyStatus !== "loaded") throw new Error("Load conversation history before switching branches.");
    const entryData = await this.#requireApi().getEntries();
    return projectBranchEndChoices(buildSessionTreeIndex(entryData.entries, entryData.leafId), branchPointId);
  }

  async navigateTree(targetId: string, summary: SessionTreeSummaryOptions): Promise<{ cancelled: boolean; seed?: ComposerSeedView }> {
    const sessionTreeBridge = this.#assertTreeNavigable();

    const api = this.#requireApi();
    const beforeNavigation = await api.getEntries();
    const target = beforeNavigation.entries.find((entry) => entry.id === targetId);
    if (!target) throw new Error("The selected session-tree entry is no longer available.");
    const projected = projectEditableTarget(target);
    const seed = projected ? {
      id: `tree-${targetId}`,
      text: projected.text,
      images: validateProjectedImageAttachments(projected.images, this.view.attachmentLimits.maxImages, this.#configurationProvider().maxImageBytes),
    } : undefined;

    let committed = false;
    this.#viewState.setNavigatingTree(true, summary.summarize);
    this.#notifyChange();
    try {
      const result = await sessionTreeBridge.navigate(api, targetId, summary);
      if (result.status === "cancelled") return { cancelled: true };
      committed = true;
      const forkCheckpoint = this.#conversation.liveForkCheckpoint;
      const entryData = await api.getEntries();
      const [state, stats] = await Promise.all([
        api.getState(),
        api.getSessionStats().catch(() => undefined),
      ]);
      this.#viewState.applyState(state);
      this.#replacePersistedEntries(entryData.entries, entryData.leafId, forkCheckpoint);
      if (stats) this.#viewState.updateStats(stats);
      return seed ? { cancelled: false, seed } : { cancelled: false };
    } catch (error) {
      if (committed) {
        this.#viewState.setHistoryStatus("failed");
        this.#conversation.appendNotice(`Unable to reload the committed session branch: ${errorMessage(error)}`, "error");
      }
      throw error;
    } finally {
      this.#viewState.setNavigatingTree(false);
      this.#notifyChange();
    }
  }

  /**
   * `/new`: Pi replaces the conversation inside the running process. The process,
   * FrostPi identity, model and thinking level stay; the earlier conversation stays in
   * Pi's session file, where Resume finds it.
   *
   * `onCommitted` runs synchronously once Pi has replaced the conversation and before
   * anything here changes, so an owner can move its own records across the same boundary.
   */
  async startNewConversation(onCommitted?: () => void): Promise<{ cancelled: boolean }> {
    if (!this.#runtimeCapabilities().newSession) throw new Error("/new is not supported by the selected runtime.");
    this.#assertNotStartingNewConversation();
    const view = this.view;
    if (view.isForking || view.isNavigatingTree) throw new Error("Wait for the current session operation to finish before starting a new conversation.");
    if (view.status !== "ready" || view.isStreaming || view.isCompacting) {
      throw new Error("Stop the current response before starting a new conversation.");
    }
    if (view.historyStatus === "queued" || view.historyStatus === "loading") {
      throw new Error("Wait for conversation history to finish loading before starting a new conversation.");
    }
    if (view.pendingExtensionUi.length > 0) throw new Error("Answer the pending Pi request before starting a new conversation.");
    if (view.queuedSteers.length > 0 || view.queuedFollowUps.length > 0) {
      throw new Error("Wait for queued prompts to settle before starting a new conversation.");
    }

    const api = this.#requireApi();
    const previousModel = view.model;
    const previousThinkingLevel = view.thinkingLevel;
    const hadConversation = conversationTurns(view).length > 0;
    const previousExtensionUi = this.#extensionUi?.snapshot();
    this.#extensionUi?.clearSessionDecorations();
    // Other requests wait: Pi reads its input concurrently, and one that lands around
    // the switch would apply to whichever conversation Pi holds at that instant.
    this.#startingNewConversation = true;
    try {
      let result: { cancelled?: boolean } | undefined;
      try {
        result = await api.newSession();
      } catch (error) {
        if (previousExtensionUi) this.#restoreForkDecorations(previousExtensionUi);
        throw error;
      }
      if (result?.cancelled) {
        if (previousExtensionUi) this.#restoreForkDecorations(previousExtensionUi);
        return { cancelled: true };
      }
      // Pi has committed: from here the old transcript must not stay on screen.
      onCommitted?.();
      this.#resetCompactionState();
      this.#conversation.clearQueuedPrompts();
      this.#viewState.resetForNewConversation(NEW_SESSION_TITLE);
      return await this.#loadNewConversation(api, previousModel, previousThinkingLevel, hadConversation);
    } finally {
      this.#startingNewConversation = false;
      this.#notifyChange();
    }
  }

  async #loadNewConversation(
    api: PiRpcApi,
    previousModel: SessionViewModel["model"],
    previousThinkingLevel: ThinkingLevel,
    hadConversation: boolean,
  ): Promise<{ cancelled: false }> {
    try {
      let state = await api.getState();
      // A new Pi session starts on Pi's default model; /new keeps the one in use.
      let restored = false;
      if (previousModel && (state.model?.provider !== previousModel.provider || state.model?.id !== previousModel.id)) {
        restored = await api.setModel(previousModel.provider, previousModel.id).then(() => true, () => false);
      }
      if (restored || state.thinkingLevel !== previousThinkingLevel) {
        await api.setThinkingLevel(previousThinkingLevel).catch(() => undefined);
        state = await api.getState();
      }
      const forkCheckpoint = this.#conversation.liveForkCheckpoint;
      const [entryData, stats, commands] = await Promise.all([
        api.getEntries(),
        api.getSessionStats().catch(() => undefined),
        this.#runtimeCapabilities().slashCommands ? api.getCommands().catch(() => undefined) : Promise.resolve(undefined),
      ]);
      if (this.#disposed || api !== this.#api) throw new Error("The session process changed while starting a new conversation.");
      this.#viewState.applyState(state);
      this.#replacePersistedEntries(entryData.entries, entryData.leafId, forkCheckpoint);
      if (stats) this.#viewState.updateStats(stats);
      if (commands) this.#viewState.setCommands(this.#visibleCommands(commands));
      if (hadConversation) {
        this.#conversation.appendNotice(this.isEphemeral
          ? "New conversation started."
          : "New conversation started. The earlier conversation stays in Pi's session history; use Resume session to reopen it.", "info");
      }
      return { cancelled: false };
    } catch (error) {
      if (!this.#disposed && api === this.#api) {
        this.#replacePersistedEntries([], null);
        this.#viewState.setHistoryStatus("failed");
        this.#conversation.appendNotice(`Unable to load the new conversation: ${errorMessage(error)}`, "error");
      }
      throw error;
    }
  }

  /** False when this runtime leaves the command's text for the runtime itself to interpret. */
  answersHostCommand(name: HostCommand["name"]): boolean {
    return answersHostCommand(name, this.#hostCommandSupport());
  }

  /** Resolve a finalized live bubble without committing any history or changing the projection. */
  async resolveLiveForkEntry(messageId: string): Promise<string> {
    const unavailable = "Unable to identify the selected live message. Wait for Pi to save and refresh the conversation, then try again.";
    if (!this.#canResolveLiveFork()) throw new Error(unavailable);
    const target = this.#conversation.liveForkTarget(messageId);
    if (!target) throw new Error(unavailable);
    const api = this.#requireApi();
    const lifecycle = this.#lifecycleVersion;
    const { sessionFile, sessionId } = this.view;
    // The index identity covers both the base leaf and the incremental cursor, even on replacement.
    const checkpoint = this.#entries.index;
    const { entries, leafId } = await api.getEntries(this.#entries.cursor ?? undefined);
    const current = this.#conversation.liveForkTarget(messageId);
    if (!this.#canResolveLiveFork() || api !== this.#api || lifecycle !== this.#lifecycleVersion
      || sessionId !== this.view.sessionId || sessionFile !== this.view.sessionFile
      || checkpoint !== this.#entries.index || current?.version !== target.version
      || current.slot !== target.slot || current.count !== target.count) throw new Error(unavailable);

    const userEntries = this.#entries.liveForkUserEntries(entries, leafId);
    if (userEntries?.length !== target.count) throw new Error(unavailable);
    return userEntries[target.slot]!;
  }

  #canResolveLiveFork(): boolean {
    const view = this.view;
    return !this.#disposed && !this.isEphemeral && this.#runtimeCapabilities().fork && this.#entries.initialized
      && (view.status === "running" || view.status === "ready") && view.historyStatus === "loaded"
      && !this.#startingNewConversation && !view.isForking && !view.isCompacting && !view.isNavigatingTree;
  }

  assertForkSource(): void {
    if (!this.#runtimeCapabilities().fork) throw new Error("Fork is not supported by the selected runtime.");
    this.#assertNotStartingNewConversation();
    const view = this.view;
    if ((view.status !== "ready" && view.status !== "running") || view.isCompacting || view.isNavigatingTree) {
      throw new Error("Wait for the current Pi operation to finish before forking.");
    }
    if (view.historyStatus !== "loaded") throw new Error("Load conversation history before forking a message.");
  }

  /** The cached view still identifies the snapshot until reconciliation. Never rename it. */
  async readForkTarget() {
    const { sessionFile, sessionId } = await this.#requireApi().getState();
    return { sessionFile, sessionId };
  }

  async executeFork(entryId: string): Promise<ForkExecutionResult> {
    this.assertForkSource();
    if (this.view.status !== "ready" || this.view.isStreaming) {
      throw new Error("Wait for the current Pi operation to finish before forking.");
    }
    if (this.view.pendingExtensionUi.length > 0) throw new Error("Answer the pending Pi request before forking.");
    if (this.view.queuedSteers.length > 0 || this.view.queuedFollowUps.length > 0) throw new Error("Wait for queued prompts to settle before forking.");
    const selectedMessage = this.#conversation.userMessage(entryId);
    if (!selectedMessage) throw new Error("The selected message is no longer available for forking.");
    const projectedImages = selectedMessage.blocks.flatMap((block) => block.type === "images" ? block.images : []);
    const images = validateProjectedImageAttachments(
      projectedImages,
      this.view.attachmentLimits.maxImages,
      this.#configurationProvider().maxImageBytes,
    );

    const previousExtensionUi = this.#extensionUi?.snapshot();
    this.#extensionUi?.clearSessionDecorations();
    this.#viewState.setForking(true);
    this.#notifyChange();
    try {
      const result = await this.#requireApi().fork(entryId);
      if (typeof result?.cancelled !== "boolean") throw new Error("Pi did not confirm the Fork outcome.");
      if (result.cancelled) {
        if (previousExtensionUi) this.#restoreForkDecorations(previousExtensionUi);
        this.#viewState.setForking(false);
        this.#notifyChange();
        return { cancelled: true };
      }
      return { cancelled: false, text: result.text, images };
    } catch (error) {
      if (previousExtensionUi) this.#restoreForkDecorations(previousExtensionUi);
      this.#viewState.setForking(false);
      this.#notifyChange();
      throw new ForkOutcomeUnknown(errorMessage(error), { cause: error });
    }
  }

  async reconcileFork(
    name: string,
    composerSeed: ComposerSeedView,
    modelChoice: ModelChoice,
    beforePublish?: () => void,
  ): Promise<void> {
    const api = this.#requireApi();
    await api.setSessionName(name);
    const state = await keepForkModelChoice(api, modelChoice);
    const forkCheckpoint = this.#conversation.liveForkCheckpoint;
    const [entryData, stats, commands] = await Promise.all([
      api.getEntries(),
      api.getSessionStats().catch(() => undefined),
      this.#runtimeCapabilities().slashCommands ? api.getCommands().catch(() => undefined) : Promise.resolve(undefined),
    ]);
    // Model hooks can ask for input. Keep the source tab connected until all RPCs
    // finish, then let the Registry rekey the idle Runtime before publishing B.
    beforePublish?.();
    this.#viewState.resetForNewConversation(name);
    this.#viewState.applyState(state);
    // Discover bundled adapters before #replacePersistedEntries publishes sessionTreeAvailable.
    if (commands) this.#viewState.setCommands(this.#visibleCommands(commands));
    this.#replacePersistedEntries(entryData.entries, entryData.leafId, forkCheckpoint);
    if (stats) this.#viewState.updateStats(stats);
    this.#viewState.setComposerSeed(composerSeed);
    this.#viewState.setForking(false);
    this.#notifyChange();
  }

  rebindSessionId(id: string): void {
    if (this.#starting || this.#historyLoading) throw new Error("Cannot replace a session identity while lifecycle work is pending.");
    // Registry rekeys its maps around this call; emitting midway would expose mismatched identities.
    this.#id = id;
    this.#viewState.rebindSessionId(id);
  }

  setComposerSeed(seed: ComposerSeedView): void {
    this.#viewState.setComposerSeed(seed);
    this.#notifyChange();
  }

  clearComposerSeed(): void {
    this.#viewState.clearComposerSeed();
    this.#notifyChange();
  }

  setDisplayTitle(title: string): void {
    this.#viewState.setTitle(title);
    this.#notifyChange();
  }

  async rename(name: string): Promise<void> {
    this.#assertNotStartingNewConversation();
    const normalized = name.trim();
    await this.#requireApi().setSessionName(normalized);
    this.#viewState.setTitle(normalized || "Untitled session");
    this.#notifyChange();
  }

  async setModel(provider: string, modelId: string): Promise<void> {
    this.#assertNotStartingNewConversation();
    const model = await this.#requireApi().setModel(provider, modelId);
    const state = await this.#requireApi().getState();
    this.#viewState.applyState({ ...state, model });
    this.#notifyChange();
  }

  async setThinkingLevel(level: ThinkingLevel): Promise<void> {
    this.#assertNotStartingNewConversation();
    await this.#requireApi().setThinkingLevel(level);
    const state = await this.#requireApi().getState();
    this.#viewState.applyState(state);
    this.#notifyChange();
  }

  async refreshModels(): Promise<RpcModel[]> {
    const models = await this.#requireApi().getAvailableModels();
    const configuration = this.#configurationProvider();
    const scopedModelIds = await resolvePiModelScope(this.cwd, configuration.piArguments, models, this.#appliedRuntimeCompatibility);
    this.#viewState.setModels(models);
    this.#viewState.setScopedModelIds(scopedModelIds);
    this.#notifyChange();
    return models;
  }

  /**
   * `/reload`: Pi reloads its extensions, skills, prompt templates, themes and context
   * files inside the running process. The conversation and model stay; the command
   * list and model catalogue are read again because either may have changed.
   */
  async reloadResources(): Promise<void> {
    if (!this.#runtimeCapabilities().sessionTree) throw new Error("/reload is not supported by the selected runtime.");
    this.#assertNotStartingNewConversation();
    const api = this.#requireApi();
    await this.#discoverAdapters(api);
    const bridge = this.#sessionTreeBridge;
    if (!bridge?.available) throw new Error("/reload is unavailable in this Pi process. Update Pi, restart the session, and check FrostPi diagnostics.");
    if (this.view.status !== "ready" || this.view.isStreaming || this.view.isCompacting) throw new Error("Stop the current response before reloading.");
    if (this.view.pendingExtensionUi.length > 0) throw new Error("Answer the pending Pi request before reloading.");
    await bridge.reload(api);
    if (this.#disposed || api !== this.#api) return;
    const [state, commands, models] = await Promise.all([
      api.getState(),
      api.getCommands().catch(() => undefined),
      api.getAvailableModels().catch(() => undefined),
    ]);
    if (this.#disposed || api !== this.#api) return;
    this.#viewState.applyState(state);
    if (commands) this.#viewState.setCommands(this.#visibleCommands(commands));
    if (models) this.#viewState.setModels(models);
    this.#viewState.setSessionTreeAvailable(this.#sessionTreeBridge?.available ?? false);
    this.#conversation.appendNotice("Reloaded Pi's extensions, skills, prompt templates and context files.", "info");
    this.#notifyChange();
  }

  async refreshCommands(): Promise<void> {
    if (!this.#runtimeCapabilities().slashCommands) {
      this.#viewState.setCommands([]);
      this.#notifyChange();
      return;
    }
    const commands = await this.#requireApi().getCommands();
    this.#viewState.setCommands(this.#visibleCommands(commands));
    this.#notifyChange();
  }

  async probePiIntegration(): Promise<{ available: boolean; commandName: string | null }> {
    if (!this.#runtimeCapabilities().slashCommands) {
      this.#viewState.setCommands([]);
      this.#viewState.setSessionTreeAvailable(false);
      this.#notifyChange();
      return { available: false, commandName: null };
    }
    const commands = await this.#requireApi().getCommands();
    this.#viewState.setCommands(this.#visibleCommands(commands));
    this.#viewState.setSessionTreeAvailable(this.#sessionTreeBridge?.available ?? false);
    this.#notifyChange();
    return {
      available: this.#sessionTreeBridge?.available ?? false,
      commandName: this.#sessionTreeBridge?.commandName ?? null,
    };
  }

  async inspectContext(): Promise<SessionContextSnapshot> {
    if (!this.#runtimeCapabilities().sessionTree) {
      throw new Error("Session context inspection is not supported by the selected runtime.");
    }
    if (this.view.status === "stopped" || this.view.status === "failed" || this.view.status === "stopping") {
      throw new Error("Start or restart this session to inspect its live Pi context.");
    }
    // Pi handles registered extension commands before its streaming prompt queue.
    if (this.view.status !== "ready" && this.view.status !== "running") {
      throw new Error("Wait for the Pi session to finish starting before inspecting context.");
    }
    const api = this.#requireApi();
    await this.#discoverAdapters(api);
    const bridge = this.#inspectSessionBridge;
    if (!bridge?.available) {
      throw new Error("Context inspection is unavailable in this Pi process. Update Pi, restart the session, and check FrostPi diagnostics.");
    }
    const { snapshot, skillsAvailable } = await bridge.inspectContext(api);
    if (skillsAvailable) return snapshot;
    const fallbackSkills: SessionContextSkillView[] = this.view.commands
      .filter((command) => command.source === "skill")
      .map((command) => {
        const cleanName = command.name.startsWith("skill:") ? command.name.slice("skill:".length) : command.name;
        return {
          name: cleanName || command.name,
          description: command.description ?? "",
          ...(command.sourceInfo?.scope ? { scope: command.sourceInfo.scope } : {}),
          ...(command.sourceInfo?.path ? { path: command.sourceInfo.path } : {}),
        };
      })
      .sort((left, right) => left.name.localeCompare(right.name));
    return { ...snapshot, skills: fallbackSkills };
  }

  markHistoryWaiting(): void {
    this.#viewState.setHistoryStatus("queued");
    this.#notifyChange();
  }

  async loadHistory(force = false): Promise<void> {
    const activeLoad = this.#historyLoading;
    if (activeLoad) {
      try {
        await activeLoad;
      } catch (error) {
        if (!force) throw error;
      }
      if (!force || this.view.historyStatus === "loaded") return;
      return this.loadHistory(true);
    }
    const api = this.#requireApi();
    const sessionFile = this.view.sessionFile;
    if (!sessionFile) {
      this.#viewState.setHistoryStatus("loaded");
      this.#notifyChange();
      return;
    }

    this.#historyLoading = this.#loadHistoryInternal(api, sessionFile, force).finally(() => {
      this.#historyLoading = null;
    });
    return this.#historyLoading;
  }

  async respondExtensionUi(requestId: string, response: RpcExtensionUiResponse): Promise<void> {
    if (!this.#extensionUi) throw new Error("The extension UI request is no longer pending.");
    await this.#extensionUi.respond(requestId, response);
  }

  async respondQuestion(requestId: string, response: QuestionDraftSubmission | { cancelled: true }): Promise<void> {
    const coordinator = this.#extensionUi;
    if (!coordinator) throw new Error("Question request is no longer pending.");
    const pending = coordinator.pending(requestId);
    if (!pending || pending.method !== "question") throw new Error("Question request is no longer pending.");
    if ("cancelled" in response) {
      await coordinator.respond(requestId, { cancelled: true });
      return;
    }
    if (!this.#questionToolBridge) throw new Error("FrostPi Question tool is unavailable.");
    await coordinator.respond(requestId, { value: this.#questionToolBridge.responseValue(pending, response) });
  }

  refreshConfigurationState(forceRestartRequired = false): void {
    const configuration = this.#configurationProvider();
    const vscodeProxy = this.#host.readHostProxy();
    const fingerprint = proxyFingerprint(configuration.proxy, vscodeProxy);
    const running = Boolean(this.#connection?.started);
    if (running && forceRestartRequired) this.#proxyRestartForced = true;
    const restartRequired = running && (this.#proxyRestartForced || (this.#appliedProxyFingerprint !== null && fingerprint !== this.#appliedProxyFingerprint));
    const configuredLabel = proxyModeLabel(configuration.proxy.mode);
    const appliedLabel = running ? this.view.networkProxy.label : configuredLabel;
    this.#conversation.setImageLimits(configuration.maxImageBytes, 12);
    this.#viewState.setAttachmentLimits({ maxImageBytes: configuration.maxImageBytes, maxImages: 12 });
    this.#viewState.setCollapseTurnTrace(configuration.collapseTurnTrace);
    this.#viewState.setCollapseRunningTurnTrace(configuration.collapseRunningTurnTrace);
    this.#viewState.setComposerPreferences(configuration.sendOnEnter, configuration.streamingBehavior);
    this.#viewState.setNetworkProxy({
      mode: configuration.proxy.mode,
      label: appliedLabel,
      ...(restartRequired ? { pendingLabel: configuredLabel } : {}),
      restartRequired,
    });
    const appliedQuestionToolEnabled = running
      ? this.#appliedQuestionToolEnabled ?? false
      : configuration.questionToolEnabled;
    this.#viewState.setQuestionTool({
      configuredEnabled: configuration.questionToolEnabled,
      appliedEnabled: appliedQuestionToolEnabled,
      restartRequired: running && appliedQuestionToolEnabled !== configuration.questionToolEnabled,
    });
    this.#notifyChange();
  }

  /**
   * Content-free by design: Pi and its extensions decide what reaches stderr (prompts,
   * file contents, credentials), and no redaction can recognize all of that, so the
   * export states only how much was captured. The text itself stays in the session's
   * error display and the Host log.
   */
  diagnosticsSummary(): string {
    const view = this.view;
    const stderrLength = this.#connection?.getStderr().length ?? 0;
    return [
      `Session ${view.id}`,
      `Title: ${view.title}`,
      `CWD: ${view.cwd}`,
      `Status: ${view.status}`,
      `Streaming: ${view.isStreaming}`,
      `Session file: ${view.sessionFile ?? "<none>"}`,
      `Model: ${view.model ? `${view.model.provider}/${view.model.id}` : "<none>"}`,
      `Thinking: ${view.thinkingLevel}`,
      `Proxy: ${view.networkProxy.label}${view.networkProxy.restartRequired ? ` → ${view.networkProxy.pendingLabel ?? proxyModeLabel(view.networkProxy.mode)} after restart` : ""}`,
      `Question tool: ${view.questionTool.appliedEnabled ? "enabled" : "disabled"}${view.questionTool.restartRequired ? ` → ${view.questionTool.configuredEnabled ? "enabled" : "disabled"} after restart` : ""}`,
      `Turns: ${conversationTurns(view).length}`,
      `Tool calls: ${conversationTurns(view).reduce((count, turn) => count + turn.items.filter((item) => item.type === "tool").length, 0)}`,
      `Pending extension UI: ${view.pendingExtensionUi.length}`,
      `Last error: ${view.error ? diagnosticErrorText(view.error) : "<none>"}`,
      `Pi stderr: ${stderrLength > 0 ? `${stderrLength} characters captured (content omitted)` : "<empty>"}`,
    ].join("\n");
  }

  async #startInternal(
    sessionFile: string | undefined,
    lifecycleVersion: number,
    inheritedModel?: SessionModelReference,
    parallelForkHelper = false,
  ): Promise<void> {
    this.#resetCompactionState();
    this.#abortRequested = false;
    this.#viewState.setStatus("starting");
    this.#notifyChange();

    const configuration = this.#configurationProvider();
    const compatibilityProfile = runtimeCompatibilityProfile(configuration.runtimeCompatibility);
    if (parallelForkHelper && (!compatibilityProfile.capabilities.fork || configuration.piArguments.some((arg) =>
      /^(?:--(?:session|session-id|fork|continue|resume|no-session)|-[cr])(?:=|$)/.test(arg)))) {
      throw new Error("Parallel Fork requires Pi without session-selection arguments.");
    }
    const invocation = configuredPiInvocation(configuration.piExecutable, compatibilityProfile.id);
    this.#adaptersDiscovered = false;
    if (compatibilityProfile.capabilities.sessionTree) {
      await Promise.all([
        this.#sessionTreeBridge?.prepare(),
        this.#inspectSessionBridge?.prepare(),
      ]);
    }
    if (configuration.questionToolEnabled && compatibilityProfile.capabilities.questionTool) await this.#questionToolBridge?.prepare();
    const args = [
      ...configuredLaunchArguments(configuration.piArguments, sessionFile !== undefined && !this.isEphemeral, compatibilityProfile.id),
      ...(this.isEphemeral ? ["--no-session"] : sessionFile ? ["--session", sessionFile] : []),
      ...(compatibilityProfile.capabilities.sessionTree ? this.#sessionTreeBridge?.launchArguments() ?? [] : []),
      ...(compatibilityProfile.capabilities.sessionTree ? this.#inspectSessionBridge?.launchArguments() ?? [] : []),
      ...(configuration.questionToolEnabled && compatibilityProfile.capabilities.questionTool ? this.#questionToolBridge?.launchArguments() ?? [] : []),
      // Keep per-launch tokens last and verbatim; the Pi CLI owns their interpretation.
      ...this.customLaunchArguments,
    ];
    const cacheMissNotices = compatibilityProfile.usesPiSettings
      ? cacheMissNoticesEnabled(await loadPiSettings(this.cwd, { piArguments: args }))
      : false;
    if (this.#disposed || lifecycleVersion !== this.#lifecycleVersion) return;
    this.#conversation.configureCacheMissNotices(cacheMissNotices);
    const vscodeProxy = this.#host.readHostProxy();
    const credentials = await this.#proxySecrets.get();
    if (this.#disposed || lifecycleVersion !== this.#lifecycleVersion) return;
    const proxyEnvironment = buildPiProcessEnvironment(configuration.proxy, credentials, vscodeProxy);
    const frostpiVersion = this.#host.clientVersion;
    // Spawn only with the platform-normalized cwd: VS Code Uri.fsPath hands back
    // lowercase Windows drive letters, and Pi writes the spawn cwd verbatim into
    // the session header, where case-sensitive comparisons then misbehave.
    const spawnCwd = await canonicalPath(this.cwd);
    if (this.#disposed || lifecycleVersion !== this.#lifecycleVersion) return;
    const connection = new PiRpcConnection({
      cwd: spawnCwd,
      args,
      env: {
        PI_INSIDE_FROSTPI: "1",
        PI_INSIDE_FROSTPI_VERSION: frostpiVersion,
        ...proxyEnvironment.env,
        ...(compatibilityProfile.capabilities.sessionTree ? this.#sessionTreeBridge?.launchEnvironment() ?? {} : {}),
        ...(compatibilityProfile.capabilities.sessionTree ? this.#inspectSessionBridge?.launchEnvironment() ?? {} : {}),
        ...(configuration.questionToolEnabled && compatibilityProfile.capabilities.questionTool ? this.#questionToolBridge?.launchEnvironment() ?? {} : {}),
      },
      ...invocation,
      requestTimeoutMs: 30_000,
      startupTimeoutMs: 45_000,
      stopTimeoutMs: 1_500,
      dialect: createRpcDialect(compatibilityProfile.id),
    });
    const api = new PiRpcApi(connection);
    this.#ompPrompts = compatibilityProfile.id === "oh-my-pi" ? new OmpPromptCompatibility() : null;
    this.#connection = connection;
    this.#api = api;
    const queueRecovery = new QueuedPromptRecovery({
      api, runtime: compatibilityProfile.id, conversation: this.#conversation,
      readAvailability: () => compatibilityProfile.capabilities.queuedPromptRecovery ? this.#viewState.queueRecoveryAvailability() : "unavailable",
      getAttachmentLimits: () => ({ maxImageBytes: this.#configurationProvider().maxImageBytes, maxImages: 12 }),
      onChange: () => this.#notifyChange(),
      held: () => this.#heldForCompaction,
      releaseHeld: (queuedIds) => {
        const released = new Set(queuedIds);
        this.#heldForCompaction = this.#heldForCompaction.filter((prompt) => !released.has(prompt.queuedId));
      },
      waitForDrain: async () => {
        if (this.#flushingHeldPrompts) await this.#flushingHeldPrompts;
      },
    });
    this.#queuedPromptRecovery = queueRecovery;
    this.#extensionUi = new ExtensionUiCoordinator(api, {
      onChange: () => {
        this.#syncExtensionUiSnapshot();
        this.#notifyChange();
      },
      onNotify: (level, message) => this.#conversation.appendNotice(message, level),
      onTitle: (title) => {
        this.#viewState.setTitle(title);
        this.#notifyChange();
      },
      onEditorText: (text) => this.#hooks.onEditorText(this, text),
    });

    connection.onEvent((event) => {
      if (this.#historyEventBuffer && shouldBufferDuringHistoryLoad(event)) {
        this.#historyEventBuffer.push(event);
        return;
      }
      this.#applyConnectionEvent(event);
      this.#notifyChange();
    });
    connection.onFailure((error) => {
      queueRecovery.dispose();
      this.#resetCompactionState();
      this.#abortRequested = false;
      this.#logger.error(`Session ${this.id} failed`, error);
      this.#stopLiveStatsRefresh();
      this.#conversation.finalizeLiveState();
      this.#conversation.clearQueuedPrompts();
      this.#ompPrompts?.clearSubmissions();
      this.#viewState.setStatus("failed", errorMessage(error));
      this.#notifyChange();
    });
    connection.onExit(({ code, signal }) => {
      this.#logger.info(`Session ${this.id} Pi process exited (code=${code} signal=${signal})`);
    });

    try {
      let state = await connection.start();
      if (this.#disposed || lifecycleVersion !== this.#lifecycleVersion) {
        await connection.stop();
        return;
      }
      const hasExplicitModel = args.some((arg) => /^--(?:model|provider|api-key)(?:=|$)/.test(arg));
      if (inheritedModel && compatibilityProfile.id === "pi" && !hasExplicitModel
        && (state.model?.provider !== inheritedModel.provider || state.model.id !== inheritedModel.id)) {
        try {
          await api.setModel(inheritedModel.provider, inheritedModel.id);
        } catch (error) {
          // A timed-out selection may still apply; only an explicit rejection permits fallback.
          if (!(error instanceof PiRpcCommandError) || error.reason !== "rejected") throw error;
        }
        if (this.#disposed || lifecycleVersion !== this.#lifecycleVersion) return;
        state = await api.getState();
        if (this.#disposed || lifecycleVersion !== this.#lifecycleVersion) return;
      }
      this.#appliedProxyFingerprint = proxyFingerprint(configuration.proxy, vscodeProxy);
      this.#proxyRestartForced = false;
      this.#appliedQuestionToolEnabled = configuration.questionToolEnabled;
      this.#appliedRuntimeCompatibility = compatibilityProfile.id;
      this.#viewState.setNetworkProxy({ mode: configuration.proxy.mode, label: proxyEnvironment.label, restartRequired: false });
      this.#viewState.applyState(state);
      this.#conversation.setCacheModels(state.model ? [state.model] : []);
      this.#logger.info(`Started Pi session ${this.id} in ${this.cwd}`);
      this.#notifyChange();
      // Never let an asynchronous stats/history refresh from the snapshot race
      // reconciliation of the real Fork or publish the snapshot's temporary path.
      if (parallelForkHelper) {
        const models = await this.refreshModels().catch(() => []);
        this.#conversation.setCacheModels(models.length ? models : state.model ? [state.model] : []);
      } else {
        void this.#loadSessionInformation(api);
      }
    } catch (error) {
      if (this.#disposed || lifecycleVersion !== this.#lifecycleVersion) return;
      await connection.stop();
      if (this.#disposed || lifecycleVersion !== this.#lifecycleVersion) return;
      const message = errorMessage(error);
      this.#viewState.setStatus("failed", message);
      this.#logger.error(`Failed to start Pi session ${this.id}`, error);
      this.#notifyChange();
      throw error;
    }
  }

  async #loadSessionInformation(api: PiRpcApi): Promise<void> {
    const [models, commands, stats] = await Promise.all([
      api.getAvailableModels().catch((error) => {
        this.#logger.error("Failed to load Pi models", error);
        return [];
      }),
      this.#runtimeCapabilities().slashCommands
        ? api.getCommands().catch((error) => {
            this.#logger.error("Failed to load Pi commands", error);
            return undefined;
          })
        : Promise.resolve(undefined),
      api.getSessionStats().catch(() => undefined),
    ]);
    if (this.#disposed || api !== this.#api) return;
    this.#conversation.setCacheModels(models.length > 0 ? models : this.view.model ? [this.view.model] : []);
    const configuration = this.#configurationProvider();
    const scopedModelIds = await resolvePiModelScope(this.cwd, configuration.piArguments, models, this.#appliedRuntimeCompatibility);
    if (this.#disposed || api !== this.#api) return;
    this.#viewState.setModels(models);
    this.#viewState.setScopedModelIds(scopedModelIds);
    // A list that failed to load says nothing about which adapters this process loaded.
    this.#viewState.setCommands(this.#runtimeCapabilities().slashCommands ? this.#visibleCommands(commands ?? [], commands !== undefined) : []);
    if (stats) this.#viewState.updateStats(stats);
    this.#viewState.setSessionTreeAvailable(this.#runtimeCapabilities().sessionTree && (this.#sessionTreeBridge?.available ?? false));
    if (this.#entries.initialized) {
      await this.#refreshPersistedEntries(api).catch((error) => {
        this.#logger.error("Failed to initialize Pi session entries", error);
      });
    }
    this.#notifyChange();
  }

  async #loadHistoryInternal(api: PiRpcApi, sessionFile: string, force: boolean): Promise<void> {
    if (this.view.isStreaming) {
      this.#viewState.setHistoryStatus("deferred");
      this.#notifyChange();
      throw new Error("Stop the running session before loading its conversation history.");
    }

    try {
      if (!force && (await stat(sessionFile)).size > MAX_AUTO_HISTORY_LOAD_BYTES) {
        this.#viewState.setHistoryStatus("deferred");
        this.#conversation.appendNotice("Conversation history is large and was not loaded automatically.", "info");
        this.#notifyChange();
        return;
      }
      this.#viewState.setHistoryStatus("loading");
      this.#historyEventBuffer = [];
      this.#notifyChange();
      const forkCheckpoint = this.#conversation.liveForkCheckpoint;
      let entryData = await api.getEntries();
      let snapshotEventCount = 0;
      // Custom events have no shared persisted ID. If any arrived during the
      // snapshot, capture again after their delivery instead of guessing which
      // were already included. A quiet capture covers all buffered customs.
      while (this.#historyEventBuffer?.slice(snapshotEventCount).some(isCustomMessageEnd)) {
        snapshotEventCount = this.#historyEventBuffer.length;
        entryData = await api.getEntries();
      }
      const bufferedEvents = this.#takeHistoryEvents();
      if (this.#disposed || api !== this.#api) return;
      // A replayed user delivery might already be in the new persisted checkpoint.
      const replaysUser = bufferedEvents.some((event) => (event.type === "message_start" || event.type === "message_end")
        && isRecord(event.message) && event.message.role === "user");
      this.#replacePersistedEntries(entryData.entries, entryData.leafId, replaysUser ? undefined : forkCheckpoint);
      // The quiet capture covers these custom deliveries; replay would duplicate them.
      // Other buffered events still need their normal lifecycle/projection handling.
      for (const event of bufferedEvents) {
        if (!isCustomMessageEnd(event)) this.#applyConnectionEvent(event);
      }
      this.#notifyChange();
    } catch (error) {
      const bufferedEvents = this.#takeHistoryEvents();
      if (this.#disposed || api !== this.#api) return;
      for (const event of bufferedEvents) this.#applyConnectionEvent(event);
      this.#logger.error("Failed to load Pi session entries", error);
      this.#viewState.setHistoryStatus("failed");
      this.#conversation.appendNotice(`Unable to load conversation history: ${errorMessage(error)}`, "error");
      this.#notifyChange();
      throw error;
    }
  }

  #takeHistoryEvents(): RpcEvent[] {
    const events = this.#historyEventBuffer ?? [];
    this.#historyEventBuffer = null;
    return events;
  }

  #applyConnectionEvent(event: RpcEvent): void {
    const result = this.#ompPrompts?.takeResult(event);
    if (result) {
      if (!result.agentInvoked || result.status !== "completed") {
        if ("queuedId" in result.target) {
          const { queuedId } = result.target;
          // A promoted turn keeps this id. A removed prompt must never target a different running turn.
          if (!this.#conversation.removeQueuedPrompt(queuedId) && result.agentInvoked) {
            this.#conversation.completeTurn(queuedId, result.status);
          }
        } else {
          this.#conversation.completeTurn(result.target.turnId, result.status);
        }
        if (!result.agentInvoked && result.error) this.#conversation.appendNotice(result.error, "error");
      }
      // A prompt ending is not necessarily a session ending. Only OMP's explicit
      // quiescence flag closes the common lifecycle; other queued work may remain.
      if (result.sessionSettled) this.#applyConnectionEvent({ type: "agent_settled" });
      return;
    }
    if (event.type === "commands_changed" && Array.isArray(event.commands)) {
      this.#viewState.setCommands(this.#visibleCommands(event.commands as RpcCommandDescriptor[]));
      return;
    }
    const latestTurn = event.type === "agent_settled" ? conversationTurns(this.view).at(-1) : undefined;
    const settlingTurnId = this.view.isStreaming ? latestTurn?.id : undefined;
    const abortRequested = this.#abortRequested;
    if (isExtensionUiRequest(event)) {
      if (this.#questionToolBridge?.recognizes(event)) void this.#handleQuestionUiRequest(event);
      else this.#extensionUi?.handle(event);
    } else {
      this.#viewState.applyEvent(event);
      this.#conversation.applyEvent(this.#ompPrompts?.projectEvent(event) ?? event);
      if (event.type === "compaction_end" && typeof event.errorMessage === "string") {
        this.#conversation.appendNotice(event.errorMessage, "error");
      }
    }
    if (event.type === "agent_start") {
      this.#agentStarts += 1;
      this.#abortRequested = false;
      this.#startLiveStatsRefresh();
    }
    if (event.type === "agent_settled") {
      this.#abortRequested = false;
      this.#stopLiveStatsRefresh();
      const settledTurn = settlingTurnId ? conversationTurns(this.view).find((turn) => turn.id === settlingTurnId) : undefined;
      if (!abortRequested && (settledTurn?.status === "completed" || settledTurn?.status === "error")) {
        this.#hooks.onAgentRunSettled?.(this, settledTurn.status);
      }
      void this.#refreshAfterSettled();
    }
    if (event.type === "compaction_start") {
      this.#compactionReason = typeof event.reason === "string" ? event.reason : null;
      for (const started of this.#compactionStartWaiters) started();
    }
    if (event.type === "compaction_end") {
      this.#compactionReason = null;
      const aborted = event.aborted === true;
      if (!this.view.isStreaming) this.#abortRequested = false;
      void this.#refreshAfterCompaction();
      if (aborted) this.#dropHeldPrompts();
      else void this.#sendHeldPrompts();
    }
  }

  async #handleQuestionUiRequest(request: RpcExtensionUiRequest): Promise<void> {
    const bridge = this.#questionToolBridge;
    const coordinator = this.#extensionUi;
    const api = this.#api;
    if (!bridge || !coordinator || !api) return;
    try {
      const pending = await bridge.resolve(request);
      if (bridge !== this.#questionToolBridge || coordinator !== this.#extensionUi || api !== this.#api) return;
      coordinator.addPending(pending, request.timeout);
    } catch (error) {
      this.#logger.error("Rejected FrostPi Question request", error);
      this.#conversation.appendNotice(`Unable to open FrostPi Question UI: ${errorMessage(error)}`, "error");
      this.#notifyChange();
      await api.sendExtensionUiResponse(request.id, { cancelled: true }).catch(() => undefined);
    }
  }

  async #refreshAfterCompaction(): Promise<void> {
    const api = this.#api;
    if (!api) return;
    const stats = await api.getSessionStats().catch(() => undefined);
    if (this.#disposed || api !== this.#api) return;
    if (stats) this.#viewState.updateStats(stats);
    await this.#refreshPersistedEntries(api).catch((error) => {
      this.#reportEntryRefreshFailure("Failed to reconcile Pi entries after compaction", error);
    });
    this.#notifyChange();
  }

  #startLiveStatsRefresh(): void {
    if (this.#liveStatsRefreshTimer) return;
    this.#scheduleLiveStatsRefresh();
  }

  #stopLiveStatsRefresh(): void {
    this.#liveStatsRefreshVersion += 1;
    if (this.#liveStatsRefreshTimer) clearTimeout(this.#liveStatsRefreshTimer);
    this.#liveStatsRefreshTimer = null;
  }

  #scheduleLiveStatsRefresh(): void {
    const version = this.#liveStatsRefreshVersion;
    this.#liveStatsRefreshTimer = setTimeout(() => {
      this.#liveStatsRefreshTimer = null;
      void this.#refreshLiveStats(version);
    }, LIVE_STATS_REFRESH_INTERVAL_MS);
  }

  async #refreshLiveStats(version: number): Promise<void> {
    const api = this.#api;
    if (!api || this.#disposed || version !== this.#liveStatsRefreshVersion || !this.view.isStreaming) return;
    const stats = await api.getSessionStats().catch(() => undefined);
    if (this.#disposed || api !== this.#api || version !== this.#liveStatsRefreshVersion || !this.view.isStreaming) return;
    if (stats && this.#viewState.updateStats(stats)) this.#notifyChange();
    this.#scheduleLiveStatsRefresh();
  }

  async #refreshAfterSettled(): Promise<void> {
    const api = this.#api;
    if (!api) return;
    const startsBefore = this.#agentStarts;
    const [state, stats, commands] = await Promise.all([
      api.getState().catch(() => undefined),
      api.getSessionStats().catch(() => undefined),
      this.#runtimeCapabilities().slashCommands ? api.getCommands().catch(() => undefined) : Promise.resolve(undefined),
    ]);
    // Pi may start the next turn (a queued follow-up, or a prompt sent at once) while
    // these replies are in flight. Its state then predates that start, and applying it
    // would mark the running turn idle; the next settle reads the state again.
    if (state && startsBefore === this.#agentStarts) this.#viewState.applyState(state);
    if (stats) this.#viewState.updateStats(stats);
    if (commands) this.#viewState.setCommands(this.#visibleCommands(commands));
    await this.#refreshPersistedEntries(api).catch((error) => {
      this.#reportEntryRefreshFailure("Failed to reconcile Pi session entries", error);
    });
    this.#notifyChange();
  }

  async #refreshPersistedEntries(api: PiRpcApi): Promise<void> {
    if (!this.#entries.initialized) return;
    if (!this.#conversation.requiresUserEntryReload) {
      const checkpoint = this.#entries.index;
      const forkCheckpoint = this.#conversation.liveForkCheckpoint;
      const incremental = await api.getEntries(this.#entries.cursor ?? undefined);
      if (this.#disposed || api !== this.#api) return;

      const sameCheckpoint = checkpoint === this.#entries.index;
      const update = this.#entries.applyIncrement(incremental.entries, incremental.leafId);
      if (update.kind === "append") {
        const edges = projectActiveBranchEdges(update.index);
        if (this.#conversation.reconcileEntries(
          this.#ompPrompts?.projectEntries(update.activePathAppend) ?? update.activePathAppend,
          edges,
          sameCheckpoint ? forkCheckpoint : undefined,
        ) === "applied") {
          const cacheHit = latestAssistantCacheHit(update.activePathAppend);
          if (cacheHit.found) this.#viewState.setCacheHitPercent(cacheHit.percent);
          return;
        }
      }
    }

    const fullForkCheckpoint = this.#conversation.liveForkCheckpoint;
    const submissionsBefore = this.#promptSubmissions;
    const complete = await api.getEntries();
    if (this.#disposed || api !== this.#api) return;
    // A stale repair snapshot must not erase a newer delivery or clear its lost
    // alignment. Keep the live view and retry through the next normal settlement.
    if (this.#conversation.requiresUserEntryReload) {
      if (this.view.isStreaming || this.#pendingPromptAdmissions > 0
        || submissionsBefore !== this.#promptSubmissions
        || fullForkCheckpoint === undefined
        || fullForkCheckpoint !== this.#conversation.liveForkCheckpoint) return;
    }
    this.#replacePersistedEntries(complete.entries, complete.leafId, fullForkCheckpoint);
  }

  #replacePersistedEntries(
    entries: Awaited<ReturnType<PiRpcApi["getEntries"]>>["entries"],
    leafId: string | null,
    forkCheckpoint?: number,
  ): void {
    const replacement = this.#entries.replace(entries, leafId);
    this.#conversation.replaceEntries(
      this.#ompPrompts?.projectEntries(replacement.activePath) ?? replacement.activePath,
      projectActiveBranchEdges(replacement.index),
      forkCheckpoint,
    );
    this.#viewState.setCacheHitPercent(latestAssistantCacheHit(replacement.activePath).percent);
    this.#viewState.setHistoryStatus("loaded");
    this.#viewState.setSessionTreeAvailable(this.#runtimeCapabilities().sessionTree && (this.#sessionTreeBridge?.available ?? false));
  }

  async #resolveImmediateExtensionCommand(message: string): Promise<string | undefined> {
    if (!this.#runtimeCapabilities().slashCommands) return undefined;
    const name = commandName(message);
    if (!name) return undefined;

    const cached = this.view.commands.find((command) => command.name === name);
    if (cached) return cached.source === "extension" ? name : undefined;

    // Name miss only: command lists load asynchronously after startup; refresh once, then classify.
    try {
      const commands = await this.#requireApi().getCommands();
      const visibleCommands = this.#visibleCommands(commands);
      this.#viewState.setCommands(visibleCommands);
      this.#notifyChange();
      const found = visibleCommands.find((command) => command.name === name);
      return found?.source === "extension" ? name : undefined;
    } catch {
      // Discovery is best-effort; Pi still receives the raw slash text.
    }
    return undefined;
  }

  /**
   * Extension commands execute inside prompt() and often never emit agent_start/agent_settled.
   * After the prompt RPC returns, reconcile this command's optimistic turn against Pi state;
   * do not wait indefinitely for agent-turn events the command may never emit.
   */
  async #finishImmediateExtensionCommand(turnId: string, startedWhileCompacting = false): Promise<void> {
    if (this.#disposed || this.view.isStreaming) return;

    let idleState: Awaited<ReturnType<PiRpcApi["getState"]>> | undefined;
    let sawSuccessfulIdleState = false;

    for (const delayMs of EXTENSION_COMMAND_IDLE_CHECK_DELAYS_MS) {
      if (delayMs > 0) await delay(delayMs);
      if (this.#disposed || this.view.isStreaming) return;
      if (!this.#turnStillRunning(turnId)) return;

      const api = this.#api;
      if (!api) return;
      const state = await api.getState().catch(() => undefined);
      if (this.#disposed || api !== this.#api) return;
      if (this.view.isStreaming || !this.#turnStillRunning(turnId)) return;
      if (!state) continue;
      if (state.isStreaming || (!startedWhileCompacting && state.isCompacting) || (state.pendingMessageCount ?? 0) > 0) return;

      idleState = state;
      sawSuccessfulIdleState = true;
      break;
    }

    if (this.#disposed || this.view.isStreaming || !this.#turnStillRunning(turnId)) return;
    // If every get_state failed but the local session never entered an agent run, still close the turn
    // so extension-command UX cannot stick on running forever.
    if (!sawSuccessfulIdleState && !this.view.isStreaming) {
      this.#conversation.completeTurn(turnId, "completed");
      const api = this.#api;
      if (api) await this.#refreshPersistedEntries(api).catch((error) => {
        this.#reportEntryRefreshFailure("Failed to reconcile entries after extension command", error);
      });
      this.#notifyChange();
      return;
    }
    if (!idleState) return;

    this.#conversation.completeTurn(turnId, "completed");
    this.#viewState.applyState(idleState);
    const api = this.#api;
    if (api) await this.#refreshPersistedEntries(api).catch((error) => {
      this.#reportEntryRefreshFailure("Failed to reconcile entries after extension command", error);
    });
    this.#notifyChange();
  }

  #reportEntryRefreshFailure(logMessage: string, error: unknown): void {
    this.#logger.error(logMessage, error);
    this.#viewState.setHistoryStatus("failed");
    this.#conversation.appendNotice(`Unable to reconcile conversation history: ${errorMessage(error)}`, "error");
  }

  #turnStillRunning(turnId: string): boolean {
    return conversationTurns(this.view).some((turn) => turn.id === turnId && turn.status === "running");
  }

  #assertNotStartingNewConversation(): void {
    if (this.#startingNewConversation) throw new Error("Wait for the new conversation to finish starting.");
  }

  /**
   * The user's command list: private adapter commands are FrostPi plumbing and are
   * removed, and the Host commands this runtime supports are listed in their place.
   * `fromRuntime` is false for a placeholder list, which proves nothing about adapters.
   */
  #visibleCommands(commands: readonly RpcCommandDescriptor[], fromRuntime = true): RpcCommandDescriptor[] {
    const afterTree = this.#sessionTreeBridge?.discover(commands) ?? [...commands];
    const runtimeCommands = this.#inspectSessionBridge?.discover(afterTree) ?? afterTree;
    if (fromRuntime) this.#adaptersDiscovered = true;
    return withHostCommands(runtimeCommands, this.#hostCommandSupport());
  }

  /**
   * The command list loads asynchronously after startup. Before deciding that an
   * adapter is missing, ask this process once; `force` asks again after a discovery.
   */
  async #discoverAdapters(api: PiRpcApi, force = false): Promise<void> {
    if (this.#adaptersDiscovered && !force) return;
    if (!this.#runtimeCapabilities().slashCommands) return;
    const commands = await api.getCommands().catch(() => undefined);
    if (this.#disposed || api !== this.#api) throw new Error("The session process changed. Try again.");
    if (!commands) return;
    this.#viewState.setCommands(this.#visibleCommands(commands));
    this.#viewState.setSessionTreeAvailable(this.#runtimeCapabilities().sessionTree && (this.#sessionTreeBridge?.available ?? false));
    this.#notifyChange();
  }

  /**
   * An adapter counts as present until this process's command list shows it did not
   * load. After that its command is no longer the Host's: the text belongs to Pi.
   */
  #hostCommandSupport(): HostCommandSupport {
    const loaded = (bridge: { readonly available: boolean } | null): boolean =>
      bridge !== null && (!this.#adaptersDiscovered || bridge.available);
    return {
      capabilities: this.#runtimeCapabilities(),
      sessionTreeAdapter: loaded(this.#sessionTreeBridge),
    };
  }

  #assertTreeNavigable(): SessionTreeExtensionBridge {
    if (!this.#runtimeCapabilities().sessionTree) throw new Error("Session tree navigation is not supported by the selected runtime.");
    this.#assertNotStartingNewConversation();
    const bridge = this.#sessionTreeBridge;
    if (!bridge?.available) throw new Error("Session tree navigation is unavailable in this Pi process. Update Pi, restart the session, and check FrostPi diagnostics.");
    if (this.view.status !== "ready" || this.view.isStreaming || this.view.isCompacting) throw new Error("Wait for the current Pi operation to finish before switching branches.");
    if (this.view.historyStatus !== "loaded") throw new Error("Load conversation history before switching branches.");
    if (this.view.pendingExtensionUi.length > 0 || this.view.queuedSteers.length > 0 || this.view.queuedFollowUps.length > 0) throw new Error("Wait for the current Pi interaction to finish before switching branches.");
    return bridge;
  }

  #runtimeCapabilities() {
    return runtimeCompatibilityProfile(this.#appliedRuntimeCompatibility).capabilities;
  }

  #requireApi(): PiRpcApi {
    if (!this.#api || !this.#connection?.started) throw new Error("Pi session is not running");
    return this.#api;
  }

  #syncExtensionUiSnapshot(): void {
    const snapshot = this.#extensionUi?.snapshot();
    if (!snapshot) return;
    this.#viewState.setExtensionUi(snapshot.pending, snapshot.statuses, snapshot.widgets);
  }

  #restoreForkDecorations(snapshot: ReturnType<ExtensionUiCoordinator["snapshot"]>): void {
    if (this.#extensionUi) {
      this.#extensionUi.restoreSessionDecorations(snapshot.statuses, snapshot.widgets);
      return;
    }
    this.#viewState.setExtensionUi([], snapshot.statuses, snapshot.widgets);
  }

  #notifyChange(): void {
    this.#hooks.onChange(this);
  }
}

const MAX_AUTO_HISTORY_LOAD_BYTES = 8 * 1024 * 1024;
const NEW_SESSION_TITLE = "New session";
const LIVE_STATS_REFRESH_INTERVAL_MS = 3_000;
/** Short multi-delay idle checks after extension commands (aligned with pi-acp). */
const EXTENSION_COMMAND_IDLE_CHECK_DELAYS_MS = [0, 25, 75] as const;
const IMMEDIATE_EXTENSION_UI_METHODS = new Set(["select", "confirm", "input", "editor"]);

function isCustomMessageEnd(event: RpcEvent): boolean {
  return event.type === "message_end" && isRecord(event.message) && event.message.role === "custom";
}

function shouldBufferDuringHistoryLoad(event: RpcEvent): boolean {
  return !isExtensionUiRequest(event) || !IMMEDIATE_EXTENSION_UI_METHODS.has(event.method);
}

  /**
   * Event vocabulary is normalized by the selected RPC dialect before this runtime sees it.
   */

function latestAssistantCacheHit(entries: readonly RpcSessionEntry[]): { found: boolean; percent?: number } {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    if (!entry || entry.type !== "message" || !isRecord(entry.message) || entry.message.role !== "assistant") continue;
    const percent = assistantCacheHitPercent(entry.message);
    return percent === undefined ? { found: true } : { found: true, percent };
  }
  return { found: false };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isExtensionCommandCompletionUnconfirmed(error: unknown): boolean {
  return error instanceof PiRpcCommandError
    && error.command === "prompt"
    && /^Timed out waiting for prompt response after \d+ms$/.test(error.message);
}

function extensionCommandCompletionUnconfirmedMessage(commandName: string): string {
  return `FrostPi has not confirmed that /${commandName} completed. Pi may still be waiting for input or may finish later; the session is still running.`;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function conversationTurns(view: SessionViewModel): AgentTurnView[] {
  return view.conversationItems.filter((item): item is AgentTurnView => item.type === "turn");
}

/** Pi restores the choice at the fork point, not the source's current choice. */
async function keepForkModelChoice(api: PiRpcApi, { model, thinkingLevel }: ModelChoice) {
  let state = await api.getState();
  if (!model) return state;

  const isSourceModel = (current: SessionViewModel["model"]) => current?.provider === model.provider && current.id === model.id;
  if (!isSourceModel(state.model)) {
    try {
      await api.setModel(model.provider, model.id);
    } catch (error) {
      // A timed-out selection may still apply; only an explicit rejection permits fallback.
      if (!(error instanceof PiRpcCommandError) || error.reason !== "rejected") throw error;
      return api.getState();
    }
    // Model selection can change thinking and run extension hooks; check what Pi ended up using.
    state = await api.getState();
  }
  if (!isSourceModel(state.model) || state.thinkingLevel === thinkingLevel) return state;
  await api.setThinkingLevel(thinkingLevel).catch((error: unknown) => {
    if (!(error instanceof PiRpcCommandError) || error.reason !== "rejected") throw error;
  });
  return api.getState();
}
