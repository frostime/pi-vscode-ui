import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { HostMemento } from "@frostime/pi-client/host";

import { disk, resetDisk, STATE_FILE, STORAGE, workspaceState } from "./workspaceStorageFixture.js";

/** What `activate` built, as its collaborators below record it. */
const extension = vi.hoisted(() => ({
  storage: undefined as HostMemento | undefined,
  registries: [] as Array<{
    ensureInitialSession: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
    flushPersistence: ReturnType<typeof vi.fn>;
  }>,
  loggedErrors: [] as string[],
}));

vi.mock("vscode", async () => {
  const { vscodeStorageModule } = await import("./workspaceStorageFixture.js");
  const disposable = { dispose() {} };
  return {
    ...vscodeStorageModule,
    window: {
      ...vscodeStorageModule.window,
      registerWebviewViewProvider: () => disposable,
      registerWebviewPanelSerializer: () => disposable,
    },
    workspace: {
      ...vscodeStorageModule.workspace,
      onDidChangeConfiguration: () => disposable,
      registerTextDocumentContentProvider: () => disposable,
    },
  };
});
// Only the storage and the shutdown order are under test; every other collaborator is a stand-in.
vi.mock("@frostime/pi-client/host/SessionRegistry", () => ({
  SessionRegistry: class {
    ensureInitialSession = vi.fn(() => Promise.resolve());
    dispose = vi.fn(() => Promise.resolve());
    flushPersistence = vi.fn(() => Promise.resolve());
    constructor() { extension.registries.push(this); }
  },
}));
vi.mock("@frostime/pi-client/host/readConfiguration", () => ({ readConfiguration: () => ({ diagnosticsLevel: "info" }) }));
vi.mock("../../src/extension/clientHost.js", () => ({
  createClientHost: (_context: unknown, inputs: { storage: HostMemento }) => {
    extension.storage = inputs.storage;
    return { proxyCredentials: { get: () => Promise.resolve(undefined) } };
  },
}));
vi.mock("../../src/extension/commands/registerCommands.js", () => ({ registerCommands: vi.fn() }));
vi.mock("../../src/extension/diagnostics/DiagnosticLogger.js", () => ({
  DiagnosticLogger: class {
    setLevel() {}
    info() {}
    error(message: string) { extension.loggedErrors.push(message); }
    dispose() {}
  },
}));
vi.mock("../../src/extension/file-changes/GitBaseContentProvider.js", () => ({
  GIT_BASE_SCHEME: "frostpi-git-base",
  GitBaseContentProvider: class { dispose() {} },
}));
vi.mock("../../src/extension/network/ProxySecretStore.js", () => ({ ProxySecretStore: class {} }));
vi.mock("../../src/extension/status-bar/SessionStatusBar.js", () => ({ SessionStatusBar: class { dispose() {} } }));
vi.mock("../../src/extension/webview-host/PiViewProvider.js", () => ({ PiViewProvider: class { static viewType = "frostpi.chat"; } }));
vi.mock("../../src/extension/webview-host/SessionWebviewCoordinator.js", () => ({ SessionWebviewCoordinator: class { dispose() {} } }));

const { activate, deactivate } = await import("../../src/extension/activate.js");

const SESSIONS_KEY = "frostpi.sessions.v1";

async function activateExtension(legacy: Record<string, unknown> = {}) {
  await activate({
    secrets: {},
    storageUri: STORAGE,
    workspaceState: workspaceState(legacy),
    extensionUri: STORAGE,
    subscriptions: [],
    asAbsolutePath: (path: string) => path,
  } as never);
  const registry = extension.registries.at(-1);
  if (!registry || !extension.storage) throw new Error("The extension did not build its Registry.");
  return { registry, storage: extension.storage };
}

beforeEach(() => {
  resetDisk();
  extension.storage = undefined;
  extension.registries.length = 0;
  extension.loggedErrors.length = 0;
});
afterEach(() => deactivate());

describe("Extension activation and shutdown with the session list file", () => {
  it.each([
    ["cannot be read", () => { disk.failing.add("readFile"); }],
    ["is not valid JSON", () => { disk.files.set(STATE_FILE, new TextEncoder().encode("{ not json")); }],
  ])("activates on the list VS Code kept when the file %s", async (_case, damage) => {
    damage();
    const legacy = { version: 1, activeSessionId: null, sessions: [] };
    const { registry, storage } = await activateExtension({ [SESSIONS_KEY]: legacy });

    expect(storage.get(SESSIONS_KEY)).toEqual(legacy);
    expect(registry.ensureInitialSession).toHaveBeenCalledOnce();
    expect(extension.loggedErrors).toHaveLength(1);
  });

  it("waits on shutdown for the session list saves queued before the runtimes stopped", async () => {
    const { registry } = await activateExtension();
    let saved = (): void => undefined;
    registry.flushPersistence.mockReturnValue(new Promise<void>((resolve) => { saved = resolve; }));

    let deactivated = false;
    const deactivating = deactivate().then(() => { deactivated = true; });
    await vi.waitFor(() => expect(registry.flushPersistence).toHaveBeenCalledOnce());
    expect(registry.dispose.mock.invocationCallOrder[0]).toBeLessThan(registry.flushPersistence.mock.invocationCallOrder[0] ?? 0);
    expect(deactivated).toBe(false);

    saved();
    await deactivating;
    expect(deactivated).toBe(true);
  });

  it("shuts down when a queued session list save failed", async () => {
    const { registry } = await activateExtension();
    registry.flushPersistence.mockRejectedValue(new Error("EIO"));

    await expect(deactivate()).resolves.toBeUndefined();
    expect(registry.dispose).toHaveBeenCalledOnce();
  });
});
