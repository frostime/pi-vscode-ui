import { EventEmitter } from "node:events";
import { resolve } from "node:path";
import { PassThrough } from "node:stream";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { findWorkspaceFile } from "../../src/host/file-search/fallbackFileSearch.js";
import type { WorkspaceFileSearch } from "../../src/host/file-search/WorkspaceFileSearch.js";
import type { WorkspaceFileCandidateView } from "../../src/shared/model/workspaceFileModel.js";

/** fd processes started by a lookup that brings no search of its own. */
const fd = vi.hoisted(() => ({ processes: [] as FakeFdProcess[], argumentLists: [] as string[][] }));

vi.mock("node:child_process", async (importOriginal) => ({
  ...await importOriginal<Record<string, unknown>>(),
  execFile: (_command: string, _args: readonly string[], _options: unknown, callback: (error: null, stdout: string) => void) => {
    callback(null, "fd 10.4.2");
  },
  spawn: (_command: string, args: readonly string[]) => {
    const process = new FakeFdProcess();
    fd.processes.push(process);
    fd.argumentLists.push([...args]);
    return process;
  },
}));

function candidate(path: string, isDirectory = false): WorkspaceFileCandidateView {
  return { path, name: path.split("/").at(-1)!, directory: path.split("/").slice(0, -1).join("/"), score: 1, isDirectory };
}

function searcher(result: readonly WorkspaceFileCandidateView[] | Error) {
  const search = vi.fn(async () =>
    result instanceof Error ? Promise.reject(result) : result);
  return { search } as unknown as Pick<WorkspaceFileSearch, "search"> & { search: typeof search };
}

const base = resolve("workspace");

describe("workspace file fallback lookup", () => {
  it("queries the workspace with the reference as written", async () => {
    const search = searcher([candidate("src/moved/file.ts")]);
    await expect(findWorkspaceFile("src/file.ts", base, search)).resolves.toBe(resolve(base, "src/moved/file.ts"));
    expect(search.search).toHaveBeenCalledWith(base, "src/file.ts", 1, expect.any(Set), expect.objectContaining({ excludeRules: [], followSymlinks: false }));
  });

  it("queries by basename for a stale absolute reference", async () => {
    const search = searcher([]);
    await findWorkspaceFile(resolve("/other/machine/src/file.ts"), base, search);
    expect(search.search).toHaveBeenCalledWith(base, "file.ts", 1, expect.anything(), expect.anything());
  });

  it("does not search without a base directory", async () => {
    const search = searcher([candidate("src/file.ts")]);
    await expect(findWorkspaceFile("src/file.ts", undefined, search)).resolves.toBeUndefined();
    expect(search.search).not.toHaveBeenCalled();
  });

  it("ignores a directory match", async () => {
    const search = searcher([candidate("src/file.ts", true)]);
    await expect(findWorkspaceFile("src/file.ts", base, search)).resolves.toBeUndefined();
  });

  it("treats a failed search as no match", async () => {
    const search = searcher(new Error("fd not found"));
    await expect(findWorkspaceFile("src/file.ts", base, search)).resolves.toBeUndefined();
  });
});

describe("workspace file fallback lookup with its own search", () => {
  beforeEach(() => {
    fd.processes.length = 0;
    fd.argumentLists.length = 0;
  });

  it("runs fd once for the reference and does not list the workspace", async () => {
    const found = findWorkspaceFile("src/file.ts", base);
    await vi.waitFor(() => expect(fd.processes.length).toBeGreaterThan(0));
    // A listing has no result cap and outlives the lookup, which nothing disposes.
    expect(fd.argumentLists.filter((args) => !args.includes("--max-results"))).toEqual([]);
    expect(fd.processes).toHaveLength(1);

    fd.processes[0]!.finish(0, ["src/moved/file.ts"]);
    await expect(found).resolves.toBe(resolve(base, "src/moved/file.ts"));
    expect(fd.processes).toHaveLength(1);
  });
});

class FakeFdProcess extends EventEmitter {
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly kill = vi.fn(() => true);

  finish(code: number, paths: readonly string[]): void {
    this.stdout.emit("data", Buffer.from(paths.map((path) => `${path}\0`).join("")));
    this.emit("close", code);
  }
}
