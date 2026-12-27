import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createForkSnapshot, sweepForkSnapshots } from "../../src/host/forkSnapshot";

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof fs>();
  return { ...actual, open: vi.fn(actual.open) };
});

const sourceSessionId = "source-session";
const onWindows = process.platform === "win32";
const STALE_OFFSET_MS = 25 * 60 * 60 * 1000;
let temp: string;
let root: string;
let sourceFile: string;
let cwd: string;
const header = { type: "session", version: 3, id: sourceSessionId, cwd: "old-workspace", timestamp: "2026-01-10", parentSession: "older-session.jsonl" };

beforeEach(async () => {
  temp = await fs.mkdtemp(join(tmpdir(), "frostpi-snapshot-test-"));
  sourceFile = join(temp, "private-project-session.jsonl");
  cwd = join(temp, "canonical-project");
  root = join(temp, `FrostPi-ForkSnapshots-test-${randomUUID()}`);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.mocked(fs.open).mockReset();
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(temp, { recursive: true, force: true });
});

function create(signal = new AbortController().signal) {
  return createForkSnapshot({ sourceFile, sourceSessionId, cwd, signal }, root);
}

// Trigger a real concurrent append/replacement/cancel after the snapshot has
// obtained the source handle and its size, at the start of the first read.
async function duringSourceRead(action: () => Promise<void> | void): Promise<void> {
  const actual = await vi.importActual<typeof fs>("node:fs/promises");
  vi.mocked(fs.open).mockImplementation(async (path, flags, mode) => {
    const handle = await actual.open(path, flags, mode);
    if (path === sourceFile) {
      const read = handle.read.bind(handle);
      vi.spyOn(handle, "read").mockImplementationOnce(async (...args) => {
        await action();
        return Reflect.apply(read, undefined, args) as ReturnType<fs.FileHandle["read"]>;
      });
    }
    return handle;
  });
}

async function replaceOwner(file: string, update: Record<string, unknown>): Promise<void> {
  const ownerFile = join(dirname(file), "owner.json");
  const owner = JSON.parse(await fs.readFile(ownerFile, "utf8")) as Record<string, unknown>;
  await fs.writeFile(ownerFile, JSON.stringify({ ...owner, ...update }));
}

async function ageSnapshot(file: string, ageMs: number): Promise<void> {
  const timestamp = new Date(Date.now() - ageMs);
  await fs.utimes(join(dirname(file), "owner.json"), timestamp, timestamp);
  await fs.utimes(file, timestamp, timestamp);
}

async function expectRemoved(file: string): Promise<void> {
  await expect(fs.stat(dirname(file))).rejects.toMatchObject({ code: "ENOENT" });
}

describe("private Fork snapshot", () => {
  it("rewrites only header identity and cwd, preserves large entry bytes, and excludes a torn tail and later append", async () => {
    // Multiple copy blocks, multibyte text, and CRLF must survive unchanged.
    const entries = Buffer.from(`{ "type": "message", "text": "${"测试 🧪".repeat(20_000)}" }\r\n{"type":"custom","a":1}\n`);
    const torn = `{"text":"${"x".repeat(130_000)}`;
    const original = Buffer.concat([Buffer.from(`${JSON.stringify(header)}\r\n`), entries, Buffer.from(torn)]);
    await fs.writeFile(sourceFile, original);
    const append = '"}\n{"type":"later"}\n';
    await duringSourceRead(async () => {
      const [operation] = await fs.readdir(root);
      if (!operation) throw new Error("Missing Fork ownership directory before copying content.");
      const owner: unknown = JSON.parse(await fs.readFile(join(root, operation, "owner.json"), "utf8"));
      expect(owner).toMatchObject({ operationId: operation, hostPid: process.pid });
      await fs.appendFile(sourceFile, append);
    });

    const snapshot = await create();
    expect(snapshot.file).not.toContain(basename(sourceFile));
    expect(snapshot.file.endsWith(".jsonl")).toBe(false);
    expect(snapshot.sessionId).not.toBe(sourceSessionId);
    expect(snapshot.sessionId).toMatch(/^[\da-f-]{36}$/);
    const bytes = await fs.readFile(snapshot.file);
    const newline = bytes.indexOf(0x0a);
    expect(JSON.parse(bytes.subarray(0, newline).toString("utf8"))).toEqual({ ...header, cwd, id: snapshot.sessionId });
    expect(bytes.subarray(newline + 1).equals(entries)).toBe(true);
    expect((await fs.readFile(sourceFile)).equals(Buffer.concat([original, Buffer.from(append)]))).toBe(true);
    if (!onWindows) {
      expect((await fs.stat(dirname(snapshot.file))).mode & 0o777).toBe(0o700);
      expect((await fs.stat(snapshot.file)).mode & 0o777).toBe(0o600);
    }
    await snapshot.dispose();
    await snapshot.dispose();
    await expectRemoved(snapshot.file);
  });

  it.each([
    { version: 2, error: /supported Pi session header/ },
    { id: "another-private-session", error: /identity does not match/ },
  ])("discards a snapshot with incompatible header $version $id", async ({ error, ...mismatch }) => {
    await fs.writeFile(sourceFile, `${JSON.stringify({ ...header, ...mismatch })}\n`);
    await expect(create()).rejects.toThrow(error);
    expect(await fs.readdir(root)).toEqual([]);
  });

  it("rejects source replacement without returning a usable snapshot", async () => {
    const saved = `${JSON.stringify(header)}\n{"type":"original"}\n`;
    await fs.writeFile(sourceFile, saved);
    const old = `${sourceFile}.old`;
    await duringSourceRead(async () => {
      await fs.rename(sourceFile, old);
      await fs.writeFile(sourceFile, `${JSON.stringify(header)}\n{"type":"replacement"}\n`);
    });
    await expect(create()).rejects.toThrow(/session changed/);
    expect(await fs.readFile(old, "utf8")).toBe(saved);
    expect(await fs.readdir(root)).toEqual([]);
  });

  it("cancels an in-progress copy and never surfaces the supplied abort reason", async () => {
    await fs.writeFile(sourceFile, `${JSON.stringify(header)}\n`);
    const controller = new AbortController();
    await duringSourceRead(() => controller.abort(new Error(sourceFile)));
    await expect(create(controller.signal)).rejects.toMatchObject({ name: "AbortError", message: "Fork snapshot creation was cancelled." });
    expect(await fs.readdir(root)).toEqual([]);
  });

  it("rejects a non-file source and redacts filesystem failures", async () => {
    await fs.mkdir(sourceFile);
    await expect(create()).rejects.toThrow(/not a regular session file/);
    await fs.rmdir(sourceFile);
    await expect(create()).rejects.toMatchObject({ message: "Unable to read the source session for Fork or write its private snapshot." });
    expect(await fs.readdir(root)).toEqual([]);
  });

  it("refuses a linked root or operation directory without following it, and enforces POSIX privacy", async () => {
    await fs.writeFile(sourceFile, `${JSON.stringify(header)}\n`);
    const linkTarget = join(temp, "real-target");
    await fs.mkdir(linkTarget);
    await fs.writeFile(join(linkTarget, "keep.txt"), "keep");
    await fs.symlink(linkTarget, root, onWindows ? "junction" : "dir");
    await expect(create()).rejects.toMatchObject({ message: "Unable to create a private Fork snapshot." });
    await expect(sweepForkSnapshots(root)).rejects.toMatchObject({ message: "Unable to inspect private Fork snapshots for cleanup." });
    expect(await fs.readFile(join(linkTarget, "keep.txt"), "utf8")).toBe("keep");
    await fs.rm(root, { recursive: true, force: true });

    if (!onWindows) {
      await fs.mkdir(root, { mode: 0o755 });
      await fs.chmod(root, 0o755);
      await expect(create()).rejects.toMatchObject({ message: "Unable to create a private Fork snapshot." });
      expect(await fs.readdir(root)).toEqual([]);
    }
  });

  it.runIf(onWindows)("uses LOCALAPPDATA on Windows and rejects missing or relative values", async () => {
    await fs.writeFile(sourceFile, `${JSON.stringify(header)}\n`);
    const fakeLocalAppData = join(temp, "local-app-data");
    await fs.mkdir(fakeLocalAppData);
    const createDefault = () => createForkSnapshot({ sourceFile, sourceSessionId, cwd, signal: new AbortController().signal });

    vi.stubEnv("LOCALAPPDATA", "");
    await expect(createDefault()).rejects.toThrow(/LOCALAPPDATA/);
    await expect(sweepForkSnapshots()).rejects.toThrow(/LOCALAPPDATA/);

    vi.stubEnv("LOCALAPPDATA", "relative\\local");
    await expect(createDefault()).rejects.toThrow(/LOCALAPPDATA/);

    vi.stubEnv("LOCALAPPDATA", fakeLocalAppData);
    const snapshot = await createDefault();
    expect(dirname(dirname(snapshot.file))).toBe(join(fakeLocalAppData, "FrostPi-ForkSnapshots"));
    await snapshot.dispose();
    await expectRemoved(snapshot.file);
  });

  it("sweeps only verified stale copies whose host exited, respecting live and legacy PIDs", async () => {
    await fs.writeFile(sourceFile, `${JSON.stringify(header)}\n`);
    const deadPid = Number(execFileSync(process.execPath, ["-p", "process.pid"], { encoding: "utf8" }).trim());

    const liveStale = await create();
    await ageSnapshot(liveStale.file, STALE_OFFSET_MS);

    const exitedFresh = await create();
    await replaceOwner(exitedFresh.file, { hostPid: deadPid });

    const exitedStale = await create();
    await replaceOwner(exitedStale.file, { hostPid: deadPid });
    await ageSnapshot(exitedStale.file, STALE_OFFSET_MS);

    const wrongScope = await create();
    await replaceOwner(wrongScope.file, { hostPid: deadPid, hostScope: "other-host" });
    await ageSnapshot(wrongScope.file, STALE_OFFSET_MS);

    const legacyLiveChild = await create();
    await replaceOwner(legacyLiveChild.file, { hostPid: deadPid, childPid: process.pid });
    await ageSnapshot(legacyLiveChild.file, STALE_OFFSET_MS);

    const legacyUncertainChild = await create();
    await replaceOwner(legacyUncertainChild.file, { hostPid: deadPid, childPid: null });
    await fs.writeFile(join(dirname(legacyUncertainChild.file), "owner.next"), "{}");
    await ageSnapshot(legacyUncertainChild.file, STALE_OFFSET_MS);

    const unrelated = join(root, randomUUID());
    await fs.mkdir(unrelated, { mode: 0o700 });
    await fs.writeFile(join(unrelated, "session.jsonl"), "unowned");

    const linkedOpTarget = join(temp, "linked-op-target");
    await fs.mkdir(linkedOpTarget);
    await fs.writeFile(join(linkedOpTarget, "keep.txt"), "keep");
    await fs.symlink(linkedOpTarget, join(root, randomUUID()), onWindows ? "junction" : "dir");

    await sweepForkSnapshots(root);

    // Live host (even > 24h), fresh exited host (< 24h), wrong host scope, live legacy child, and unowned dirs stay.
    expect(await fs.readFile(liveStale.file, "utf8")).toContain(liveStale.sessionId);
    expect(await fs.readFile(exitedFresh.file, "utf8")).toContain(exitedFresh.sessionId);
    expect(await fs.readFile(wrongScope.file, "utf8")).toContain(wrongScope.sessionId);
    expect(await fs.readFile(legacyLiveChild.file, "utf8")).toContain(legacyLiveChild.sessionId);
    expect(await fs.readFile(join(unrelated, "session.jsonl"), "utf8")).toBe("unowned");
    expect(await fs.readFile(join(linkedOpTarget, "keep.txt"), "utf8")).toBe("keep");

    // Exited host + stale (> 24h) is swept, including legacy childPid: null with owner.next.
    await expectRemoved(exitedStale.file);
    await expectRemoved(legacyUncertainChild.file);

    await liveStale.dispose();
    await exitedFresh.dispose();
    await wrongScope.dispose();
    await legacyLiveChild.dispose();
  });
});
