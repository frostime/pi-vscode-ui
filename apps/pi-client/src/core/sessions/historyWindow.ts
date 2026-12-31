import { open } from "node:fs/promises";

import type { RpcSessionEntry } from "@frostime/pi-rpc";

/** Above this size a session file is not loaded in full automatically. */
export const FULL_HISTORY_LOAD_BYTES = 8 * 1024 * 1024;
const READ_CHUNK_BYTES = 1024 * 1024;

/**
 * The `get_entries` cursor whose following entries lie in the last `budgetBytes` of Pi's
 * session file: the first whole entry there, found by reading forward from that point.
 * Nothing before it is read, so an entry of any size costs at most the budget in reads
 * and memory. It bounds what a recent preview may ask Pi for; it says nothing about which
 * branch is current, which only Pi's leaf decides (`findPreviewStart`). `null` means the
 * whole file fits, or no whole entry lies within the budget.
 *
 * Pi appends entries and never rewrites them, so lines read here keep their ids; a line
 * still being written at the end is skipped.
 */
export async function findPreviewCursor(sessionFile: string, budgetBytes: number): Promise<string | null> {
  const handle = await open(sessionFile, "r");
  try {
    const { size } = await handle.stat();
    let position = size - budgetBytes;
    if (position <= 0) return null;

    /** The pieces of the line being read; joined only once it ends. */
    let line: Buffer[] = [];
    // The budget almost always starts inside a line, whose beginning is out of reach.
    let whole = false;
    while (position < size) {
      const buffer = Buffer.alloc(Math.min(READ_CHUNK_BYTES, size - position));
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, position);
      if (bytesRead === 0) return null;
      position += bytesRead;
      const chunk = buffer.subarray(0, bytesRead);

      let start = 0;
      for (let end = chunk.indexOf(0x0a); end >= 0; end = chunk.indexOf(0x0a, start)) {
        const id = whole ? entryId(Buffer.concat([...line, chunk.subarray(start, end)])) : null;
        if (id) return id;
        whole = true;
        line = [];
        start = end + 1;
      }
      if (whole) line.push(chunk.subarray(start));
    }
    return null;
  } finally {
    await handle.close();
  }
}

/**
 * Where a recent preview starts: the most recent user message on the current branch,
 * found by walking `parentId` back from Pi's leaf through the entries Pi returned after
 * the cursor. `null` when that walk leaves those entries before reaching one, so no
 * prompt of the current branch lies within the budget. Entries of other branches, and a
 * newer compaction on an abandoned one, never decide the start.
 */
export function findPreviewStart(entries: readonly RpcSessionEntry[], leafId: string | null): string | null {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const seen = new Set<string>();
  for (let id = leafId; id !== null && !seen.has(id); ) {
    seen.add(id);
    const entry = byId.get(id);
    if (!entry) return null;
    if (isUserMessage(entry)) return entry.id;
    id = entry.parentId;
  }
  return null;
}

function isUserMessage(entry: RpcSessionEntry): boolean {
  const message = (entry as { message?: unknown }).message;
  return entry.type === "message" && isRecord(message) && message.role === "user";
}

function entryId(raw: Buffer): string | null {
  if (raw.length === 0) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw.toString("utf8"));
  } catch {
    return null;
  }
  // The session header is not an entry; Pi's `get_entries` does not know its id.
  if (!isRecord(value) || typeof value.id !== "string" || value.type === "session") return null;
  return value.id;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
