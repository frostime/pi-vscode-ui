import * as vscode from "vscode";

import { captureActiveFileReference } from "../composer/mentions/captureActiveFile.js";
import { captureActiveSelection } from "../composer/mentions/captureSelection.js";
import { configurePiExecutable } from "../configuration/configurePiExecutable.js";
import { workspaceUriForPath } from "../configuration/workspaceScope.js";
import { openReferencedLocation } from "../conversation/openReferencedLocation.js";
import { exportDiagnostics } from "../diagnostics/exportDiagnostics.js";
import type { DiagnosticLogger } from "../diagnostics/DiagnosticLogger.js";
import { configureProxy, configureProxyCredentials } from "../network/configureProxy.js";
import { ProxySecretStore } from "../network/ProxySecretStore.js";
import type { SessionRegistry } from "@frostime/pi-client/host/SessionRegistry";
import { FILE_LINK_SECTION, linkTargetFromContext, WEB_LINK_SECTION, type LinkContextSection } from "@frostime/pi-client/shared/model/linkContextMenu";
import { artifactPreviewKind } from "@frostime/pi-client/shared/files/artifactPreview";
import type { ArtifactPreviewPanel } from "../webview-host/ArtifactPreviewPanel.js";
import type { PiViewProvider } from "../webview-host/PiViewProvider.js";
import type { SessionWebviewCoordinator } from "../webview-host/SessionWebviewCoordinator.js";

/** A window command has no Webview to report to, so its failure becomes a native message. */
async function reportFailure(action: () => Promise<unknown>): Promise<void> {
  try {
    await action();
  } catch (error) {
    void vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
  }
}

/** A message link's context-menu entry copies the target the Webview resolved for it. */
async function copyLinkTarget(context: unknown, section: LinkContextSection): Promise<void> {
  const target = linkTargetFromContext(context, section);
  if (target) await vscode.env.clipboard.writeText(target);
}

export function registerCommands(
  context: vscode.ExtensionContext,
  registry: SessionRegistry,
  viewProvider: PiViewProvider,
  coordinator: SessionWebviewCoordinator,
  logger: DiagnosticLogger,
  artifactPreview: Pick<ArtifactPreviewPanel, "open">,
): void {
  async function openTranscriptArtifact(context: unknown, preview: boolean): Promise<void> {
    if (typeof context !== "object" || context === null) return;
    const args = context as Record<string, unknown>;
    const path = args["frostpiArtifactPath"];
    const sessionId = args["frostpiArtifactSessionId"];
    if (args["webviewSection"] !== FILE_LINK_SECTION || typeof path !== "string" || path.length > 32_768
      || typeof sessionId !== "string"
      || (sessionId !== coordinator.commandTargetSessionId() && sessionId !== registry.activeSessionId)) return;
    const kind = artifactPreviewKind(path);
    if ((kind !== "html" && kind !== "svg") || /[\0\r\n]/.test(path)) return;
    const session = registry.sessionView(sessionId);
    if (!session) return;
    if (preview) await artifactPreview.open(path, session.cwd);
    else await openReferencedLocation({ path }, session.cwd);
  }
  const proxySecrets = new ProxySecretStore(context.secrets);
  context.subscriptions.push(
    vscode.commands.registerCommand("frostpi.focus", () => viewProvider.reveal()),
    vscode.commands.registerCommand("frostpi.copyLinkAddress", (context: unknown) => copyLinkTarget(context, WEB_LINK_SECTION)),
    vscode.commands.registerCommand("frostpi.copyLinkPath", (context: unknown) => copyLinkTarget(context, FILE_LINK_SECTION)),
    vscode.commands.registerCommand("frostpi.previewLink", (context: unknown) => reportFailure(() => openTranscriptArtifact(context, true))),
    vscode.commands.registerCommand("frostpi.previewLinkOpenSource", (context: unknown) => reportFailure(() => openTranscriptArtifact(context, false))),
    vscode.commands.registerCommand("frostpi.newSession", async () => {
      const sessionId = await registry.createSession();
      if (sessionId) await viewProvider.reveal();
    }),
    vscode.commands.registerCommand("frostpi.newSessionInEditorTab", () => reportFailure(() => coordinator.createSessionInPanel())),
    vscode.commands.registerCommand("frostpi.newTemporarySession", () => reportFailure(async () => {
      const sessionId = await registry.createSession(true);
      if (sessionId) await viewProvider.reveal();
    })),
    vscode.commands.registerCommand("frostpi.newTemporarySessionInEditorTab", () => reportFailure(() => coordinator.createSessionInPanel(undefined, true))),
    vscode.commands.registerCommand("frostpi.renameSession", () => reportFailure(async () => {
      const sessionId = coordinator.commandTargetSessionId();
      const session = sessionId ? registry.sessionView(sessionId) : null;
      if (!sessionId || !session) {
        void vscode.window.showInformationMessage("Open a FrostPi session first.");
        return;
      }
      const name = await vscode.window.showInputBox({
        title: "Rename FrostPi session",
        value: session.title,
        valueSelection: [0, session.title.length],
        validateInput: (value) => value.trim().length > 160 ? "A session name can have at most 160 characters." : undefined,
      });
      const normalized = name?.trim();
      if (!normalized || normalized === session.title) return;
      await registry.rename(sessionId, normalized);
    })),
    vscode.commands.registerCommand("frostpi.stopSession", () => reportFailure(async () => {
      const sessionId = coordinator.commandTargetSessionId();
      if (!sessionId) return void vscode.window.showInformationMessage("Open a FrostPi session first.");
      await registry.stopSession(sessionId);
    })),
    vscode.commands.registerCommand("frostpi.closeSession", () => reportFailure(async () => {
      const sessionId = coordinator.commandTargetSessionId();
      if (!sessionId) return void vscode.window.showInformationMessage("Open a FrostPi session first.");
      await registry.closeSession(sessionId);
    })),
    vscode.commands.registerCommand("frostpi.deleteSession", () => reportFailure(async () => {
      const sessionId = coordinator.commandTargetSessionId();
      if (!sessionId) return void vscode.window.showInformationMessage("Open a FrostPi session first.");
      await registry.deleteSession(sessionId);
    })),
    vscode.commands.registerCommand("frostpi.toggleRunningTurnCollapse", () => reportFailure(async () => {
      // Read and write in the scope of the Session the command means, at the level its
      // effective value comes from, so the toggle changes what that Session shows.
      const sessionId = coordinator.commandTargetSessionId();
      const sessionScope = sessionId ? registry.configurationScope(sessionId) : undefined;
      const scope = sessionScope ? workspaceUriForPath(sessionScope) : vscode.workspace.workspaceFolders?.[0]?.uri;
      const configuration = vscode.workspace.getConfiguration("frostpi", scope);
      const inspected = configuration.inspect<boolean>("conversation.collapseRunningTurnTrace");
      const target = inspected?.workspaceFolderValue !== undefined
        ? vscode.ConfigurationTarget.WorkspaceFolder
        : inspected?.workspaceValue !== undefined
          ? vscode.ConfigurationTarget.Workspace
          : vscode.ConfigurationTarget.Global;
      await configuration.update("conversation.collapseRunningTurnTrace", !configuration.get<boolean>("conversation.collapseRunningTurnTrace", true), target);
    })),
    vscode.commands.registerCommand("frostpi.resumeSession", async () => {
      const sessionId = await registry.resumeSession();
      if (sessionId) await viewProvider.reveal();
    }),
    vscode.commands.registerCommand("frostpi.sendSelection", async () => {
      const text = captureActiveSelection();
      if (!text) {
        void vscode.window.showWarningMessage("Open a workspace file first.");
        return;
      }
      await coordinator.insertEditorReference(`${text} `);
    }),
    vscode.commands.registerCommand("frostpi.sendFile", async () => {
      const text = captureActiveFileReference();
      if (!text) {
        void vscode.window.showWarningMessage("Open a workspace file first.");
        return;
      }
      await coordinator.insertEditorReference(`${text} `);
    }),
    vscode.commands.registerCommand("frostpi.stop", () => registry.abort()),
    vscode.commands.registerCommand("frostpi.restartSession", () => registry.retrySession()),
    vscode.commands.registerCommand("frostpi.restartAllSessions", () => registry.restartAllSessions()),
    vscode.commands.registerCommand("frostpi.configureProxy", () => configureProxy(registry, proxySecrets)),
    vscode.commands.registerCommand("frostpi.configureProxyCredentials", () => configureProxyCredentials(registry, proxySecrets)),
    vscode.commands.registerCommand("frostpi.exportDiagnostics", () => exportDiagnostics(logger, registry.diagnosticsSummary())),
    vscode.commands.registerCommand("frostpi.configureExecutable", () => configurePiExecutable()),
  );
}
