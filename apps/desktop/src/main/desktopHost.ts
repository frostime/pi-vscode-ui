import type { DesktopNative } from "./desktopNative.js";
import type {
  ClientHost,
  HostConfiguration,
  HostEventEmitter,
  HostMemento,
  HostUri,
  HostWorkspaceFolder,
} from "@frostime/pi-client/host";

import type { DesktopInteractions } from "./dialogs.js";
import type { DesktopResume } from "./DesktopResume.js";
import type { DesktopProjects } from "./desktopProjects.js";
import type { DesktopProject } from "../shared/desktopBridge.js";
import type { DesktopSettingsStore } from "./settings/DesktopSettingsStore.js";
import { relatedVscodeSettingDefinitions, type DesktopSettingsTarget } from "../shared/desktopSettings.js";
import { DESKTOP_CLIENT_UI_CAPABILITIES } from "../shared/desktopCapabilities.js";
import { openReferencedLocation } from "./openReferencedLocation.js";

export interface DesktopHostOptions {
  native: DesktopNative;
  isVisible: () => boolean;
  projects: DesktopProjects;
  /** Optional scoped Project resolver for cross-project New/Resume without mutating selection. */
  activeWorkspaceProject?: () => DesktopProject | null | undefined;
  /** Renderer-bridge quick pick/input (DesktopDialogs). */
  interactions: DesktopInteractions;
  /** Tracks only interactions inside the Desktop Resume action's async scope. */
  resume?: DesktopResume;
  /**
   * Explicit in-memory settings for isolated fixtures. The application uses settingsStore.
   */
  settings?: Record<string, unknown>;
  settingsStore?: DesktopSettingsStore;
  /** Application state storage; isolated fixtures can keep the in-memory default. */
  storage?: HostMemento;
  clientVersion?: string;
  /** Desktop entry maps Open Folder to Project registration, not an editor or OS reveal. */
  openFolder?: (fsPath?: string) => Promise<void>;
  openSettings?: (target: DesktopSettingsTarget) => Promise<void>;
}

/**
 * Desktop adapter for the shared client backend's ClientHost.
 * Native window capabilities and external file opening are bound here; IDE-only
 * integrations stay absent so the shared dispatcher fails those actions explicitly.
 */
export function createDesktopHost(options: DesktopHostOptions): ClientHost {
  const readSettings = (): Record<string, unknown> => options.settingsStore?.values ?? options.settings ?? {};
  const openSettings = options.openSettings;
  const resumeSelection = <T>(selection: "session" | "file" | "confirmation", work: () => Promise<T>): Promise<T> =>
    options.resume ? options.resume.choose(selection, work) : work();
  rejectUnsupportedProxyMode(readSettings());

  function showMessage(level: "info" | "warning" | "error", message: string): void {
    void options.native.message(level, message).catch(() => {
      console.error("FrostPi Desktop could not show a message.");
    });
  }

  return {
    capabilities: DESKTOP_CLIENT_UI_CAPABILITIES,
    createEventEmitter: <T>() => createInMemoryEventEmitter<T>(),
    clientVersion: () => options.clientVersion ?? "unknown",
    storage: options.storage ?? createInMemoryMemento(),
    proxyCredentials: { get: () => Promise.resolve(undefined) },
    systemToast: async (title, message) => {
      try {
        await options.native.systemToast(title, message);
        return true;
      } catch {
        // ClientHost uses false to select its existing in-app notification fallback.
        return false;
      }
    },
    configuration: {
      getConfiguration: (section: string): HostConfiguration => ({
        get: (<T>(key: string, fallback: T): T => {
          const settings = readSettings();
          const fullKey = `${section}.${key}`;
          const override = settings[fullKey];
          const definition = relatedVscodeSettingDefinitions[fullKey];
          // VS Code merges object settings with their defaults; false overrides disable a pattern.
          if (definition?.type === "object" && override && typeof override === "object") {
            return { ...(definition.default as object), ...override } as T;
          }
          if (override !== undefined) return override as T;
          return definition ? structuredClone(definition.default) as T : fallback;
        }) as HostConfiguration["get"],
        update: (key, value, target) => {
          if (target && target !== "global") throw new Error("Desktop settings are application-wide.");
          if (!options.settingsStore) throw new Error("This isolated Desktop host does not support settings writes.");
          return options.settingsStore.update(`${section}.${key}`, value);
        },
      }),
    },
    workspace: {
      // Every registered Project root stays a stable workspaceFolder across anchor changes.
      getWorkspaceFolders: () => options.projects.list().map((project) => desktopFolder(project.cwd, project.name)),
      // Explicit selected Project (or scoped New/Resume Project); nothing falls back implicitly.
      activeWorkspaceFolder: () => {
        const selected = options.activeWorkspaceProject?.() ?? options.projects.selected;
        return selected ? desktopFolder(selected.cwd, selected.name) : undefined;
      },
    },
    window: {
      focused: () => options.native.focused(),
      canShowNotificationFallback: options.isVisible,
      showInformation: (message) => showMessage("info", message),
      showWarning: (message) => showMessage("warning", message),
      showError: (message) => showMessage("error", message),
      showWarningDialog: (message, actions) => resumeSelection("confirmation", () => options.native.confirm("warning", message, actions)),
      showActionsDialog: (message, actions) => resumeSelection("confirmation", () => options.native.confirm("info", message, actions)),
      withProgress: (_title, work) => work(),
      showQuickPick: (items, pickOptions) => resumeSelection("session", () => options.interactions.showQuickPick(items, pickOptions)),
      showInputBox: (inputOptions) => options.interactions.showInputBox(inputOptions),
      showOpenFileDialog: (dialogOptions) => resumeSelection("file", async () => {
        const paths = await options.native.openFiles(dialogOptions);
        return paths?.map((fsPath) => desktopUri(fsPath));
      }),
    },
    editor: {
      writeClipboard: async (text) => {
        await options.native.writeClipboard(text);
      },
      openExternalUrl: async (url) => {
        await options.native.openExternal(url);
      },
      openReferencedLocation: (reference, cwd) => openReferencedLocation(reference, cwd, options.native),
      ...(options.openFolder ? { openFolder: options.openFolder } : {}),
      ...(openSettings ? {
        openSettings: (query: string) => {
          // The shared dispatcher currently requests the extension's full settings view.
          if (query !== "@ext:frostime.frostpi") throw new Error("This VS Code settings query is not supported in Desktop.");
          return openSettings("all");
        },
        openProxySettings: () => openSettings("frostpi.network.proxy.mode"),
        configurePiExecutable: () => openSettings("frostpi.pi.executable"),
      } : {}),
    },
  };
}

function desktopFolder(cwd: string, name: string): HostWorkspaceFolder {
  return { name, uri: desktopUri(cwd) };
}

function desktopUri(fsPath: string): HostUri {
  return { fsPath, toString: () => fsPath };
}

function createInMemoryMemento(): HostMemento {
  const values = new Map<string, unknown>();
  return {
    get: <T>(key: string) => values.get(key) as T | undefined,
    update: <T>(key: string, value: T) => {
      values.set(key, value);
      return Promise.resolve();
    },
  };
}

function createInMemoryEventEmitter<T>(): HostEventEmitter<T> {
  const listeners = new Set<(value: T) => void>();
  return {
    event: (listener) => {
      listeners.add(listener);
      return { dispose: () => listeners.delete(listener) };
    },
    fire: (value) => {
      for (const listener of listeners) listener(value);
    },
    dispose: () => listeners.clear(),
  };
}

/**
 * The `vscode` proxy mode means "read VS Code's http.proxy", which has no meaning on Desktop.
 * Rejecting here keeps shared code honest instead of silently treating it as inherit.
 */
function rejectUnsupportedProxyMode(settings: Record<string, unknown>): void {
  const mode = settings["frostpi.network.proxy.mode"] ?? settings["network.proxy.mode"];
  if (mode === "vscode") {
    throw new Error("frostpi.network.proxy.mode 'vscode' requires VS Code. Use 'inherit', 'custom', or 'direct' on Desktop.");
  }
}
