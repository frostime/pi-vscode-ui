import * as vscode from "vscode";

import type { ComposerDraftView } from "@frostime/pi-client/shared/model/composerDraftModel";
import type { ClientHost, HostQuickPickItem } from "@frostime/pi-client/host";
import { ComposerDraftCache } from "@frostime/pi-client/host/bridge/ComposerDraftCache";
import { WebviewActionDispatcher, type PanelPlacement, type WebviewActionDispatcherDependencies } from "@frostime/pi-client/host/bridge/WebviewActionDispatcher";
import { WebviewConnection } from "@frostime/pi-client/host/bridge/WebviewConnection";
import type { WebviewEndpoint } from "@frostime/pi-client/host/bridge/webviewTypes";
import { WorkspaceFileIndexCache } from "@frostime/pi-client/host/file-search/WorkspaceFileIndexCache";
import { WorkspaceFileSearch } from "@frostime/pi-client/host/file-search/WorkspaceFileSearch";
import type { SessionRegistry } from "@frostime/pi-client/host/SessionRegistry";
import { ComposerExternalEditor } from "../composer/ComposerExternalEditor.js";
import { workspaceUriForPath } from "../configuration/workspaceScope.js";
import { readChatTypography } from "@frostime/pi-client/host/readChatTypography";
import { readContentMaxWidth } from "@frostime/pi-client/host/readContentMaxWidth";
import { readConfiguration } from "@frostime/pi-client/host/readConfiguration";
import type { DiagnosticLogger } from "../diagnostics/DiagnosticLogger.js";
import { SessionPanelManager } from "./SessionPanelManager.js";

export interface ReferenceDestination {
  sessionId: string;
  title: string;
  cwd: string;
  workingDirectoryLabel?: string;
  externalized: boolean;
}

export class SessionWebviewCoordinator implements vscode.Disposable {
  readonly #registry: SessionRegistry;
  readonly #logger: DiagnosticLogger;
  readonly #host: ClientHost;
  readonly #drafts: ComposerDraftCache;
  /** One for the window: the sidebar and every Session Tab read the same workspace listings. */
  readonly #fileIndexCache: WorkspaceFileIndexCache;
  readonly #externalEditor: ComposerExternalEditor;
  readonly #dispatcher: WebviewActionDispatcher;
  readonly #panels: SessionPanelManager;
  readonly #disposables: vscode.Disposable[] = [];
  #sidebar: WebviewConnection | null = null;
  #knownSessionIds: Set<string>;
  #externalizedSessionIds = new Set<string>();
  #pendingSidebarComposerText = new Map<string, string>();

  constructor(registry: SessionRegistry, logger: DiagnosticLogger, extensionUri: vscode.Uri,
    getProxyCredentials: WebviewActionDispatcherDependencies["getProxyCredentials"], host: ClientHost) {
    this.#registry = registry;
    this.#logger = logger;
    this.#host = host;
    this.#knownSessionIds = new Set(registry.snapshot().sessions.map((session) => session.id));
    this.#drafts = new ComposerDraftCache(host);
    this.#fileIndexCache = new WorkspaceFileIndexCache({ logger });
    this.#externalEditor = new ComposerExternalEditor(
      ({ sessionId, text }) => this.#applyExternalEditorText(sessionId, text),
    );
    this.#dispatcher = new WebviewActionDispatcher({
      host,
      registry,
      getProxyCredentials,
      logger,
      drafts: this.#drafts,
      openPanel: (sessionId, draft, placement) => this.openPanel(sessionId, draft, placement),
      revealPanel: (sessionId) => this.revealPanel(sessionId),
      openComposerEditor: (sessionId, text) => this.#externalEditor.open(sessionId, text),
      createSessionPanel: (sourceSessionId, ephemeral) => this.createSessionInPanel(sourceSessionId, ephemeral),
    });
    this.#panels = new SessionPanelManager(
      registry,
      extensionUri,
      (endpoint) => this.#createConnection(endpoint),
    );
    this.#disposables.push(
      registry.onDidChange(() => this.#registryChanged()),
      registry.onDidToast((toast) => this.#sidebar?.post({ type: "toast", ...toast })),
      registry.onDidSetComposerText(({ sessionId, text }) => this.#routeComposerText(sessionId, text)),
      this.#drafts.onDidChange(({ sessionId, draft }) => this.#draftChanged(sessionId, draft)),
      this.#drafts.onDidOwnershipChange((sessionId) => this.#forEachConnection((connection) => connection.refreshDraftOwnership(sessionId))),
      this.#panels.onDidChange(() => this.#panelsChanged()),
      this.#panels.onDidCloseTab((sessionId) => void this.#closeSessionWithTab(sessionId)),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (chatTypographyChanged(event)) {
          // A full refresh is unnecessary; each ready Webview can accept typography independently.
          this.#forEachConnection((connection) => connection.post({
            type: "setChatTypography",
            typography: readChatTypography(vscode.workspace.getConfiguration("chat")),
          }));
        }
        if (event.affectsConfiguration("frostpi.conversation.maxWidth")) {
          this.#forEachConnection((connection) => connection.post({
            type: "setContentMaxWidth",
            maxWidth: readContentMaxWidth(vscode.workspace.getConfiguration("frostpi")),
          }));
        }
      }),
      this.#externalEditor,
      this.#drafts,
      this.#panels,
    );
  }

  attachSidebar(endpoint: WebviewEndpoint): void {
    this.#sidebar?.dispose();
    this.#sidebar = this.#createConnection(endpoint);
    for (const [sessionId, text] of this.#pendingSidebarComposerText) {
      this.#queueSidebarComposerText(sessionId, text);
    }
  }

  detachSidebar(): void {
    this.#sidebar?.dispose();
    this.#sidebar = null;
  }

  openPanel(sessionId: string, draft?: ComposerDraftView, placement?: PanelPlacement): void {
    // A delayed Fork stays available in the list if its originating tab closed or lost focus.
    if (placement && this.#panels.activeSessionId() !== placement.sameGroupAs) return;
    if (this.#panels.has(sessionId)) {
      this.#panels.open(sessionId);
      return;
    }
    const viewColumn = placement ? this.#panels.viewColumn(placement.sameGroupAs) : undefined;
    const pendingText = this.#pendingSidebarComposerText.get(sessionId);
    const handoffDraft = draft && pendingText !== undefined
      ? { ...draft, revision: draft.revision + 1, text: pendingText }
      : draft;
    if (pendingText !== undefined) this.#pendingSidebarComposerText.delete(sessionId);
    const rollbackDraft = handoffDraft ? this.#drafts.beginHandoff(sessionId, handoffDraft) : undefined;
    try {
      this.#panels.open(sessionId, viewColumn);
    } catch (error) {
      rollbackDraft?.();
      if (pendingText !== undefined) this.#queueSidebarComposerText(sessionId, pendingText);
      throw error;
    }
  }

  /**
   * With `frostpi.session.closeWithEditorTab`, closing a Session Tab closes the Session
   * as the session list does: same confirmations, and Pi's files stay. Declining a
   * confirmation leaves the Session running in the sidebar.
   */
  async #closeSessionWithTab(sessionId: string): Promise<void> {
    if (!this.#registry.hasSession(sessionId)) return;
    const scope = this.#registry.configurationScope(sessionId);
    const configuration = vscode.workspace.getConfiguration("frostpi", scope ? workspaceUriForPath(scope) : undefined);
    if (!configuration.get<boolean>("session.closeWithEditorTab", false)) return;
    try {
      await this.#registry.closeSession(sessionId);
    } catch (error) {
      void vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
    }
  }

  /** Reopens a Session Tab VS Code restored after a restart, from the state its page saved. */
  restorePanel(panel: vscode.WebviewPanel, state: unknown): void {
    const sessionId = isRecord(state) && typeof state.sessionId === "string" ? state.sessionId : undefined;
    if (!this.#panels.restore(panel, sessionId) || !sessionId) {
      if (sessionId) this.#logger.info("Closed a restored FrostPi editor tab whose session is no longer open");
      return;
    }
    const start = (): void => {
      // VS Code hands the tab to the serializer when first shown, whether or not the user requested it.
      const scope = this.#registry.configurationScope(sessionId);
      if (readConfiguration(this.#host, scope).startSessionOnOpen) {
        void this.#registry.startIfStopped(sessionId).catch(() => undefined);
      }
    };
    if (panel.visible) {
      start();
      return;
    }
    const shown = panel.onDidChangeViewState((event) => {
      if (!event.webviewPanel.visible) return;
      shown.dispose();
      start();
    });
    panel.onDidDispose(() => {
      shown.dispose();
    });
  }

  revealPanel(sessionId: string): void {
    this.#panels.reveal(sessionId);
  }

  /**
   * Starts a Session directly in an editor tab. Asked from a Session Tab, or by a
   * window command while one is active, the new tab joins that tab's group and working
   * directory. Asked from the sidebar it opens in the active group with the ordinary
   * directory choice. The sidebar keeps its own selection either way. `ephemeral` makes
   * it a Temporary Session, which changes what Pi saves, not where the tab opens.
   */
  async createSessionInPanel(sourceSessionId?: string | null, ephemeral = false): Promise<string | undefined> {
    // `null` is the sidebar asking: it has no source tab, whatever editor is active.
    const source = sourceSessionId === undefined ? this.#panels.activeSessionId() : sourceSessionId;
    const viewColumn = source ? this.#panels.viewColumn(source) : undefined;
    return this.#registry.createSession(ephemeral, {
      selection: "preserve-sidebar-selection",
      ...(source ? { workingDirectoryOf: source } : {}),
      onRegistered: (sessionId) => this.#panels.open(sessionId, viewColumn),
    });
  }

  /** The Session a window-level command means: the active Session Tab's, else the sidebar's. */
  commandTargetSessionId(): string | null {
    return this.#panels.activeSessionId() ?? this.#registry.activeSessionId;
  }

  focusSidebarComposer(): void {
    this.#sidebar?.focusComposer();
  }

  async insertEditorReference(text: string): Promise<void> {
    const candidates = this.#referenceCandidates();
    if (!candidates.length) {
      await vscode.commands.executeCommand("frostpi.focus");
      return;
    }
    const selected = candidates.length === 1
      ? candidates[0]
      : await vscode.window.showQuickPick(referenceDestinationItems(candidates), {
          title: "Insert file reference into FrostPi Session",
          placeHolder: "Choose the destination Session",
          ignoreFocusOut: true,
        }).then((item) => item?.candidate);
    if (!selected) return;

    if (selected.externalized) {
      this.#panels.connection(selected.sessionId)?.insertPromptText(text);
      this.#panels.reveal(selected.sessionId);
      return;
    }
    await vscode.commands.executeCommand("frostpi.focus");
    this.#sidebar?.insertPromptText(text);
  }

  dispose(): void {
    this.#sidebar?.dispose();
    this.#sidebar = null;
    for (const disposable of this.#disposables) disposable.dispose();
    // After every Connection: a query still running must end before the listings it reads.
    this.#fileIndexCache.dispose();
  }

  #createConnection(endpoint: WebviewEndpoint): WebviewConnection {
    return new WebviewConnection(
      this.#registry,
      endpoint,
      this.#dispatcher,
      this.#drafts,
      this.#logger,
      (sessionId) => this.#panels.has(sessionId),
      (sessionId) => this.#hostOwnsDraft(sessionId),
      {
        fileSearch: new WorkspaceFileSearch({
          indexCache: this.#fileIndexCache,
          onLegacyFd: (fd) => {
            void vscode.window.showWarningMessage(
              `FrostPi found fd ${fd.version}. File completion remains available, but directory suggestions require fd 10.0.0 or newer.`,
            );
          },
        }),
        readChatTypography: () => readChatTypography(vscode.workspace.getConfiguration("chat")),
        readContentMaxWidth: () => readContentMaxWidth(vscode.workspace.getConfiguration("frostpi")),
      },
    );
  }

  #registryChanged(): void {
    const currentIds = new Set(this.#registry.snapshot().sessions.map((session) => session.id));
    for (const sessionId of this.#knownSessionIds) {
      if (!currentIds.has(sessionId)) {
        this.#drafts.release(sessionId);
        this.#pendingSidebarComposerText.delete(sessionId);
      }
    }
    this.#knownSessionIds = currentIds;
    this.#panels.reconcileRegistry();
    this.#refreshConnections();
  }

  #refreshConnections(): void {
    this.#forEachConnection((connection) => connection.refresh());
  }

  #panelsChanged(): void {
    const currentSessionIds = new Set(this.#panels.sessionIds());
    for (const sessionId of this.#externalizedSessionIds) {
      if (!currentSessionIds.has(sessionId) && this.#registry.hasSession(sessionId)) {
        const draft = this.#drafts.getIfPresent(sessionId);
        if (draft) this.#sidebar?.post({ type: "draftReplacement", sessionId, draft });
      }
    }
    this.#externalizedSessionIds = currentSessionIds;
    this.#refreshConnections();
  }

  #draftChanged(sessionId: string, draft: ComposerDraftView): void {
    const panelConnection = this.#panels.connection(sessionId);
    if (panelConnection) panelConnection.draftChanged(sessionId);
    else this.#sidebar?.post({ type: "draftReplacement", sessionId, draft });
  }

  #forEachConnection(action: (connection: WebviewConnection) => void): void {
    if (this.#sidebar) action(this.#sidebar);
    for (const sessionId of this.#panels.sessionIds()) {
      const connection = this.#panels.connection(sessionId);
      if (connection) action(connection);
    }
  }

  #applyExternalEditorText(sessionId: string, text: string): void {
    if (!this.#registry.hasSession(sessionId)) return;
    if (this.#hostOwnsDraft(sessionId)) {
      this.#drafts.replaceText(sessionId, text);
      if (this.#panels.has(sessionId)) this.#panels.reveal(sessionId);
      else if (this.#registry.activeSessionId === sessionId) void this.#focusSidebarAfterExternalEdit();
      return;
    }
    this.#queueSidebarComposerText(sessionId, text);
    if (this.#registry.activeSessionId === sessionId) void this.#focusSidebarAfterExternalEdit();
  }

  #routeComposerText(sessionId: string, text: string): void {
    if (this.#hostOwnsDraft(sessionId)) {
      this.#drafts.replaceText(sessionId, text);
      const panelConnection = this.#panels.connection(sessionId);
      if (panelConnection) panelConnection.focusComposer();
      else if (this.#registry.activeSessionId === sessionId) this.#sidebar?.focusComposer();
      return;
    }
    this.#queueSidebarComposerText(sessionId, text);
    if (this.#registry.activeSessionId === sessionId) this.#sidebar?.focusComposer();
  }

  #hostOwnsDraft(sessionId: string): boolean {
    return this.#panels.has(sessionId) || this.#drafts.hasPendingSubmission(sessionId) || this.#drafts.hasPendingRecovery(sessionId);
  }

  #queueSidebarComposerText(sessionId: string, text: string): void {
    this.#pendingSidebarComposerText.set(sessionId, text);
    this.#sidebar?.queueComposerText(sessionId, text, () => {
      if (this.#pendingSidebarComposerText.get(sessionId) === text) {
        this.#pendingSidebarComposerText.delete(sessionId);
      }
    });
  }

  async #focusSidebarAfterExternalEdit(): Promise<void> {
    try {
      await vscode.commands.executeCommand("frostpi.focus");
      this.#sidebar?.focusComposer();
    } catch (error) {
      this.#logger.error("Failed to reveal Composer destination", error);
    }
  }

  #referenceCandidates(): ReferenceDestination[] {
    const ids = new Set<string>();
    const candidates: ReferenceDestination[] = [];
    const activeId = this.#registry.activeSessionId;
    if (activeId) ids.add(activeId);
    for (const sessionId of this.#panels.sessionIds()) ids.add(sessionId);
    for (const sessionId of ids) {
      const session = this.#registry.sessionView(sessionId);
      if (session) candidates.push({
        sessionId,
        title: session.title,
        cwd: session.cwd,
        ...(session.workingDirectoryLabel ? { workingDirectoryLabel: session.workingDirectoryLabel } : {}),
        externalized: this.#panels.has(sessionId),
      });
    }
    return candidates;
  }
}

export function referenceDestinationItems(
  candidates: readonly ReferenceDestination[],
): Array<HostQuickPickItem & { candidate: ReferenceDestination }> {
  return candidates.map((candidate) => ({
    label: candidate.title,
    description: candidate.externalized ? "Session Tab" : "FrostPi sidebar",
    detail: candidate.workingDirectoryLabel
      ? `${candidate.workingDirectoryLabel} · ${candidate.cwd}`
      : candidate.cwd,
    candidate,
  }));
}

function chatTypographyChanged(event: vscode.ConfigurationChangeEvent): boolean {
  return event.affectsConfiguration("chat.fontFamily")
    || event.affectsConfiguration("chat.fontSize")
    || event.affectsConfiguration("chat.editor.fontFamily")
    || event.affectsConfiguration("chat.editor.fontSize");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
