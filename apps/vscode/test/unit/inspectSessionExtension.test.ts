import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import inspectSessionExtension, {
  INSPECT_SESSION_COMMAND,
  INSPECT_SESSION_RESULT_DIR_ENV,
  INSPECT_SESSION_TOKEN_ENV,
} from "../../../pi-client/pi-extensions/inspect-session.js";

type EventContext = { getSystemPrompt?: () => string };
type Handler = (args: string, context: EventContext) => Promise<void>;
type EventHandler = (_event: unknown, context: EventContext) => void;

type ExtensionMocks = {
  getAllTools?: () => Array<{ name: string; description?: string; parameters?: unknown; sourceInfo?: { path?: string; source?: string } }>;
  getActiveTools?: () => string[];
  getCommands?: () => Array<{ name: string; description?: string; source?: string; sourceInfo?: { path?: string; scope?: string } }>;
};

const directories: string[] = [];

beforeEach(async () => {
  process.env[INSPECT_SESSION_TOKEN_ENV] = "inspect-token";
  process.env[INSPECT_SESSION_RESULT_DIR_ENV] = await temporaryDirectory();
});

afterEach(async () => {
  delete process.env[INSPECT_SESSION_TOKEN_ENV];
  delete process.env[INSPECT_SESSION_RESULT_DIR_ENV];
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("inspect-session Pi extension", () => {
  it("prefers the effective prompt captured at agent_start over the idle base prompt, and resets on session_start", async () => {
    const registered = registeredExtension({
      getAllTools: () => [
        { name: "web_search", description: "Search web", sourceInfo: { path: "/ext/web.ts", source: "extension" }, parameters: { type: "object" } },
        { name: "read", description: "Read file", parameters: { type: "object", required: ["path"] } },
        { name: "bash", description: "Run shell" },
      ],
      getActiveTools: () => ["read", "bash"],
      getCommands: () => [
        { name: "skill:pi-parity-check", description: "Check parity", source: "skill", sourceInfo: { scope: "project", path: "/repo/.agents/skills/pi-parity-check/SKILL.md" } },
        { name: "skill:dual-maintenance", description: "Dual guide", source: "skill", sourceInfo: { scope: "project", path: "/repo/.agents/skills/dual-maintenance/SKILL.md" } },
        { name: "review-pr", description: "Template", source: "prompt", sourceInfo: { scope: "user", path: "/prompts/review-pr.md" } },
        { name: "handoff", description: "Extension cmd", source: "extension", sourceInfo: { path: "/ext/handoff.ts" } },
      ],
    });

    expect(registered.commandName).toBe(INSPECT_SESSION_COMMAND);

    // Before any agent run: reports base prompt.
    await registered.handler(encodeRequest({ requestId: "before-run" }), { getSystemPrompt: () => "Base prompt" });
    await expect(readResult("before-run")).resolves.toMatchObject({
      version: 1,
      requestId: "before-run",
      status: "committed",
      snapshot: {
        systemPrompt: "Base prompt",
        systemPromptAvailable: true,
        promptOrigin: "base",
        toolsAvailable: true,
        skillsAvailable: true,
        tools: [
          { name: "bash", active: true, source: "built-in", description: "Run shell" },
          { name: "read", active: true, source: "built-in", description: "Read file", parameters: { type: "object", required: ["path"] } },
          { name: "web_search", active: false, source: "extension", sourcePath: "/ext/web.ts", description: "Search web", parameters: { type: "object" } },
        ],
        skills: [
          { name: "dual-maintenance", description: "Dual guide", scope: "project", path: "/repo/.agents/skills/dual-maintenance/SKILL.md" },
          { name: "pi-parity-check", description: "Check parity", scope: "project", path: "/repo/.agents/skills/pi-parity-check/SKILL.md" },
        ],
      },
    });

    // During agent_start, local before_agent_start hooks have modified the effective prompt.
    registered.emit("agent_start", { getSystemPrompt: () => "Effective prompt after local hooks" });

    // Even when idle ctx.getSystemPrompt() reverts to Base prompt, inspect returns the effective prompt.
    await registered.handler(encodeRequest({ requestId: "after-run" }), { getSystemPrompt: () => "Base prompt" });
    await expect(readResult("after-run")).resolves.toMatchObject({
      snapshot: {
        systemPrompt: "Effective prompt after local hooks",
        promptOrigin: "effective",
      },
    });

    // session_start clears the cached effective prompt.
    registered.emit("session_start", { getSystemPrompt: () => "New session base" });
    await registered.handler(encodeRequest({ requestId: "after-reset" }), { getSystemPrompt: () => "New session base" });
    await expect(readResult("after-reset")).resolves.toMatchObject({
      snapshot: {
        systemPrompt: "New session base",
        promptOrigin: "base",
      },
    });
  });

  it("rejects invalid tokens or fields, degrades on older Pi APIs, and trims oversized payloads", async () => {
    const minimal = registeredExtension();
    await expect(minimal.handler("not+base64", {})).rejects.toThrow("request encoding");
    await expect(minimal.handler(encodeRequest({ requestId: "bad-token", token: "wrong" }), {})).rejects.toThrow("token");
    await expect(minimal.handler(encodeRequest({ requestId: "extra-field", resultPath: "x.json" }), {})).rejects.toThrow("request fields");

    await minimal.handler(encodeRequest({ requestId: "minimal" }), {});
    await expect(readResult("minimal")).resolves.toMatchObject({
      status: "committed",
      snapshot: {
        systemPrompt: null,
        systemPromptAvailable: false,
        promptOrigin: "base",
        tools: [],
        toolsAvailable: false,
        skills: [],
        skillsAvailable: false,
      },
    });

    const huge = registeredExtension({
      getAllTools: () => [{ name: "huge_tool", description: "Big schema", parameters: { blob: "x".repeat(2_200_000) } }],
      getActiveTools: () => ["huge_tool"],
    });
    await huge.handler(encodeRequest({ requestId: "huge" }), { getSystemPrompt: () => "Short prompt" });
    const parsed = await readResult("huge") as { snapshot: { systemPrompt: string; truncated?: boolean; tools: Array<{ parameters?: unknown }> } };
    expect(parsed.snapshot.systemPrompt).toBe("Short prompt");
    expect(parsed.snapshot.truncated).toBe(true);
    expect(parsed.snapshot.tools[0]?.parameters).toBeUndefined();
  });
});

function registeredExtension(mocks: ExtensionMocks = {}): {
  handler: Handler;
  commandName: string;
  emit(event: "session_start" | "agent_start", context: EventContext): void;
} {
  let handler: Handler | undefined;
  let commandName: string | undefined;
  const listeners = new Map<string, EventHandler[]>();
  inspectSessionExtension({
    on: (event, listener) => {
      const list = listeners.get(event) ?? [];
      list.push(listener);
      listeners.set(event, list);
    },
    registerCommand: (name, options) => {
      commandName = name;
      handler = (args, context) => options.handler(args, context);
    },
    ...(mocks.getAllTools ? { getAllTools: mocks.getAllTools } : {}),
    ...(mocks.getActiveTools ? { getActiveTools: mocks.getActiveTools } : {}),
    ...(mocks.getCommands ? { getCommands: mocks.getCommands } : {}),
  });
  if (!handler || !commandName) throw new Error("Inspect-session command was not registered");
  return {
    handler,
    commandName,
    emit(event, context) {
      for (const listener of listeners.get(event) ?? []) listener({}, context);
    },
  };
}

function encodeRequest(overrides: Record<string, unknown>): string {
  return Buffer.from(
    JSON.stringify({ token: "inspect-token", requestId: "req", ...overrides }),
    "utf8",
  ).toString("base64url");
}

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "frostpi-inspect-session-ext-"));
  directories.push(directory);
  return directory;
}

async function readResult(requestId: string): Promise<unknown> {
  return JSON.parse(await readFile(join(process.env[INSPECT_SESSION_RESULT_DIR_ENV]!, `${requestId}.json`), "utf8"));
}
