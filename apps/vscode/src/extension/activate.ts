import * as vscode from "vscode";

import { registerCommands } from "./commands/registerCommands.js";
import { createClientHost } from "./clientHost.js";
import { readConfiguration } from "@frostime/pi-client/host/readConfiguration";
import { SessionRegistry } from "@frostime/pi-client/host/SessionRegistry";
import { DiagnosticLogger } from "./diagnostics/DiagnosticLogger.js";
import { GIT_BASE_SCHEME, GitBaseContentProvider } from "./file-changes/GitBaseContentProvider.js";
import { SessionStatusBar } from "./status-bar/SessionStatusBar.js";
import { ProxySecretStore } from "./network/ProxySecretStore.js";
import { WorkspaceFileMemento } from "./storage/WorkspaceFileMemento.js";
import { PiViewProvider } from "./webview-host/PiViewProvider.js";
import { RESTORABLE_SESSION_TABS, sessionTabViewType } from "./webview-host/SessionPanelManager.js";
import { SessionWebviewCoordinator } from "./webview-host/SessionWebviewCoordinator.js";

let registryForDeactivate: SessionRegistry | undefined;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const logger = new DiagnosticLogger("info");
  const proxyCredentials = new ProxySecretStore(context.secrets);
  // The session list stays with Pi's session files on the Extension Host's machine, also over Remote SSH.
  const storage = await WorkspaceFileMemento.open(context.storageUri, context.workspaceState, logger);
  const host = createClientHost(context, { logger, proxyCredentials, storage });
  logger.setLevel(readConfiguration(host).diagnosticsLevel);
  const registry = new SessionRegistry(host, {
    logger,
    sessionTreeArtifactPath: context.asAbsolutePath("dist/pi-extensions/session-tree.js"),
    questionToolArtifactPath: context.asAbsolutePath("dist/pi-extensions/question-tool.js"),
    inspectSessionArtifactPath: context.asAbsolutePath("dist/pi-extensions/inspect-session.js"),
    sideQuestionArtifactPath: context.asAbsolutePath("dist/pi-extensions/side-question.js"),
  });
  const coordinator = new SessionWebviewCoordinator(registry, logger, context.extensionUri, () => host.proxyCredentials.get(), host);
  const viewProvider = new PiViewProvider(context.extensionUri, coordinator);
  const gitBaseProvider = new GitBaseContentProvider();
  const statusBar = new SessionStatusBar(registry);
  registryForDeactivate = registry;

  context.subscriptions.push(
    logger,
    coordinator,
    statusBar,
    gitBaseProvider,
    vscode.workspace.registerTextDocumentContentProvider(GIT_BASE_SCHEME, gitBaseProvider),
    vscode.window.registerWebviewViewProvider(PiViewProvider.viewType, viewProvider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    // Session Tabs open after a restart where they were; see SessionPanelManager.restore.
    ...Array.from({ length: RESTORABLE_SESSION_TABS }, (_, index) => vscode.window.registerWebviewPanelSerializer(sessionTabViewType(index + 1), {
      deserializeWebviewPanel: (panel, state) => {
        coordinator.restorePanel(panel, state);
        return Promise.resolve();
      },
    })),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("frostpi.diagnostics.level")) {
        logger.setLevel(readConfiguration(host).diagnosticsLevel);
      }
      // Proxy/attachment/file-mention changes update live session view labels/limits; process env still applies only after restart.
      if (
        event.affectsConfiguration("frostpi.network.proxy")
        || event.affectsConfiguration("http.proxy")
        || event.affectsConfiguration("frostpi.attachments")
        || event.affectsConfiguration("frostpi.conversation")
        || event.affectsConfiguration("frostpi.composer.fileMentions")
        || event.affectsConfiguration("frostpi.questionTool")
      ) {
        registry.refreshConfigurationState();
      }
    }),
  );

  registerCommands(context, registry, viewProvider, coordinator, logger);
  logger.info("FrostPi extension activated");
  try {
    await registry.ensureInitialSession();
  } catch (error) {
    logger.error("Initial Pi session failed to start; FrostPi remains available for recovery", error);
  }
}

export async function deactivate(): Promise<void> {
  const registry = registryForDeactivate;
  registryForDeactivate = undefined;
  if (!registry) return;
  await registry.dispose();
  // Stopping the runtimes does not wait for the session list saves their events queued, and the
  // list is a file this extension writes itself: the Extension Host must not exit before they end.
  // A failed save was logged where it happened and must not fail the shutdown.
  await registry.flushPersistence().catch(() => undefined);
}
