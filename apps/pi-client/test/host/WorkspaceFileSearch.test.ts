import type { ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";

import { afterEach, describe, expect, it, vi } from "vitest";

import { isWorkspacePathExcluded, WorkspaceFileSearch } from "../../src/host/file-search/WorkspaceFileSearch.js";
import { MAX_FD_RESULTS, type WorkspaceFileSearchOptions } from "../../src/host/file-search/fdArgs.js";
import { parseFdVersion, type FdExecutable } from "../../src/host/file-search/fdExecutable.js";
import { WORKSPACE_FILE_INDEX_LIMITS, WorkspaceFileIndexCache } from "../../src/host/file-search/WorkspaceFileIndexCache.js";
import { fakeFdSpawner } from "../fixtures/fakeFd.js";

const temporaryDirectories: string[] = [];
const searchOptions: WorkspaceFileSearchOptions = {
  excludeRules: [],
  respectIgnoreFiles: true,
  followSymlinks: true,
};
const modernFd: FdExecutable = { command: "fd", version: "10.4.2", supportsDirectoryMarkers: true };

afterEach(() => {
  vi.useRealTimers();
  for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { force: true, recursive: true });
});

describe("workspace path search", () => {
  it("falls back to file-only search and reports a legacy fd once", async () => {
    const oldFd = parseFdVersion("fd", "fd 9.0.0");
    const processes: FakeFdProcess[] = [];
    const argumentLists: string[][] = [];
    const onLegacyFd = vi.fn();
    const search = new WorkspaceFileSearch({
      discoverFd: () => Promise.resolve(oldFd),
      spawnFd: (_command, args) => {
        argumentLists.push([...args]);
        const process = new FakeFdProcess();
        processes.push(process);
        return process as unknown as ChildProcess;
      },
      onLegacyFd,
    });

    const first = search.search(process.cwd(), "", 20, new Set(), searchOptions);
    await vi.waitFor(() => expect(processes).toHaveLength(1));
    processes[0]?.finish(0, "src/app.ts\0");
    await first;
    const second = search.search(process.cwd(), "", 20, new Set(), searchOptions);
    await vi.waitFor(() => expect(processes).toHaveLength(2));
    processes[1]?.finish(0, "src/other.ts\0");
    await second;

    expect(argumentLists[0]).not.toContain("directory");
    expect(onLegacyFd).toHaveBeenCalledOnce();
  });

  it("terminates an older query when a new search starts", async () => {
    const processes: FakeFdProcess[] = [];
    const search = searchWithProcesses(processes);
    const first = search.search(process.cwd(), "first", 20, new Set(), searchOptions);
    await vi.waitFor(() => expect(processes).toHaveLength(1));

    const second = search.search(process.cwd(), "second", 20, new Set(), searchOptions);
    await vi.waitFor(() => expect(processes).toHaveLength(2));
    processes[1]?.finish(0, "second.ts\0");

    await expect(first).resolves.toEqual([]);
    await expect(second).resolves.toMatchObject([{ path: "second.ts" }]);
    expect(processes[0]?.kill).toHaveBeenCalledWith("SIGKILL");
  });

  it("terminates an active query when disposed", async () => {
    const processes: FakeFdProcess[] = [];
    const search = searchWithProcesses(processes);
    const result = search.search(process.cwd(), "query", 20, new Set(), searchOptions);
    await vi.waitFor(() => expect(processes).toHaveLength(1));

    search.dispose();

    await expect(result).resolves.toEqual([]);
    expect(processes[0]?.kill).toHaveBeenCalledWith("SIGKILL");
  });

  it("reports fd stderr on a non-zero exit", async () => {
    const processes: FakeFdProcess[] = [];
    const search = searchWithProcesses(processes);
    const result = search.search(process.cwd(), "query", 20, new Set(), searchOptions);
    await vi.waitFor(() => expect(processes).toHaveLength(1));
    processes[0]?.finish(2, "", "invalid pattern");

    await expect(result).rejects.toThrow("invalid pattern");
  });

  it("kills and rejects a search that exceeds its timeout", async () => {
    vi.useFakeTimers();
    const processes: FakeFdProcess[] = [];
    const search = searchWithProcesses(processes, 50);
    const result = search.search(process.cwd(), "query", 20, new Set(), searchOptions);
    await vi.advanceTimersByTimeAsync(0);
    expect(processes).toHaveLength(1);

    const rejection = expect(result).rejects.toThrow("timed out after 50 ms");
    await vi.advanceTimersByTimeAsync(50);

    await rejection;
    expect(processes[0]?.kill).toHaveBeenCalledWith("SIGKILL");
  });

  it("adds names that contain the query when the fuzzy run reaches its result cap", async () => {
    const processes: FakeFdProcess[] = [];
    const argumentLists: string[][] = [];
    const search = searchWithProcesses(processes, undefined, argumentLists);
    const result = search.search(process.cwd(), "ntime.ts", 5, new Set(), searchOptions);
    await vi.waitFor(() => expect(processes).toHaveLength(1));
    // 500 weak fuzzy matches, none of them the file the user means.
    processes[0]?.finish(0, Array.from({ length: MAX_FD_RESULTS }, (_, index) => `vendor/n${index}/t/i/m/e.ts\0`).join(""));
    await vi.waitFor(() => expect(processes).toHaveLength(2));
    processes[1]?.finish(0, "src/core/SessionRuntime.ts\0");

    expect((await result)[0]).toMatchObject({ path: "src/core/SessionRuntime.ts" });
    expect(argumentLists[1]).not.toContain("--full-path");
    expect(argumentLists[1]?.at(-1)).toBe("ntime\\.ts");
  });

  it("runs fd once when the fuzzy run is complete", async () => {
    const processes: FakeFdProcess[] = [];
    const search = searchWithProcesses(processes);
    const result = search.search(process.cwd(), "time", 5, new Set(), searchOptions);
    await vi.waitFor(() => expect(processes).toHaveLength(1));
    processes[0]?.finish(0, "src/runtime.ts\0");

    await expect(result).resolves.toMatchObject([{ path: "src/runtime.ts" }]);
    expect(processes).toHaveLength(1);
  });

  it("keeps the fuzzy matches when the exact run uses up the time left", async () => {
    vi.useFakeTimers();
    const processes: FakeFdProcess[] = [];
    const search = searchWithProcesses(processes, 50);
    const result = search.search(process.cwd(), "e", 3, new Set(), searchOptions);
    await vi.advanceTimersByTimeAsync(0);
    processes[0]?.finish(0, Array.from({ length: MAX_FD_RESULTS }, (_, index) => `d${index}/e.ts\0`).join(""));
    await vi.advanceTimersByTimeAsync(0);
    expect(processes).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(50);

    await expect(result).resolves.toHaveLength(3);
    expect(processes[1]?.kill).toHaveBeenCalledWith("SIGKILL");
  });

  it("honors conditional files.exclude rules only when the sibling exists", () => {
    const cwd = mkdtempSync(join(tmpdir(), "frostpi-exclude-"));
    temporaryDirectories.push(cwd);
    writeFileSync(join(cwd, "app.ts"), "");

    const rules = [{ pattern: "**/*.js", when: "$(basename).ts" }];
    expect(isWorkspacePathExcluded(cwd, "app.js", rules)).toBe(true);
    expect(isWorkspacePathExcluded(cwd, "other.js", rules)).toBe(false);
  });
});

describe("workspace path search with the Host's listings", () => {
  const cached: WorkspaceFileSearchOptions = { ...searchOptions, useIndexCache: true };
  /** A tree whose weak matches for "ntime" fill fd's result cap before the file the user means. */
  const largeListing = [
    ...Array.from({ length: MAX_FD_RESULTS * 4 }, (_, index) => `vendor/n${index}/t/i/m/e.ts`),
    "src/core/SessionRuntime.ts",
  ];

  function host() {
    const fd = fakeFdSpawner();
    const clock = { now: 0 };
    const cache = new WorkspaceFileIndexCache({ logger: { error: vi.fn() }, spawnFd: fd.spawnFd, now: () => clock.now });
    const connection = (): WorkspaceFileSearch => new WorkspaceFileSearch({
      discoverFd: () => Promise.resolve(modernFd),
      spawnFd: fd.spawnFd,
      indexCache: cache,
    });
    /** Runs one query to its end on a workspace not listed yet, and finishes the listing it started. */
    const list = async (search: WorkspaceFileSearch, cwd: string, paths: readonly string[]): Promise<void> => {
      const started = fd.processes.length;
      const pending = search.search(cwd, "", 1, new Set(), cached);
      await vi.waitFor(() => expect(fd.processes).toHaveLength(started + 2));
      const runs = fd.processes.slice(started);
      runs.find((run) => !run.isListing)!.finish(0);
      await pending;
      runs.find((run) => run.isListing)!.finish(0, paths);
      await new Promise((resolve) => setImmediate(resolve));
    };
    return { fd, clock, cache, connection, list };
  }

  it("runs fd for every query and lists nothing unless the query asks for the listing", async () => {
    const { fd, connection } = host();
    const search = connection();

    for (const options of [searchOptions, { ...searchOptions, useIndexCache: false }]) {
      const started = fd.processes.length;
      const result = search.search("/w", "ntime.ts", 5, new Set(), options);
      await vi.waitFor(() => expect(fd.processes).toHaveLength(started + 1));
      // The capped fuzzy run is completed by the run for names containing the query.
      fd.processes[started]!.finish(0, Array.from({ length: MAX_FD_RESULTS }, (_, index) => `vendor/n${index}/t/i/m/e.ts`));
      await vi.waitFor(() => expect(fd.processes).toHaveLength(started + 2));
      fd.processes[started + 1]!.finish(0, ["src/core/SessionRuntime.ts"]);
      expect((await result)[0]).toMatchObject({ path: "src/core/SessionRuntime.ts" });
    }

    expect(fd.processes).toHaveLength(4);
    expect(fd.listings()).toEqual([]);
  });

  it("answers from fd until the workspace is listed, then from the listing alone", async () => {
    const { fd, connection } = host();
    const search = connection();

    const first = search.search("/w", "Runtime", 5, new Set(), cached);
    await vi.waitFor(() => expect(fd.processes).toHaveLength(2));
    expect(fd.listings()).toHaveLength(1);
    fd.queries()[0]!.finish(0, ["src/core/SessionRuntime.ts"]);
    await expect(first).resolves.toMatchObject([{ path: "src/core/SessionRuntime.ts" }]);

    fd.listings()[0]!.finish(0, largeListing);
    const second = await search.search("/w", "ntime.ts", 5, new Set(), cached);
    expect(second[0]).toMatchObject({ path: "src/core/SessionRuntime.ts" });
    expect(fd.processes).toHaveLength(2);
  });

  it("follows each query's own choice on one Connection, and keeps the listing while a query goes without it", async () => {
    const { fd, connection, list } = host();
    const search = connection();
    await list(search, "/w", ["src/listed.ts"]);
    expect(fd.processes).toHaveLength(2);

    await expect(search.search("/w", "listed", 5, new Set(), cached)).resolves.toMatchObject([{ path: "src/listed.ts" }]);
    expect(fd.processes).toHaveLength(2);

    const withoutListing = search.search("/w", "listed", 5, new Set(), searchOptions);
    await vi.waitFor(() => expect(fd.processes).toHaveLength(3));
    expect(fd.processes[2]!.isListing).toBe(false);
    fd.processes[2]!.finish(0, ["src/from-fd.ts"]);
    await expect(withoutListing).resolves.toMatchObject([]);

    await expect(search.search("/w", "listed", 5, new Set(), cached)).resolves.toMatchObject([{ path: "src/listed.ts" }]);
    expect(fd.processes).toHaveLength(3);
  });

  it("finds a directory's files when the query names the directory in another case", async () => {
    // A case-insensitive file system accepts "SRC/" for "src/", and fd lists the name on disk.
    // The directory here is "SRC" so the query resolves on any file system.
    const cwd = mkdtempSync(join(tmpdir(), "frostpi-file-index-"));
    temporaryDirectories.push(cwd);
    mkdirSync(join(cwd, "SRC"));
    const { connection, list, fd } = host();
    const search = connection();
    await list(search, cwd, ["src/", "src/components/", "src/components/Card.ts", "docs/src/components.md"]);

    const fromListing = await search.search(cwd, "SRC/co", 5, new Set(), cached);
    expect(fromListing.map((candidate) => candidate.path)).toEqual(["src/components", "src/components/Card.ts"]);
    expect(fd.processes).toHaveLength(2);
  });

  it("matches Windows-style backslash queries in both the listing and live fd", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "frostpi-file-backslash-"));
    temporaryDirectories.push(cwd);
    mkdirSync(join(cwd, "src"));
    const { connection, list, fd } = host();
    const search = connection();
    await list(search, cwd, ["src/", "src/components/", "src/components/Card.ts"]);

    // Answered directly from the listing without falling back to fd or requesting a refresh.
    const fromListing = await search.search(cwd, "src\\co", 5, new Set(), cached);
    expect(fromListing.map((candidate) => candidate.path)).toEqual(["src/components", "src/components/Card.ts"]);
    expect(fd.processes).toHaveLength(2);

    // Live fd ranks the same backslash query identically when the cache is off.
    const live = search.search(cwd, "src\\co", 5, new Set(), searchOptions);
    await vi.waitFor(() => expect(fd.processes).toHaveLength(3));
    fd.processes[2]!.finish(0, ["components/", "components/Card.ts"]);
    await expect(live).resolves.toMatchObject([{ path: "src/components" }, { path: "src/components/Card.ts" }]);
  });

  it("applies a conditional files.exclude rule to the listing and still fills the limit", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "frostpi-file-index-"));
    temporaryDirectories.push(cwd);
    // Compiled files sit beside their sources and match the query better than the files kept.
    const compiled = Array.from({ length: 8 }, (_, index) => `view${index}.js`);
    for (const path of compiled) writeFileSync(join(cwd, path.replace(".js", ".ts")), "");
    const kept = ["src/pages/view-list.js", "src/pages/view-detail.js", "src/pages/view-edit.js"];
    const { connection, list } = host();
    const search = connection();
    await list(search, cwd, [...compiled, ...kept]);

    const options = { ...cached, excludeRules: [{ pattern: "**/*.js", when: "$(basename).ts" }] };
    const result = await search.search(cwd, "view", 3, new Set(), options);
    expect(result.map((candidate) => candidate.path).sort()).toEqual([...kept].sort());
  });

  it("asks fd when the listing has no match, and has the workspace listed again only when fd finds one", async () => {
    const { fd, clock, connection, list } = host();
    const search = connection();
    await list(search, "/w", ["src/old.ts"]);
    clock.now = WORKSPACE_FILE_INDEX_LIMITS.minRefreshIntervalMs;

    // A mistyped name: fd finds nothing either, and that is no reason to list again.
    const mistyped = search.search("/w", "odl", 5, new Set(), cached);
    await vi.waitFor(() => expect(fd.processes).toHaveLength(3));
    fd.processes[2]!.finish(0);
    await expect(mistyped).resolves.toEqual([]);
    expect(fd.listings()).toHaveLength(1);

    // A file created since the listing: fd finds it, so the listing is behind.
    const created = search.search("/w", "fresh", 5, new Set(), cached);
    await vi.waitFor(() => expect(fd.processes).toHaveLength(4));
    expect(fd.processes[3]!.isListing).toBe(false);
    fd.processes[3]!.finish(0, ["src/fresh.ts"]);
    await expect(created).resolves.toMatchObject([{ path: "src/fresh.ts" }]);
    expect(fd.listings()).toHaveLength(2);

    // While that listing runs, the next such query is answered by fd without starting another.
    const again = search.search("/w", "fresh", 5, new Set(), cached);
    await vi.waitFor(() => expect(fd.processes).toHaveLength(6));
    fd.processes[5]!.finish(0, ["src/fresh.ts"]);
    await expect(again).resolves.toMatchObject([{ path: "src/fresh.ts" }]);
    expect(fd.listings()).toHaveLength(2);
  });

  it("leaves the decision to list again to the listings' owner", async () => {
    const getOrRefresh = vi.fn(() => [{ path: "src/old.ts", lowerPath: "src/old.ts", isDirectory: false }]);
    const requestRefresh = vi.fn();
    const fd = fakeFdSpawner();
    const search = new WorkspaceFileSearch({ discoverFd: () => Promise.resolve(modernFd), spawnFd: fd.spawnFd, indexCache: { getOrRefresh, requestRefresh } });

    for (const [found, requests] of [[[], 0], [["src/fresh.ts"], 1], [["src/fresh.ts"], 2]] as const) {
      const result = search.search("/w", "fresh", 5, new Set(), cached);
      const run = fd.processes.length;
      await vi.waitFor(() => expect(fd.processes).toHaveLength(run + 1));
      fd.processes[run]!.finish(0, found);
      await result;
      expect(requestRefresh).toHaveBeenCalledTimes(requests);
    }
    expect(requestRefresh).toHaveBeenLastCalledWith({ fd: modernFd, cwd: "/w", options: cached });

    // Nothing typed: an empty listing is an empty workspace, and fd is not asked.
    getOrRefresh.mockReturnValue([]);
    await expect(search.search("/w", "", 5, new Set(), cached)).resolves.toEqual([]);
    expect(fd.processes).toHaveLength(3);
  });

  it("shares one listing between Connections, and cancels only the Connection that typed again or closed", async () => {
    const { fd, connection } = host();
    const sidebar = connection();
    const tab = connection();

    const fromSidebar = sidebar.search("/w", "one", 5, new Set(), cached);
    const fromTab = tab.search("/w", "two", 5, new Set(), cached);
    await vi.waitFor(() => expect(fd.queries()).toHaveLength(2));
    expect(fd.listings()).toHaveLength(1);
    const [sidebarRun, tabRun] = fd.queries();

    // The sidebar types again, then closes: the tab's run and the shared listing go on.
    const retyped = sidebar.search("/w", "three", 5, new Set(), cached);
    await vi.waitFor(() => expect(fd.queries()).toHaveLength(3));
    sidebar.dispose();
    expect(sidebarRun!.kill).toHaveBeenCalledWith("SIGKILL");
    expect(fd.queries()[2]!.kill).toHaveBeenCalledWith("SIGKILL");
    expect(tabRun!.kill).not.toHaveBeenCalled();
    expect(fd.listings()[0]!.kill).not.toHaveBeenCalled();
    await expect(fromSidebar).resolves.toEqual([]);
    await expect(retyped).resolves.toEqual([]);

    tabRun!.finish(0, ["src/two.ts"]);
    await expect(fromTab).resolves.toMatchObject([{ path: "src/two.ts" }]);
    fd.listings()[0]!.finish(0, ["src/two.ts", "src/three.ts"]);
    await expect(tab.search("/w", "three", 5, new Set(), cached)).resolves.toMatchObject([{ path: "src/three.ts" }]);
    expect(fd.processes).toHaveLength(4);
  });

  it("ranks each Connection's query with its own boosts and leaves the shared listing as it was", async () => {
    const { cache, connection, list } = host();
    const sidebar = connection();
    const tab = connection();
    await list(sidebar, "/w", ["a/card.ts", "b/card.ts", "c/card.ts"]);
    const listing = cache.getOrRefresh({ fd: modernFd, cwd: "/w", options: cached });
    const before = structuredClone(listing);

    const [boosted, plain] = await Promise.all([
      sidebar.search("/w", "card", 3, new Set(["c/card.ts"]), cached),
      tab.search("/w", "card", 3, new Set(), cached),
    ]);
    expect(boosted.map((candidate) => candidate.path)).toEqual(["c/card.ts", "a/card.ts", "b/card.ts"]);
    expect(plain.map((candidate) => candidate.path)).toEqual(["a/card.ts", "b/card.ts", "c/card.ts"]);
    expect(cache.getOrRefresh({ fd: modernFd, cwd: "/w", options: cached })).toBe(listing);
    expect(listing).toEqual(before);
  });
});

function searchWithProcesses(processes: FakeFdProcess[], timeoutMs?: number, argumentLists: string[][] = []): WorkspaceFileSearch {
  return new WorkspaceFileSearch({
    discoverFd: () => Promise.resolve(modernFd),
    spawnFd: (_command, args) => {
      argumentLists.push([...args]);
      const process = new FakeFdProcess();
      processes.push(process);
      return process as unknown as ChildProcess;
    },
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  });
}

class FakeFdProcess extends EventEmitter {
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly kill = vi.fn(() => {
    queueMicrotask(() => this.emit("close", null));
    return true;
  });

  finish(code: number, stdout = "", stderr = ""): void {
    if (stdout) this.stdout.write(stdout);
    if (stderr) this.stderr.write(stderr);
    this.emit("close", code);
  }
}
