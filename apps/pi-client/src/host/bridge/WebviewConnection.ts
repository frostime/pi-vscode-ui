import { isDeepStrictEqual } from "node:util";

import { BRIDGE_VERSION } from "../../shared/bridge/bridgeVersion.js";
import type { HostToWebviewPayload, PresentationDeltaView, SessionBaseView } from "../../shared/bridge/hostToWebview.js";
import { webviewToHostSchema } from "../../shared/bridge/webviewToHost.js";
import type { ChatTypographyView } from "../../shared/model/chatTypography.js";
import type { ConversationItemView } from "../../shared/model/conversationModel.js";
import type { SessionViewModel } from "../../shared/model/sessionViewModel.js";
import { fitRecoveryImagesToDraft, type QueuedPromptRecoveryOutcome } from "../../shared/model/queuedPromptRecoveryModel.js";
import type { WebviewPresentationView } from "../../shared/model/webviewPresentationModel.js";
import type { WorkspaceFileSearch } from "../file-search/WorkspaceFileSearch.js";
import type { RuntimeLogger } from "../../core/diagnostics/RuntimeLogger.js";
import type { SessionRegistry } from "../SessionRegistry.js";
import { conversationDelta } from "./collectionDelta.js";
import type { ComposerDraftCache } from "./ComposerDraftCache.js";
import type { DispatchConnection, WebviewActionDispatcher } from "./WebviewActionDispatcher.js";
import type { WebviewEndpoint } from "./webviewTypes.js";

interface Identified {
  id: string;
}

/** What the page last received besides the conversation, to skip deltas that change nothing. */
interface ShownPresentation {
  presentation: Omit<WebviewPresentationView, "displayedSession">;
  session: SessionBaseView | null;
}

export interface ConnectionHostInputs {
  fileSearch: WorkspaceFileSearch;
  readChatTypography: () => ChatTypographyView;
  readContentMaxWidth: () => string;
}

export class WebviewConnection {
  readonly #registry: SessionRegistry;
  readonly #endpoint: WebviewEndpoint;
  readonly #dispatcher: WebviewActionDispatcher;
  readonly #drafts: ComposerDraftCache;
  readonly #logger: RuntimeLogger;
  readonly #isExternalized: (sessionId: string) => boolean;
  readonly #hostOwnsDraft: (sessionId: string) => boolean;
  readonly #disposables: Array<{ dispose(): void }> = [];
  readonly #readChatTypography: () => ChatTypographyView;
  readonly #readContentMaxWidth: () => string;
  readonly fileSearch: WorkspaceFileSearch;

  #usageRequest: { id: string; controller: AbortController } | undefined;
  #ready = false;
  #dirty = true;
  #draftOwnershipVersion = 0;
  #pendingFocus = false;
  #disposed = false;
  #cachedSessionId: string | null = null;
  #conversationItemOrder: string[] = [];
  #conversationItemRefs = new Map<string, ConversationItemView>();
  #shown: ShownPresentation | undefined;
  #pendingComposerText = new Map<string, { text: string; delivered: () => void }>();
  #outbound: Promise<void> = Promise.resolve();

  constructor(
    registry: SessionRegistry,
    endpoint: WebviewEndpoint,
    dispatcher: WebviewActionDispatcher,
    drafts: ComposerDraftCache,
    logger: RuntimeLogger,
    isExternalized: (sessionId: string) => boolean,
    hostOwnsDraft: (sessionId: string) => boolean,
    hostInputs: ConnectionHostInputs,
  ) {
    this.#registry = registry;
    this.#endpoint = endpoint;
    this.#dispatcher = dispatcher;
    this.#drafts = drafts;
    this.#logger = logger;
    this.#isExternalized = isExternalized;
    this.#hostOwnsDraft = hostOwnsDraft;
    this.fileSearch = hostInputs.fileSearch;
    this.#readChatTypography = hostInputs.readChatTypography;
    this.#readContentMaxWidth = hostInputs.readContentMaxWidth;
    this.#disposables.push(
      endpoint.onDidReceiveMessage((raw: unknown) => void this.#receive(raw)),
      // A hidden page keeps its state (both products retain hidden Webviews), so on return
      // it catches up with a delta from what it last received. A recreated page sends
      // `ready` and gets a snapshot; a failed delivery marks the Connection dirty.
      endpoint.onDidChangeVisibility((visible) => {
        if (visible) this.refresh();
      }),
    );
  }

  get surface() {
    return this.#endpoint.surface;
  }

  get sessionId(): string | null {
    return this.surface.kind === "panel" ? this.surface.sessionId : this.#registry.activeSessionId;
  }

  refresh(): void {
    if (!this.#ready || this.#disposed || !this.#endpoint.isVisible()) return;
    this.#enqueue(async () => {
      if (this.#dirty || this.sessionId !== this.#cachedSessionId) await this.#sendSnapshot();
      else await this.#sendDelta();
      await this.#sendPendingComposerText();
      await this.#sendPendingFocus();
    });
  }

  /** Publish ownership and its draft atomically, including work already queued by Runtime. */
  refreshDraftOwnership(sessionId: string): void {
    if (sessionId !== this.sessionId) return;
    this.#draftOwnershipVersion += 1;
    this.#dirty = true;
    this.refresh();
  }

  draftChanged(sessionId: string): void {
    if (!this.#ready || sessionId !== this.sessionId) return;
    if (!this.#endpoint.isVisible()) {
      this.#dirty = true;
      return;
    }
    this.post({ type: "draftReplacement", sessionId, draft: this.#drafts.get(sessionId) });
  }

  insertPromptText(text: string): void {
    const sessionId = this.sessionId;
    if (!sessionId) return;
    if (this.#hostOwnsDraft(sessionId)) this.#drafts.insertText(sessionId, text);
    else this.post({ type: "insertPromptText", sessionId, text });
    this.focusComposer();
  }

  deliverQueuedPromptRecovery(requestId: string, sessionId: string, outcome: QueuedPromptRecoveryOutcome): void {
    if (this.#hostOwnsDraft(sessionId) || this.#drafts.hasPendingRecovery(sessionId)) {
      const session = this.#registry.sessionView(sessionId);
      if (!session) throw new Error("This FrostPi Session no longer exists.");
      const fitted = fitRecoveryImagesToDraft(outcome, this.#drafts.get(sessionId).images.length, session.attachmentLimits.maxImages);
      this.#drafts.prependContent(sessionId, fitted.content);
      const { certainty, recoveredCount, notRemovedCount, warnings } = fitted;
      this.post({ type: "restoreQueuedPromptsResult", sessionId, requestId, ok: true, draftTarget: "host-applied", outcome: { certainty, recoveredCount, notRemovedCount, warnings } });
    } else {
      this.post({ type: "restoreQueuedPromptsResult", sessionId, requestId, ok: true, draftTarget: "webview-merge", outcome });
    }
  }

  queueComposerText(sessionId: string, text: string, delivered: () => void): void {
    this.#pendingComposerText.set(sessionId, { text, delivered });
    this.refresh();
  }

  focusComposer(): void {
    this.#pendingFocus = true;
    this.refresh();
  }

  post(message: HostToWebviewPayload): void {
    this.#enqueue(async () => {
      if (!await this.#post(message)) this.#dirty = true;
    });
  }

  beginProviderUsageRequest(id: string): AbortSignal {
    this.#usageRequest?.controller.abort();
    const controller = new AbortController();
    if (this.#disposed) controller.abort();
    this.#usageRequest = { id, controller };
    return controller.signal;
  }

  cancelProviderUsageRequest(id: string): void {
    if (this.#usageRequest?.id !== id) return;
    this.#usageRequest.controller.abort();
    this.#usageRequest = undefined;
  }

  finishProviderUsageRequest(id: string, signal: AbortSignal): boolean {
    if (signal.aborted || this.#usageRequest?.id !== id || this.#usageRequest.controller.signal !== signal) return false;
    this.#usageRequest = undefined;
    return true;
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#usageRequest?.controller.abort();
    this.#usageRequest = undefined;
    for (const disposable of this.#disposables) disposable.dispose();
    this.fileSearch.dispose();
  }

  async #receive(raw: unknown): Promise<void> {
    const parsed = webviewToHostSchema.safeParse(raw);
    if (!parsed.success) {
      this.#logger.error("Rejected invalid Webview message", parsed.error);
      return;
    }
    if (parsed.data.type === "ready") {
      this.#ready = true;
      this.#dirty = true;
      this.#enqueue(async () => {
        await this.#sendSnapshot();
        await this.#post({
          type: "setChatTypography",
          typography: this.#readChatTypography(),
        });
        await this.#post({ type: "setContentMaxWidth", maxWidth: this.#readContentMaxWidth() });
        await this.#sendPendingComposerText();
        await this.#sendPendingFocus();
      });
      return;
    }

    try {
      const context: DispatchConnection = {
        surface: this.surface,
        sessionId: this.sessionId,
        fileSearch: this.fileSearch,
        beginProviderUsageRequest: (id) => this.beginProviderUsageRequest(id),
        cancelProviderUsageRequest: (id) => this.cancelProviderUsageRequest(id),
        finishProviderUsageRequest: (id, signal) => this.finishProviderUsageRequest(id, signal),
        post: (message) => this.post(message),
        insertPromptText: (text) => this.insertPromptText(text),
        deliverQueuedPromptRecovery: (requestId, sessionId, outcome) => this.deliverQueuedPromptRecovery(requestId, sessionId, outcome),
      };
      await this.#dispatcher.dispatch(parsed.data, context);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.#logger.error(`Webview action ${parsed.data.type} failed`, error);
      this.post({ type: "toast", level: "error", message });
    }
  }

  async #sendSnapshot(): Promise<void> {
    const ownershipVersion = this.#draftOwnershipVersion;
    const presentation = this.#presentation();
    const displayedSessionId = presentation.displayedSession?.id;
    const delivered = await this.#post({
      type: "snapshot",
      presentation,
      draft: displayedSessionId
        ? this.surface.kind === "panel"
          ? this.#drafts.get(displayedSessionId)
          : this.#drafts.getIfPresent(displayedSessionId)
        : null,
    });
    if (!delivered) {
      this.#dirty = true;
      return;
    }
    // An in-flight snapshot must not consume a later ownership change. Its draft
    // and lock state were captured before that change and cannot unlock safely.
    this.#dirty = ownershipVersion !== this.#draftOwnershipVersion;
    this.#resetCache(presentation.displayedSession);
    this.#shown = shownPresentation(presentation, presentation.displayedSession ? withoutConversation(presentation.displayedSession) : null);
  }

  async #sendDelta(): Promise<void> {
    const presentation = this.#presentation();
    const displayed = presentation.displayedSession;
    if (displayed?.id !== this.#cachedSessionId) {
      await this.#sendSnapshot();
      return;
    }
    const sessionDelta = displayed ? this.#sessionDelta(displayed) : null;
    // Every registry change refreshes every shown page; one whose Session did not
    // change gets nothing rather than a delta it would render for no effect.
    const shown = shownPresentation(presentation, sessionDelta?.view.base ?? null);
    const items = sessionDelta?.view.conversationItems;
    const conversationUnchanged = !items || (items.mode === "upsert" && items.items.length === 0 && !items.turnPatches);
    if (conversationUnchanged && this.#shown && isDeepStrictEqual(this.#shown, shown)) return;
    const delta: PresentationDeltaView = {
      ...presentation,
      displayedSession: sessionDelta?.view ?? null,
    };
    const delivered = await this.#post({ type: "presentationDelta", presentation: delta });
    if (!delivered) {
      this.#dirty = true;
      return;
    }
    this.#shown = shown;
    if (sessionDelta) {
      this.#conversationItemOrder = sessionDelta.order;
      this.#conversationItemRefs = sessionDelta.refs;
    }
  }

  async #sendPendingComposerText(): Promise<void> {
    if (!this.#ready || this.#dirty || !this.#endpoint.isVisible()) return;
    for (const [sessionId, pending] of this.#pendingComposerText) {
      if (!await this.#post({ type: "replaceComposerText", sessionId, text: pending.text })) {
        this.#dirty = true;
        return;
      }
      if (this.#pendingComposerText.get(sessionId) !== pending) continue;
      this.#pendingComposerText.delete(sessionId);
      pending.delivered();
    }
  }

  async #sendPendingFocus(): Promise<void> {
    if (!this.#pendingFocus || !this.#ready || this.#dirty || !this.#endpoint.isVisible()) return;
    if (await this.#post({ type: "focusComposer" })) this.#pendingFocus = false;
    else this.#dirty = true;
  }

  #presentation(): WebviewPresentationView {
    const workspace = this.#registry.snapshot();
    const session = this.sessionId ? this.#registry.sessionView(this.sessionId) : null;
    // Runtime may finish before the Host has applied the recovered draft. A tab
    // closing in that window must not expose an editable Sidebar Composer.
    const displayedSession = session && this.#drafts.hasPendingRecovery(session.id)
      ? { ...session, queuedPromptRecovery: { state: "recovering" as const } }
      : session;
    const piError = displayedSession?.status === "failed" ? displayedSession.error : undefined;
    return {
      surface: this.surface,
      workspaceName: workspace.workspaceName,
      workspacePath: workspace.workspacePath,
      sessions: workspace.sessions,
      activeSessionId: workspace.activeSessionId,
      displayedSession,
      composerDraftAuthority: displayedSession && this.#hostOwnsDraft(displayedSession.id) ? "host" : "webview",
      sidebarSessionExternalized: this.surface.kind === "sidebar"
        && Boolean(displayedSession && this.#isExternalized(displayedSession.id)),
      piAvailable: !piError,
      ...(piError ? { piError } : {}),
    };
  }

  #sessionDelta(session: SessionViewModel): {
    view: NonNullable<PresentationDeltaView["displayedSession"]>;
    order: string[];
    refs: Map<string, ConversationItemView>;
  } {
    const { conversationItems, ...base } = session;
    return {
      view: {
        base,
        conversationItems: conversationDelta(this.#conversationItemOrder, this.#conversationItemRefs, conversationItems),
      },
      order: conversationItems.map((item) => item.id),
      refs: referenceMap(conversationItems),
    };
  }

  #resetCache(session: SessionViewModel | null): void {
    this.#cachedSessionId = session?.id ?? null;
    this.#conversationItemOrder = session?.conversationItems.map((item) => item.id) ?? [];
    this.#conversationItemRefs = referenceMap(session?.conversationItems ?? []);
  }

  #enqueue(work: () => Promise<void>): void {
    this.#outbound = this.#outbound.then(work, work).catch((error) => {
      this.#dirty = true;
      this.#logger.error("Failed to synchronize FrostPi Webview", error);
    });
  }

  async #post(message: HostToWebviewPayload): Promise<boolean> {
    if (this.#disposed) return false;
    return this.#endpoint.postMessage({ ...message, bridgeVersion: BRIDGE_VERSION });
  }
}

function referenceMap<T extends Identified>(items: readonly T[]): Map<string, T> {
  return new Map(items.map((item) => [item.id, item]));
}

function withoutConversation(session: SessionViewModel): SessionBaseView {
  const base: Partial<SessionViewModel> = { ...session };
  delete base.conversationItems;
  return base as SessionBaseView;
}

function shownPresentation(presentation: WebviewPresentationView, session: SessionBaseView | null): ShownPresentation {
  const rest: Partial<WebviewPresentationView> = { ...presentation };
  delete rest.displayedSession;
  return { presentation: rest as ShownPresentation["presentation"], session };
}
