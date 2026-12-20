import type { ChildProcess } from "node:child_process";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildWorkspaceFileIndex,
  compareCandidates,
  rankIndexedEntries,
  type IndexedEntry,
  type IndexedQuery,
} from "../../src/host/file-search/WorkspaceFileIndex.js";
import { MAX_FD_RESULTS } from "../../src/host/file-search/fdArgs.js";
import { rankFileCandidate } from "../../src/host/file-search/fdResults.js";
import { FakeFdProcess } from "../fixtures/fakeFd.js";

afterEach(() => {
  vi.useRealTimers();
});

function build(options: { maxEntries?: number; timeoutMs?: number; signal?: AbortSignal } = {}) {
  const fd = new FakeFdProcess([]);
  const result = buildWorkspaceFileIndex({
    list: () => fd as unknown as ChildProcess,
    maxEntries: options.maxEntries ?? 1_000,
    timeoutMs: options.timeoutMs ?? 60_000,
    signal: options.signal ?? new AbortController().signal,
  });
  return { fd, result };
}

function listing(paths: readonly string[]): IndexedEntry[] {
  return paths.map((path) => ({ path, lowerPath: path.toLowerCase(), isDirectory: false }));
}

function rank(entries: readonly IndexedEntry[], query: Partial<IndexedQuery>) {
  return rankIndexedEntries(entries, { query: "", prefix: "", limit: 5, boosts: new Set(), isExcluded: () => false, ...query });
}

describe("workspace file listing", () => {
  it("reads the paths fd prints, however the output is cut into chunks", async () => {
    // Multi-byte names: a chunk can end inside a character as well as inside a path.
    const output = Buffer.from("src/日本語/ファイル.ts\0docs/Émoji-😀.md\0src/\0./a.ts\0");
    const expected = [
      { path: "src/日本語/ファイル.ts", lowerPath: "src/日本語/ファイル.ts", isDirectory: false },
      { path: "docs/Émoji-😀.md", lowerPath: "docs/émoji-😀.md", isDirectory: false },
      { path: "src", lowerPath: "src", isDirectory: true },
      { path: "a.ts", lowerPath: "a.ts", isDirectory: false },
    ];

    for (let cut = 0; cut <= output.length; cut++) {
      const { fd, result } = build();
      fd.print(output.subarray(0, cut));
      fd.print(output.subarray(cut));
      fd.exit(0);
      await expect(result, `cut at byte ${cut}`).resolves.toEqual({ status: "ready", entries: expected });
    }

    const { fd, result } = build();
    for (const byte of output) fd.print(Buffer.from([byte]));
    fd.exit(0);
    await expect(result).resolves.toEqual({ status: "ready", entries: expected });
  });

  it("stops fd at the first path beyond what may be kept", async () => {
    const { fd, result } = build({ maxEntries: 2 });
    fd.print(Buffer.from("a.ts\0b.ts\0"));
    expect(fd.kill).not.toHaveBeenCalled();
    fd.print(Buffer.from("c.ts\0d.ts\0"));

    expect(fd.kill).toHaveBeenCalledTimes(1);
    expect(fd.kill).toHaveBeenCalledWith("SIGKILL");
    await expect(result).resolves.toEqual({ status: "unavailable", reason: "too-large" });
  });

  it("keeps a listing that holds exactly as many paths as allowed", async () => {
    const { fd, result } = build({ maxEntries: 2 });
    fd.finish(0, ["a.ts", "b.ts"]);
    await expect(result).resolves.toMatchObject({ status: "ready", entries: [{ path: "a.ts" }, { path: "b.ts" }] });
  });

  it("stops a listing that takes too long", async () => {
    vi.useFakeTimers();
    const { fd, result } = build({ timeoutMs: 50 });
    fd.print(Buffer.from("a.ts\0"));
    await vi.advanceTimersByTimeAsync(50);

    expect(fd.kill).toHaveBeenCalledWith("SIGKILL");
    await expect(result).resolves.toEqual({ status: "unavailable", reason: "timeout" });
  });

  it("reports fd failing or not starting, never a partial listing", async () => {
    const failed = build();
    failed.fd.finish(2, ["a.ts"]);
    await expect(failed.result).resolves.toEqual({ status: "unavailable", reason: "fd-error" });

    const notStarted = build();
    notStarted.fd.emit("error", new Error("spawn fd ENOENT"));
    await expect(notStarted.result).resolves.toEqual({ status: "unavailable", reason: "fd-error" });
  });

  it("rejects an aborted listing only once fd has exited", async () => {
    const controller = new AbortController();
    const { fd, result } = build({ signal: controller.signal });
    fd.kill.mockImplementation(() => true);
    const settled = vi.fn();
    result.then(settled, settled);
    fd.print(Buffer.from("a.ts\0"));

    controller.abort();
    expect(fd.kill).toHaveBeenCalledWith("SIGKILL");
    await new Promise((resolve) => setImmediate(resolve));
    expect(settled).not.toHaveBeenCalled();

    fd.exit(null);
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
  });

  it("does not start fd for a listing aborted beforehand", async () => {
    const controller = new AbortController();
    controller.abort();
    const list = vi.fn();
    await expect(buildWorkspaceFileIndex({ list, maxEntries: 1, timeoutMs: 1, signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(list).not.toHaveBeenCalled();
  });
});

describe("ranking a workspace file listing", () => {
  it("finds a name containing the query anywhere, past the weak matches that fill fd's cap", async () => {
    const entries = listing([
      ...Array.from({ length: MAX_FD_RESULTS * 4 }, (_, index) => `vendor/n${index}/t/i/m/e.ts`),
      "src/core/SessionRuntime.ts",
    ]);
    expect((await rank(entries, { query: "ntime.ts", limit: 3 }))?.[0]).toMatchObject({ path: "src/core/SessionRuntime.ts" });
    expect((await rank(entries, { query: "Runtime", prefix: "src/core/", limit: 3 }))?.map((item) => item.path)).toEqual(["src/core/SessionRuntime.ts"]);
  });

  it("stops ranking a large listing when a newer query arrives", async () => {
    const entries = listing(Array.from({ length: 50_000 }, (_, index) => `f${index}.ts`));
    await expect(rank(entries, { query: "f", cancelled: () => true })).resolves.toBeUndefined();
    await expect(rank(entries, { query: "f", cancelled: () => false })).resolves.toHaveLength(5);
  });

  it("orders an empty query by path length, boosted paths first", async () => {
    const entries = listing(["a/b/c/long.ts", "short.ts", "mid/file.ts", "z/zz/zzz/boosted.ts"]);
    const ranked = await rank(entries, { limit: 2, boosts: new Set(["z/zz/zzz/boosted.ts"]) });
    expect(ranked?.map((item) => item.path)).toEqual(["z/zz/zzz/boosted.ts", "short.ts"]);
  });

  it("keeps, for an empty query, exactly the paths that ranking every path keeps", async () => {
    // Paths skipped without ranking must be ones `rankFileCandidate` would rank below the list.
    const deep = "packages/".repeat(60);
    const entries = [
      { path: `${deep}capped-a.ts`, isDirectory: false },
      { path: "src/features/conversation", isDirectory: true },
      { path: "src/features/conversation/AgentTurn.svelte", isDirectory: false },
      { path: "b.ts", isDirectory: false },
      { path: `${deep}boosted.ts`, isDirectory: false },
      { path: "docs", isDirectory: true },
      { path: "src/main.ts", isDirectory: false },
      { path: `${deep}capped-b.ts`, isDirectory: false },
      { path: "a.ts", isDirectory: false },
      { path: "src/features/composer/Composer.svelte", isDirectory: false },
    ].map((entry) => ({ ...entry, lowerPath: entry.path.toLowerCase() }));
    const boosts = new Set([`${deep}boosted.ts`, "src/features/composer/Composer.svelte"]);
    const everyPathRanked = entries
      .map((entry) => rankFileCandidate(entry.path, "", boosts, entry.isDirectory)!)
      .sort(compareCandidates)
      .map((candidate) => candidate.path);

    // The list fills in listing order, so both orders are tried: a path met after the list is
    // full is the one that can be skipped.
    for (const order of [entries, [...entries].reverse()]) {
      for (const limit of [1, 2, 3, 5, 8, entries.length]) {
        const ranked = await rank(order, { limit, boosts });
        expect(ranked?.map((item) => item.path)).toEqual(everyPathRanked.slice(0, limit));
      }
    }
  });

  it("limits a query to its directory whatever case the query names it in", async () => {
    const entries = listing(["src/components/Card.ts", "srcs/components/Other.ts", "docs/src/components.md"]);
    const ranked = await rank(entries, { query: "SRC/comp", prefix: "SRC/" });
    expect(ranked?.map((item) => item.path)).toEqual(["src/components/Card.ts"]);
  });

  it("fills the limit when more of the best matches are excluded than the limit holds", async () => {
    // The excluded paths are the better matches: shorter, with the query at the name's start.
    const excluded = Array.from({ length: 40 }, (_, index) => `gen/report${index}.ts`);
    const kept = Array.from({ length: 12 }, (_, index) => `src/features/reports/daily/report${index}.ts`);
    const unrelated = Array.from({ length: 5_000 }, (_, index) => `lib/module${index}.ts`);
    const isExcluded = vi.fn((path: string) => path.startsWith("gen/"));
    const reference = [...excluded, ...kept, ...unrelated]
      .filter((path) => !path.startsWith("gen/"))
      .flatMap((path) => rankFileCandidate(path, "report") ?? [])
      .sort(compareCandidates)
      .map((candidate) => candidate.path);

    // The result must not depend on where the excluded paths sit in the listing.
    for (const paths of [[...excluded, ...unrelated, ...kept], [...kept, ...unrelated, ...excluded]]) {
      for (const limit of [1, 5, 12, 20]) {
        isExcluded.mockClear();
        const ranked = await rank(listing(paths), { query: "report", limit, isExcluded });
        expect(ranked?.map((item) => item.path)).toEqual(reference.slice(0, limit));
        // The check may read the file system, so paths that cannot be offered are not asked about.
        expect(isExcluded.mock.calls.every(([path]) => path.includes("report"))).toBe(true);
        expect(isExcluded.mock.calls.length).toBeLessThanOrEqual(excluded.length + kept.length);
      }
    }
  });
});
