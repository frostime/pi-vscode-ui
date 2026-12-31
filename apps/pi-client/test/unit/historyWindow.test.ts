import type * as fsPromises from "node:fs/promises";
import { appendFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { RpcSessionEntry } from "@frostime/pi-rpc";
import { afterEach, describe, expect, it, vi } from "vitest";

import { findPreviewCursor, findPreviewStart } from "../../src/core/sessions/historyWindow.js";
import { SessionEntryPathError, SessionEntryState } from "../../src/core/sessions/SessionEntryState.js";

/** Bytes and calls that reached the file system, to hold the reader to its budget. */
const reads = { bytes: 0, calls: 0 };
vi.mock("node:fs/promises", async (importOriginal) => {
  const original = await importOriginal<typeof fsPromises>();
  return {
    ...original,
    open: async (...args: Parameters<typeof original.open>) => {
      const handle = await original.open(...args);
      const read = handle.read.bind(handle) as (...parameters: unknown[]) => Promise<{ bytesRead: number }>;
      handle.read = (async (...parameters: unknown[]) => {
        const result = await read(...parameters);
        reads.bytes += result.bytesRead;
        reads.calls += 1;
        return result;
      }) as typeof handle.read;
      return handle;
    },
  };
});

const dirs: string[] = [];
afterEach(async () => {
  Object.assign(reads, { bytes: 0, calls: 0 });
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function sessionFile(lines: string[]): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "frostpi-history-window-"));
  dirs.push(dir);
  const file = join(dir, "session.jsonl");
  await writeFile(file, lines.map((line) => `${line}\n`).join(""));
  return file;
}

function line(id: string, padding = 0): string {
  return JSON.stringify({ type: "message", id, parentId: null, message: { role: "user", content: "x".repeat(padding) } });
}

const HEADER = JSON.stringify({ type: "session", version: 3, id: "header" });

function entry(id: string, parentId: string | null, kind: "user" | "assistant" | "compaction" = "assistant"): RpcSessionEntry {
  return kind === "compaction"
    ? { type: "compaction", id, parentId, timestamp: "", summary: "", firstKeptEntryId: id, tokensBefore: 1 }
    : { type: "message", id, parentId, timestamp: "", message: { role: kind, content: id } };
}

describe("findPreviewCursor", () => {
  const MIB = 1024 * 1024;
  const lineBytes = line("a", 80).length + 1;

  it("returns the first whole entry of the part of the file that fits the budget", async () => {
    const file = await sessionFile([HEADER, line("a", 80), line("b", 80), line("c", 80), line("d", 80)]);
    // One byte before `c` is the newline that ends `b`, so `c` is known to be whole.
    expect(await findPreviewCursor(file, 2 * lineBytes + 1)).toBe("c");
    // Starting inside `b` leaves its beginning, and so its id, out of reach.
    expect(await findPreviewCursor(file, 3 * lineBytes - 1)).toBe("c");
    expect(await findPreviewCursor(file, 3 * lineBytes + 1)).toBe("b");
  });

  it("passes over lines that are no entry", async () => {
    const file = await sessionFile([HEADER, line("a", 80), "", "not json", HEADER, line("c", 80), line("d", 80)]);
    expect(await findPreviewCursor(file, 2 * lineBytes + HEADER.length + 12)).toBe("c");
  });

  it("finds nothing when the whole file fits or no whole entry lies within the budget", async () => {
    expect(await findPreviewCursor(await sessionFile([HEADER, line("a")]), 10_000)).toBeNull();
    expect(await findPreviewCursor(await sessionFile([HEADER, line("a"), line("huge", 500)]), 250)).toBeNull();
  });

  it("reads no more than the budget when one entry is larger than it", async () => {
    // A legal message: one pasted image may take more than the budget once encoded.
    const file = await sessionFile([HEADER, line("a"), line("image", 12 * MIB)]);
    expect(await findPreviewCursor(file, 8 * MIB)).toBeNull();
    expect(reads.bytes).toBeLessThanOrEqual(8 * MIB);
  });

  it("finds the entries after one that is larger than the budget", async () => {
    const file = await sessionFile([HEADER, line("image", 12 * MIB), line("b"), line("c")]);
    expect(await findPreviewCursor(file, 8 * MIB)).toBe("b");
    expect(reads.bytes).toBeLessThanOrEqual(8 * MIB);
  });

  it("joins an entry that continues over several reads", async () => {
    const long = line("long", 2.5 * MIB);
    const file = await sessionFile([HEADER, line("a", 80), long, line("z", 80)]);
    expect(await findPreviewCursor(file, long.length + 1 + lineBytes + 1)).toBe("long");
    expect(reads.calls).toBeGreaterThan(2);
  });

  it("joins a character split between two reads", async () => {
    const wide = JSON.stringify({ type: "message", id: "wide-é", parentId: null, message: { role: "user", content: "é".repeat(MIB) } });
    const tail = line("z", 80);
    const budget = Buffer.byteLength(wide) + 1 + tail.length + 1;
    // One of two adjacent starts puts the read boundary inside a two-byte character.
    for (const extra of [1, 2]) {
      const file = await sessionFile([HEADER, line("a", 80), wide, tail]);
      expect(await findPreviewCursor(file, budget + extra)).toBe("wide-é");
    }
  });

  it("does not take a line still being written for an entry", async () => {
    const file = await sessionFile([HEADER, line("a", 200)]);
    await appendFile(file, line("partial", 80).slice(0, -5));
    expect(await findPreviewCursor(file, 150)).toBeNull();
  });
});

describe("findPreviewStart", () => {
  it("starts at the latest prompt of the current branch, found from Pi's leaf", () => {
    const entries = [entry("u1", null, "user"), entry("a1", "u1"), entry("u2", "a1", "user"), entry("a2", "u2"), entry("t", "a2")];
    expect(findPreviewStart(entries, "t")).toBe("u2");
    expect(findPreviewStart(entries, "u2")).toBe("u2");
  });

  it("ignores a newer compaction and prompt on an abandoned branch", () => {
    // A → B ┬→ C → D → compaction K     abandoned
    //       └→ X → Y                    current, leaf Y; append order A B C D K X Y
    const suffix = [entry("C", "B", "user"), entry("D", "C"), entry("K", "D", "compaction"), entry("X", "B", "user"), entry("Y", "X")];
    expect(findPreviewStart(suffix, "Y")).toBe("X");
    // Without a prompt of its own after B, the current branch has no start in the suffix.
    const noPrompt = [entry("C", "B", "user"), entry("D", "C"), entry("K", "D", "compaction"), entry("X", "B"), entry("Y", "X")];
    expect(findPreviewStart(noPrompt, "Y")).toBeNull();
  });

  it("finds nothing for an empty branch or a leaf outside the entries", () => {
    expect(findPreviewStart([], null)).toBeNull();
    expect(findPreviewStart([entry("u", null, "user")], "elsewhere")).toBeNull();
  });
});

describe("a recent preview's active path", () => {
  it("starts at the preview's start and requires every entry from there to the leaf", () => {
    const state = new SessionEntryState();
    const entries = [entry("a", "outside"), entry("u", "a", "user"), entry("r", "u")];
    expect(state.replace(entries, "r", { startId: "u" }).activePath.map((item) => item.id)).toEqual(["u", "r"]);

    expect(() => state.replace([entry("u", "outside", "user"), entry("r", "gap")], "r", { startId: "u" })).toThrow(SessionEntryPathError);
    // A leaf on another branch does not pass through the start.
    expect(() => state.replace([entry("x", null, "user"), entry("u", null, "user")], "x", { startId: "u" })).toThrow("no longer passes through u");
  });
});
