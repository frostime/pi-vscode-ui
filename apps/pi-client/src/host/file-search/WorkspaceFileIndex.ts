import type { ChildProcess } from "node:child_process";
import { StringDecoder } from "node:string_decoder";

import type { WorkspaceFileCandidateView } from "../../shared/model/workspaceFileModel.js";
import { parseFdEntry, pathLengthPenalty, rankFileCandidate, type FdEntry } from "./fdResults.js";

// [SPEC] This module keeps nothing between calls. Listings that outlive a query belong to
// `WorkspaceFileIndexCache` alone, so that one owner decides how many there are, how long
// they live and when their fd runs stop.

export interface IndexedEntry extends FdEntry {
  lowerPath: string;
}

export type WorkspaceFileIndexBuild =
  | { status: "ready"; entries: readonly IndexedEntry[] }
  | { status: "unavailable"; reason: "too-large" | "timeout" | "fd-error" };

export interface WorkspaceFileIndexBuildRequest {
  /** Starts fd listing every searchable path, NUL-separated. */
  list: () => ChildProcess;
  /** A workspace with more paths is not listed: fd is stopped as soon as it prints one more. */
  maxEntries: number;
  timeoutMs: number;
  /** Stops fd. The build then rejects with the signal's reason, an `AbortError` by default. */
  signal: AbortSignal;
}

function abortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error ? signal.reason : new DOMException("The workspace file listing was stopped.", "AbortError");
}

/**
 * Lists one workspace with fd. The output is decoded and split as it arrives, so neither the
 * whole output nor a second copy of it is ever held, and no long parse runs when fd exits.
 *
 * It settles only after fd has exited, also when the listing was stopped early: whoever limits
 * the number of running listings can then count on the process being gone.
 */
export function buildWorkspaceFileIndex(request: WorkspaceFileIndexBuildRequest): Promise<WorkspaceFileIndexBuild> {
  const { signal } = request;
  if (signal.aborted) return Promise.reject(abortReason(signal));

  return new Promise((resolvePromise, reject) => {
    const child = request.list();
    const entries: IndexedEntry[] = [];
    const decoder = new StringDecoder("utf8");
    /** The start of a path whose end has not arrived yet. */
    let remainder = "";
    let stopped: "aborted" | "too-large" | "timeout" | undefined;
    let settled = false;

    const stop = (reason: NonNullable<typeof stopped>): void => {
      if (stopped || settled) return;
      stopped = reason;
      child.kill("SIGKILL");
    };
    const add = (rawPath: string): void => {
      const entry = parseFdEntry(rawPath);
      if (!entry) return;
      if (entries.length >= request.maxEntries) {
        stop("too-large");
        return;
      }
      const lowerPath = entry.path.toLowerCase();
      // A path without capitals is kept once, not twice.
      entries.push({ ...entry, lowerPath: lowerPath === entry.path ? entry.path : lowerPath });
    };
    const finish = (exit: number | null | "not-started"): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      if (stopped === "aborted") reject(abortReason(signal));
      else if (stopped) resolvePromise({ status: "unavailable", reason: stopped });
      else if (exit !== 0) resolvePromise({ status: "unavailable", reason: "fd-error" });
      else resolvePromise({ status: "ready", entries });
    };
    const abort = (): void => stop("aborted");
    const timer = setTimeout(() => stop("timeout"), request.timeoutMs);
    signal.addEventListener("abort", abort, { once: true });

    child.stdout?.on("data", (chunk: Buffer) => {
      if (stopped) return;
      const text = remainder + decoder.write(chunk);
      let start = 0;
      for (let end = text.indexOf("\0"); end >= 0 && !stopped; end = text.indexOf("\0", start)) {
        add(text.slice(start, end));
        start = end + 1;
      }
      remainder = text.slice(start);
    });
    child.stderr?.resume();
    // fd that did not start has no exit to wait for.
    child.on("error", () => finish("not-started"));
    // `close` follows the end of fd's output, so every path has been read by now.
    child.on("close", (code) => {
      if (!stopped && code === 0) add(remainder + decoder.end());
      finish(code);
    });
  });
}

export interface IndexedQuery {
  query: string;
  /**
   * The query's directory part, which limits the search to that directory as it does for fd.
   * It is the query's own spelling, which a case-insensitive file system accepts in any case,
   * while a listing holds the names on disk; the two are compared without regard to case.
   */
  prefix: string;
  limit: number;
  boosts: ReadonlySet<string>;
  /**
   * Paths this query must not offer although the listing holds them. It may read the file
   * system, so it is asked only about a path that would otherwise enter the result.
   */
  isExcluded: (path: string) => boolean;
  /** Ends the work early, with no result, when a newer query has arrived. */
  cancelled?: () => boolean;
}

/** Entries matched between yields to the event loop, which keeps typing responsive. */
const RANK_BATCH = 5_000;

/**
 * The best `limit` listing entries for a query, ranked as fd results are: the same entries,
 * in the same order, as ranking every entry that is not excluded and keeping the first
 * `limit`. A large listing is ranked in batches.
 */
export async function rankIndexedEntries(
  entries: readonly IndexedEntry[],
  { query, prefix, limit, boosts, isExcluded, cancelled = () => false }: IndexedQuery,
): Promise<WorkspaceFileCandidateView[] | undefined> {
  const needle = query.trim().replaceAll("\\", "/").toLowerCase();
  const lowerPrefix = prefix.toLowerCase();
  const top: WorkspaceFileCandidateView[] = [];
  for (let index = 0; index < entries.length; index++) {
    if (index > 0 && index % RANK_BATCH === 0) {
      await new Promise<void>((resolve) => setImmediate(resolve));
      if (cancelled()) return undefined;
    }
    const entry = entries[index]!;
    if (lowerPrefix && !entry.lowerPath.startsWith(lowerPrefix)) continue;
    // Every candidate contains the query's characters in order; most paths fail this cheaply.
    if (needle && !containsInOrder(entry.lowerPath, needle)) continue;
    // Without a query, `rankFileCandidate` gives every path the same score less
    // `pathLengthPenalty`, and a boost only adds to it. An unboosted path with a larger
    // penalty than a full list's last entry therefore scores below that entry, whether or
    // not the entry is boosted, and cannot enter the list: it is skipped without being ranked.
    if (!needle && top.length >= limit && !boosts.has(entry.path) && pathLengthPenalty(entry.path) > pathLengthPenalty(top.at(-1)?.path ?? "")) continue;
    const candidate = rankFileCandidate(entry.path, query, boosts, entry.isDirectory);
    if (!candidate) continue;
    const last = top.at(-1);
    if (top.length >= limit && last && compareCandidates(candidate, last) >= 0) continue;
    // `top` holds only paths that are not excluded, so a path that fails to enter it here
    // would fail whatever this answers, and the result is the same as excluding first.
    if (isExcluded(candidate.path)) continue;
    const at = top.findIndex((kept) => compareCandidates(candidate, kept) < 0);
    top.splice(at < 0 ? top.length : at, 0, candidate);
    if (top.length > limit) top.pop();
  }
  return top;
}

export function compareCandidates(left: WorkspaceFileCandidateView, right: WorkspaceFileCandidateView): number {
  return right.score - left.score || left.path.localeCompare(right.path);
}

function containsInOrder(value: string, needle: string): boolean {
  let position = 0;
  for (const character of needle) {
    position = value.indexOf(character, position);
    if (position < 0) return false;
    position++;
  }
  return true;
}
