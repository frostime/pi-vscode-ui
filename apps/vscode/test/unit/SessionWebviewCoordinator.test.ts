import { beforeEach, describe, expect, it, vi } from "vitest";

import { BRIDGE_VERSION } from "@frostime/pi-client/shared/bridge/bridgeVersion";
import type { fakeFdSpawner } from "../../../pi-client/test/fixtures/fakeFd.js";

/** The fd runs the Host starts; no test here runs a real fd. */
const fd = vi.hoisted(() => ({ spawner: undefined as ReturnType<typeof fakeFdSpawner> | undefined }));

vi.mock("@frostime/pi-client/host/file-search/fdExecutable", async (importOriginal) => {
  const { fakeFdSpawner: createSpawner, modernFd } = await import("../../../pi-client/test/fixtures/fakeFd.js");
  fd.spawner = createSpawner();
  return {
    ...await importOriginal<Record<string, unknown>>(),
    discoverFdExecutable: () => Promise.resolve(modernFd),
    spawnFd: fd.spawner.spawnFd,
  };
});

const vscodeMock = vi.hoisted(() => {
  class EventEmitter<T> {
    readonly listeners = new Set<(value: T) => void>();
    readonly event = (listener: (value: T) => void) => {
      this.listeners.add(listener);
      return { dispose: () => this.listeners.delete(listener) };
    };
    fire(value: T): void { for (const listener of this.listeners) listener(value); }
    dispose(): void { this.listeners.clear(); }
  }

  return { EventEmitter, panels: [] as Array<ReturnType<typeof createPanel>> };
});

vi.mock("vscode", () => ({
  EventEmitter: vscodeMock.EventEmitter,
  TabInputWebview: class { constructor(readonly viewType: string) {} },
  Uri: {
    joinPath: (...parts: unknown[]) => ({ parts, toString: () => parts.join("/") }),
    file: (fsPath: string) => ({ fsPath }),
  },
  ViewColumn: { Active: 1 },
  commands: { executeCommand: vi.fn() },
  window: {
    createWebviewPanel: vi.fn(() => {
      const panel = createPanel();
      vscodeMock.panels.push(panel);
      return panel;
    }),
    showQuickPick: vi.fn(),
    showWarningMessage: vi.fn(),
    showTextDocument: vi.fn(),
    tabGroups: { all: [], onDidChangeTabs: vi.fn(() => ({ dispose: vi.fn() })) },
  },
  workspace: {
    textDocuments: [],
    onDidCloseTextDocument: vi.fn(() => ({ dispose: vi.fn() })),
    onDidChangeConfiguration: vi.fn(() => ({ dispose: vi.fn() })),
    getConfiguration: vi.fn(() => ({ get: (_key: string, fallback: unknown) => fallback })),
  },
}));

const { SessionWebviewCoordinator, referenceDestinationItems } = await import("../../src/extension/webview-host/SessionWebviewCoordinator.js");

describe("Session Webview coordination", () => {
  beforeEach(() => {
    if (fd.spawner) fd.spawner.processes.length = 0;
  });

  it.each([false, true])("restores a visible Session Tab with startOnOpen=%s in its workspace", (startOnOpen) => {
    const session = { id: "saved", title: "Saved", cwd: "/worktrees/feature" };
    const registry = {
      snapshot: () => ({ sessions: [session] }),
      sessionView: (sessionId: string) => sessionId === session.id ? session : null,
      hasSession: (sessionId: string) => sessionId === session.id,
      retainProvisionalSession: vi.fn(),
      configurationScope: () => "/workspace/project",
      startIfStopped: vi.fn(() => Promise.resolve()),
      onDidChange: new vscodeMock.EventEmitter<void>().event,
      onDidToast: new vscodeMock.EventEmitter<unknown>().event,
      onDidSetComposerText: new vscodeMock.EventEmitter<unknown>().event,
    };
    const host = {
      createEventEmitter: <T>() => new vscodeMock.EventEmitter<T>(),
      configuration: {
        getConfiguration: (_section: string, scope?: string) => ({
          get: (key: string, fallback: unknown) => {
            if (key !== "session.startOnOpen") return fallback;
            return scope === "/workspace/project" ? startOnOpen : !startOnOpen;
          },
        }),
      },
    };
    const coordinator = new SessionWebviewCoordinator(
      registry as never,
      { error: vi.fn(), info: vi.fn() } as never,
      {} as never,
      () => Promise.resolve(undefined),
      host as never,
    );
    const panel = { ...createPanel(), viewType: "frostpi.session.1" };
    try {
      coordinator.restorePanel(panel as never, { sessionId: session.id });

      expect(panel.title).toBe("FrostPi · Saved");
      expect(panel.webview.html).toContain("frostpi-session-tab");
      expect(panel.dispose).not.toHaveBeenCalled();
      expect(registry.startIfStopped.mock.calls).toEqual(startOnOpen ? [[session.id]] : []);
    } finally {
      coordinator.dispose();
    }
  });

  it("closes the Session with its editor tab only when the setting asks for it", async () => {
    const vscode = await import("vscode");
    const registryEvents = {
      change: new vscodeMock.EventEmitter<void>(),
      toast: new vscodeMock.EventEmitter<{ level: "info"; message: string }>(),
      composer: new vscodeMock.EventEmitter<{ sessionId: string; text: string }>(),
    };
    const sessions = new Map([["one", { id: "one", title: "One", cwd: "/main" }], ["two", { id: "two", title: "Two", cwd: "/main" }]]);
    const registry = {
      activeSessionId: null,
      snapshot: () => ({ workspaceName: "workspace", workspacePath: "/main", sessions: [...sessions.values()], activeSessionId: null, piAvailable: true }),
      sessionView: (sessionId: string) => sessions.get(sessionId) ?? null,
      hasSession: (sessionId: string) => sessions.has(sessionId),
      retainProvisionalSession: vi.fn(),
      configurationScope: () => "/main",
      closeSession: vi.fn(() => Promise.resolve()),
      onDidChange: registryEvents.change.event,
      onDidToast: registryEvents.toast.event,
      onDidSetComposerText: registryEvents.composer.event,
    };
    const tabListeners = vi.mocked(vscode.window.tabGroups.onDidChangeTabs);
    const listenersBefore = tabListeners.mock.calls.length;
    const coordinator = new SessionWebviewCoordinator(
      registry as never,
      { error: vi.fn(), info: vi.fn() } as never,
      {} as never,
      () => Promise.resolve(undefined),
      { createEventEmitter: <T>() => new vscodeMock.EventEmitter<T>() } as never,
    );
    const createPanel = vi.mocked(vscode.window.createWebviewPanel);
    const closeTab = (panelIndex: number) => {
      const viewType = createPanel.mock.calls.at(panelIndex)![0];
      for (const [listener] of tabListeners.mock.calls.slice(listenersBefore)) {
        const emit = listener as unknown as (event: { closed: unknown[]; opened: unknown[] }) => void;
        emit({ closed: [{ input: new vscode.TabInputWebview(`mainThreadWebview-${viewType}`) }], opened: [] });
      }
      vscodeMock.panels.at(panelIndex)!.dispose();
    };
    vi.mocked(vscode.workspace.getConfiguration).mockImplementation((() => ({
      get: (key: string, fallback: unknown) => key === "session.closeWithEditorTab" ? enabled : fallback,
    })) as never);
    let enabled = false;

    coordinator.openPanel("one");
    coordinator.openPanel("two");
    closeTab(-2);
    await Promise.resolve();
    expect(registry.closeSession).not.toHaveBeenCalled();

    enabled = true;
    closeTab(-1);
    await vi.waitFor(() => expect(registry.closeSession).toHaveBeenCalledWith("two"));
    vi.mocked(vscode.workspace.getConfiguration).mockImplementation((() => ({ get: (_key: string, fallback: unknown) => fallback })) as never);
    coordinator.dispose();
  });

  it("delivers Registry toasts once to the Sidebar and never duplicates them in panels", async () => {
    const registryEvents = {
      change: new vscodeMock.EventEmitter<void>(),
      toast: new vscodeMock.EventEmitter<{ level: "info"; message: string }>(),
      composer: new vscodeMock.EventEmitter<{ sessionId: string; text: string }>(),
    };
    const sessions = new Map([
      ["sidebar", { id: "sidebar", title: "Sidebar", cwd: "/main" }],
      ["panel", { id: "panel", title: "Panel", cwd: "/panel" }],
    ]);
    const registry = {
      activeSessionId: "sidebar",
      snapshot: () => ({
        workspaceName: "workspace",
        workspacePath: "/main",
        sessions: [...sessions.values()],
        activeSessionId: "sidebar",
        activeSession: sessions.get("sidebar"),
        piAvailable: true,
      }),
      sessionView: (sessionId: string) => sessions.get(sessionId) ?? null,
      hasSession: (sessionId: string) => sessions.has(sessionId),
      retainProvisionalSession: vi.fn(),
      onDidChange: registryEvents.change.event,
      onDidToast: registryEvents.toast.event,
      onDidSetComposerText: registryEvents.composer.event,
    };
    const coordinator = new SessionWebviewCoordinator(
      registry as never,
      { error: vi.fn(), info: vi.fn() } as never,
      {} as never,
      () => Promise.resolve(undefined),
      { createEventEmitter: <T>() => new vscodeMock.EventEmitter<T>() } as never,
    );
    const sidebarMessages: unknown[] = [];
    coordinator.attachSidebar(sidebarEndpoint(sidebarMessages) as never);
    coordinator.openPanel("panel");
    const panelMessages = vscodeMock.panels.at(-1)!.messages;

    registryEvents.toast.fire({ level: "info", message: "Registry notice" });
    await vi.waitFor(() => expect(sidebarMessages).toContainEqual(expect.objectContaining({
      type: "toast",
      message: "Registry notice",
    })));
    expect(sidebarMessages.filter((message) => (message as { type?: string }).type === "toast")).toHaveLength(1);
    expect(panelMessages.filter((message) => (message as { type?: string }).type === "toast")).toEqual([]);

    coordinator.detachSidebar();
    registryEvents.toast.fire({ level: "info", message: "Best effort only" });
    expect(panelMessages.filter((message) => (message as { type?: string }).type === "toast")).toEqual([]);
    coordinator.dispose();
  });

  it("hands the latest externalized draft back to the Sidebar when its panel closes", async () => {
    const registryEvents = {
      change: new vscodeMock.EventEmitter<void>(),
      toast: new vscodeMock.EventEmitter<{ level: "info"; message: string }>(),
      composer: new vscodeMock.EventEmitter<{ sessionId: string; text: string }>(),
    };
    const session = { id: "session", title: "Session", cwd: "/main" };
    const registry = {
      activeSessionId: "session",
      snapshot: () => ({
        workspaceName: "workspace",
        workspacePath: "/main",
        sessions: [session],
        activeSessionId: "session",
        activeSession: session,
        piAvailable: true,
      }),
      sessionView: (sessionId: string) => sessionId === session.id ? session : null,
      hasSession: (sessionId: string) => sessionId === session.id,
      retainProvisionalSession: vi.fn(),
      onDidChange: registryEvents.change.event,
      onDidToast: registryEvents.toast.event,
      onDidSetComposerText: registryEvents.composer.event,
    };
    const coordinator = new SessionWebviewCoordinator(
      registry as never,
      { error: vi.fn(), info: vi.fn() } as never,
      {} as never,
      () => Promise.resolve(undefined),
      { createEventEmitter: <T>() => new vscodeMock.EventEmitter<T>() } as never,
    );
    const sidebarMessages: unknown[] = [];
    coordinator.attachSidebar(sidebarEndpoint(sidebarMessages) as never);
    coordinator.openPanel("session", {
      revision: 4,
      text: "move me",
      images: [{ id: "image", name: "shot.png", mimeType: "image/png", data: "AA==", size: 1 }],
    });

    vscodeMock.panels.at(-1)!.dispose();

    await vi.waitFor(() => expect(sidebarMessages.some((message) => {
      if (!message || typeof message !== "object") return false;
      const candidate = message as { type?: string; sessionId?: string; draft?: { revision?: number; text?: string } };
      return candidate.type === "draftReplacement"
        && candidate.sessionId === "session"
        && candidate.draft?.revision === 4
        && candidate.draft.text === "move me";
    })).toBe(true));
    coordinator.dispose();
  });

  it("creates a Session directly in a tab beside its source without changing the sidebar selection", async () => {
    const registryEvents = {
      change: new vscodeMock.EventEmitter<void>(),
      toast: new vscodeMock.EventEmitter<{ level: "info"; message: string }>(),
      composer: new vscodeMock.EventEmitter<{ sessionId: string; text: string }>(),
    };
    const sessions = new Map([
      ["sidebar", { id: "sidebar", title: "Sidebar", cwd: "/main" }],
      ["source", { id: "source", title: "Source", cwd: "/worktree" }],
    ]);
    let created = 0;
    const createSession = vi.fn(async (_ephemeral: boolean, options: { onRegistered?: (id: string) => void | Promise<void> }) => {
      const id = `created-${++created}`;
      sessions.set(id, { id, title: "New session", cwd: "/worktree" });
      await options.onRegistered?.(id);
      return id;
    });
    const registry = {
      activeSessionId: "sidebar",
      snapshot: () => ({
        workspaceName: "workspace", workspacePath: "/main", sessions: [...sessions.values()],
        activeSessionId: "sidebar", activeSession: sessions.get("sidebar"), piAvailable: true,
      }),
      sessionView: (sessionId: string) => sessions.get(sessionId) ?? null,
      hasSession: (sessionId: string) => sessions.has(sessionId),
      retainProvisionalSession: vi.fn(),
      createSession,
      onDidChange: registryEvents.change.event,
      onDidToast: registryEvents.toast.event,
      onDidSetComposerText: registryEvents.composer.event,
    };
    const coordinator = new SessionWebviewCoordinator(
      registry as never,
      { error: vi.fn(), info: vi.fn() } as never,
      {} as never,
      () => Promise.resolve(undefined),
      { createEventEmitter: <T>() => new vscodeMock.EventEmitter<T>() } as never,
    );
    const createWebviewPanel = vi.mocked((await import("vscode")).window.createWebviewPanel);
    coordinator.openPanel("source");
    const sourcePanel = vscodeMock.panels.at(-1)!;
    sourcePanel.viewColumn = 2;
    expect(coordinator.commandTargetSessionId()).toBe("sidebar");

    // Asked from the source tab itself: same group, same working directory.
    await expect(coordinator.createSessionInPanel("source")).resolves.toBe("created-1");
    expect(createSession).toHaveBeenLastCalledWith(false, expect.objectContaining({
      selection: "preserve-sidebar-selection", workingDirectoryOf: "source",
    }));
    expect(createWebviewPanel.mock.calls.at(-1)?.[1]).toBe("FrostPi · New session");
    expect(createWebviewPanel.mock.calls.at(-1)?.[2]).toEqual({ viewColumn: 2, preserveFocus: false });
    expect(registry.retainProvisionalSession).toHaveBeenLastCalledWith("created-1");
    expect(registry.activeSessionId).toBe("sidebar");

    // Asked from a window command: the active Session Tab is the source.
    (sourcePanel as { active?: boolean }).active = true;
    expect(coordinator.commandTargetSessionId()).toBe("source");
    await coordinator.createSessionInPanel();
    expect(createSession).toHaveBeenLastCalledWith(false, expect.objectContaining({ workingDirectoryOf: "source" }));

    // Asked from the sidebar while that tab is still the active editor: the sidebar
    // has no source tab, so the directory choice stays the ordinary one.
    await coordinator.createSessionInPanel(null);
    expect(createSession.mock.calls.at(-1)?.[1]).not.toHaveProperty("workingDirectoryOf");
    expect(createWebviewPanel.mock.calls.at(-1)?.[2]).toEqual({ viewColumn: 1, preserveFocus: false });

    // With no Session Tab active there is no source: active group, ordinary directory choice.
    (sourcePanel as { active?: boolean }).active = false;
    await coordinator.createSessionInPanel();
    expect(createSession.mock.calls.at(-1)?.[1]).not.toHaveProperty("workingDirectoryOf");
    expect(createWebviewPanel.mock.calls.at(-1)?.[2]).toEqual({ viewColumn: 1, preserveFocus: false });

    // A Temporary Session is placed the same way: beside its source tab, sidebar untouched.
    await coordinator.createSessionInPanel("source", true);
    expect(createSession).toHaveBeenLastCalledWith(true, expect.objectContaining({
      selection: "preserve-sidebar-selection", workingDirectoryOf: "source",
    }));
    expect(createWebviewPanel.mock.calls.at(-1)?.[2]).toEqual({ viewColumn: 2, preserveFocus: false });

    // A Fork opens beside its source tab even if focus moved elsewhere, unless the source tab closed.
    sessions.set("fork", { id: "fork", title: "Fork: Source", cwd: "/worktree" });
    coordinator.openPanel("fork", undefined, { sameGroupAs: "source" });
    expect(createWebviewPanel.mock.calls.at(-1)?.[2]).toEqual({ viewColumn: 2, preserveFocus: false });

    sourcePanel.dispose();
    sessions.set("fork-after-close", { id: "fork-after-close", title: "Fork: Source", cwd: "/worktree" });
    const beforeClosedFork = createWebviewPanel.mock.calls.length;
    coordinator.openPanel("fork-after-close", undefined, { sameGroupAs: "source" });
    expect(createWebviewPanel).toHaveBeenCalledTimes(beforeClosedFork);
    coordinator.dispose();
  });

  it("lists a working directory once for the sidebar and every Session Tab, and stops listing when disposed", async () => {
    const runs = fd.spawner!;
    const registryEvents = {
      change: new vscodeMock.EventEmitter<void>(),
      toast: new vscodeMock.EventEmitter<{ level: "info"; message: string }>(),
      composer: new vscodeMock.EventEmitter<{ sessionId: string; text: string }>(),
    };
    const sessions = new Map(["sidebar", "one", "two"].map((id) => [id, { id, title: id, cwd: "/main", conversationItems: [] }]));
    sessions.set("elsewhere", { id: "elsewhere", title: "elsewhere", cwd: "/elsewhere", conversationItems: [] });
    const registry = {
      activeSessionId: "sidebar",
      snapshot: () => ({ workspaceName: "workspace", workspacePath: "/main", sessions: [...sessions.values()], activeSessionId: "sidebar", activeSession: sessions.get("sidebar"), piAvailable: true }),
      sessionView: (sessionId: string) => sessions.get(sessionId) ?? null,
      hasSession: (sessionId: string) => sessions.has(sessionId),
      retainProvisionalSession: vi.fn(),
      onDidChange: registryEvents.change.event,
      onDidToast: registryEvents.toast.event,
      onDidSetComposerText: registryEvents.composer.event,
    };
    const host = {
      createEventEmitter: <T>() => new vscodeMock.EventEmitter<T>(),
      editor: {},
      configuration: {
        getConfiguration: () => ({ get: (key: string, fallback: unknown) => key === "composer.fileMentions.indexCache" ? true : fallback }),
      },
    };
    const coordinator = new SessionWebviewCoordinator(registry as never, { error: vi.fn(), info: vi.fn() } as never, {} as never, () => Promise.resolve(undefined), host as never);

    const sidebarMessages: unknown[] = [];
    let sidebarReceive: (message: unknown) => void = () => undefined;
    coordinator.attachSidebar({
      ...sidebarEndpoint(sidebarMessages),
      onDidReceiveMessage: (listener: (message: unknown) => void) => {
        sidebarReceive = listener;
        return { dispose: vi.fn() };
      },
    } as never);
    const openTab = (sessionId: string) => {
      coordinator.openPanel(sessionId);
      const panel = vscodeMock.panels.at(-1)!;
      const receive = panel.webview.onDidReceiveMessage.mock.calls[0]![0];
      return { panel, messages: panel.messages, receive };
    };
    const one = openTab("one");
    const two = openTab("two");
    const elsewhere = openTab("elsewhere");
    const search = (receive: (message: unknown) => void, sessionId: string, requestId: string, query: string): void => {
      receive({ type: "searchWorkspaceFiles", bridgeVersion: BRIDGE_VERSION, requestId, sessionId, query, limit: 5 });
    };
    const suggested = (messages: unknown[], requestId: string): string[] | undefined => messages
      .flatMap((message) => {
        const reply = message as { type?: string; requestId?: string; items?: Array<{ path: string }> };
        return reply.type === "workspaceFileSuggestions" && reply.requestId === requestId ? [reply.items!.map((item) => item.path)] : [];
      })
      .at(0);

    search(sidebarReceive, "sidebar", "sidebar-1", "app");
    search(one.receive, "one", "one-1", "app");
    search(two.receive, "two", "two-1", "app");
    await vi.waitFor(() => expect(runs.queries()).toHaveLength(3));
    expect(runs.listings().map((listing) => listing.cwd)).toEqual(["/main"]);
    for (const query of runs.queries()) query.finish(0, ["src/app.ts"]);
    await vi.waitFor(() => expect(suggested(two.messages, "two-1")).toEqual(["src/app.ts"]));
    runs.listings()[0]!.finish(0, ["src/app.ts", "src/listed.ts"]);

    // Closing one tab leaves the listing to the surfaces that remain.
    one.panel.dispose();
    search(sidebarReceive, "sidebar", "sidebar-2", "listed");
    search(two.receive, "two", "two-2", "listed");
    await vi.waitFor(() => expect(suggested(sidebarMessages, "sidebar-2")).toEqual(["src/listed.ts"]));
    await vi.waitFor(() => expect(suggested(two.messages, "two-2")).toEqual(["src/listed.ts"]));
    expect(runs.processes).toHaveLength(4);
    expect(runs.listings()[0]!.kill).not.toHaveBeenCalled();

    // A tab on another directory has its own listing; none is left running after disposal.
    search(elsewhere.receive, "elsewhere", "elsewhere-1", "app");
    await vi.waitFor(() => expect(runs.processes).toHaveLength(6));
    const [, listingElsewhere] = runs.listings();
    expect(listingElsewhere!.cwd).toBe("/elsewhere");
    coordinator.dispose();
    expect(listingElsewhere!.kill).toHaveBeenCalledWith("SIGKILL");
    expect(runs.queries().at(-1)!.kill).toHaveBeenCalledWith("SIGKILL");
  });

  it("distinguishes same-titled Sessions by surface and working directory", () => {
    const items = referenceDestinationItems([
      {
        sessionId: "sidebar",
        title: "Review",
        cwd: "/workspace/main",
        workingDirectoryLabel: "main",
        externalized: false,
      },
      {
        sessionId: "panel",
        title: "Review",
        cwd: "/workspace/worktrees/feature",
        workingDirectoryLabel: "feature",
        externalized: true,
      },
    ]);

    expect(items.map(({ label, description, detail }) => ({ label, description, detail }))).toEqual([
      { label: "Review", description: "FrostPi sidebar", detail: "main · /workspace/main" },
      { label: "Review", description: "Session Tab", detail: "feature · /workspace/worktrees/feature" },
    ]);
  });
});

function createPanel() {
  const messages: unknown[] = [];
  const disposeListeners = new Set<() => void>();
  return {
    messages,
    title: "",
    visible: true,
    viewColumn: 1,
    webview: webview(messages),
    reveal: vi.fn(),
    onDidDispose: (listener: () => void) => {
      disposeListeners.add(listener);
      return { dispose: () => disposeListeners.delete(listener) };
    },
    onDidChangeViewState: vi.fn(() => ({ dispose: vi.fn() })),
    dispose: vi.fn(() => { for (const listener of disposeListeners) listener(); }),
  };
}

function sidebarEndpoint(messages: unknown[]) {
  return {
    surface: { kind: "sidebar" },
    postMessage: (message: unknown) => {
      messages.push(message);
      return Promise.resolve(true);
    },
    onDidReceiveMessage: () => ({ dispose: vi.fn() }),
    isVisible: () => true,
    onDidChangeVisibility: () => ({ dispose: vi.fn() }),
  };
}

function webview(messages: unknown[]) {
  return {
    html: "",
    cspSource: "test",
    options: {},
    asWebviewUri: (uri: unknown) => ({ toString: () => String(uri) }),
    onDidReceiveMessage: vi.fn<(listener: (message: unknown) => void) => { dispose(): void }>(() => ({ dispose: vi.fn() })),
    postMessage: vi.fn((message: unknown) => {
      messages.push(message);
      return Promise.resolve(true);
    }),
  };
}
