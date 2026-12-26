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
let temp: string;
let root: string;
let sourceFile: string;
let cwd: string;
const header = { type: "session", version: 3, id: sourceSessionId, cwd: "old-workspace", timestamp: "2026-01-10", parentSession: "older-session.jsonl" };
// Windows starts a real PowerShell child for each ACL check.
const timeout = onWindows ? 30_000 : 5_000;

beforeEach(async () => {
  temp = await fs.mkdtemp(join(tmpdir(), "frostpi-snapshot-test-"));
  sourceFile = join(temp, "private-project-session.jsonl");
  cwd = join(temp, "canonical-project");
  const testRootName = `FrostPi-ForkSnapshots-test-${randomUUID()}`;
  root = join(onWindows ? process.env.LOCALAPPDATA! : temp, testRootName);
});

afterEach(async () => {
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
  }, timeout);

  it.each([
    { version: 2, error: /supported Pi session header/ },
    { id: "another-private-session", error: /identity does not match/ },
  ])("discards a snapshot with incompatible header $version $id", async ({ error, ...mismatch }) => {
    await fs.writeFile(sourceFile, `${JSON.stringify({ ...header, ...mismatch })}\n`);
    await expect(create()).rejects.toThrow(error);
    expect(await fs.readdir(root)).toEqual([]);
  }, timeout);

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
  }, timeout);

  it("cancels an in-progress copy and never surfaces the supplied abort reason", async () => {
    await fs.writeFile(sourceFile, `${JSON.stringify(header)}\n`);
    const controller = new AbortController();
    await duringSourceRead(() => controller.abort(new Error(sourceFile)));
    await expect(create(controller.signal)).rejects.toMatchObject({ name: "AbortError", message: "Fork snapshot creation was cancelled." });
    expect(await fs.readdir(root)).toEqual([]);
  }, timeout);

  it("rejects a non-file source and redacts filesystem failures", async () => {
    await fs.mkdir(sourceFile);
    await expect(create()).rejects.toThrow(/not a regular session file/);
    await fs.rmdir(sourceFile);
    await expect(create()).rejects.toMatchObject({ message: "Unable to read the source session for Fork or write its private snapshot." });
    expect(await fs.readdir(root)).toEqual([]);
  }, timeout);

  it("refuses an existing root that does not prove privacy", async () => {
    await fs.mkdir(root);
    if (!onWindows) await fs.chmod(root, 0o755);
    await fs.writeFile(sourceFile, `${JSON.stringify(header)}\n`);
    await expect(create()).rejects.toMatchObject({ message: "Unable to create a private Fork snapshot." });
    expect(await fs.readdir(root)).toEqual([]);
  }, timeout);

  it("only sweeps verified ownership after both recorded processes exit", async () => {
    await fs.writeFile(sourceFile, `${JSON.stringify(header)}\n`);
    const snapshot = await create();
    const pid = Number(execFileSync(process.execPath, ["-p", "process.pid"], { encoding: "utf8" }).trim());
    const unrelated = join(root, randomUUID());
    await fs.mkdir(unrelated, { mode: 0o700 });
    await fs.writeFile(join(unrelated, "session.jsonl"), "unowned");

    await sweepForkSnapshots(root);
    expect(await fs.readFile(snapshot.file, "utf8")).toContain(snapshot.sessionId);

    await snapshot.markChildLaunching();
    await replaceOwner(snapshot.file, { hostPid: pid });
    await sweepForkSnapshots(root);
    expect(await fs.readFile(snapshot.file, "utf8")).toContain(snapshot.sessionId);

    await snapshot.recordChild(process.pid);
    // A live helper protects its snapshot even after the Host has exited.
    await replaceOwner(snapshot.file, { hostPid: pid });
    await sweepForkSnapshots(root);
    expect(await fs.readFile(snapshot.file, "utf8")).toContain(snapshot.sessionId);

    await replaceOwner(snapshot.file, { childPid: pid });
    await sweepForkSnapshots(root);
    await expectRemoved(snapshot.file);
    expect(await fs.readFile(join(unrelated, "session.jsonl"), "utf8")).toBe("unowned");
  }, timeout);
});
