import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  disk, otherFiles, resetDisk, STATE_FILE, STORAGE, stored, vscodeStorageModule, workspaceState, type StorageOperation,
} from "./workspaceStorageFixture.js";

vi.mock("vscode", async () => (await import("./workspaceStorageFixture.js")).vscodeStorageModule);

const vscode = await import("vscode");
const { WorkspaceFileMemento } = await import("../../src/extension/storage/WorkspaceFileMemento.js");

beforeEach(resetDisk);

describe("FrostPi workspace state on the Extension Host's machine", () => {
  it("reads a list VS Code kept until the first save moves it to the file, and never writes VS Code's copy", async () => {
    const legacy = { version: 1, activeSessionId: "a", sessions: [] };
    const fallback = workspaceState({ "frostpi.sessions.v1": legacy });
    const logger = { error: vi.fn() };
    const memento = await WorkspaceFileMemento.open(STORAGE, fallback, logger);

    expect(memento.get("frostpi.sessions.v1")).toEqual(legacy);
    const saved = { version: 1, activeSessionId: "b", sessions: [] };
    await memento.update("frostpi.sessions.v1", saved);
    expect(stored()).toEqual({ "frostpi.sessions.v1": saved });
    expect(disk.renames).toEqual([STATE_FILE]);
    expect(otherFiles()).toEqual([]);
    expect(fallback.update).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();

    // A new window, or another computer opening the same remote folder, reads the file.
    const other = await WorkspaceFileMemento.open(STORAGE, workspaceState({ "frostpi.sessions.v1": legacy }), logger);
    expect(other.get("frostpi.sessions.v1")).toEqual(saved);
  });

  it("keeps the last of overlapping saves", async () => {
    const memento = await WorkspaceFileMemento.open(STORAGE, workspaceState(), { error: vi.fn() });
    await Promise.all([memento.update("key", 1), memento.update("key", 2), memento.update("other", "x")]);
    expect(stored()).toEqual({ key: 2, other: "x" });
    expect(memento.get("key")).toBe(2);
  });

  it("lets two windows on one storage directory save at the same time", async () => {
    const logger = { error: vi.fn() };
    const first = await WorkspaceFileMemento.open(STORAGE, workspaceState(), logger);
    const second = await WorkspaceFileMemento.open(STORAGE, workspaceState(), logger);

    // Both windows have written their temporary file before either replaces the state file.
    let release = (): void => undefined;
    disk.renameGate = new Promise<void>((resolve) => { release = resolve; });
    const saves = [first.update("key", "first"), second.update("key", "second")];
    await vi.waitFor(() => expect(vscodeStorageModule.workspace.fs.writeFile).toHaveBeenCalledTimes(2));
    release();
    await Promise.all(saves);

    expect(disk.renames).toEqual([STATE_FILE, STATE_FILE]);
    expect(stored()).toEqual({ key: "second" });
    expect(otherFiles()).toEqual([]);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it.each<StorageOperation>(["createDirectory", "writeFile", "rename"])(
    "resolves a save whose %s fails, logs it and warns once",
    async (operation) => {
      const logger = { error: vi.fn() };
      const memento = await WorkspaceFileMemento.open(STORAGE, workspaceState(), logger);

      disk.failing.add(operation);
      await expect(memento.update("key", 1)).resolves.toBeUndefined();
      await expect(memento.update("key", 2)).resolves.toBeUndefined();
      expect(memento.get("key")).toBe(2);
      expect(logger.error).toHaveBeenCalledTimes(2);
      expect(vscode.window.showWarningMessage).toHaveBeenCalledOnce();
      // Neither the state file nor a failed save's temporary file.
      expect([...disk.files.keys()]).toEqual([]);

      // The next save that works writes the whole state.
      disk.failing.clear();
      await memento.update("other", "x");
      expect(stored()).toEqual({ key: 2, other: "x" });
      expect(vscode.window.showWarningMessage).toHaveBeenCalledOnce();
    },
  );

  it("uses VS Code's state without workspace storage, and until the next save when the file cannot be read or parsed", async () => {
    const fallback = workspaceState({ key: "kept" });
    expect(await WorkspaceFileMemento.open(undefined, fallback, { error: vi.fn() })).toBe(fallback);

    disk.files.set(STATE_FILE, new TextEncoder().encode("{ not json"));
    const logger = { error: vi.fn() };
    const memento = await WorkspaceFileMemento.open(STORAGE, fallback, logger);
    expect(memento.get("key")).toBe("kept");
    expect(logger.error).toHaveBeenCalledOnce();
    await memento.update("key", "new");
    expect(stored()).toEqual({ key: "new" });

    // A file the Extension Host may not read is ignored the same way, and the next save replaces it.
    disk.failing.add("readFile");
    const unreadableLogger = { error: vi.fn() };
    const unreadable = await WorkspaceFileMemento.open(STORAGE, fallback, unreadableLogger);
    expect(unreadable.get("key")).toBe("kept");
    expect(unreadableLogger.error).toHaveBeenCalledOnce();
    disk.failing.clear();
    await unreadable.update("key", "newer");
    expect(stored()).toEqual({ key: "newer" });
  });
});
