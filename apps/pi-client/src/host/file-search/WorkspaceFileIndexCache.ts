import type { ChildProcess } from "node:child_process";

import type { RuntimeLogger } from "../../core/diagnostics/RuntimeLogger.js";
import { buildFdIndexArguments, type WorkspaceFileSearchOptions } from "./fdArgs.js";
import { spawnFd, type FdExecutable } from "./fdExecutable.js";
import { buildWorkspaceFileIndex, type IndexedEntry } from "./WorkspaceFileIndex.js";

/** Budgets and timings of a Host's workspace listings. Both products use these values. */
export const WORKSPACE_FILE_INDEX_LIMITS = {
  /** A workspace with more searchable paths is not listed; its queries keep running fd. */
  maxEntriesPerIndex: 100_000,
  /** Paths kept over all listings; the least recently used listings go first. */
  maxRetainedEntries: 200_000,
  /** Workspaces tracked at once, including those with a listing under way or given up on. */
  maxIndexes: 16,
  /** Listings under way at once; another workspace waits for its next query. */
  maxConcurrentBuilds: 2,
  /** A listing older than this is listed again in the background while it keeps answering. */
  ttlMs: 60_000,
  buildTimeoutMs: 60_000,
  /** After a failed or oversized listing, the workspace is not listed again for this long. */
  retryMs: 5 * 60_000,
  /** A listing younger than this is not redone on request, so no query can make listings loop. */
  minRefreshIntervalMs: 10_000,
} as const;

export type WorkspaceFileIndexLimits = { readonly [Limit in keyof typeof WORKSPACE_FILE_INDEX_LIMITS]: number };

export interface WorkspaceFileIndexCacheDependencies {
  logger: Pick<RuntimeLogger, "error">;
  spawnFd?: (command: string, args: readonly string[]) => ChildProcess;
  now?: () => number;
  limits?: Partial<WorkspaceFileIndexLimits>;
}

/** What identifies a listing: the fd run that produces it. A query's text is no part of it. */
export interface WorkspaceFileIndexRequest {
  fd: FdExecutable;
  cwd: string;
  options: WorkspaceFileSearchOptions;
}

interface CachedIndex {
  /** Never changed once published; a newer listing replaces it whole. */
  snapshot: { readonly entries: readonly IndexedEntry[]; readonly builtAt: number } | undefined;
  /** Stops the listing under way. Only eviction and disposal use it, never a query. */
  build: AbortController | undefined;
  /** No listing starts before this time. */
  retryAt: number;
}

/**
 * The workspace listings of one Host, shared by every Connection so that a workspace open in
 * the sidebar and several Session Tabs is listed, and held in memory, once.
 *
 * [SPEC] Everything that outlives a query lives here: the listings, the fd runs that make
 * them, their ages and retry times, and the limits on their number. Callers pass a request
 * and read what comes back; they keep no flag or timer of their own about a listing.
 *
 * A listing is all searchable paths of a working directory under one search configuration,
 * kept in memory only. It is made on the first query, answers later ones at once, and is
 * redone in the background when a query finds it stale, so a file created since can be
 * missing from it for a while. Nothing watches the file system or runs without a query.
 */
export class WorkspaceFileIndexCache {
  readonly #logger: Pick<RuntimeLogger, "error">;
  readonly #spawnFd: (command: string, args: readonly string[]) => ChildProcess;
  readonly #now: () => number;
  readonly #limits: WorkspaceFileIndexLimits;
  /** Least recently used first. */
  readonly #indexes = new Map<string, CachedIndex>();
  #activeBuilds = 0;
  #disposed = false;

  constructor(dependencies: WorkspaceFileIndexCacheDependencies) {
    this.#logger = dependencies.logger;
    this.#spawnFd = dependencies.spawnFd ?? spawnFd;
    this.#now = dependencies.now ?? Date.now;
    this.#limits = { ...WORKSPACE_FILE_INDEX_LIMITS, ...dependencies.limits };
  }

  /**
   * The workspace's listing, or undefined while there is none to answer from. A missing or
   * stale listing is started here, in the background; the caller searches another way now.
   */
  getOrRefresh(request: WorkspaceFileIndexRequest): readonly IndexedEntry[] | undefined {
    const { key, args } = this.#identify(request);
    const index = this.#indexes.get(key);
    if (index) {
      this.#indexes.delete(key);
      this.#indexes.set(key, index);
    }
    this.#refresh(key, request.fd, args, this.#limits.ttlMs);
    return this.#indexes.get(key)?.snapshot?.entries;
  }

  /**
   * Says the listing was found to lack a path that exists. Whether that starts a new listing
   * is decided here, by the same rules as any other, and never sooner than
   * `minRefreshIntervalMs` after the last one.
   */
  requestRefresh(request: WorkspaceFileIndexRequest): void {
    const { key, args } = this.#identify(request);
    this.#refresh(key, request.fd, args, this.#limits.minRefreshIntervalMs);
  }

  /** Stops every listing under way and drops all listings. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const index of this.#indexes.values()) index.build?.abort();
    this.#indexes.clear();
  }

  #identify(request: WorkspaceFileIndexRequest): { key: string; args: string[] } {
    // A Connection stops its own queries before the Host disposes this cache. A call that
    // still arrives shows a wrong shutdown order, which an empty answer would hide.
    if (this.#disposed) throw new Error("The workspace file index cache was used after its Host disposed it.");
    const args = buildFdIndexArguments(request.cwd, request.options, request.fd.supportsDirectoryMarkers);
    return { key: JSON.stringify([request.fd.command, args]), args };
  }

  #refresh(key: string, fd: FdExecutable, args: readonly string[], minimumAgeMs: number): void {
    const existing = this.#indexes.get(key);
    const now = this.#now();
    if (existing?.build || (existing && now < existing.retryAt)) return;
    if (existing?.snapshot && now - existing.snapshot.builtAt < minimumAgeMs) return;
    // No queue: a workspace that finds every slot taken asks again with its next query.
    if (this.#activeBuilds >= this.#limits.maxConcurrentBuilds) return;

    const index = existing ?? this.#track(key);
    const build = new AbortController();
    index.build = build;
    this.#activeBuilds++;
    const owned = (): boolean => !this.#disposed && this.#indexes.get(key) === index && index.build === build;
    void buildWorkspaceFileIndex({
      list: () => this.#spawnFd(fd.command, args),
      // A listing that could never be kept is not read to its end.
      maxEntries: Math.min(this.#limits.maxEntriesPerIndex, this.#limits.maxRetainedEntries),
      timeoutMs: this.#limits.buildTimeoutMs,
      signal: build.signal,
    }).then((result) => {
      // An evicted or disposed listing's fd run can still end here; it must not come back.
      if (!owned()) return;
      if (result.status === "ready") {
        this.#publish(index, result.entries);
        return;
      }
      index.retryAt = this.#now() + this.#limits.retryMs;
      // A failed listing does not discard one that still answers; an outgrown one is wrong.
      if (result.reason === "too-large") index.snapshot = undefined;
    }).catch((error: unknown) => {
      if (build.signal.aborted) return;
      // The error's text can hold a path or fd's arguments, so only its kind is reported.
      this.#logger.error(`Workspace file listing failed unexpectedly (${errorKind(error)}).`);
      if (owned()) index.retryAt = this.#now() + this.#limits.retryMs;
    }).finally(() => {
      // fd has exited by now, also after an abort, so the slot is free only once it is gone.
      this.#activeBuilds--;
      if (index.build === build) index.build = undefined;
    });
  }

  #track(key: string): CachedIndex {
    // Entries without a listing hold no paths, so only this count keeps them from piling up.
    for (const [oldKey, old] of this.#indexes) {
      if (this.#indexes.size < this.#limits.maxIndexes) break;
      this.#evict(oldKey, old);
    }
    const index: CachedIndex = { snapshot: undefined, build: undefined, retryAt: 0 };
    this.#indexes.set(key, index);
    return index;
  }

  /**
   * Keeps a finished listing, making room among the others only now that it is known to fit:
   * a listing that turns out too large has cost no other workspace its own.
   */
  #publish(index: CachedIndex, entries: readonly IndexedEntry[]): void {
    let retained = entries.length;
    for (const other of this.#indexes.values()) {
      if (other !== index) retained += other.snapshot?.entries.length ?? 0;
    }
    for (const [otherKey, other] of this.#indexes) {
      if (retained <= this.#limits.maxRetainedEntries) break;
      if (other === index || !other.snapshot) continue;
      retained -= other.snapshot.entries.length;
      this.#evict(otherKey, other);
    }
    index.snapshot = { entries, builtAt: this.#now() };
  }

  #evict(key: string, index: CachedIndex): void {
    index.build?.abort();
    this.#indexes.delete(key);
  }
}

function errorKind(error: unknown): string {
  if (!(error instanceof Error)) return typeof error;
  const code: unknown = (error as NodeJS.ErrnoException).code;
  return typeof code === "string" ? `${error.name} ${code}` : error.name;
}
