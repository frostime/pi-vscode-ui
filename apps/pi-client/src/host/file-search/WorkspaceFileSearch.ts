import type { ChildProcess } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { basename, dirname, extname, resolve } from "node:path";

import { minimatch } from "minimatch";

import {
  buildFdArgumentPasses,
  MAX_FD_RESULTS,
  normalizeGlob,
  resolveQueryScope,
  type ScopedQuery,
  type WorkspaceFileExcludeRule,
  type WorkspaceFileSearchOptions,
} from "./fdArgs.js";
import { parseFdOutput, rankFileCandidate, type FdEntry } from "./fdResults.js";
import { discoverFdExecutable, spawnFd, type FdExecutable } from "./fdExecutable.js";
import { compareCandidates, rankIndexedEntries } from "./WorkspaceFileIndex.js";
import type { WorkspaceFileIndexCache } from "./WorkspaceFileIndexCache.js";
import type { WorkspaceFileCandidateView } from "../../shared/model/workspaceFileModel.js";

const FD_TIMEOUT_MS = 7_000;

export interface WorkspaceFileSearchDependencies {
  discoverFd?: () => Promise<FdExecutable>;
  spawnFd?: (command: string, args: readonly string[]) => ChildProcess;
  timeoutMs?: number;
  onLegacyFd?: (fd: FdExecutable) => void;
  /**
   * The Host's shared workspace listings, read only by a query that asks for them
   * (`WorkspaceFileSearchOptions.useIndexCache`). Without it nothing is kept between queries:
   * every query runs fd, which suits a search made for a single lookup.
   */
  indexCache?: Pick<WorkspaceFileIndexCache, "getOrRefresh" | "requestRefresh">;
}

// [SPEC] One per Connection, holding only its current query's state: a shared instance would
// let one surface's keystroke cancel another's fd run. A query runs ephemeral fd scans against
// the displayed Session's cwd and retains no workspace path catalog. Listings that outlive a
// query belong to the Host's `indexCache`; `search` alone chooses between a listing and fd,
// and a query without `useIndexCache` neither reads nor starts one. @-mentions complete paths
// only and never inject file content.
export class WorkspaceFileSearch {
  readonly #discoverFd: () => Promise<FdExecutable>;
  readonly #spawnFd: (command: string, args: readonly string[]) => ChildProcess;
  readonly #timeoutMs: number;
  readonly #onLegacyFd: ((fd: FdExecutable) => void) | undefined;
  readonly #indexCache: WorkspaceFileSearchDependencies["indexCache"];
  #activeProcess: ChildProcess | undefined;
  #fdDiscovery: Promise<FdExecutable> | undefined;
  #legacyFdReported = false;
  #searchVersion = 0;

  constructor(dependencies: WorkspaceFileSearchDependencies = {}) {
    this.#discoverFd = dependencies.discoverFd ?? discoverFdExecutable;
    this.#spawnFd = dependencies.spawnFd ?? spawnFd;
    this.#timeoutMs = dependencies.timeoutMs ?? FD_TIMEOUT_MS;
    this.#onLegacyFd = dependencies.onLegacyFd;
    this.#indexCache = dependencies.indexCache;
  }

  async search(
    cwd: string,
    query: string,
    limit: number,
    boosts: ReadonlySet<string>,
    options: WorkspaceFileSearchOptions,
  ): Promise<WorkspaceFileCandidateView[]> {
    const version = ++this.#searchVersion;
    this.#activeProcess?.kill("SIGKILL");
    this.#activeProcess = undefined;

    const fd = await this.#resolvedFd();
    if (version !== this.#searchVersion) return [];
    if (!fd.supportsDirectoryMarkers && !this.#legacyFdReported) {
      this.#legacyFdReported = true;
      this.#onLegacyFd?.(fd);
    }

    const fileQuery: FileQuery = {
      fd,
      scope: resolveQueryScope(cwd, query, isDirectory),
      query,
      limit,
      boosts,
      options,
      // fd applies the unconditional rules itself; a conditional one depends on sibling files.
      isExcluded: (path) => isAlwaysExcluded(path) || isWorkspacePathExcluded(cwd, path, options.excludeRules),
      version,
    };
    const listingRequest = { fd, cwd, options };
    const listing = options.useIndexCache ? this.#indexCache?.getOrRefresh(listingRequest) : undefined;
    if (!listing) return this.#searchLiveFd(fileQuery);

    const ranked = await rankIndexedEntries(listing, {
      query,
      prefix: fileQuery.scope.displayPrefix,
      limit,
      boosts,
      isExcluded: fileQuery.isExcluded,
      cancelled: () => version !== this.#searchVersion,
    });
    if (!ranked) return [];
    if (ranked.length > 0 || !query.trim()) return ranked;
    // The listing may predate a file that was just created or moved, so fd answers this
    // query. Only when fd finds something is the listing behind; its owner then decides
    // whether to list again. A mistyped name finds nothing and costs no new listing.
    const found = await this.#searchLiveFd(fileQuery);
    if (found.length > 0 && version === this.#searchVersion) this.#indexCache?.requestRefresh(listingRequest);
    return found;
  }

  dispose(): void {
    this.#searchVersion++;
    this.#activeProcess?.kill("SIGKILL");
    this.#activeProcess = undefined;
  }

  /** Asks fd for this query alone, within the search's time limit. */
  async #searchLiveFd({ fd, scope, query, limit, boosts, options, isExcluded, version }: FileQuery): Promise<WorkspaceFileCandidateView[]> {
    const passes = buildFdArgumentPasses(scope, options, fd.supportsDirectoryMarkers);
    const deadline = Date.now() + this.#timeoutMs;
    const candidates = new Map<string, WorkspaceFileCandidateView>();
    const collect = (entries: readonly FdEntry[]): void => {
      for (const entry of entries) {
        const path = `${scope.displayPrefix}${entry.path}`;
        if (candidates.has(path) || isExcluded(path)) continue;
        const candidate = rankFileCandidate(path, query, boosts, entry.isDirectory);
        if (candidate) candidates.set(path, candidate);
      }
    };

    let fuzzy: FdEntry[];
    try {
      fuzzy = await this.#runFd(fd, passes.fuzzy, version, this.#timeoutMs);
    } catch (error) {
      throw error instanceof FdTimeoutError ? new Error(`Workspace path search timed out after ${this.#timeoutMs} ms.`) : error;
    }
    if (version !== this.#searchVersion) return [];
    collect(fuzzy);
    // A cut-off fuzzy run may have missed files whose names contain the query. The exact run
    // gets the time left; if it runs out, the fuzzy matches still stand.
    if (passes.exact && fuzzy.length >= MAX_FD_RESULTS) {
      try {
        const exact = await this.#runFd(fd, passes.exact, version, Math.max(deadline - Date.now(), 0));
        if (version !== this.#searchVersion) return [];
        collect(exact);
      } catch (error) {
        if (!(error instanceof FdTimeoutError)) throw error;
      }
    }
    return [...candidates.values()].sort(compareCandidates).slice(0, limit);
  }

  async #resolvedFd(): Promise<FdExecutable> {
    const discovery = this.#fdDiscovery ?? this.#discoverFd();
    this.#fdDiscovery = discovery;
    try {
      return await discovery;
    } catch (error) {
      if (this.#fdDiscovery === discovery) this.#fdDiscovery = undefined;
      throw error;
    }
  }

  async #runFd(fd: FdExecutable, args: readonly string[], version: number, timeoutMs: number): Promise<FdEntry[]> {
    return new Promise((resolvePromise, reject) => {
      const child = this.#spawnFd(fd.command, args);
      this.#activeProcess = child;
      const stdout: Buffer[] = [];
      let stderr = "";
      let settled = false;
      const finish = (action: () => void): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        action();
      };
      const timer = setTimeout(() => {
        if (this.#activeProcess === child) this.#activeProcess = undefined;
        if (version !== this.#searchVersion) finish(() => resolvePromise([]));
        else finish(() => reject(new FdTimeoutError()));
        child.kill("SIGKILL");
      }, timeoutMs);

      child.stdout?.on("data", (chunk: Buffer) => stdout.push(chunk));
      child.stderr?.setEncoding("utf8");
      child.stderr?.on("data", (chunk: string) => { stderr += chunk; });
      child.on("error", (error) => finish(() => reject(new Error(`Failed to start fd: ${error.message}`))));
      child.on("close", (code) => {
        if (this.#activeProcess === child) this.#activeProcess = undefined;
        if (version !== this.#searchVersion) {
          finish(() => resolvePromise([]));
          return;
        }
        if (code !== 0) {
          finish(() => reject(new Error(stderr.trim() || `fd exited with code ${code ?? "unknown"}.`)));
          return;
        }
        finish(() => resolvePromise(parseFdOutput(Buffer.concat(stdout).toString("utf8"))));
      });
    });
  }
}

class FdTimeoutError extends Error {}

/** One query's inputs, resolved once for whichever source answers it. */
interface FileQuery {
  fd: FdExecutable;
  scope: ScopedQuery;
  query: string;
  limit: number;
  boosts: ReadonlySet<string>;
  options: WorkspaceFileSearchOptions;
  isExcluded: (path: string) => boolean;
  /** `#searchVersion` when the query started; a different one means a newer query took over. */
  version: number;
}

/** Applies workspace `files.exclude` rules, including conditional sibling-file rules. */
export function isWorkspacePathExcluded(cwd: string, path: string, rules: readonly WorkspaceFileExcludeRule[]): boolean {
  return rules.some((rule) => {
    if (!matchesGlob(path, rule.pattern)) return false;
    if (!rule.when) return true;
    const name = basename(path, extname(path));
    const sibling = rule.when.replaceAll("$(basename)", name);
    return existsSync(resolve(cwd, dirname(path), sibling));
  });
}

function matchesGlob(path: string, pattern: string): boolean {
  const normalized = normalizeGlob(pattern);
  const options = { dot: true, nocase: process.platform === "win32", matchBase: !normalized.includes("/") };
  return minimatch(path, normalized, options) || minimatch(path, `${normalized.replace(/\/$/, "")}/**`, options);
}

function isAlwaysExcluded(path: string): boolean {
  return path === ".git" || path.startsWith(".git/") || path.includes("/.git/")
    || path === "node_modules" || path.startsWith("node_modules/") || path.includes("/node_modules/");
}

export function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}
