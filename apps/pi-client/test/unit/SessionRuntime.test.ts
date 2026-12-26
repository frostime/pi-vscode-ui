import { access, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { PiRpcConnection } from "@frostime/pi-rpc";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AgentTurnView, CustomMessageView, SessionNoticeView } from "../../src/shared/model/conversationModel.js";
import type { SessionViewModel } from "../../src/shared/model/sessionViewModel.js";
import type { FrostPiConfiguration } from "../../src/core/configuration/configurationTypes.js";
import type { RuntimeCompatibility } from "../../src/core/configuration/runtimeCompatibility.js";

const host = { clientVersion: "test", readHostProxy: () => undefined };
const streamingFixture = fileURLToPath(new URL("../fixtures/fake-pi.cjs", import.meta.url));
const liveForkFixture = fileURLToPath(new URL("../fixtures/live-fork-pi.cjs", import.meta.url));

function noProxyCredentials() {
  return { get: () => Promise.resolve(undefined) };
}

const { SessionRuntime } = await import("../../src/core/sessions/SessionRuntime.js");

describe("Pi session startup and conversation history", () => {
  const runtimes: InstanceType<typeof SessionRuntime>[] = [];

  describe("read-only live Fork lookup", () => {
    async function startLiveFork(scenario = "normal") {
      const dir = await mkdtemp(join(tmpdir(), "frostpi-live-fork-"));
      const sessionFile = join(dir, "source.jsonl");
      await writeFile(sessionFile, "");
      const configuration = runtimeConfiguration(liveForkFixture);
      configuration.piArguments.push("--live-fork-case", scenario);
      const runtime = new SessionRuntime(
        "live-fork", dir, "Fork", () => configuration, noProxyCredentials(),
        { error: vi.fn(), info: vi.fn() }, { onChange: vi.fn(), onEditorText: vi.fn() }, host,
      );
      runtimes.push(runtime);
      await runtime.start(sessionFile);
      await waitFor(() => runtime.view.availableModels.length === 1);
      await runtime.loadHistory();
      return runtime;
    }

    async function deliver(runtime: InstanceType<typeof SessionRuntime>, steer = false) {
      const previousId = conversationTurns(runtime.view).at(-1)?.userMessage?.id;
      await runtime.sendPrompt("Identical", [], steer ? "steer" : undefined);
      await waitFor(() => {
        const latest = conversationTurns(runtime.view).at(-1)?.userMessage;
        return latest?.forkEligible === true && latest.id !== previousId;
      });
      return conversationTurns(runtime.view).at(-1)!.userMessage!;
    }

    it("resolves equal timestamps and content by delivered order without adopting entries or advancing the cursor", async () => {
      const runtime = await startLiveFork();
      const initial = await deliver(runtime);
      await expect(runtime.resolveLiveForkEntry(initial.id)).resolves.toBe("delivery-1");
      const steer = await deliver(runtime, true);
      expect(steer.timestamp).toBe(initial.timestamp);
      expect(steer.blocks).toEqual(initial.blocks);

      await expect(runtime.resolveLiveForkEntry(steer.id)).resolves.toBe("delivery-2");
      await expect(runtime.resolveLiveForkEntry(initial.id)).resolves.toBe("delivery-1");
      expect(runtime.view.isStreaming).toBe(true);
      expect(conversationTurns(runtime.view).slice(1).map((turn) => turn.userMessage?.sourceEntryId)).toEqual([undefined, undefined]);

      await runtime.abort();
      await waitFor(() => conversationTurns(runtime.view).at(-1)?.userMessage?.sourceEntryId === "delivery-2");
      expect(conversationTurns(runtime.view).slice(1).map((turn) => turn.userMessage?.forkEligible)).toEqual([undefined, undefined]);
      const next = await deliver(runtime);
      await expect(runtime.resolveLiveForkEntry(next.id)).resolves.toBe("delivery-3");
    });

    it("does not expose rejected prompts or user message_start without message_end", async () => {
      const runtime = await startLiveFork("start-only");
      await expect(runtime.sendPrompt("reject", [])).rejects.toThrow("Prompt rejected");
      const rejected = conversationTurns(runtime.view).at(-1)!.userMessage!;
      await runtime.sendPrompt("started", []);
      await waitFor(() => runtime.view.isStreaming && conversationTurns(runtime.view).at(-1)?.userMessage?.timestamp === 1);
      const started = conversationTurns(runtime.view).at(-1)!.userMessage!;
      expect(rejected.forkEligible).toBeUndefined();
      expect(started.forkEligible).toBeUndefined();
      await expect(runtime.resolveLiveForkEntry(rejected.id)).rejects.toThrow("Unable to identify");
      await expect(runtime.resolveLiveForkEntry(started.id)).rejects.toThrow("Unable to identify");
    });

    it.each(["not-saved", "silent-insert", "branch"])("refuses an uncertifiable entry path (%s)", async (scenario) => {
      const runtime = await startLiveFork(scenario);
      const message = await deliver(runtime);
      await expect(runtime.resolveLiveForkEntry(message.id)).rejects.toThrow("Unable to identify");
      expect(runtime.view.isStreaming).toBe(true);
    });

    it.each(["delivery", "reconciliation"])("refuses a lookup whose snapshot was superseded by %s", async (interruption) => {
      const runtime = await startLiveFork();
      const initial = await deliver(runtime);
      let markCaptured!: () => void;
      let releaseLookup!: () => void;
      const captured = new Promise<void>((resolve) => { markCaptured = resolve; });
      const release = new Promise<void>((resolve) => { releaseLookup = resolve; });
      let hold = true;
      // eslint-disable-next-line @typescript-eslint/unbound-method -- Rebound to the real connection below.
      const request = PiRpcConnection.prototype.request;
      const spy = vi.spyOn(PiRpcConnection.prototype, "request").mockImplementation(function (this: PiRpcConnection, command, timeoutMs, onRequestId) {
        const reply = request.call(this, command, timeoutMs, onRequestId);
        if (command.type !== "get_entries" || !hold) return reply;
        hold = false;
        return reply.then(async (data) => {
          markCaptured();
          await release;
          return data;
        });
      });
      try {
        const lookup = runtime.resolveLiveForkEntry(initial.id);
        await captured;
        if (interruption === "delivery") await deliver(runtime, true);
        else {
          await runtime.abort();
          await waitFor(() => conversationTurns(runtime.view).at(-1)?.userMessage?.sourceEntryId === "delivery-1");
        }
        releaseLookup();
        await expect(lookup).rejects.toThrow("Unable to identify");
      } finally {
        releaseLookup();
        spy.mockRestore();
      }
    });
  });

  it("projects a Pi 0.84 stream through the child-process path and persisted takeover", async () => {
    const dir = await mkdtemp(join(tmpdir(), "frostpi-stream-084-"));
    const runtime = new SessionRuntime(
      "stream-084",
      dir,
      "Streaming",
      () => runtimeConfiguration(streamingFixture),
      noProxyCredentials(),
      { error: vi.fn(), info: vi.fn() },
      { onChange: vi.fn(), onEditorText: vi.fn() },
      host,
    );
    runtimes.push(runtime);

    await runtime.start();
    await runtime.sendPrompt("stream-084", []);
    await waitFor(() => projectedTools(runtime.view).some((tool) => tool.state === "preparing" && tool.rawArguments.includes("stream.ts")));

    const preparingActivity = conversationTurns(runtime.view)
      .flatMap((turn) => turn.items)
      .find((item) => item.type === "tool");
    expect(preparingActivity?.id).toContain(":tool:2");
    expect(preparingActivity?.type === "tool" ? preparingActivity.tool : undefined).toMatchObject({
      state: "preparing",
      status: "running",
    });
    expect(conversationText(runtime.view)).toEqual(expect.arrayContaining(["Checking", "Streaming"]));

    await waitFor(() => runtime.view.status === "ready" && projectedTools(runtime.view).some((tool) => tool.state === "bound" && tool.status === "complete"));
    await waitFor(() => conversationTurns(runtime.view)[0]?.userMessage?.sourceEntryId !== undefined);
    const finalActivity = conversationTurns(runtime.view)
      .flatMap((turn) => turn.items)
      .find((item) => item.type === "tool");
    expect(finalActivity).toMatchObject({
      id: preparingActivity?.id,
      tool: { state: "bound", status: "complete", output: "file body" },
    });
    expect(conversationText(runtime.view)).toEqual(expect.arrayContaining(["Checked the file", "Streaming response"]));
  });

  it("returns the session context before the current response finishes streaming", async () => {
    const dir = await mkdtemp(join(tmpdir(), "frostpi-inspect-stream-"));
    const releaseFile = join(dir, "release-response");
    const configuration = runtimeConfiguration(streamingFixture);
    configuration.piArguments.push("--stream-084-release", releaseFile);
    const runtime = new SessionRuntime(
      "inspect-stream", dir, "Inspect streaming session", () => configuration, noProxyCredentials(),
      { error: vi.fn(), info: vi.fn() }, { onChange: vi.fn(), onEditorText: vi.fn() }, host,
      undefined, undefined, false, [], join(dir, "inspect-session.js"),
    );
    runtimes.push(runtime);

    await runtime.start();
    await runtime.sendPrompt("stream-084", []);
    await waitFor(() => runtime.view.isStreaming);

    await expect(runtime.inspectContext()).resolves.toMatchObject({
      systemPrompt: "Test system prompt",
      promptOrigin: "effective",
    });
    expect(runtime.view.isStreaming).toBe(true);
    expect(conversationTurns(runtime.view)).toHaveLength(1);

    await writeFile(releaseFile, "release");
    await waitFor(() => runtime.view.status === "ready");
  });

  it("keeps live pi-mail and its reply in one turn when startup history refresh happens mid-run", async () => {
    const dir = await mkdtemp(join(tmpdir(), "frostpi-live-mail-"));
    const releaseFile = join(dir, "release-mail-reply");
    const configuration = runtimeConfiguration(streamingFixture, "pi");
    configuration.piArguments.push("--startup-mail-race", releaseFile);
    const liveMailSnapshots: CustomMessageView[][] = [];
    let startupInformationPublished = false;
    const runtime = new SessionRuntime(
      "live-mail",
      dir,
      "Live mail",
      () => configuration,
      noProxyCredentials(),
      { error: vi.fn(), info: vi.fn() },
      {
        onChange: (runtime) => {
          const view = runtime.view;
          if (view.commands.some((command) => command.name === "echo")) startupInformationPublished = true;
          const mail = view.conversationItems.flatMap((item) => item.type === "turn" ? item.items : [item])
            .filter((item): item is CustomMessageView => item.type === "customMessage");
          if (view.status === "running" && mail.length > 0) liveMailSnapshots.push(mail);
        },
        onEditorText: vi.fn(),
      },
      host,
    );
    runtimes.push(runtime);

    await runtime.start();
    await runtime.sendPrompt("custom-mail", []);
    await waitFor(() => startupInformationPublished);
    expect(conversationTurns(runtime.view)).toHaveLength(1);
    expect(conversationTurns(runtime.view)[0]).toMatchObject({ status: "running", userMessage: { sourceEntryId: "user-1" } });
    await writeFile(releaseFile, "release");
    await waitFor(() => runtime.view.status === "ready" && conversationText(runtime.view).includes("Mail handled"));

    expect(liveMailSnapshots[0]).toEqual([
      expect.objectContaining({ customType: "pi-mail", blocks: [{ type: "text", text: "<pi_mail>Live peer mail</pi_mail>" }] }),
    ]);
    const finalTurns = conversationTurns(runtime.view);
    expect(finalTurns).toHaveLength(1);
    expect(finalTurns[0]?.items.map((item) => item.type)).toEqual(["tool", "customMessage", "response"]);
    expect(finalTurns[0]?.items.filter((item) => item.type === "customMessage")).toEqual([
      expect.objectContaining({ id: liveMailSnapshots[0]?.[0]?.id, timestamp: 14 }),
    ]);
    expect(conversationText(runtime.view)).toContain("Mail handled");
  });

  it("honors Pi settings and projects a cache miss before the agent settles", async () => {
    const dir = await mkdtemp(join(tmpdir(), "frostpi-cache-miss-"));
    await mkdir(join(dir, ".pi"));
    await writeFile(join(dir, ".pi", "settings.json"), JSON.stringify({ notices: { cacheMisses: true } }));
    const fakePi = await writeCacheMissPi(dir);
    const configuration = runtimeConfiguration(fakePi, "pi");
    configuration.piArguments = ["--approve"];
    const runtime = new SessionRuntime(
      "cache-miss",
      dir,
      "Cache miss",
      () => configuration,
      noProxyCredentials(),
      { error: vi.fn(), info: vi.fn() },
      { onChange: vi.fn(), onEditorText: vi.fn() },
      host,
    );
    runtimes.push(runtime);

    await runtime.start();
    await runtime.sendPrompt("Use tools", []);
    await waitFor(() => conversationNotices(runtime.view).some((notice) => notice.text.startsWith("Cache miss:")));

    expect(runtime.view.status).toBe("running");
    const cacheWarnings = conversationNotices(runtime.view)
      .filter((notice) => notice.level === "warning" && notice.text.includes("25k"));
    expect(cacheWarnings).toHaveLength(1);
    await waitFor(() => runtime.view.status === "ready");

    await runtime.stop();
    await writeFile(join(dir, ".pi", "settings.json"), JSON.stringify({ notices: { cacheMisses: false } }));
    await runtime.start();
    await runtime.sendPrompt("Use tools again", []);
    await waitFor(() => runtime.view.status === "ready");

    expect(conversationNotices(runtime.view).filter((notice) => notice.text.startsWith("Cache miss:"))).toEqual([]);

    const noticeCountBeforeOmp = conversationNotices(runtime.view).filter((notice) => notice.text.startsWith("Cache miss:")).length;
    await runtime.stop();
    configuration.runtimeCompatibility = "oh-my-pi";
    await writeFile(join(dir, ".pi", "settings.json"), JSON.stringify({ notices: { cacheMisses: true } }));
    await runtime.start();
    await runtime.sendPrompt("Use tools with OMP compatibility", []);
    await waitFor(() => runtime.view.status === "ready");

    expect(conversationNotices(runtime.view).filter((notice) => notice.text.startsWith("Cache miss:"))).toHaveLength(noticeCountBeforeOmp);
  });

  it.each(["pi", "oh-my-pi"] as const)("keeps %s model projections until restart after a compatibility change", async (initialCompatibility) => {
    const dir = await mkdtemp(join(tmpdir(), "frostpi-model-compatibility-"));
    await mkdir(join(dir, ".pi"));
    await writeFile(join(dir, ".pi", "settings.json"), JSON.stringify({ enabledModels: ["e2e/model"] }));
    const configuration = runtimeConfiguration(streamingFixture, initialCompatibility);
    const nextCompatibility = initialCompatibility === "pi" ? "oh-my-pi" : "pi";
    const initialScope = initialCompatibility === "pi" ? ["e2e/model"] : [];
    const nextScope = nextCompatibility === "pi" ? ["e2e/model"] : [];
    const runtime = new SessionRuntime(
      "model-compatibility",
      dir,
      "Models",
      () => configuration,
      noProxyCredentials(),
      { error: vi.fn(), info: vi.fn() },
      {
        onChange: (runtime) => {
          if (runtime.view.status === "ready") configuration.runtimeCompatibility = nextCompatibility;
        },
        onEditorText: vi.fn(),
      },
      host,
    );
    runtimes.push(runtime);

    await runtime.start();
    await waitFor(() => runtime.view.availableModels.length === 1);
    expect(runtime.view.scopedModelIds).toEqual(initialScope);
    await runtime.refreshModels();
    expect(runtime.view.scopedModelIds).toEqual(initialScope);

    await runtime.stop();
    await runtime.start();
    await waitFor(() => runtime.view.scopedModelIds.length === nextScope.length);
    expect(runtime.view.scopedModelIds).toEqual(nextScope);
  });

  it("keeps the startup model when an inherited set_model is rejected after stderr output", async () => {
    const dir = await mkdtemp(join(tmpdir(), "frostpi-inherited-rejected-"));
    const configuration = runtimeConfiguration(await writeInheritedModelPi(dir));
    configuration.piArguments.push("--reject-inherited-model");
    const runtime = new SessionRuntime(
      "inherited-rejected", dir, "Inherited rejected", () => configuration, noProxyCredentials(),
      { error: vi.fn(), info: vi.fn() },
      { onChange: vi.fn(), onEditorText: vi.fn() },
      host,
    );
    runtimes.push(runtime);

    await runtime.start(undefined, { provider: "inherited-provider", id: "inherited-model" });

    expect(runtime.view).toMatchObject({
      status: "ready",
      model: { provider: "startup-provider", id: "startup-model" },
    });
  });

  it("fails startup and stops Pi when an inherited set_model times out", async () => {
    const dir = await mkdtemp(join(tmpdir(), "frostpi-inherited-timeout-"));
    const configuration = runtimeConfiguration(await writeInheritedModelPi(dir));
    const appliedLog = join(dir, "applied-model.log");
    const statuses: string[] = [];
    const runtime = new SessionRuntime(
      "inherited-timeout", dir, "Inherited timeout", () => configuration, noProxyCredentials(),
      { error: vi.fn(), info: vi.fn() },
      { onChange: (runtime) => statuses.push(runtime.view.status), onEditorText: vi.fn() },
      host,
    );
    runtimes.push(runtime);
    // eslint-disable-next-line @typescript-eslint/unbound-method -- Rebound to the connection with .call below.
    const originalRequest = PiRpcConnection.prototype.request;
    // The request still travels over the real wire; only its deadline is shortened.
    const requestSpy = vi.spyOn(PiRpcConnection.prototype, "request").mockImplementation(function (this: PiRpcConnection, command, timeoutMs, onRequestId) {
      return originalRequest.call(this, command, command.type === "set_model" ? 50 : timeoutMs, onRequestId);
    });

    try {
      await expect(runtime.start(undefined, { provider: "inherited-provider", id: "inherited-model" }))
        .rejects.toMatchObject({ command: "set_model", reason: "timeout" });
      // Wait past the child's deferred selection: a stopped child cannot apply it.
      await sleep(600);

      expect(await readFile(appliedLog, "utf8")).toBe("");
      expect(runtime.view.status).toBe("failed");
      expect(statuses).not.toContain("ready");
    } finally {
      requestSpy.mockRestore();
    }
  });

  afterEach(async () => {
    await Promise.all(runtimes.splice(0).map((runtime) => runtime.dispose()));
  });

  it("launches temporary sessions with --no-session only", async () => {
    const dir = await mkdtemp(join(tmpdir(), "frostpi-runtime-ephemeral-"));
    const argsFile = join(dir, "args.json");
    const configuration = argsRecordingConfiguration(await writeArgsRecordingPi(dir));
    const previousArgsFile = process.env.FROSTPI_TEST_ARGS_FILE;
    process.env.FROSTPI_TEST_ARGS_FILE = argsFile;
    const secrets = noProxyCredentials();
    const hooks = { onChange: vi.fn(), onEditorText: vi.fn() };
    try {
      const ephemeral = new SessionRuntime("temporary", dir, "Temporary", () => configuration, secrets, { error: vi.fn(), info: vi.fn() }, hooks, host, undefined, undefined, true);
      runtimes.push(ephemeral);
      await ephemeral.start(join(dir, "must-not-be-used.jsonl"));
      expect(JSON.parse(await readFile(argsFile, "utf8"))).toEqual(expect.arrayContaining(["--no-extensions", "--no-session"]));
      expect(JSON.parse(await readFile(argsFile, "utf8"))).not.toContain("--session");

      const regular = new SessionRuntime("regular", dir, "Regular", () => configuration, secrets, { error: vi.fn(), info: vi.fn() }, hooks, host);
      runtimes.push(regular);
      await regular.start();
      expect(JSON.parse(await readFile(argsFile, "utf8"))).not.toContain("--no-session");
    } finally {
      if (previousArgsFile === undefined) delete process.env.FROSTPI_TEST_ARGS_FILE;
      else process.env.FROSTPI_TEST_ARGS_FILE = previousArgsFile;
    }
  });

  it("appends custom launch arguments verbatim and reuses them across restarts", async () => {
    const dir = await mkdtemp(join(tmpdir(), "frostpi-runtime-custom-args-"));
    const argsFile = join(dir, "args.json");
    const configuration = argsRecordingConfiguration(await writeArgsRecordingPi(dir));
    const previousArgsFile = process.env.FROSTPI_TEST_ARGS_FILE;
    process.env.FROSTPI_TEST_ARGS_FILE = argsFile;
    const secrets = noProxyCredentials();
    const hooks = { onChange: vi.fn(), onEditorText: vi.fn() };
    try {
      const runtime = new SessionRuntime("custom-args", dir, "Custom", () => configuration, secrets, { error: vi.fn(), info: vi.fn() }, hooks, host, undefined, undefined, false, ["--model", "sonnet"]);
      runtimes.push(runtime);
      await runtime.start();
      const launchedArgs: string[] = JSON.parse(await readFile(argsFile, "utf8")) as string[];
      expect(launchedArgs).toEqual(expect.arrayContaining(["--model", "sonnet"]));
      // Verbatim append: custom tokens come after every FrostPi-owned argument.
      expect(launchedArgs.indexOf("sonnet")).toBeGreaterThan(launchedArgs.indexOf("--no-extensions"));

      await runtime.stop();
      await runtime.start();
      expect(JSON.parse(await readFile(argsFile, "utf8"))).toEqual(expect.arrayContaining(["--model", "sonnet"]));
    } finally {
      if (previousArgsFile === undefined) delete process.env.FROSTPI_TEST_ARGS_FILE;
      else process.env.FROSTPI_TEST_ARGS_FILE = previousArgsFile;
    }
  });

  it("makes a resumed session ready before explicitly loading a large history", async () => {
    const dir = await mkdtemp(join(tmpdir(), "frostpi-runtime-"));
    const sessionFile = join(dir, "large.jsonl");
    await writeFile(sessionFile, Buffer.alloc(8 * 1024 * 1024 + 1));
    const fakePi = join(dir, "fake-pi.cjs");
    await writeFile(fakePi, String.raw`#!/usr/bin/env node
const sessionIndex = process.argv.indexOf("--session");
const sessionFile = sessionIndex >= 0 ? process.argv[sessionIndex + 1] : undefined;
let input = "";
let historyEntries = [];
let historyEventsSent = false;
process.stdin.setEncoding("utf8");
process.stdin.on("data", chunk => {
  input += chunk;
  while (input.includes("\n")) {
    const index = input.indexOf("\n");
    const command = JSON.parse(input.slice(0, index));
    input = input.slice(index + 1);
    const base = { type: "response", id: command.id, success: true };
    if (command.type === "get_state") base.data = { model: null, thinkingLevel: "off", isStreaming: false, isCompacting: false, sessionFile, sessionId: "history-test" };
    else if (command.type === "prompt") {
      process.stdout.write(JSON.stringify(base) + "\n");
      process.stdout.write(JSON.stringify({ type: "agent_start" }) + "\n");
      continue;
    }
    else if (command.type === "get_entries" && !historyEventsSent) {
      historyEventsSent = true;
      process.stdout.write(JSON.stringify({ type: "extension_ui_request", id: "notice-during-history", method: "notify", message: "Notice during history load" }) + "\n");
      process.stdout.write(JSON.stringify({ type: "message_start", message: { id: "live-assistant", role: "assistant", timestamp: 2, content: [{ type: "text", text: "Live response" }] } }) + "\n");
      process.stdout.write(JSON.stringify({ type: "message_end", message: { id: "live-assistant", role: "assistant", timestamp: 2, stopReason: "stop", content: [{ type: "text", text: "Live response" }] } }) + "\n");
      process.stdout.write(JSON.stringify({ type: "compaction_end", result: { summary: "History compact", tokensBefore: 100, firstKeptEntryId: "kept-history" } }) + "\n");
      setTimeout(() => {
        const hidden = { role: "custom", customType: "pi-mail", display: false, content: "Repeated mail", timestamp: 4 };
        const mail = { ...hidden, display: true, timestamp: 5 };
        historyEntries = [
          { type: "message", id: "history-user-entry", parentId: null, message: { role: "user", content: "Earlier request", timestamp: 1 } },
          { type: "message", id: "history-assistant-entry", parentId: "history-user-entry", message: { id: "live-assistant", role: "assistant", timestamp: 2, stopReason: "stop", content: [{ type: "text", text: "Live response" }], usage: { input: 100, output: 20, cacheRead: 300, cacheWrite: 100 } } },
          { type: "compaction", id: "history-compaction-entry", parentId: "history-assistant-entry", summary: "History compact", tokensBefore: 100, firstKeptEntryId: "kept-history", timestamp: 3 },
          { type: "custom_message", id: "hidden-mail", parentId: "history-compaction-entry", customType: hidden.customType, display: false, content: hidden.content, timestamp: 100 },
          { type: "custom_message", id: "first-mail", parentId: "hidden-mail", customType: mail.customType, display: true, content: mail.content, timestamp: 101 },
        ];
        base.data = { entries: historyEntries, leafId: "first-mail" };
        const records = [
          { type: "message_start", message: hidden },
          { type: "message_end", message: hidden },
          { type: "message_start", message: mail },
          { type: "message_end", message: mail },
          base,
          // A second identical mail is delivered AFTER the captured snapshot.
          { type: "message_start", message: { ...mail, timestamp: 6 } },
          { type: "message_end", message: { ...mail, timestamp: 6 } },
        ];
        const output = records.map(value => JSON.stringify(value)).join("\n") + "\n";
        historyEntries.push({ type: "custom_message", id: "second-mail", parentId: "first-mail", customType: mail.customType, display: true, content: mail.content, timestamp: 102 });
        process.stdout.write(output);
      }, 25);
      continue;
    }
    else if (command.type === "get_entries") {
      const cursor = historyEntries.findIndex(entry => entry.id === command.since);
      base.data = { entries: cursor >= 0 ? historyEntries.slice(cursor + 1) : historyEntries, leafId: historyEntries.at(-1)?.id ?? null };
    }
    else if (command.type === "get_available_models") base.data = { models: [] };
    else if (command.type === "get_commands") base.data = { commands: [] };
    else if (command.type === "get_session_stats") base.data = { sessionFile, sessionId: "history-test", userMessages: 1, assistantMessages: 0, toolCalls: 0, toolResults: 0, totalMessages: 1, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }, cost: 0 };
    process.stdout.write(JSON.stringify(base) + "\n");
  }
});
process.on("SIGTERM", () => process.exit(0));
`);

    const configuration = runtimeConfiguration(fakePi);
    const secrets = noProxyCredentials();
    const logger = { error: vi.fn(), info: vi.fn() };
    const runtime = new SessionRuntime("session", dir, "History", () => configuration, secrets, logger, {
      onChange: vi.fn(),
      onEditorText: vi.fn(),
    }, host);
    runtimes.push(runtime);

    await runtime.start(sessionFile);
    expect(runtime.view.status).toBe("ready");
    expect(runtime.view.historyStatus).toBe("queued");
    expect(conversationTurns(runtime.view)).toHaveLength(0);

    await runtime.loadHistory(false);
    expect(runtime.view.historyStatus).toBe("deferred");
    expect(conversationTurns(runtime.view)).toHaveLength(0);

    const repeatedAutomaticLoad = runtime.loadHistory(false);
    const explicitLoad = runtime.loadHistory(true);
    await Promise.all([repeatedAutomaticLoad, explicitLoad]);
    expect(runtime.view.historyStatus).toBe("loaded");
    expect(conversationTurns(runtime.view)).toHaveLength(1);
    expect(conversationTurns(runtime.view).flatMap((turn) => turn.items).filter((item) => item.type === "response")).toEqual([
      expect.objectContaining({ type: "response", blocks: [{ type: "text", text: "Live response" }] }),
    ]);
    expect(runtime.view.conversationItems.filter((item) => item.type === "compaction")).toHaveLength(1);
    expect(runtime.view.cacheHitPercent).toBe(60);
    expect(runtime.view.conversationItems.filter((item) => item.type === "customMessage")).toEqual([
      expect.objectContaining({ id: "first-mail", blocks: [{ type: "text", text: "Repeated mail" }] }),
      expect.objectContaining({ id: "second-mail", blocks: [{ type: "text", text: "Repeated mail" }] }),
    ]);
    expect(conversationNotices(runtime.view)).toEqual([
      expect.objectContaining({ text: "Notice during history load" }),
    ]);

    await runtime.sendPrompt("New request", []);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(runtime.view.isStreaming).toBe(true);
    runtime.markHistoryWaiting();
    await expect(runtime.loadHistory(true)).rejects.toThrow("Stop the running session");
    expect(runtime.view.historyStatus).toBe("deferred");
  });

  it("trims slash text, executes extension commands with args, and closes the local turn without agent events", async () => {
    const dir = await mkdtemp(join(tmpdir(), "frostpi-runtime-ext-"));
    const fakePi = join(dir, "fake-pi.cjs");
    await writeFile(fakePi, String.raw`#!/usr/bin/env node
let input = "";
let promptCount = 0;
process.stdin.setEncoding("utf8");
process.stdin.on("data", chunk => {
  input += chunk;
  while (input.includes("\n")) {
    const index = input.indexOf("\n");
    const command = JSON.parse(input.slice(0, index));
    input = input.slice(index + 1);
    const base = { type: "response", id: command.id, success: true };
    if (command.type === "get_state") {
      base.data = {
        model: null,
        thinkingLevel: "off",
        isStreaming: false,
        isCompacting: false,
        pendingMessageCount: 0,
        sessionFile: undefined,
        sessionId: "extension-cmd",
      };
    } else if (command.type === "get_commands") {
      base.data = {
        commands: [
          { name: "toggle-web-proxy", description: "Toggle proxy", source: "extension" },
          { name: "inspect", description: "Inspect", source: "prompt" },
        ],
      };
    } else if (command.type === "get_available_models") base.data = { models: [] };
    else if (command.type === "get_entries") base.data = { entries: [], leafId: null };
    else if (command.type === "get_session_stats") {
      base.data = {
        sessionId: "extension-cmd",
        userMessages: 0,
        assistantMessages: 0,
        toolCalls: 0,
        toolResults: 0,
        totalMessages: 0,
        tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        cost: 0,
      };
    } else if (command.type === "prompt") {
      promptCount += 1;
      process.stdout.write(JSON.stringify({
        type: "extension_ui_request",
        id: "proxy-notify-" + promptCount,
        method: "notify",
        notifyType: "info",
        message: "Proxy enabled\nHTTP_PROXY=http://127.0.0.1:10808\nargs=" + String(command.message),
      }) + "\n");
      process.stdout.write(JSON.stringify(base) + "\n");
      continue;
    }
    process.stdout.write(JSON.stringify(base) + "\n");
  }
});
process.on("SIGTERM", () => process.exit(0));
`);

    const configuration = runtimeConfiguration(fakePi);
    const secrets = noProxyCredentials();
    const logger = { error: vi.fn(), info: vi.fn() };
    const runtime = new SessionRuntime("session", dir, "Extension command", () => configuration, secrets, logger, {
      onChange: vi.fn(),
      onEditorText: vi.fn(),
    }, host);
    runtimes.push(runtime);

    await runtime.start();
    await waitFor(() => runtime.view.commands.some((command) => command.name === "toggle-web-proxy"));

    await runtime.sendPrompt("  /toggle-web-proxy on  ", []);

    expect(runtime.view.isStreaming).toBe(false);
    expect(runtime.view.status).toBe("ready");
    expect(conversationTurns(runtime.view)).toHaveLength(1);
    expect(conversationTurns(runtime.view)[0]?.userMessage?.blocks).toEqual([
      { type: "text", text: "/toggle-web-proxy on" },
    ]);
    expect(conversationTurns(runtime.view)[0]?.status).toBe("completed");
    const notice = conversationTurns(runtime.view)[0]?.items.find((item) => item.type === "notice");
    expect(notice?.type).toBe("notice");
    if (notice?.type === "notice") {
      expect(notice.text).toContain("args=/toggle-web-proxy on");
    }
  });

  it("warns when a known extension command has not confirmed completion before the prompt deadline", async () => {
    const dir = await mkdtemp(join(tmpdir(), "frostpi-runtime-unconfirmed-command-"));
    const fakePi = join(dir, "fake-pi.cjs");
    await writeFile(fakePi, String.raw`#!/usr/bin/env node
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", chunk => {
  input += chunk;
  while (input.includes("\n")) {
    const index = input.indexOf("\n");
    const command = JSON.parse(input.slice(0, index));
    input = input.slice(index + 1);
    const response = { type: "response", id: command.id, success: true };
    if (command.type === "get_state") {
      response.data = { model: null, thinkingLevel: "off", isStreaming: false, isCompacting: false, pendingMessageCount: 0, sessionId: "unconfirmed-command" };
    } else if (command.type === "get_commands") {
      response.data = { commands: [{ name: "external-command", source: "extension" }] };
    } else if (command.type === "get_available_models") response.data = { models: [] };
    else if (command.type === "get_entries") response.data = { entries: [], leafId: null };
    else if (command.type === "get_session_stats") {
      response.data = {
        sessionId: "unconfirmed-command",
        userMessages: 0,
        assistantMessages: 0,
        toolCalls: 0,
        toolResults: 0,
        totalMessages: 0,
        tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        cost: 0,
      };
    } else if (command.type === "prompt") continue;
    process.stdout.write(JSON.stringify(response) + "\n");
  }
});
process.on("SIGTERM", () => process.exit(0));
`);

    const configuration = runtimeConfiguration(fakePi);
    const warnings: string[] = [];
    const runtime = new SessionRuntime(
      "session",
      dir,
      "Unconfirmed command",
      () => configuration,
      noProxyCredentials(),
      { error: vi.fn(), info: vi.fn() },
      {
        onChange: vi.fn(),
        onEditorText: vi.fn(),
        onExtensionCommandCompletionUnconfirmed: (_runtime, message) => warnings.push(message),
      },
      host,
    );
    runtimes.push(runtime);

    await runtime.start();
    await waitFor(() => runtime.view.commands.some((command) => command.name === "external-command"));

    vi.useFakeTimers();
    try {
      const submission = runtime.sendPrompt("/external-command", []);
      await vi.advanceTimersByTimeAsync(30_000);
      await expect(submission).resolves.toBeUndefined();
    } finally {
      vi.useRealTimers();
    }

    const warning = "FrostPi has not confirmed that /external-command completed. Pi may still be waiting for input or may finish later; the session is still running.";
    expect(warnings).toEqual([warning]);
    expect(conversationTurns(runtime.view)[0]?.status).toBe("completed");
    expect(conversationNotices(runtime.view)).toContainEqual(expect.objectContaining({ level: "warning", text: warning }));
  });

  it("does not force-complete a known non-extension slash that starts an agent run", async () => {
    const dir = await mkdtemp(join(tmpdir(), "frostpi-runtime-prompt-"));
    const fakePi = join(dir, "fake-pi.cjs");
    await writeFile(fakePi, String.raw`#!/usr/bin/env node
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", chunk => {
  input += chunk;
  while (input.includes("\n")) {
    const index = input.indexOf("\n");
    const command = JSON.parse(input.slice(0, index));
    input = input.slice(index + 1);
    const base = { type: "response", id: command.id, success: true };
    if (command.type === "get_state") {
      base.data = { model: null, thinkingLevel: "off", isStreaming: false, isCompacting: false, pendingMessageCount: 0, sessionId: "prompt-cmd" };
    } else if (command.type === "get_commands") {
      base.data = { commands: [{ name: "inspect", description: "Inspect", source: "prompt" }] };
    } else if (command.type === "get_available_models") base.data = { models: [] };
    else if (command.type === "get_session_stats") {
      base.data = { sessionId: "prompt-cmd", userMessages: 0, assistantMessages: 0, toolCalls: 0, toolResults: 0, totalMessages: 0, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }, cost: 0 };
    } else if (command.type === "prompt") {
      process.stdout.write(JSON.stringify(base) + "\n");
      process.stdout.write(JSON.stringify({ type: "agent_start" }) + "\n");
      continue;
    }
    process.stdout.write(JSON.stringify(base) + "\n");
  }
});
process.on("SIGTERM", () => process.exit(0));
`);

    const configuration = runtimeConfiguration(fakePi);
    const secrets = noProxyCredentials();
    const logger = { error: vi.fn(), info: vi.fn() };
    const runtime = new SessionRuntime("session", dir, "Prompt command", () => configuration, secrets, logger, {
      onChange: vi.fn(),
      onEditorText: vi.fn(),
    }, host);
    runtimes.push(runtime);

    await runtime.start();
    await waitFor(() => runtime.view.commands.some((command) => command.name === "inspect"));

    await runtime.sendPrompt("/inspect src", []);
    await waitFor(() => runtime.view.isStreaming);

    // Misclassifying as extension would force-complete after idle checks.
    expect(conversationTurns(runtime.view)[0]?.status).toBe("running");
    expect(conversationTurns(runtime.view)[0]?.userMessage?.blocks).toEqual([{ type: "text", text: "/inspect src" }]);
  });

  it("parks explicit steering and follow-up prompts while streaming and clears them on abort", async () => {
    const dir = await mkdtemp(join(tmpdir(), "frostpi-runtime-followup-"));
    const fakePi = join(dir, "fake-pi.cjs");
    await writeFile(fakePi, String.raw`#!/usr/bin/env node
let input = "";
let streaming = false;
process.stdin.setEncoding("utf8");
process.stdin.on("data", chunk => {
  input += chunk;
  while (input.includes("\n")) {
    const index = input.indexOf("\n");
    const command = JSON.parse(input.slice(0, index));
    input = input.slice(index + 1);
    const base = { type: "response", id: command.id, success: true };
    if (command.type === "get_state") {
      base.data = { model: null, thinkingLevel: "off", isStreaming: streaming, isCompacting: false, pendingMessageCount: 0, sessionId: "followup" };
    } else if (command.type === "get_commands") base.data = { commands: [] };
    else if (command.type === "get_available_models") base.data = { models: [] };
    else if (command.type === "get_entries") base.data = { entries: [], leafId: null };
    else if (command.type === "get_session_stats") {
      base.data = { sessionId: "followup", userMessages: 0, assistantMessages: 0, toolCalls: 0, toolResults: 0, totalMessages: 0, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }, cost: 0 };
    } else if (command.type === "prompt") {
      process.stdout.write(JSON.stringify(base) + "\n");
      if (!streaming) {
        streaming = true;
        process.stdout.write(JSON.stringify({ type: "agent_start" }) + "\n");
      } else if (command.message === "queued later") {
        streaming = false;
        process.stdout.write(JSON.stringify({ type: "agent_settled" }) + "\n");
      }
      continue;
    } else if (command.type === "abort") {
      streaming = false;
      process.stdout.write(JSON.stringify(base) + "\n");
      process.stdout.write(JSON.stringify({ type: "agent_settled" }) + "\n");
      continue;
    }
    process.stdout.write(JSON.stringify(base) + "\n");
  }
});
process.on("SIGTERM", () => process.exit(0));
`);

    const configuration = runtimeConfiguration(fakePi);
    const secrets = noProxyCredentials();
    const logger = { error: vi.fn(), info: vi.fn() };
    const runtime = new SessionRuntime("session", dir, "Follow-up", () => configuration, secrets, logger, {
      onChange: vi.fn(),
      onEditorText: vi.fn(),
    }, host);
    runtimes.push(runtime);

    await runtime.start();
    await runtime.sendPrompt("first", []);
    await waitFor(() => runtime.view.isStreaming);
    expect(conversationTurns(runtime.view)).toHaveLength(1);

    await runtime.sendPrompt("redirect now", [], "steer");
    await runtime.sendPrompt("queued later", [], "followUp");
    await waitFor(() => runtime.view.status === "ready");
    expect(conversationTurns(runtime.view)).toHaveLength(1);
    expect(runtime.view.queuedSteers.map((item) => item.text)).toEqual(["redirect now"]);
    expect(runtime.view.queuedFollowUps.map((item) => item.text)).toEqual(["queued later"]);
    await expect(runtime.executeFork("any-entry")).rejects.toThrow("Wait for queued prompts to settle");

    await runtime.abort();
    expect(runtime.view.queuedSteers).toEqual([]);
    expect(runtime.view.queuedFollowUps).toEqual([]);
  });

  it("keeps a turn that starts while the previous settle is being refreshed running", async () => {
    const dir = await mkdtemp(join(tmpdir(), "frostpi-runtime-settle-race-"));
    const fakePi = join(dir, "fake-pi.cjs");
    // After the first turn settles, Pi answers get_state as idle and then, before the
    // command list, starts the next turn: the state FrostPi holds is already stale.
    await writeFile(fakePi, String.raw`#!/usr/bin/env node
let input = "";
let settled = false;
let streaming = false;
process.stdin.setEncoding("utf8");
process.stdin.on("data", chunk => {
  input += chunk;
  while (input.includes("\n")) {
    const index = input.indexOf("\n");
    const command = JSON.parse(input.slice(0, index));
    input = input.slice(index + 1);
    const base = { type: "response", id: command.id, success: true };
    if (command.type === "get_state") {
      base.data = { model: { provider: "fake", id: "fake-model", contextWindow: 10000 }, thinkingLevel: "off", isStreaming: streaming, isCompacting: false, pendingMessageCount: 0, sessionId: "settle-race" };
    } else if (command.type === "get_commands") {
      if (settled && !streaming) {
        streaming = true;
        process.stdout.write(JSON.stringify({ type: "agent_start" }) + "\n");
      }
      base.data = { commands: [] };
    } else if (command.type === "get_available_models") base.data = { models: [] };
    else if (command.type === "get_session_stats") base.data = undefined;
    else if (command.type === "prompt") {
      process.stdout.write(JSON.stringify(base) + "\n");
      for (const type of ["agent_start", "agent_end", "agent_settled"]) process.stdout.write(JSON.stringify(type === "agent_end" ? { type, messages: [], willRetry: false } : { type }) + "\n");
      settled = true;
      continue;
    }
    process.stdout.write(JSON.stringify(base) + "\n");
  }
});
process.on("SIGTERM", () => process.exit(0));
`);

    const runtime = new SessionRuntime("session", dir, "Settle race", () => runtimeConfiguration(fakePi), noProxyCredentials(), { error: vi.fn(), info: vi.fn() }, {
      onChange: vi.fn(),
      onEditorText: vi.fn(),
    }, host);
    runtimes.push(runtime);

    await runtime.start();
    await runtime.sendPrompt("first", []);
    await waitFor(() => runtime.view.isStreaming);
    // Let the settle refresh finish; the stale idle state must not end the new turn.
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(runtime.view).toMatchObject({ isStreaming: true, status: "running" });
  });

  it("refreshes session stats during a long running turn", async () => {
    const dir = await mkdtemp(join(tmpdir(), "frostpi-runtime-live-stats-"));
    const fakePi = join(dir, "fake-pi.cjs");
    await writeFile(fakePi, String.raw`#!/usr/bin/env node
let input = "";
let statsRequests = 0;
process.stdin.setEncoding("utf8");
process.stdin.on("data", chunk => {
  input += chunk;
  while (input.includes("\n")) {
    const index = input.indexOf("\n");
    const command = JSON.parse(input.slice(0, index));
    input = input.slice(index + 1);
    const base = { type: "response", id: command.id, success: true };
    if (command.type === "get_state") {
      base.data = { model: { provider: "fake", id: "fake-model", contextWindow: 10000 }, thinkingLevel: "off", isStreaming: false, isCompacting: false, pendingMessageCount: 0, sessionId: "live-stats" };
    } else if (command.type === "get_commands") base.data = { commands: [] };
    else if (command.type === "get_available_models") base.data = { models: [] };
    else if (command.type === "get_session_stats") {
      statsRequests += 1;
      base.data = {
        sessionId: "live-stats",
        userMessages: 1,
        assistantMessages: 0,
        toolCalls: 0,
        toolResults: 0,
        totalMessages: 1,
        tokens: { input: statsRequests, output: 0, cacheRead: 0, cacheWrite: 0, total: statsRequests },
        cost: 0,
        contextUsage: { tokens: statsRequests * 100, contextWindow: 10000, percent: statsRequests },
      };
    } else if (command.type === "prompt") {
      process.stdout.write(JSON.stringify(base) + "\n");
      process.stdout.write(JSON.stringify({ type: "agent_start" }) + "\n");
      continue;
    }
    process.stdout.write(JSON.stringify(base) + "\n");
  }
});
process.on("SIGTERM", () => process.exit(0));
`);

    const configuration = runtimeConfiguration(fakePi);
    const secrets = noProxyCredentials();
    const logger = { error: vi.fn(), info: vi.fn() };
    const runtime = new SessionRuntime("session", dir, "Live stats", () => configuration, secrets, logger, {
      onChange: vi.fn(),
      onEditorText: vi.fn(),
    }, host);
    runtimes.push(runtime);

    await runtime.start();
    await waitFor(() => runtime.view.stats?.contextUsage?.tokens === 100);

    await runtime.sendPrompt("long turn", []);
    await waitFor(() => runtime.view.isStreaming);

    await waitFor(() => (runtime.view.stats?.contextUsage?.tokens ?? 0) > 100, 4_500);
    expect(runtime.view.stats?.contextUsage?.tokens).toBeGreaterThan(100);
  });

  it("derives cache rate from the latest assistant response while reconciling tree navigation", async () => {
    const dir = await mkdtemp(join(tmpdir(), "frostpi-runtime-tree-"));
    const fakePi = join(dir, "fake-pi.cjs");
    const artifactPath = join(dir, "session-tree.js");
    const launchRecord = join(dir, "launch.json");
    await writeFile(artifactPath, "export default () => {};\n");
    await writeFile(fakePi, String.raw`#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const extensionIndex = process.argv.indexOf("-e");
const artifactPath = extensionIndex >= 0 ? process.argv[extensionIndex + 1] : "";
fs.writeFileSync(${JSON.stringify(launchRecord)}, JSON.stringify({
  artifactPath,
  resultDirectory: process.env.FROSTPI_SESSION_TREE_RESULT_DIR,
  hasToken: Boolean(process.env.FROSTPI_SESSION_TREE_TOKEN),
}));
const entries = [
  { type: "message", id: "root", parentId: null, timestamp: "2026-01-01T00:00:01.000Z", message: { role: "user", content: "Start", timestamp: 1 } },
  { type: "message", id: "answer", parentId: "root", timestamp: "2026-01-01T00:00:02.000Z", message: { role: "assistant", content: [{ type: "text", text: "Answer" }], timestamp: 2, usage: { input: 100, output: 20, cacheRead: 100, cacheWrite: 0 } } },
  { type: "message", id: "old-user", parentId: "answer", timestamp: "2026-01-01T00:00:03.000Z", message: { role: "user", content: "Old path", timestamp: 3 } },
  { type: "message", id: "old-end", parentId: "old-user", timestamp: "2026-01-01T00:00:04.000Z", message: { role: "assistant", content: [{ type: "text", text: "Old end" }], timestamp: 4 } },
  { type: "message", id: "target-user", parentId: "answer", timestamp: "2026-01-01T00:00:05.000Z", message: { role: "user", content: [{ type: "text", text: "Revise this" }, { type: "image", id: "image", fileName: "shot.png", mimeType: "image/png", data: "AA==", size: 1 }], timestamp: 5 } },
];
let leafId = "old-end";
let messages = [entries[0].message, entries[1].message, entries[2].message, entries[3].message];
let failEntries = false;
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", chunk => {
  input += chunk;
  while (input.includes("\n")) {
    const index = input.indexOf("\n");
    const command = JSON.parse(input.slice(0, index));
    input = input.slice(index + 1);
    const response = { type: "response", id: command.id, success: true };
    if (command.type === "get_state") response.data = { model: null, thinkingLevel: "off", isStreaming: false, isCompacting: false, pendingMessageCount: 0, sessionId: "tree-session" };
    else if (command.type === "get_messages") response.data = { messages };
    else if (command.type === "get_entries") {
      if (failEntries) {
        response.success = false;
        response.error = "entry reload failed";
        failEntries = false;
      } else response.data = { entries, leafId };
    }
    else if (command.type === "get_available_models") response.data = { models: [] };
    else if (command.type === "get_commands") response.data = { commands: [
      { name: "frostpi.session-tree:1", source: "extension", sourceInfo: { path: artifactPath, source: "local", scope: "temporary", origin: "top-level" } },
      { name: "visible", source: "extension", sourceInfo: { path: path.join(__dirname, "visible.js"), source: "local", scope: "temporary", origin: "top-level" } },
    ] };
    else if (command.type === "get_session_stats") response.data = { sessionId: "tree-session", userMessages: 3, assistantMessages: 2, toolCalls: 0, toolResults: 0, totalMessages: 5, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }, cost: 0 };
    else if (command.type === "prompt") {
      const encoded = command.message.split(" ")[1];
      const request = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
      if (request.token !== process.env.FROSTPI_SESSION_TREE_TOKEN) throw new Error("wrong token");
      let status = "committed";
      if (request.customInstructions === "cancel") status = "cancelled";
      else if (request.customInstructions === "fail") status = "failed";
      else {
        leafId = "answer";
        messages = [entries[0].message, entries[1].message];
        if (request.customInstructions === "entry-fail") failEntries = true;
      }
      fs.writeFileSync(path.join(process.env.FROSTPI_SESSION_TREE_RESULT_DIR, request.requestId + ".json"), JSON.stringify({ version: 1, requestId: request.requestId, status, leafId }));
    }
    process.stdout.write(JSON.stringify(response) + "\n");
  }
});
process.on("SIGTERM", () => process.exit(0));
`);

    const configuration = argsRecordingConfiguration(fakePi);
    const secrets = noProxyCredentials();
    const runtime = new SessionRuntime("session", dir, "Tree", () => configuration, secrets, { error: vi.fn(), info: vi.fn() }, {
      onChange: vi.fn(),
      onEditorText: vi.fn(),
    }, host, artifactPath);
    runtimes.push(runtime);

    await runtime.start();
    await waitFor(() => runtime.view.sessionTreeAvailable);
    expect(runtime.view.cacheHitPercent).toBeUndefined();
    const launch = JSON.parse(await readFile(launchRecord, "utf8")) as { artifactPath: string; resultDirectory: string; hasToken: boolean };
    expect(launch).toMatchObject({ artifactPath, hasToken: true });
    // The private adapter command is hidden; the Host commands this runtime supports are listed.
    expect(runtime.view.commands.map((command) => command.name)).toEqual(["new", "reload", "name", "alias", "visible"]);
    await runtime.refreshCommands();
    expect(runtime.view.commands.map((command) => command.name)).toEqual(["new", "reload", "name", "alias", "visible"]);
    await expect(runtime.probePiIntegration()).resolves.toEqual({
      available: true,
      commandName: "frostpi.session-tree:1",
    });
    expect(runtime.view.commands.map((command) => command.name)).toEqual(["new", "reload", "name", "alias", "visible"]);
    expect(runtime.view.conversationItems).toContainEqual(
      expect.objectContaining({
        type: "branchControl",
        branchPointId: "answer",
        activeChildEntryId: "old-user",
        pathCount: 2,
      }),
    );
    expect((await runtime.listBranchEnds("answer")).map((choice) => choice.targetId)).toEqual(["old-end", "target-user"]);

    await expect(runtime.navigateTree("target-user", { summarize: true, customInstructions: "cancel" }))
      .resolves.toEqual({ cancelled: true });
    expect(runtime.view.historyStatus).toBe("loaded");
    await expect(runtime.navigateTree("target-user", { summarize: true, customInstructions: "fail" }))
      .rejects.toThrow("Pi did not commit");
    expect(runtime.view.historyStatus).toBe("loaded");

    const result = await runtime.navigateTree("target-user", { summarize: false });

    expect(runtime.id).toBe("session");
    expect(runtime.view.sessionId).toBe("tree-session");
    expect(runtime.view.cacheHitPercent).toBe(50);
    expect(conversationTurns(runtime.view)).toHaveLength(1);
    expect(result).toEqual({
      cancelled: false,
      seed: {
        id: "tree-target-user",
        text: "Revise this",
        images: [{ id: "image", name: "shot.png", mimeType: "image/png", dataUrl: "data:image/png;base64,AA==", size: 1 }],
      },
    });

    await expect(runtime.navigateTree("old-user", { summarize: true, customInstructions: "entry-fail" }))
      .rejects.toThrow("entry reload failed");
    expect(runtime.view.historyStatus).toBe("failed");

    await runtime.stop();
    await expect(access(launch.resultDirectory)).rejects.toThrow();
  });

  it("reconciles a complete retry lifecycle after settlement without duplicate completion", async () => {
    const dir = await mkdtemp(join(tmpdir(), "frostpi-retry-runtime-"));
    const configuration = runtimeConfiguration(streamingFixture);
    const onAgentRunSettled = vi.fn();
    const runtime = new SessionRuntime(
      "retry-session",
      dir,
      "Retry",
      () => configuration,
      noProxyCredentials(),
      { error: vi.fn(), info: vi.fn() },
      { onChange: vi.fn(), onEditorText: vi.fn(), onAgentRunSettled },
      host,
    );
    runtimes.push(runtime);

    await runtime.start();
    await runtime.sendPrompt("retry", []);
    await waitFor(() => runtime.view.status === "ready" && onAgentRunSettled.mock.calls.length === 1);
    await waitFor(() => conversationTurns(runtime.view)[0]?.userMessage?.sourceEntryId !== undefined);

    const projectedTurns = conversationTurns(runtime.view);
    expect(projectedTurns).toHaveLength(1);
    expect(projectedTurns[0]?.status).toBe("completed");
    expect(projectedTurns[0]?.items.filter((item) => item.type === "response").map((item) => (
      item.type === "response"
        ? item.blocks.map((block) => block.type === "text" || block.type === "error" ? block.text : "").join("")
        : ""
    ))).toEqual(["Partial response", "Transient provider error", "E2E response"]);
    expect(projectedTurns[0]?.items.filter((item) => item.type === "notice")).toHaveLength(1);
    expect(onAgentRunSettled).toHaveBeenCalledExactlyOnceWith(runtime, "completed");
  });

  it("finalizes running tools when stopping or losing the Pi process", async () => {
    const dir = await mkdtemp(join(tmpdir(), "frostpi-unresolved-tool-"));
    const fakePi = join(dir, "fake-pi.cjs");
    await writeFile(fakePi, String.raw`#!/usr/bin/env node
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", chunk => {
  input += chunk;
  while (input.includes("\n")) {
    const index = input.indexOf("\n");
    const command = JSON.parse(input.slice(0, index));
    input = input.slice(index + 1);
    const response = { type: "response", id: command.id, success: true };
    if (command.type === "get_state") response.data = { model: null, thinkingLevel: "off", isStreaming: false, isCompacting: false, sessionId: "tool-runtime" };
    else if (command.type === "get_entries") response.data = { entries: [], leafId: null };
    else if (command.type === "get_available_models") response.data = { models: [] };
    else if (command.type === "get_commands") response.data = { commands: [] };
    else if (command.type === "get_session_stats") response.data = { sessionId: "tool-runtime", userMessages: 1, assistantMessages: 1, toolCalls: 1, toolResults: 0, totalMessages: 2, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }, cost: 0 };
    else if (command.type === "prompt") {
      const timestamp = command.message === "restart" ? 20 : 10;
      process.stdout.write(JSON.stringify(response) + "\n");
      process.stdout.write(JSON.stringify({ type: "agent_start" }) + "\n");
      process.stdout.write(JSON.stringify({ type: "message_start", message: { role: "user", content: command.message, timestamp: timestamp - 1 } }) + "\n");
      process.stdout.write(JSON.stringify({ type: "message_start", message: { role: "assistant", content: [], timestamp } }) + "\n");
      process.stdout.write(JSON.stringify({ type: "message_update", assistantMessageEvent: { type: "text_start", contentIndex: 0 } }) + "\n");
      process.stdout.write(JSON.stringify({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: command.message === "restart" ? "new" : "old" } }) + "\n");
      if (command.message === "restart") {
        process.stdout.write(JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "new" }], stopReason: "stop", timestamp } }) + "\n");
        process.stdout.write(JSON.stringify({ type: "agent_end", messages: [], willRetry: false }) + "\n");
        process.stdout.write(JSON.stringify({ type: "agent_settled" }) + "\n");
      } else {
        process.stdout.write(JSON.stringify({ type: "message_update", assistantMessageEvent: { type: "toolcall_start", contentIndex: 1 } }) + "\n");
        process.stdout.write(JSON.stringify({ type: "message_update", assistantMessageEvent: { type: "toolcall_delta", contentIndex: 1, delta: '{"path":"partial.ts"' } }) + "\n");
        if (command.message === "crash") setTimeout(() => process.exit(7), 20);
      }
      continue;
    }
    process.stdout.write(JSON.stringify(response) + "\n");
  }
});
process.on("SIGTERM", () => process.exit(0));
`);
    const configuration = runtimeConfiguration(fakePi);
    const createRuntime = (id: string) => new SessionRuntime(
      id,
      dir,
      "Tool runtime",
      () => configuration,
      noProxyCredentials(),
      { error: vi.fn(), info: vi.fn() },
      { onChange: vi.fn(), onEditorText: vi.fn() },
      host,
    );

    const stopped = createRuntime("stopped-tool");
    runtimes.push(stopped);
    await stopped.start();
    await stopped.sendPrompt("stop", []);
    // The partial arguments arrive in a later write than the tool-call start; stopping
    // between the two would leave nothing to assert on.
    await waitFor(() => projectedTools(stopped.view).some((tool) => tool.state === "preparing" && tool.rawArguments.includes("partial.ts")));
    await stopped.stop();
    expect(projectedTools(stopped.view)[0]).toMatchObject({
      state: "preparing",
      status: "cancelled",
      rawArguments: '{"path":"partial.ts"',
      isError: false,
    });

    await stopped.start();
    await stopped.sendPrompt("restart", []);
    await waitFor(() => stopped.view.status === "ready" && conversationText(stopped.view).at(-1) === "new");
    expect(conversationText(stopped.view)).not.toContain("oldnew");

    const failed = createRuntime("failed-tool");
    runtimes.push(failed);
    await failed.start();
    await failed.sendPrompt("crash", []);
    await waitFor(() => failed.view.status === "failed");
    expect(projectedTools(failed.view)[0]).toMatchObject({
      state: "preparing",
      status: "cancelled",
      rawArguments: '{"path":"partial.ts"',
      isError: false,
    });
  });

  it("exports content-free diagnostics when Pi prints sensitive text to stderr", async () => {
    const dir = await mkdtemp(join(tmpdir(), "frostpi-diagnostics-"));
    const fakePi = join(dir, "fake-pi.cjs");
    await writeFile(fakePi, String.raw`#!/usr/bin/env node
process.stderr.write('Error: provider rejected request {"apiKey":"zz-live-0123456789abcdef","messages":[{"role":"user","content":"private prompt about Project Nightjar"}]}\n');
setTimeout(() => process.exit(1), 20);
`);
    const runtime = new SessionRuntime(
      "diagnostics",
      dir,
      "Diagnostics",
      () => runtimeConfiguration(fakePi),
      noProxyCredentials(),
      { error: vi.fn(), info: vi.fn() },
      { onChange: vi.fn(), onEditorText: vi.fn() },
      host,
    );
    runtimes.push(runtime);

    await expect(runtime.start()).rejects.toThrow();
    // The session's own error display still tells the user why Pi failed.
    expect(runtime.view.error).toContain("Project Nightjar");

    const summary = runtime.diagnosticsSummary();
    // Neither a credential in an unrecognized format nor free text can be redacted
    // reliably, so none of the stderr content may be exported.
    for (const leaked of ["zz-live-0123456789abcdef", "Nightjar", "apiKey", "provider rejected"]) {
      expect(summary).not.toContain(leaked);
    }
    expect(summary).toMatch(/^Last error: .+ \(Pi stderr omitted\)$/m);
    expect(summary).toMatch(/^Pi stderr: \d+ characters captured \(content omitted\)$/m);
    expect(summary).toContain("Status: failed");
  });

  it("applies the Question tool setting only to the started Pi process", async () => {
    const dir = await mkdtemp(join(tmpdir(), "frostpi-question-runtime-"));
    const launchRecord = join(dir, "launch.json");
    const fakePi = join(dir, "fake-pi.cjs");
    const artifactPath = join(dir, "question-tool.js");
    await writeFile(artifactPath, "export default function () {}\n");
    await writeFile(fakePi, String.raw`#!/usr/bin/env node
const fs = require("node:fs");
fs.writeFileSync(${JSON.stringify(launchRecord)}, JSON.stringify({
  args: process.argv.slice(2),
  token: process.env.FROSTPI_QUESTION_TOKEN,
  requestDirectory: process.env.FROSTPI_QUESTION_REQUEST_DIR,
}));
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", chunk => {
  input += chunk;
  while (input.includes("\n")) {
    const index = input.indexOf("\n");
    const command = JSON.parse(input.slice(0, index));
    input = input.slice(index + 1);
    const response = { type: "response", id: command.id, success: true };
    if (command.type === "get_state") response.data = { model: null, thinkingLevel: "off", isStreaming: false, isCompacting: false, sessionId: "question-runtime" };
    else if (command.type === "get_messages") response.data = { messages: [] };
    else if (command.type === "get_entries") response.data = { entries: [], leafId: null };
    else if (command.type === "get_available_models") response.data = { models: [] };
    else if (command.type === "get_commands") response.data = { commands: [] };
    else if (command.type === "get_session_stats") response.data = { sessionId: "question-runtime", userMessages: 0, assistantMessages: 0, toolCalls: 0, toolResults: 0, totalMessages: 0, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }, cost: 0 };
    process.stdout.write(JSON.stringify(response) + "\n");
  }
});
process.on("SIGTERM", () => process.exit(0));
`);

    const configuration = runtimeConfiguration(fakePi);
    configuration.questionToolEnabled = true;
    const runtime = new SessionRuntime(
      "question-session",
      dir,
      "Question",
      () => configuration,
      noProxyCredentials(),
      { error: vi.fn(), info: vi.fn() },
      { onChange: vi.fn(), onEditorText: vi.fn() },
      host,
      undefined,
      artifactPath,
    );
    runtimes.push(runtime);

    await runtime.start();
    const launch = JSON.parse(await readFile(launchRecord, "utf8")) as {
      args: string[];
      token: string;
      requestDirectory: string;
    };
    expect(launch.args).toContain(artifactPath);
    expect(launch.token).toHaveLength(43);
    expect(runtime.view.questionTool).toEqual({ configuredEnabled: true, appliedEnabled: true, restartRequired: false });

    configuration.questionToolEnabled = false;
    runtime.refreshConfigurationState();
    expect(runtime.view.questionTool).toEqual({ configuredEnabled: false, appliedEnabled: true, restartRequired: true });

    await runtime.stop();
    await expect(access(launch.requestDirectory)).rejects.toThrow();
  });

  it("returns to ready when an Oh My Pi runtime settles with session_settled", async () => {
    const dir = await mkdtemp(join(tmpdir(), "frostpi-runtime-omp-settle-"));
    const fakeOmp = join(dir, "fake-omp.cjs");
    await writeFile(fakeOmp, String.raw`#!/usr/bin/env node
let input = "";
const write = value => process.stdout.write(JSON.stringify(value) + "\n");
write({ type: "ready", protocolVersion: 1, supportedProtocolVersions: [1, 2], maxFrameBytes: 1048576, maxReassembledFrameBytes: 67108864 });
process.stdin.setEncoding("utf8");
process.stdin.on("data", chunk => {
  input += chunk;
  while (input.includes("\n")) {
    const index = input.indexOf("\n");
    const command = JSON.parse(input.slice(0, index));
    input = input.slice(index + 1);
    const response = { type: "response", id: command.id, command: command.type, success: true };
    if (command.type === "negotiate_protocol") response.data = { protocolVersion: 2 };
    else if (command.type === "get_state") response.data = { model: null, thinkingLevel: "off", isStreaming: false, isCompacting: false, sessionId: "omp-settle" };
    else if (command.type === "get_available_models") response.data = { models: [] };
    else if (command.type === "get_available_commands") response.data = { commands: [] };
    else if (command.type === "get_commands") { response.success = false; response.error = "Unknown command: get_commands"; }
    else if (command.type === "get_entries") response.data = { entries: [], leafId: null };
    else if (command.type === "get_session_stats") response.data = { sessionId: "omp-settle", userMessages: 1, assistantMessages: 1, toolCalls: 0, toolResults: 0, totalMessages: 2, tokens: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, total: 15 }, cost: 0 };
    else if (command.type === "prompt") {
      write(response);
      write({ type: "agent_start" });
      write({ type: "message_start", message: { role: "user", content: command.message, timestamp: 1 } });
      write({ type: "message_start", message: { role: "assistant", id: "a1", timestamp: 2, content: [] } });
      write({ type: "message_end", message: { id: "a1", role: "assistant", provider: "opencode-go", model: "deepseek", timestamp: 2, stopReason: "stop", content: [{ type: "text", text: "ok" }] } });
      write({ type: "agent_end", messages: [] });
      write({ type: "prompt_result", id: command.id, agentInvoked: true, status: "completed" });
      write({ type: "session_settled" });
      continue;
    }
    write(response);
  }
});
process.on("SIGTERM", () => process.exit(0));
`);

    const configuration = runtimeConfiguration(fakeOmp, "oh-my-pi");
    const completed = vi.fn();
    const runtime = new SessionRuntime(
      "omp-settle",
      dir,
      "OMP settle",
      () => configuration,
      noProxyCredentials(),
      { error: vi.fn(), info: vi.fn() },
      { onChange: vi.fn(), onEditorText: vi.fn(), onAgentRunSettled: completed },
      host,
    );
    runtimes.push(runtime);

    await runtime.start();
    await runtime.sendPrompt("hi", []);
    await waitFor(() => completed.mock.calls.length === 1);

    expect(runtime.view.status).toBe("ready");
    expect(runtime.view.isStreaming).toBe(false);
    expect(conversationTurns(runtime.view).at(-1)?.status).toBe("completed");
  });
});

function conversationTurns(view: Readonly<SessionViewModel>): AgentTurnView[] {
  return view.conversationItems.filter((item): item is AgentTurnView => item.type === "turn");
}

function projectedTools(view: Readonly<SessionViewModel>) {
  return conversationTurns(view)
    .flatMap((turn) => turn.items)
    .filter((item) => item.type === "tool")
    .map((item) => item.tool);
}

function conversationText(view: Readonly<SessionViewModel>): string[] {
  return conversationTurns(view).flatMap((turn) => turn.items.flatMap((item) => {
    if (item.type === "reasoning") return [item.text];
    if (item.type !== "response") return [];
    return item.blocks.flatMap((block) => block.type === "text" || block.type === "error" ? block.text : []);
  }));
}

function conversationNotices(view: Readonly<SessionViewModel>): SessionNoticeView[] {
  return view.conversationItems.flatMap((item) => {
    if (item.type === "notice") return [item];
    if (item.type !== "turn") return [];
    return item.items.filter((turnItem): turnItem is SessionNoticeView => turnItem.type === "notice");
  });
}

function runtimeConfiguration(piExecutable: string, runtimeCompatibility: RuntimeCompatibility = "pi"): FrostPiConfiguration {
  return {
    piExecutable,
    runtimeCompatibility,
    piArguments: [],
    startSessionOnOpen: true,
    sendOnEnter: true, streamingBehavior: "followUp" as const,
    collapseTurnTrace: true, collapseRunningTurnTrace: true,
    questionToolEnabled: false,
    maxImageBytes: 10 * 1024 * 1024,
    diagnosticsLevel: "info" as const,
    experimentalNotificationsEnabled: true,
    proxy: { mode: "inherit" as const },
    fileMentionRespectSearchExclude: true,
    fileMentionRespectIgnoreFiles: true,
    fileMentionFollowSymlinks: true,
    fileMentionIndexCache: false,
  };
}

function argsRecordingConfiguration(piExecutable: string) {
  return { ...runtimeConfiguration(piExecutable), piArguments: ["--no-extensions"] };
}

/** Writes a fake Pi CLI that records its argv to FROSTPI_TEST_ARGS_FILE and answers the rpc handshake. */
async function writeArgsRecordingPi(dir: string): Promise<string> {
  const fakePi = join(dir, "fake-pi.cjs");
  await writeFile(fakePi, String.raw`#!/usr/bin/env node
const fs = require("node:fs");
fs.writeFileSync(process.env.FROSTPI_TEST_ARGS_FILE, JSON.stringify(process.argv.slice(2)));
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", chunk => {
  input += chunk;
  while (input.includes("\n")) {
    const index = input.indexOf("\n");
    const command = JSON.parse(input.slice(0, index));
    input = input.slice(index + 1);
    const response = { type: "response", id: command.id, success: true };
    if (command.type === "get_state") response.data = { model: null, thinkingLevel: "off", isStreaming: false, isCompacting: false, sessionId: "memory" };
    else if (command.type === "get_available_models") response.data = { models: [] };
    else if (command.type === "get_commands") response.data = { commands: [] };
    else if (command.type === "get_entries") response.data = { entries: [], leafId: null };
    else if (command.type === "get_session_stats") response.data = { sessionId: "memory", userMessages: 0, assistantMessages: 0, toolCalls: 0, toolResults: 0, totalMessages: 0, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }, cost: 0 };
    process.stdout.write(JSON.stringify(response) + "\n");
  }
});
process.on("SIGTERM", () => process.exit(0));
`);
  return fakePi;
}

async function writeCacheMissPi(dir: string): Promise<string> {
  const fakePi = join(dir, "fake-cache-miss-pi.cjs");
  await writeFile(fakePi, String.raw`#!/usr/bin/env node
let input = "";
const model = { provider: "anthropic", id: "claude", name: "Claude", cost: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 } };
const write = value => process.stdout.write(JSON.stringify(value) + "\n");
write({ type: "ready", protocolVersion: 1, supportedProtocolVersions: [1, 2], maxFrameBytes: 1048576, maxReassembledFrameBytes: 67108864 });
const assistant = (id, timestamp, inputTokens, cacheRead, cacheWrite, stopReason) => ({
  id,
  role: "assistant",
  provider: "anthropic",
  model: "claude",
  timestamp,
  stopReason,
  content: [{ type: "text", text: id }],
  usage: {
    input: inputTokens,
    output: 0,
    cacheRead,
    cacheWrite,
    totalTokens: inputTokens + cacheRead + cacheWrite,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  },
});
process.stdin.setEncoding("utf8");
process.stdin.on("data", chunk => {
  input += chunk;
  while (input.includes("\n")) {
    const index = input.indexOf("\n");
    const command = JSON.parse(input.slice(0, index));
    input = input.slice(index + 1);
    const response = { type: "response", id: command.id, command: command.type, success: true };
    if (command.type === "negotiate_protocol") response.data = { protocolVersion: 2 };
    else if (command.type === "get_state") response.data = { model, thinkingLevel: "off", isStreaming: false, isCompacting: false, sessionId: "cache-miss" };
    else if (command.type === "get_available_models") response.data = { models: [model] };
    else if (command.type === "get_commands") response.data = { commands: [] };
    else if (command.type === "get_entries") response.data = { entries: [], leafId: null };
    else if (command.type === "get_session_stats") response.data = { sessionId: "cache-miss", userMessages: 1, assistantMessages: 2, toolCalls: 1, toolResults: 1, totalMessages: 4, tokens: { input: 54000, output: 0, cacheRead: 5000, cacheWrite: 1000, total: 60000 }, cost: 0 };
    else if (command.type === "prompt") {
      write(response);
      write({ type: "agent_start" });
      write({ type: "message_start", message: { role: "user", content: command.message, timestamp: 1 } });
      const first = assistant("a1", 2, 29000, 0, 1000, "toolUse");
      write({ type: "message_start", message: { role: "assistant", id: "a1", timestamp: 2, content: [] } });
      write({ type: "message_end", message: first });
      const second = assistant("a2", 3, 25000, 5000, 0, "stop");
      write({ type: "message_start", message: { role: "assistant", id: "a2", timestamp: 3, content: [] } });
      write({ type: "message_end", message: second });
      setTimeout(() => write({ type: "agent_settled" }), 80);
      continue;
    }
    write(response);
  }
});
process.on("SIGTERM", () => process.exit(0));
`);
  return fakePi;
}

/** Refuses selection after stderr, or applies it after the test's request deadline. */
async function writeInheritedModelPi(dir: string): Promise<string> {
  const fakePi = join(dir, "fake-inherited-model-pi.cjs");
  await writeFile(join(dir, "applied-model.log"), "");
  await writeFile(fakePi, String.raw`#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
let input = "";
let model = { provider: "startup-provider", id: "startup-model", name: "Startup" };
const write = value => process.stdout.write(JSON.stringify(value) + "\n");
const rejectInherited = process.argv.includes("--reject-inherited-model");
process.stdin.setEncoding("utf8");
process.stdin.on("data", chunk => {
  input += chunk;
  while (input.includes("\n")) {
    const index = input.indexOf("\n");
    const command = JSON.parse(input.slice(0, index));
    input = input.slice(index + 1);
    const response = { type: "response", id: command.id, success: true };
    if (command.type === "set_model") {
      if (rejectInherited) {
        // Pi can print a startup warning before refusing the model.
        process.stderr.write("Synthetic startup warning: model not available\n");
        setTimeout(() => write({ ...response, success: false, error: "Model not found" }), 50);
        continue;
      }
      setTimeout(() => {
        model = { provider: command.provider, id: command.modelId, name: command.modelId };
        fs.writeFileSync(path.join(process.cwd(), "applied-model.log"), model.provider + "/" + model.id + "\n");
        write({ ...response, data: model });
      }, 400);
      continue;
    }
    if (command.type === "get_state") response.data = { model, thinkingLevel: "off", isStreaming: false, isCompacting: false };
    else if (command.type === "get_available_models") response.data = { models: [model] };
    else if (command.type === "get_commands") response.data = { commands: [] };
    else if (command.type === "get_entries") response.data = { entries: [], leafId: null };
    else if (command.type === "get_session_stats") response.data = {};
    write(response);
  }
});
process.on("SIGTERM", () => process.exit(0));
`);
  return fakePi;
}

async function waitFor(predicate: () => boolean, timeoutMs = 1_000): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error("Timed out waiting for condition");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
