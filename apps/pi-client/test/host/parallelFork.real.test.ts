import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, realpath, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { PiRpcConnection } from "@frostime/pi-rpc";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ClientHost, HostEventEmitter } from "../../src/host/clientHost.js";
import { SessionRegistry } from "../../src/host/SessionRegistry.js";
import { VSCODE_CLIENT_UI_CAPABILITIES } from "../../src/shared/model/clientUiCapabilities.js";
import { userPrompts } from "../fixtures/sessionCommandsHost.js";

// Opt in with an absolute path to the installed Pi dist/cli.js (exercised with Pi 1.11.0).
const piCli = process.env.FROSTPI_REAL_PI_CLI;
const forkEntryId = "00000003";
const firstImage = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const sourcePrompt = "Hold the source reply";
const sourceReply = "Source reply finished";
const injectedPrompt = "Extension-injected prompt";
const steerPrompt = "User steer after extension input";
const forkPrompt = "Answer in the fork";
const forkReply = "Fork reply finished";
const model = { api: "offline-test-api", provider: "fork-test", model: "offline-1" };
const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const waitOptions = { timeout: 12_000, interval: 20 };

describe.skipIf(!piCli)("parallel Fork with real offline Pi", () => {
  let directory: string | undefined;
  let registry: SessionRegistry;
  let fork: ReturnType<SessionRegistry["forkMessage"]> | undefined;
  let sourceFile: string;
  let sourceId: string;
  let piSourceId: string;
  let auditFile: string;
  let releaseSource: string;
  let sourceStarted: string;

  beforeEach(async () => {
    const cli = piCli!;
    if (!isAbsolute(cli)) throw new Error("FROSTPI_REAL_PI_CLI must be an absolute path to Pi's CLI JavaScript file.");
    directory = await mkdtemp(join(tmpdir(), "frostpi-real-fork-"));
    directory = await realpath(directory);
    vi.stubEnv("NODE_OPTIONS", undefined);
    vi.stubEnv("PI_CODING_AGENT_DIR", join(directory, "agent"));
    if (process.platform !== "win32") vi.stubEnv("TMPDIR", directory);
    auditFile = join(directory, "audit.jsonl");
    releaseSource = join(directory, "release-source");
    sourceStarted = join(directory, "source-started");
    sourceFile = join(directory, "source.jsonl");
    piSourceId = randomUUID();
    const extension = join(directory, "offline-fork-probe.ts");
    const launcher = join(directory, "isolated-pi.mjs");
    await Promise.all([
      writeFile(sourceFile, seedHistory(directory, piSourceId)),
      writeFile(extension, probeExtension(directory)),
      writeFile(launcher, isolatedLauncher(await realpath(cli), directory)),
    ]);
    registry = new SessionRegistry(testHost(directory, launcher, extension), { logger: { info() {}, error() {} } });
    sourceId = await registry.openSession({ path: sourceFile, cwd: directory, title: "Source", updatedAt: Date.now() });
    await vi.waitFor(() => {
      const source = view(sourceId);
      expect(source.error).toBeUndefined();
      expect(source.historyStatus).toBe("loaded");
      expect(source.sessionId).toBe(piSourceId);
      expect(source.model?.id).toBe(model.model);
      expect(userPrompts(source)).toEqual(["Earlier prompt", "Fork this prompt"]);
    }, waitOptions);
    await registry.sendPrompt(sourceId, sourcePrompt, []);
    await vi.waitFor(() => {
      expect(existsSync(sourceStarted), "offline provider did not start the held reply").toBe(true);
      expect(view(sourceId).isStreaming).toBe(true);
    }, waitOptions);
  }, 20_000);

  afterEach(async () => {
    try {
      await registry?.dispose();
      await fork?.catch(() => undefined);
    } finally {
      try {
        if (directory) await rm(directory, { recursive: true, force: true });
      } finally {
        vi.unstubAllEnvs();
        directory = undefined;
        fork = undefined;
      }
    }
  });

  it.each([
    { scenario: "lets B answer while A is still streaming", settleSourceBeforeApproval: false },
    { scenario: "leaves the settled A file unchanged when the helper shuts down on an old leaf", settleSourceBeforeApproval: true },
  ])("$scenario", async ({ settleSourceBeforeApproval }) => {
    const { operationId, requestId, helper } = await beginFork();
    if (settleSourceBeforeApproval) await finishSource();
    const sourceBeforeApproval = await readFile(sourceFile);

    await registry.respondExtensionUi(sourceId, requestId, { confirmed: true }, operationId);
    const started = await waitForForkDialog("Continue into fork", "forking");
    expect(started.operationId).toBe(operationId);
    const target = await probeEvent("fork-start");
    expect(existsSync(target.file)).toBe(true);
    await expect(registry.openSession({ path: target.file, cwd: view(sourceId).cwd, title: "Early resume", updatedAt: Date.now() }))
      .rejects.toThrow("Wait for the Fork to finish before opening its session.");
    expect(registry.snapshot().sessions.map((session) => session.id)).toEqual([sourceId]);
    await registry.respondExtensionUi(sourceId, started.requestId, { confirmed: true }, operationId);
    const result = await fork!;
    expect(result.cancelled).toBe(false);
    const forkId = result.forkSessionId!;
    expect(forkId).toBeTruthy();
    expect(forkId).not.toBe(sourceId);
    expect(view(sourceId).pendingFork).toBeUndefined();
    expect(view(forkId).composerSeed?.text).toBe("Fork this prompt");
    expect(userPrompts(view(forkId))).toEqual(["Earlier prompt"]);
    expect(view(forkId).sessionFile).toBe(target.file);
    expect(view(forkId).sessionId).toBe(target.sessionId);
    expect(target.file).not.toBe(helper.file);
    expect(target.file).not.toBe(sourceFile);
    expect(await probeEvent("shutdown-append")).toEqual({ event: "shutdown-append", ...helper });
    await expect(readFile(helper.file)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readFile(sourceFile)).toEqual(sourceBeforeApproval);

    await registry.sendPrompt(forkId, forkPrompt, []);
    await expectReply(forkId, forkReply);
    if (!settleSourceBeforeApproval) {
      expect(view(sourceId).isStreaming).toBe(true);
      await finishSource();
    }
    await reopen(forkId);
    expect(userPrompts(view(forkId))).toEqual(["Earlier prompt", forkPrompt]);
    await expectReply(forkId, forkReply);
    await reopen(sourceId);
    await expectReply(sourceId, sourceReply);
    expect(await readFile(sourceFile, "utf8")).not.toContain("fork-probe-shutdown");
  }, 25_000);

  it("restores the first prompt and its image before the new session has a file", async () => {
    fork = registry.forkMessage(sourceId, "00000001");
    const before = await waitForForkDialog("Confirm offline fork", "forking");
    await registry.respondExtensionUi(sourceId, before.requestId, { confirmed: true }, before.operationId);
    const rebound = await waitForForkDialog("Continue into fork", "forking");
    expect(existsSync((await probeEvent("fork-start")).file)).toBe(false);
    await registry.respondExtensionUi(sourceId, rebound.requestId, { confirmed: true }, rebound.operationId);
    const target = view((await fork).forkSessionId!);
    expect(userPrompts(target)).toEqual([]);
    expect(target.composerSeed).toMatchObject({
      text: "Earlier prompt", images: [{ dataUrl: `data:image/png;base64,${firstImage}` }],
    });
    await registry.sendPrompt(target.id, forkPrompt, []);
    await expectReply(target.id, forkReply);
    expect(existsSync(target.sessionFile!)).toBe(true);
    await finishSource();
  }, 30_000);

  it("forks the very prompt Pi is answering, without copying the partial reply", async () => {
    const source = view(sourceId);
    const turn = source.conversationItems.at(-1);
    if (turn?.type !== "turn" || !turn.userMessage) throw new Error("Missing live prompt.");
    expect(turn.userMessage.sourceEntryId).toBeUndefined();
    expect(turn.userMessage.forkEligible).toBe(true);
    fork = registry.forkMessage(sourceId, { messageId: turn.userMessage.id });
    const before = await waitForForkDialog("Confirm offline fork", "forking");
    await registry.respondExtensionUi(sourceId, before.requestId, { confirmed: true }, before.operationId);
    const rebound = await waitForForkDialog("Continue into fork", "forking");
    await registry.respondExtensionUi(sourceId, rebound.requestId, { confirmed: true }, rebound.operationId);
    const result = await fork;
    const target = view(result.forkSessionId!);
    expect(target.composerSeed?.text).toBe(sourcePrompt);
    expect(userPrompts(target)).toEqual(["Earlier prompt", "Fork this prompt"]);
    expect(JSON.stringify(target.conversationItems)).not.toContain(sourceReply);
    await registry.sendPrompt(target.id, forkPrompt, []);
    await expectReply(target.id, forkReply);
    expect(view(sourceId).isStreaming).toBe(true);
    await finishSource();
  }, 30_000);

  it.each(["quiet", "streaming", "input confirmation", "cancelled input confirmation"])("forks the selected steer after extension input (reload overlap: %s)", async (overlap) => {
    let captured!: () => void;
    let release!: () => void;
    const snapshotCaptured = new Promise<void>((resolve) => { captured = resolve; });
    const resumeSnapshot = new Promise<void>((resolve) => { release = resolve; });
    let hold = overlap !== "quiet";
    // Delay consumption, not Pi execution: a real delivery can arrive with an older
    // history response in the same stdout batch before its awaiting caller resumes.
    // eslint-disable-next-line @typescript-eslint/unbound-method -- Rebound to the real connection below.
    const request = PiRpcConnection.prototype.request;
    const spy = vi.spyOn(PiRpcConnection.prototype, "request").mockImplementation(function (this: PiRpcConnection, command, timeoutMs, onRequestId) {
      const reply = request.call(this, command, timeoutMs, onRequestId);
      if (command.type !== "get_entries" || command.since !== undefined || !hold) return reply;
      hold = false;
      return reply.then(async (data) => { captured(); await resumeSnapshot; return data; });
    });
    try {
      await writeFile(join(directory!, "inject-next-turn"), "inject");
      await writeFile(releaseSource, "release");
      await vi.waitFor(() => expect(existsSync(join(directory!, "injected-started"))).toBe(true), waitOptions);
      expect(view(sourceId).isStreaming).toBe(true);
      await registry.sendPrompt(sourceId, steerPrompt, [], "steer");
      await writeFile(join(directory!, "release-injected"), "release");
      const expected = ["Earlier prompt", "Fork this prompt", sourcePrompt, injectedPrompt, steerPrompt];
      if (overlap !== "quiet") {
        await snapshotCaptured;
        await unlink(releaseSource);
        const confirmation = overlap === "input confirmation" || overlap === "cancelled input confirmation";
        const cancelled = overlap === "cancelled input confirmation";
        if (confirmation) await writeFile(join(directory!, "confirm-source-input"), "confirm");
        const submission = registry.sendPrompt(sourceId, sourcePrompt, []);
        // Cleanup may stop a submission whose extension has not admitted it yet.
        void submission.catch(() => undefined);
        const pendingInput = confirmation ? await vi.waitFor(() => {
          const pending = view(sourceId).pendingExtensionUi.find((item) => item.method === "confirm" && item.title === "Confirm source input");
          if (!pending) throw new Error("Waiting for input confirmation.");
          return pending;
        }, waitOptions) : undefined;
        if (!confirmation) {
          await submission;
          await vi.waitFor(() => expect(view(sourceId).isStreaming).toBe(true), waitOptions);
        }
        release();
        // Drain the released RPC continuation before inspecting the live view.
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(userPrompts(view(sourceId)).at(-1)).toBe(sourcePrompt);
        expect(view(sourceId).isStreaming).toBe(!confirmation);
        if (pendingInput) {
          await registry.respondExtensionUi(sourceId, pendingInput.id, { confirmed: !cancelled });
          await submission;
          if (cancelled) {
            await unlink(join(directory!, "confirm-source-input"));
            await registry.sendPrompt(sourceId, sourcePrompt, []);
          }
          await vi.waitFor(() => expect(view(sourceId).isStreaming).toBe(true), waitOptions);
        }
        await registry.sendPrompt(sourceId, steerPrompt, [], "steer");
        await writeFile(releaseSource, "release");
        expected.push(sourcePrompt, steerPrompt);
      }
      await expectReply(sourceId, forkReply);
      expect(userPrompts(view(sourceId))).toEqual(expected);

      const selected = view(sourceId).conversationItems.filter((item) => item.type === "turn"
        && item.userMessage?.blocks.some((block) => block.type === "text" && block.text === steerPrompt)).at(-1);
      if (selected?.type !== "turn" || !selected.userMessage?.sourceEntryId) throw new Error("Missing saved steer.");
      fork = registry.forkMessage(sourceId, selected.userMessage.sourceEntryId, "preserve-sidebar-selection");
      for (const title of ["Confirm offline fork", "Continue into fork"]) {
        const pending = await vi.waitFor(() => {
          const pending = view(sourceId).pendingExtensionUi.find((item) => item.method === "confirm" && item.title === title);
          if (!pending) throw new Error(`Waiting for ${title}.`);
          return pending;
        }, waitOptions);
        await registry.respondExtensionUi(sourceId, pending.id, { confirmed: true });
      }
      const target = view((await fork).forkSessionId!);
      expect(target.composerSeed?.text).toBe(steerPrompt);
      expect(userPrompts(target)).toEqual(expected.slice(0, -1));
    } finally {
      release();
      spy.mockRestore();
    }
  }, 30_000);

  it("honors an extension veto without interrupting or rewriting A", async () => {
    const { operationId, requestId, helper } = await beginFork();
    const before = await readFile(sourceFile);
    await registry.respondExtensionUi(sourceId, requestId, { confirmed: false }, operationId);
    expect(await fork).toEqual({ cancelled: true });
    expect(view(sourceId).pendingFork).toBeUndefined();
    expect(view(sourceId).isStreaming).toBe(true);
    await expect(readFile(helper.file)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readFile(sourceFile)).toEqual(before);
    await finishSource();
  }, 20_000);

  it("cancels a helper waiting on its initial startup dialog while A keeps running", async () => {
    await writeFile(join(directory!, "block-helper-startup"), "block");
    fork = registry.forkMessage(sourceId, forkEntryId);
    const { operationId } = await waitForForkDialog("Finish helper startup", "starting");
    const helper = await probeEvent("helper-start");
    expect(helper.sessionId).not.toBe(piSourceId);
    expect(existsSync(helper.file)).toBe(true);
    const before = await readFile(sourceFile);
    await registry.cancelFork(sourceId, operationId);
    expect(await fork).toEqual({ cancelled: true });
    expect(view(sourceId).pendingFork).toBeUndefined();
    expect(view(sourceId).isStreaming).toBe(true);
    await expect(readFile(helper.file)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readFile(sourceFile)).toEqual(before);
    await finishSource();
  }, 25_000);

  function view(id: string) {
    const session = registry.sessionView(id);
    if (!session) throw new Error(`Session ${id} is not registered.`);
    return session;
  }

  async function beginFork() {
    fork = registry.forkMessage(sourceId, forkEntryId);
    const pending = await waitForForkDialog("Confirm offline fork", "forking");
    const { file, sessionId } = await probeEvent("before-fork");
    expect(isAbsolute(file)).toBe(true);
    expect(file).not.toBe(sourceFile);
    expect(sessionId).not.toBe(piSourceId);
    return { ...pending, helper: { file, sessionId } };
  }

  function waitForForkDialog(title: string, phase: "starting" | "forking") {
    return Promise.race([
      fork!.then(() => { throw new Error(`Fork finished before the ${title} dialog.`); }),
      vi.waitFor(() => {
        const operation = view(sourceId).pendingFork;
        const request = operation?.pendingExtensionUi.find((item) => item.method === "confirm" && item.title === title);
        if (!operation || !request) throw new Error(`Waiting for ${title}; Fork phase: ${operation?.phase ?? "none"}.`);
        expect(operation.phase).toBe(phase);
        expect(view(sourceId).pendingExtensionUi).toEqual([]);
        return { operationId: operation.operationId, requestId: request.id };
      }, waitOptions),
    ]);
  }

  async function probeEvent(event: string) {
    const rows = (await readFile(auditFile, "utf8")).trim().split("\n").map((line) =>
      JSON.parse(line) as { event: string; file: string; sessionId: string });
    const match = rows.find((row) => row.event === event);
    if (!match) throw new Error(`Pi extension did not record ${event}.`);
    return match;
  }

  async function finishSource() {
    await writeFile(releaseSource, "release");
    await expectReply(sourceId, sourceReply);
  }

  async function expectReply(id: string, text: string) {
    await vi.waitFor(() => {
      const session = view(id);
      expect(session.isStreaming).toBe(false);
      const turn = session.conversationItems.at(-1);
      if (turn?.type !== "turn") throw new Error("No final conversation turn.");
      expect(turn.status).toBe("completed");
      expect(turn.userMessage?.sourceEntryId).toBeTruthy();
      const responses = turn.items.flatMap((item) => item.type === "response" ? item.blocks : []);
      expect(responses).toContainEqual({ type: "text", text });
    }, waitOptions);
  }

  async function reopen(id: string) {
    await registry.stopSession(id);
    expect(view(id).status).toBe("stopped");
    await registry.activateSession(id);
    await vi.waitFor(() => {
      expect(view(id).status).toBe("ready");
      expect(view(id).historyStatus).toBe("loaded");
    }, waitOptions);
  }
});

function isolatedLauncher(cli: string, directory: string): string {
  // Keep the host's real Windows profile for its snapshot ACL check, but give
  // Pi only synthetic configuration and no shell credentials or proxies.
  return `
import { pathToFileURL } from "node:url";
const allowed = new Set(["PATH", "SYSTEMROOT", "COMSPEC", "WINDIR", "PATHEXT"]);
for (const key of Object.keys(process.env)) if (!allowed.has(key.toUpperCase())) delete process.env[key];
for (const key of ["HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "TMP", "TEMP", "TMPDIR"]) process.env[key] = ${JSON.stringify(directory)};
process.env.PI_CODING_AGENT_DIR = ${JSON.stringify(join(directory, "agent"))};
process.env.PI_OFFLINE = "1";
process.argv[1] = ${JSON.stringify(cli)};
await import(pathToFileURL(process.argv[1]).href);
`;
}

function testHost(directory: string, cli: string, extension: string): ClientHost {
  const folder = { name: "Offline Fork", uri: { fsPath: directory, toString: () => directory } };
  const configuration: Record<string, unknown> = {
    "pi.executable": cli,
    "pi.arguments": [
      "--offline", "--no-approve", "--no-context-files", "--no-extensions", "--no-mcp", "--no-skills",
      "--no-prompt-templates", "--no-themes", "--no-tools", "--session-dir", join(directory, "sessions"), "-e", extension,
    ],
    "questionTool.enabled": false,
  };
  return {
    capabilities: VSCODE_CLIENT_UI_CAPABILITIES,
    createEventEmitter: <T>(): HostEventEmitter<T> => {
      const listeners = new Set<(value: T) => void>();
      return {
        event: (listener) => { listeners.add(listener); return { dispose: () => { listeners.delete(listener); } }; },
        fire: (value) => { for (const listener of listeners) listener(value); },
        dispose: () => { listeners.clear(); },
      };
    },
    clientVersion: () => "offline-fork-test",
    storage: { get: () => undefined, update: async () => {} },
    proxyCredentials: { get: () => Promise.resolve(undefined) },
    configuration: {
      getConfiguration: (section) => ({
        get: <T>(key: string, fallback?: T) => ((section === "frostpi" ? configuration[key] : undefined) ?? fallback) as T,
        update: async () => {},
      }),
    },
    workspace: { getWorkspaceFolders: () => [folder], activeWorkspaceFolder: () => folder },
    window: {
      focused: () => true, showInformation() {}, showWarning() {}, showError() {},
      showWarningDialog: (_message, buttons) => Promise.resolve(buttons[0]),
      showActionsDialog: () => Promise.resolve(undefined),
      showQuickPick: () => Promise.resolve(undefined),
      showInputBox: () => Promise.resolve(undefined),
      withProgress: (_title, work) => work(),
    },
    editor: {},
  };
}

function seedHistory(cwd: string, id: string): string {
  const time = Date.now();
  const timestamp = new Date(time).toISOString();
  const prompts = ["Earlier prompt", "Earlier reply", "Fork this prompt", "Old reply"];
  const messageEntry = (text: string, index: number) => ({
    type: "message", id: `0000000${index + 1}`, parentId: index === 0 ? "0000000a" : `0000000${index}`, timestamp,
    message: {
      ...(index % 2 === 0 ? { role: "user" } : { role: "assistant", ...model, usage, stopReason: "stop" }),
      content: [{ type: "text", text }, ...(index === 0 ? [{ type: "image", mimeType: "image/png", data: firstImage }] : [])],
      timestamp: time + index,
    },
  });
  return [
    { type: "session", version: 3, id, cwd, timestamp },
    { type: "model_change", id: "0000000a", parentId: null, timestamp, provider: model.provider, modelId: model.model },
    ...prompts.map(messageEntry),
  ].map((row) => JSON.stringify(row)).join("\n") + "\n";
}

function probeExtension(directory: string): string {
  // A real Pi extension; the only replacement is the network provider. A filesystem gate
  // lets the test settle A on either side of the helper's confirmation without sleep-based ordering.
  return `
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai";
import { appendFileSync, existsSync, writeFileSync } from "node:fs";
import { setTimeout } from "node:timers/promises";

const audit = ${JSON.stringify(join(directory, "audit.jsonl"))};
const model = ${JSON.stringify(model)};
const usage = ${JSON.stringify(usage)};
function record(event, ctx) {
  appendFileSync(audit, JSON.stringify({ event, file: ctx.sessionManager.getSessionFile(), sessionId: ctx.sessionManager.getSessionId() }) + "\\n");
}
export default function (pi) {
  let injected = false;
  pi.on("input", async (event, ctx) => {
    if (event.text === ${JSON.stringify(sourcePrompt)} && existsSync(${JSON.stringify(join(directory, "confirm-source-input"))})
      && !await ctx.ui.confirm("Confirm source input", "Admit this prompt?")) return { action: "handled" };
  });
  pi.on("turn_end", () => {
    if (!injected && existsSync(${JSON.stringify(join(directory, "inject-next-turn"))})) {
      injected = true;
      pi.sendUserMessage(${JSON.stringify(injectedPrompt)}, { deliverAs: "steer" });
    }
  });
  pi.registerProvider(model.provider, {
    baseUrl: "http://127.0.0.1:1", apiKey: "offline-only", api: model.api,
    models: [{ id: model.model, name: "Offline Fork", reasoning: false, input: ["text", "image"], cost: usage.cost, contextWindow: 64000, maxTokens: 512 }],
    streamSimple(_model, context, options) {
      const stream = createAssistantMessageEventStream();
      void (async () => {
        const user = context.messages.findLast((message) => message.role === "user");
        const text = typeof user.content === "string" ? user.content : user.content.find((block) => block.type === "text")?.text;
        const held = text === ${JSON.stringify(sourcePrompt)} || text === ${JSON.stringify(injectedPrompt)};
        const gate = text === ${JSON.stringify(injectedPrompt)}
          ? ${JSON.stringify(join(directory, "release-injected"))} : ${JSON.stringify(join(directory, "release-source"))};
        if (text === ${JSON.stringify(sourcePrompt)}) writeFileSync(${JSON.stringify(join(directory, "source-started"))}, "started");
        if (text === ${JSON.stringify(injectedPrompt)}) writeFileSync(${JSON.stringify(join(directory, "injected-started"))}, "started");
        const answer = held ? ${JSON.stringify(sourceReply)} : ${JSON.stringify(forkReply)};
        const message = { role: "assistant", ...model, content: [], usage, stopReason: "stop", timestamp: Date.now() };
        stream.push({ type: "start", partial: message });
        message.content.push({ type: "text", text: "" });
        stream.push({ type: "text_start", contentIndex: 0, partial: message });
        message.content[0].text = answer;
        stream.push({ type: "text_delta", contentIndex: 0, delta: answer, partial: message });
        const released = () => existsSync(gate);
        const deadline = Date.now() + 30_000;
        while (held && !released() && !options?.signal?.aborted && Date.now() < deadline) await setTimeout(20);
        if (options?.signal?.aborted || (held && !released())) {
          message.stopReason = "aborted";
          stream.push({ type: "error", reason: "aborted", error: message });
        } else {
          stream.push({ type: "text_end", contentIndex: 0, content: answer, partial: message });
          stream.push({ type: "done", reason: "stop", message });
        }
        stream.end();
      })();
      return stream;
    },
  });
  pi.on("session_before_fork", async (_event, ctx) => {
    record("before-fork", ctx);
    return { cancel: !await ctx.ui.confirm("Confirm offline fork", "Fork selected message?", { timeout: 20_000 }) };
  });
  pi.on("session_start", async (event, ctx) => {
    if (event.reason === "fork") {
      record("fork-start", ctx);
      await ctx.ui.confirm("Continue into fork", "Pi has written the branch.", { timeout: 20_000 });
    } else if (existsSync(${JSON.stringify(join(directory, "block-helper-startup"))}) &&
               ctx.sessionManager.getSessionFile() !== ${JSON.stringify(join(directory, "source.jsonl"))}) {
      record("helper-start", ctx);
      await ctx.ui.confirm("Finish helper startup", "The helper must be cancelled.", { timeout: 30_000 });
    }
  });
  pi.on("session_shutdown", (event, ctx) => {
    if (event.reason !== "fork") return;
    pi.appendEntry("fork-probe-shutdown", { probe: true });
    record("shutdown-append", ctx);
  });
}
`;
}
