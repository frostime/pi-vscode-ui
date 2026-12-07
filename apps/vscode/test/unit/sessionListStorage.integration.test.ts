import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SessionRegistry } from "@frostime/pi-client/host/SessionRegistry";

import { sessionCommandsHost } from "../../../pi-client/test/fixtures/sessionCommandsHost.js";
import { disk, resetDisk, STATE_FILE, STORAGE, stored, workspaceState } from "./workspaceStorageFixture.js";

vi.mock("vscode", async () => (await import("./workspaceStorageFixture.js")).vscodeStorageModule);

const vscode = await import("vscode");
const { WorkspaceFileMemento } = await import("../../src/extension/storage/WorkspaceFileMemento.js");

const SESSIONS_KEY = "frostpi.sessions.v1";
const closers: Array<() => Promise<void>> = [];

/** The real Registry and Runtime over a scripted Pi child, keeping the session list in the workspace storage file. */
async function registryOnWorkspaceStorage() {
  const fixture = await sessionCommandsHost();
  const logger = { info() {}, error: vi.fn() };
  const storage = await WorkspaceFileMemento.open(STORAGE, workspaceState(), logger);
  const registry = new SessionRegistry({ ...fixture.host, storage }, {
    logger,
    discoverWorkingDirectories: () => Promise.resolve({ authoritative: false, directories: [
      { cwd: fixture.directory, workspaceFolderCwd: fixture.directory, directoryName: "test", isCurrent: true },
    ] }),
  });
  closers.push(async () => {
    await registry.dispose();
    await fixture.dispose();
  });
  const startNewSession = async (): Promise<string> => {
    const sessionId = await registry.createSession();
    if (!sessionId) throw new Error("No session was created.");
    await piRuns(sessionId);
    return sessionId;
  };
  const piRuns = (sessionId: string): Promise<void> => fixture.waitFor(() => registry.sessionView(sessionId)?.status === "ready");
  return { directory: fixture.directory, registry, logger, startNewSession, piRuns };
}

beforeEach(resetDisk);
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

describe("Sessions when the session list file fails", () => {
  it("starts Pi for a new and for a resumed session, and switches sessions, while no save succeeds", async () => {
    const { directory, registry, logger, startNewSession, piRuns } = await registryOnWorkspaceStorage();
    const resume = async (name: string): Promise<{ id: string; sessionFile: string }> => {
      const sessionFile = join(directory, name);
      await writeFile(sessionFile, "");
      const id = await registry.openSession({ path: sessionFile, cwd: directory, title: name, updatedAt: Date.now() });
      await piRuns(id);
      return { id, sessionFile };
    };
    disk.failing.add("writeFile");

    await startNewSession();
    const { id: other } = await resume("other.jsonl");
    const { id: resumed, sessionFile } = await resume("saved.jsonl");
    expect(registry.sessionView(resumed)?.sessionFile).toBe(sessionFile);
    await registry.activateSession(other);
    expect(registry.activeSessionId).toBe(other);
    await registry.activateSession(resumed);

    expect(disk.files.size).toBe(0);
    expect(logger.error).toHaveBeenCalledWith("Failed to save FrostPi workspace state", expect.anything());
    expect(vscode.window.showWarningMessage).toHaveBeenCalledOnce();

    // Once a save works again it writes the whole list. A saved session's rename queues its save without waiting for it.
    disk.failing.clear();
    await registry.rename(resumed, "Saved again");
    await vi.waitFor(() => expect(stored()).toMatchObject({
      [SESSIONS_KEY]: { activeSessionId: resumed, sessions: [{ id: other }, { id: resumed, title: "Saved again", sessionFile }] },
    }));
  });

  it.each([
    ["cannot be read", () => { disk.failing.add("readFile"); }],
    ["is not valid JSON", () => { disk.files.set(STATE_FILE, new TextEncoder().encode("{ not json")); }],
  ])("starts the Registry and a new session when the file %s, and the next save replaces the file", async (_case, damage) => {
    damage();
    const { registry, logger, startNewSession } = await registryOnWorkspaceStorage();
    expect(logger.error).toHaveBeenCalledOnce();
    disk.failing.clear();

    await registry.ensureInitialSession();
    const created = await startNewSession();
    await registry.rename(created, "Kept");
    expect(stored()).toMatchObject({ [SESSIONS_KEY]: { activeSessionId: created, sessions: [{ id: created, title: "Kept" }] } });
  });
});
