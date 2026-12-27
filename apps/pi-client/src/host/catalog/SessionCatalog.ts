import { open, readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, isAbsolute, join, normalize, resolve } from "node:path";

import { loadPiSettings, resolvePiAgentDirectory } from "../../core/_shared/pi-settings/loadPiSettings.js";
import { runtimeCompatibilityProfile, type RuntimeCompatibility } from "../../core/configuration/runtimeCompatibility.js";
import {
  findSessionWorkingDirectory,
  type SessionWorkingDirectory,
} from "../sessions/SessionWorkingDirectories.js";
import {
  scanSessionFilesWithRipgrep,
  SESSION_HEADER_BYTES,
  sessionPathKey,
  type ScannedSessionFile,
  type SessionFileScanResult,
} from "./SessionFileScanner.js";

export interface PiSessionCatalogEntry {
  path: string;
  cwd: string;
  title: string;
  /** Pi’s stored name, without the preview or filename fallback used by title. */
  storedName?: string | undefined;
  updatedAt: number;
  sessionId?: string;
  preview?: string;
}

type SessionRootResolver = (cwd: string, piArguments: string[], compatibility: RuntimeCompatibility) => Promise<string[]>;
type SessionFileScanner = (roots: readonly string[]) => Promise<SessionFileScanResult>;

const MAX_FILES = 2_000;
const TAIL_BYTES = 384 * 1024;

export async function discoverPiSessions(
  directories: readonly SessionWorkingDirectory[],
  piArguments: string[],
  compatibility: RuntimeCompatibility = "pi",
  resolveRoots: SessionRootResolver = resolveSessionRoots,
  scanFiles: SessionFileScanner = scanSessionFilesWithRipgrep,
): Promise<PiSessionCatalogEntry[]> {
  const rootsByDirectory = await Promise.all(directories.map((directory) => resolveRoots(directory.cwd, piArguments, compatibility)));
  const roots = prioritizeSessionRoots(directories, rootsByDirectory);
  const fastScanPromise = Promise.resolve()
    .then(() => scanFiles(roots))
    .catch((): SessionFileScanResult => ({ complete: false }));
  const paths = await findJsonlFiles(roots, MAX_FILES);
  const fastScan = await fastScanPromise;
  const entries = fastScan.complete
    ? await mapConcurrent(paths, 12, (path) => readFastOrFallbackMetadata(path, fastScan.sessions.get(sessionPathKey(path))))
    : await mapConcurrent(paths, 12, readPiSessionMetadata);
  return entries
    .filter((entry): entry is PiSessionCatalogEntry => Boolean(entry && findSessionWorkingDirectory(directories, entry.cwd)));
}

export function prioritizeSessionRoots(
  directories: readonly SessionWorkingDirectory[],
  rootsByDirectory: readonly (readonly string[])[],
): string[] {
  const roots: Array<{ path: string; owners: Set<number>; ownerIsCurrent: boolean }> = [];
  for (const [directoryIndex, directoryRoots] of rootsByDirectory.entries()) {
    for (const path of directoryRoots) {
      const existing = roots.find((root) => samePath(root.path, path));
      if (existing) existing.owners.add(directoryIndex);
      else roots.push({ path, owners: new Set([directoryIndex]), ownerIsCurrent: directories[directoryIndex]?.isCurrent === true });
    }
  }

  const linkedExclusive = roots.filter((root) => root.owners.size === 1 && !root.ownerIsCurrent);
  const currentExclusive = roots.filter((root) => root.owners.size === 1 && root.ownerIsCurrent);
  const shared = roots.filter((root) => root.owners.size > 1);
  return [...linkedExclusive, ...currentExclusive, ...shared].map((root) => root.path);
}

/** A pending Fork may already appear on disk, before the Registry can claim it.
 * Read its parent at admission only; private snapshot paths never enter the catalog. */
export async function readSessionParent(path: string): Promise<string | undefined> {
  const handle = await open(path, "r");
  try {
    const head = Buffer.alloc(SESSION_HEADER_BYTES);
    const { bytesRead } = await handle.read(head, 0, head.length, 0);
    const header = firstJsonLine(head.toString("utf8", 0, bytesRead));
    if (!header || header.type !== "session") throw new Error("Unable to verify the session header while a Fork is in progress.");
    return typeof header.parentSession === "string" ? header.parentSession : undefined;
  } finally {
    await handle.close();
  }
}

export async function readPiSessionMetadata(path: string): Promise<PiSessionCatalogEntry | undefined> {
  let fileStat;
  try {
    fileStat = await stat(path);
    if (!fileStat.isFile()) return undefined;
  } catch {
    return undefined;
  }

  const handle = await open(path, "r");
  try {
    const headLength = Math.min(SESSION_HEADER_BYTES, fileStat.size);
    const head = Buffer.alloc(headLength);
    await handle.read(head, 0, headLength, 0);
    const headText = head.toString("utf8");
    const header = firstJsonLine(headText);
    if (!header || header.type !== "session" || typeof header.cwd !== "string") return undefined;

    const tailLength = Math.min(TAIL_BYTES, fileStat.size);
    const tailOffset = Math.max(0, fileStat.size - tailLength);
    const tail = Buffer.alloc(tailLength);
    await handle.read(tail, 0, tailLength, tailOffset);
    const tailText = tail.toString("utf8");

    // Prefer the session_info with the greatest file offset across head and tail
    // windows so early auto-names and late renames both resolve (Pi latest-wins).
    const name = latestSessionName([
      latestSessionInfoInText(headText, 0),
      latestSessionInfoInText(tailText, tailOffset),
    ]);

    let preview: string | undefined;
    for (const line of parseJsonLines(tailText)) {
      const text = userMessagePreview(line);
      if (text) preview = text;
    }

    return {
      path: resolve(path),
      cwd: resolve(expandHome(header.cwd)),
      title: name ?? preview ?? basename(path, ".jsonl"),
      storedName: name,
      updatedAt: fileStat.mtimeMs,
      ...(typeof header.id === "string" ? { sessionId: header.id } : {}),
      ...(preview ? { preview } : {}),
    };
  } finally {
    await handle.close();
  }
}

async function readFastOrFallbackMetadata(
  path: string,
  scanned: ScannedSessionFile | undefined,
): Promise<PiSessionCatalogEntry | undefined> {
  if (!scanned?.sessionInfo) return readPiSessionMetadata(path);

  let fileStat;
  try {
    fileStat = await stat(path);
    if (!fileStat.isFile()) return undefined;
  } catch {
    return undefined;
  }
  // A live session may append a rename after rg finishes. Its changed size invalidates the fast result.
  if (fileStat.size !== scanned.bytesScanned) return readPiSessionMetadata(path);

  const name = scanned.sessionInfo.name;
  if (!name) {
    const fallback = await readPiSessionMetadata(path);
    if (!fallback) return undefined;
    return { ...fallback, title: fallback.preview ?? basename(path, ".jsonl"), storedName: undefined };
  }

  return {
    path: resolve(path),
    cwd: resolve(expandHome(scanned.cwd)),
    title: name,
    storedName: name,
    updatedAt: fileStat.mtimeMs,
    ...(scanned.sessionId !== undefined ? { sessionId: scanned.sessionId } : {}),
  };
}

export async function resolveSessionRoots(
  cwd: string,
  piArguments: string[],
  compatibility: RuntimeCompatibility = "pi",
): Promise<string[]> {
  const cli = sessionDirArgument(piArguments);
  if (cli) return [resolveSessionDir(cli, cwd)];

  const profile = runtimeCompatibilityProfile(compatibility);
  if (!profile.usesPiSettings) return [profile.defaultSessionRoot()];

  const environmentDir = process.env.PI_CODING_AGENT_SESSION_DIR;
  if (environmentDir) return [resolveSessionDir(environmentDir, cwd)];

  const settings = await loadPiSettings(cwd, { piArguments });
  // Pi reads project sessionDir before trust resolution so it can locate sessions.
  const configuredDir = sessionDirSetting(settings.project) ?? sessionDirSetting(settings.global);
  if (configuredDir) return [resolveSessionDir(configuredDir, cwd)];

  // Match Pi SessionManager's internal getDefaultSessionDirPath without importing
  // its SDK or creating directories. Never widen this to the global sessions root.
  const encodedCwd = `--${resolve(cwd).replace(/^[/\\]/, "").replace(/[/\\:]/g, "-")}--`;
  return [join(resolvePiAgentDirectory(cwd), "sessions", encodedCwd)];
}

async function findJsonlFiles(roots: string[], limit: number): Promise<string[]> {
  const files: string[] = [];
  const queue = [...roots];
  const seen = new Set<string>();
  while (queue.length && files.length < limit) {
    const current = queue.shift()!;
    if (seen.has(current)) continue;
    seen.add(current);
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) queue.push(path);
      else if (entry.isFile() && entry.name.endsWith(".jsonl")) files.push(path);
      if (files.length >= limit) break;
    }
  }
  return files;
}

function sessionDirSetting(settings: Readonly<Record<string, unknown>>): string | undefined {
  return typeof settings.sessionDir === "string" && settings.sessionDir.trim()
    ? settings.sessionDir.trim()
    : undefined;
}

function sessionDirArgument(args: string[]): string | undefined {
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index];
    if (value === "--session-dir") return args[index + 1];
    if (value?.startsWith("--session-dir=")) return value.slice("--session-dir=".length);
  }
  return undefined;
}

function resolveSessionDir(value: string, relativeTo: string): string {
  const expanded = expandHome(value);
  return isAbsolute(expanded) ? expanded : resolve(relativeTo, expanded);
}

function expandHome(value: string): string {
  if (value === "~") return homedir();
  if (value.startsWith("~/") || value.startsWith("~\\")) return join(homedir(), value.slice(2));
  return value;
}

function firstJsonLine(text: string): Record<string, unknown> | undefined {
  return parseJsonLines(text).find((line) => line.type === "session");
}

function parseJsonLines(text: string): Record<string, unknown>[] {
  const result: Record<string, unknown>[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line.startsWith("{")) continue;
    try {
      const value = JSON.parse(line) as unknown;
      if (typeof value === "object" && value !== null && !Array.isArray(value)) result.push(value as Record<string, unknown>);
    } catch {
      // A tail read may start in the middle of a JSONL record.
    }
  }
  return result;
}

/** Latest session_info in a file window; empty/missing name clears the title (Pi getSessionName). */
function latestSessionInfoInText(
  text: string,
  baseOffset: number,
): { fileOffset: number; name: string | undefined } | undefined {
  let latest: { fileOffset: number; name: string | undefined } | undefined;
  // Walk complete lines; track UTF-8 byte offsets so head/tail candidates compare in file order.
  let bytePos = 0;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("{")) {
      try {
        const value = JSON.parse(line) as unknown;
        if (typeof value === "object" && value !== null && !Array.isArray(value)) {
          const entry = value as Record<string, unknown>;
          if (entry.type === "session_info") {
            const rawName = entry.name;
            const name = typeof rawName === "string" && rawName.trim() ? rawName.trim() : undefined;
            latest = { fileOffset: baseOffset + bytePos, name };
          }
        }
      } catch {
        // Partial line at a window boundary.
      }
    }
    bytePos += Buffer.byteLength(raw, "utf8") + 1; // +1 for the split '\n' (final segment's extra 1 is harmless)
  }
  return latest;
}

function latestSessionName(
  candidates: Array<{ fileOffset: number; name: string | undefined } | undefined>,
): string | undefined {
  let best: { fileOffset: number; name: string | undefined } | undefined;
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (!best || candidate.fileOffset >= best.fileOffset) best = candidate;
  }
  return best?.name;
}

function userMessagePreview(entry: Record<string, unknown>): string | undefined {
  if (entry.type !== "message") return undefined;
  const message = record(entry.message);
  if (message?.role !== "user") return undefined;
  const content = message.content;
  const text = typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.map((block) => record(block)?.type === "text" ? record(block)?.text : undefined).find((item) => typeof item === "string")
      : undefined;
  return typeof text === "string" && text.trim() ? compact(text) : undefined;
}

function compact(value: string): string {
  const text = value.replace(/\s+/g, " ").trim();
  return text.length > 100 ? `${text.slice(0, 97)}…` : text;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export function samePath(left: string, right: string): boolean {
  const a = normalize(resolve(left));
  const b = normalize(resolve(right));
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
}

async function mapConcurrent<T, R>(items: T[], concurrency: number, map: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await map(items[index]!);
    }
  }));
  return results;
}
