import { describe, expect, it, vi } from "vitest";

import {
  WORKSPACE_FILE_INDEX_LIMITS,
  WorkspaceFileIndexCache,
  type WorkspaceFileIndexLimits,
  type WorkspaceFileIndexRequest,
} from "../../src/host/file-search/WorkspaceFileIndexCache.js";
import { fakeFdSpawner, modernFd } from "../fixtures/fakeFd.js";

function request(cwd: string, options: Partial<WorkspaceFileIndexRequest["options"]> = {}): WorkspaceFileIndexRequest {
  return { fd: modernFd, cwd, options: { excludeRules: [], respectIgnoreFiles: true, followSymlinks: false, ...options } };
}

function cacheWith(limits: Partial<WorkspaceFileIndexLimits> = {}) {
  const fd = fakeFdSpawner();
  const clock = { now: 0 };
  const logger = { error: vi.fn() };
  const cache = new WorkspaceFileIndexCache({ logger, spawnFd: fd.spawnFd, now: () => clock.now, limits });
  const paths = (cwd: string): string[] | undefined => cache.getOrRefresh(request(cwd))?.map((entry) => entry.path);
  /** Lists `cwd` to the end, so that it holds `count` paths. */
  const list = async (cwd: string, count: number): Promise<void> => {
    cache.getOrRefresh(request(cwd));
    fd.processes.at(-1)!.finish(0, Array.from({ length: count }, (_, index) => `${cwd.slice(1)}-${index}.ts`));
    await settled();
  };
  return { cache, fd, clock, logger, paths, list };
}

/** Lets a finished fd run's result reach the cache. */
async function settled(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
}

describe("workspace file index cache", () => {
  it("lists a workspace once, whoever asks, and answers from that listing", async () => {
    const { cache, fd, paths } = cacheWith();

    expect(paths("/w")).toBeUndefined();
    expect(paths("/w")).toBeUndefined();
    expect(fd.processes).toHaveLength(1);
    expect(fd.processes[0]).toMatchObject({ isListing: true, cwd: "/w" });

    fd.processes[0]!.finish(0, ["src/", "src/a.ts"]);
    await settled();
    expect(cache.getOrRefresh(request("/w"))).toEqual([
      { path: "src", lowerPath: "src", isDirectory: true },
      { path: "src/a.ts", lowerPath: "src/a.ts", isDirectory: false },
    ]);
    expect(fd.processes).toHaveLength(1);
  });

  it("keeps one listing per working directory and search configuration, whatever a query's own choices", () => {
    const { cache, fd } = cacheWith({ maxConcurrentBuilds: 8 });

    cache.getOrRefresh(request("/w"));
    cache.getOrRefresh(request("/w", { useIndexCache: true }));
    cache.getOrRefresh(request("/w", { excludeRules: [{ pattern: "**/*.js", when: "$(basename).ts" }] }));
    expect(fd.processes).toHaveLength(1);

    cache.getOrRefresh(request("/other"));
    cache.getOrRefresh(request("/w", { respectIgnoreFiles: false }));
    cache.getOrRefresh(request("/w", { followSymlinks: true }));
    cache.getOrRefresh(request("/w", { excludeRules: [{ pattern: "dist" }] }));
    expect(fd.processes).toHaveLength(5);
  });

  it("answers from a listing a minute old while it lists again, then from the new one", async () => {
    const { fd, clock, paths, list } = cacheWith();
    expect(WORKSPACE_FILE_INDEX_LIMITS.ttlMs).toBe(60_000);
    await list("/w", 1);

    clock.now = 59_999;
    expect(paths("/w")).toEqual(["w-0.ts"]);
    expect(fd.processes).toHaveLength(1);

    clock.now = 60_000;
    expect(paths("/w")).toEqual(["w-0.ts"]);
    expect(paths("/w")).toEqual(["w-0.ts"]);
    expect(fd.processes).toHaveLength(2);

    fd.processes[1]!.finish(0, ["w-0.ts", "new.ts"]);
    await settled();
    expect(paths("/w")).toEqual(["w-0.ts", "new.ts"]);
  });

  it("keeps the old listing when listing again fails, and waits before another try", async () => {
    const { fd, clock, paths, list } = cacheWith();
    await list("/w", 1);

    clock.now = 60_000;
    paths("/w");
    fd.processes[1]!.finish(2);
    await settled();

    clock.now += WORKSPACE_FILE_INDEX_LIMITS.retryMs - 1;
    expect(paths("/w")).toEqual(["w-0.ts"]);
    expect(fd.processes).toHaveLength(2);
    clock.now += 1;
    expect(paths("/w")).toEqual(["w-0.ts"]);
    expect(fd.processes).toHaveLength(3);
  });

  it("stops listing a workspace that is too large, answers nothing for it, and tries again later", async () => {
    const { fd, clock, paths, list } = cacheWith({ maxEntriesPerIndex: 2 });
    await list("/w", 2);

    clock.now = 60_000;
    paths("/w");
    fd.processes[1]!.print(Buffer.from("a.ts\0b.ts\0c.ts\0"));
    expect(fd.processes[1]!.kill).toHaveBeenCalledWith("SIGKILL");
    await settled();

    // The workspace has outgrown its listing, so queries go back to fd.
    expect(paths("/w")).toBeUndefined();
    expect(fd.processes).toHaveLength(2);
    clock.now += WORKSPACE_FILE_INDEX_LIMITS.retryMs;
    paths("/w");
    expect(fd.processes).toHaveLength(3);
  });

  it("drops the listings used longest ago once all of them hold too many paths", async () => {
    const { paths, list, fd } = cacheWith({ maxRetainedEntries: 5 });
    await list("/a", 2);
    await list("/b", 2);
    expect(paths("/a")).toHaveLength(2);

    // 2 + 2 + 2 paths exceed 5: /b was used longest ago.
    await list("/c", 2);
    expect(fd.processes).toHaveLength(3);
    expect(paths("/a")).toHaveLength(2);
    expect(paths("/c")).toHaveLength(2);
    expect(fd.processes).toHaveLength(3);
    expect(paths("/b")).toBeUndefined();
  });

  it("drops no listing for a workspace that turns out too large to keep", async () => {
    const { paths, list, fd } = cacheWith({ maxRetainedEntries: 5 });
    await list("/a", 2);
    await list("/b", 2);

    // The limit on kept paths also limits one listing, so six paths cannot be kept.
    await list("/huge", 6);
    expect(fd.processes[2]!.kill).toHaveBeenCalledWith("SIGKILL");
    expect(paths("/huge")).toBeUndefined();
    expect(paths("/a")).toHaveLength(2);
    expect(paths("/b")).toHaveLength(2);
  });

  it("stops a dropped listing's own rerun", async () => {
    const { fd, clock, paths, list } = cacheWith({ maxRetainedEntries: 4 });
    await list("/a", 2);
    clock.now = 30_000;
    await list("/b", 2);
    clock.now = 60_000;
    // /a is a minute old and is listed again; /b is used after it.
    paths("/a");
    paths("/b");
    expect(fd.processes.map((process) => process.cwd)).toEqual(["/a", "/b", "/a"]);

    await list("/c", 2);
    expect(fd.processes[2]!.kill).toHaveBeenCalledWith("SIGKILL");
    expect(paths("/b")).toHaveLength(2);
    expect(paths("/c")).toHaveLength(2);
  });

  it("limits how many workspaces it tracks, also those without a listing", () => {
    const { fd, paths } = cacheWith({ maxIndexes: 2, maxConcurrentBuilds: 8 });
    paths("/a");
    paths("/b");
    paths("/c");

    expect(fd.processes.map((process) => process.kill.mock.calls.length)).toEqual([1, 0, 0]);
  });

  it("gives a listing that was dropped just as its fd run ended no place, its own or another's", async () => {
    const { fd, paths, list } = cacheWith({ maxIndexes: 2, maxRetainedEntries: 3, maxConcurrentBuilds: 8 });
    await list("/kept", 2);
    paths("/late");
    paths("/kept");
    // /late's fd exits cleanly, and before its result is taken up, tracking /new drops /late.
    fd.processes[1]!.finish(0, ["late-0.ts", "late-1.ts"]);
    paths("/new");
    await settled();

    // Had the late result been taken up, its two paths would have pushed /kept out.
    expect(paths("/kept")).toEqual(["kept-0.ts", "kept-1.ts"]);
    fd.processes[2]!.finish(0, []);
    await settled();
    expect(paths("/late")).toBeUndefined();
  });

  it("lists two workspaces at once and leaves a third to its next query", async () => {
    const { fd, paths } = cacheWith();
    expect(WORKSPACE_FILE_INDEX_LIMITS.maxConcurrentBuilds).toBe(2);
    paths("/a");
    paths("/b");
    paths("/c");
    paths("/c");
    expect(fd.processes.map((process) => process.cwd)).toEqual(["/a", "/b"]);

    fd.processes[0]!.finish(0, ["a.ts"]);
    await settled();
    expect(paths("/c")).toBeUndefined();
    expect(fd.processes.map((process) => process.cwd)).toEqual(["/a", "/b", "/c"]);
  });

  it("frees a stopped listing's place only when its fd has exited", async () => {
    const { fd, paths } = cacheWith({ maxIndexes: 1, maxConcurrentBuilds: 2 });
    paths("/a");
    fd.processes[0]!.kill.mockImplementation(() => true);
    // Tracking /b drops /a and stops its fd, which has not exited yet.
    paths("/b");
    expect(fd.processes[0]!.kill).toHaveBeenCalledWith("SIGKILL");
    paths("/c");
    expect(fd.processes.map((process) => process.cwd)).toEqual(["/a", "/b"]);

    fd.processes[0]!.exit(null);
    await settled();
    paths("/c");
    expect(fd.processes.map((process) => process.cwd)).toEqual(["/a", "/b", "/c"]);
  });

  it("reports an unexpected failure without its text, and can list again afterwards", async () => {
    const fd = fakeFdSpawner();
    const clock = { now: 0 };
    const logger = { error: vi.fn() };
    let broken = true;
    const cache = new WorkspaceFileIndexCache({
      logger,
      now: () => clock.now,
      spawnFd: (command, args) => {
        if (broken) throw Object.assign(new TypeError("The argument '/home/someone/secret project' is invalid"), { code: "ERR_INVALID_ARG_VALUE" });
        return fd.spawnFd(command, args);
      },
    });

    expect(cache.getOrRefresh(request("/home/someone/secret project"))).toBeUndefined();
    await settled();
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith("Workspace file listing failed unexpectedly (TypeError ERR_INVALID_ARG_VALUE).");

    broken = false;
    cache.getOrRefresh(request("/home/someone/secret project"));
    expect(fd.processes).toHaveLength(0);
    clock.now = WORKSPACE_FILE_INDEX_LIMITS.retryMs;
    cache.getOrRefresh(request("/home/someone/secret project"));
    expect(fd.processes).toHaveLength(1);
  });

  it("lists again on request, but not right after a listing, during one, or after a failure", async () => {
    const { cache, fd, clock, list } = cacheWith();
    await list("/w", 1);

    clock.now = WORKSPACE_FILE_INDEX_LIMITS.minRefreshIntervalMs - 1;
    cache.requestRefresh(request("/w"));
    expect(fd.processes).toHaveLength(1);

    clock.now += 1;
    cache.requestRefresh(request("/w"));
    cache.requestRefresh(request("/w"));
    expect(fd.processes).toHaveLength(2);

    fd.processes[1]!.finish(2);
    await settled();
    clock.now += WORKSPACE_FILE_INDEX_LIMITS.minRefreshIntervalMs;
    cache.requestRefresh(request("/w"));
    expect(fd.processes).toHaveLength(2);
  });

  it("stops every listing when disposed, keeps none that ends later, and refuses further use", async () => {
    const { cache, fd, list } = cacheWith();
    await list("/a", 1);
    cache.getOrRefresh(request("/b"));
    fd.processes[1]!.kill.mockImplementation(() => true);

    cache.dispose();
    cache.dispose();
    expect(fd.processes[1]!.kill).toHaveBeenCalledTimes(1);
    fd.processes[1]!.finish(0, ["late.ts"]);
    await settled();

    expect(() => cache.getOrRefresh(request("/a"))).toThrow("after its Host disposed it");
    expect(() => cache.requestRefresh(request("/b"))).toThrow("after its Host disposed it");
    expect(fd.processes).toHaveLength(2);
  });
});
