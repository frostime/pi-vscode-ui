import type { RpcModel, RpcSessionEntry } from "@frostime/pi-rpc";
import { describe, expect, it, vi } from "vitest";

import { ConversationProjection } from "../../src/core/conversation/ConversationProjection.js";
import type { AgentTurnView, SessionNoticeView } from "../../src/shared/model/conversationModel.js";
import type { BoundToolCallView } from "../../src/shared/model/toolCallModel.js";

describe("ConversationProjection", () => {
  it.each(["unaligned extension delivery", "optimistic queue overflow"])("reloads authoritative user identities after an %s", (scenario) => {
    const projection = new ConversationProjection();
    projection.appendUserPrompt("initial", [], 1);
    const initial = { role: "user", content: "initial", timestamp: 1 };
    projection.applyEvent({ type: "message_start", message: initial });
    projection.applyEvent({ type: "message_end", message: initial });
    const before = turns(projection.read().items)[0]!.userMessage!;
    expect(before.forkEligible).toBe(true);

    if (scenario === "optimistic queue overflow") projection.enqueueSteer("queued", [], 1);
    const injected = { role: "user", content: "injected", timestamp: 1 };
    projection.applyEvent({ type: "message_start", message: injected });
    projection.applyEvent({ type: "message_end", message: injected });

    const visible = turns(projection.read().items);
    expect(visible.map(userText)).toEqual(scenario === "optimistic queue overflow" ? ["initial", "queued"] : ["initial"]);
    expect(visible.every((turn) => turn.userMessage?.forkEligible === undefined)).toBe(true);
    expect(projection.liveForkTarget(before.id)).toBeUndefined();

    if (scenario === "optimistic queue overflow") {
      const queued = { role: "user", content: "queued", timestamp: 2 };
      projection.applyEvent({ type: "message_start", message: queued });
      projection.applyEvent({ type: "message_end", message: queued });
    }
    projection.enqueueSteer("later steer", [], 3);
    const later = { role: "user", content: "later steer", timestamp: 3 };
    projection.applyEvent({ type: "message_start", message: later });
    projection.applyEvent({ type: "message_end", message: later });
    projection.applyEvent({ type: "agent_settled" });
    const entries = [
      userEntry("initial-entry", null, "initial", 1),
      userEntry("injected-entry", "initial-entry", "injected", 1),
      ...(scenario === "optimistic queue overflow" ? [userEntry("queued-entry", "injected-entry", "queued", 2)] : []),
      userEntry("steer-entry", scenario === "optimistic queue overflow" ? "queued-entry" : "injected-entry", "later steer", 3),
    ];
    const snapshot = projection.read();
    expect(projection.reconcileEntries(entries, [], projection.liveForkCheckpoint)).toBe("reload");
    expect(projection.read().items).toBe(snapshot.items);
    expect(projection.read().contentRevision).toBe(snapshot.contentRevision);
    expect(turns(projection.read().items).every((turn) => turn.userMessage?.sourceEntryId === undefined)).toBe(true);

    projection.replaceEntries(entries, [], projection.liveForkCheckpoint);
    expect(turns(projection.read().items).map((turn) => [userText(turn), turn.userMessage?.sourceEntryId])).toEqual([
      ["initial", "initial-entry"], ["injected", "injected-entry"],
      ...(scenario === "optimistic queue overflow" ? [["queued", "queued-entry"]] : []),
      ["later steer", "steer-entry"],
    ]);

    projection.appendUserPrompt("next run", [], 4);
    const next = { role: "user", content: "next run", timestamp: 4 };
    projection.applyEvent({ type: "message_start", message: next });
    projection.applyEvent({ type: "message_end", message: next });
    expect(projection.reconcileEntries([userEntry("next-entry", "steer-entry", "next run", 4)], [], projection.liveForkCheckpoint)).toBe("applied");
    expect(turns(projection.read().items).at(-1)?.userMessage?.sourceEntryId).toBe("next-entry");
  });

  it("shows Pi’s persisted AbortError as stopped and preserves other errors", () => {
    const projection = new ConversationProjection();
    const message = { role: "assistant", timestamp: 2, content: [], stopReason: "error", errorMessage: "This operation was aborted" };
    projection.appendUserPrompt("Run worker", [], 1);
    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_end", message });
    projection.applyEvent({ type: "agent_settled", aborted: true });
    const expected = { type: "turn", status: "aborted", items: [{ type: "response", status: "aborted", blocks: [] }] };
    expect(projection.read().items[0]).toMatchObject(expected);

    const entry = { id: "a", parentId: "u", type: "message", timestamp: 2, message };
    const user = userEntry("u", null, "Run worker", 1);
    projection.replaceEntries([user, entry], []);
    expect(projection.read().items[0]).toMatchObject(expected);
    projection.replaceEntries([user, { ...entry, message: { ...message, errorMessage: "Provider unavailable" } }], []);
    expect(projection.read().items[0]).toMatchObject({
      status: "error", items: [{ type: "response", blocks: [{ type: "error", text: "Provider unavailable" }] }],
    });
  });

  it("replaces the last measurement while waiting for the next provider stream", () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(1_000);
    try {
      const projection = new ConversationProjection();
      projection.applyEvent({ type: "message_end", message: {
        role: "assistant", timestamp: 100, content: "first", usage: { output: 21 }, durationMs: 500, stopReason: "toolUse",
      } });
      projection.applyEvent({ type: "tool_execution_start", toolCallId: "tool-1", toolName: "read" });
      expect(projection.read().responseMetrics?.outputTokens).toBe(21);
      projection.applyEvent({ type: "tool_execution_end", toolCallId: "tool-1", toolName: "read", result: "done" });

      const revision = projection.read().contentRevision;
      projection.applyEvent({ type: "turn_start" });
      expect(projection.read().responseMetrics).toEqual({ startedAt: 1_000 });
      expect(projection.read().contentRevision).toBe(revision);
      clock.mockReturnValue(3_500);
      projection.applyEvent({ type: "message_start", message: {
        role: "assistant", timestamp: 1_100, content: "a".repeat(400), usage: { output: 1 },
      } });
      expect(projection.read().responseMetrics).toEqual({ startedAt: 1_100, outputTokens: 100, estimated: true });
    } finally {
      clock.mockRestore();
    }
  });

  it.each([false, true])("keeps the pending request through steering delivery (recovering: %s)", (recovering) => {
    const projection = new ConversationProjection();
    projection.appendUserPrompt("initial", [], 1);
    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "initial", timestamp: 1 } });
    projection.enqueueSteer("queued", [], 2);
    if (recovering) projection.beginQueueRecovery();
    projection.applyEvent({ type: "turn_start" });
    const waiting = projection.read().responseMetrics;
    expect(waiting?.startedAt).toBeTypeOf("number");
    expect(waiting?.outputTokens).toBeUndefined();
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "queued", timestamp: 2 } });
    expect(projection.read().responseMetrics).toEqual(waiting);
    projection.applyEvent({ type: "agent_settled", aborted: true });
    expect(projection.read().responseMetrics).toBeUndefined();

    projection.applyEvent({ type: "turn_start" });
    projection.finalizeLiveState();
    expect(projection.read().responseMetrics).toBeUndefined();
    projection.applyEvent({ type: "turn_start" });
    projection.replaceEntries([], []);
    expect(projection.read().responseMetrics).toBeUndefined();
  });

  it("uses an observed request duration when the provider supplies no usable duration", () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(100);
    try {
      const projection = new ConversationProjection();
      projection.applyEvent({ type: "turn_start" });
      const message = { role: "assistant", id: "r", content: "done", usage: { output: 3 }, stopReason: "stop" };
      projection.applyEvent({ type: "message_start", message });
      clock.mockReturnValue(800);
      projection.applyEvent({ type: "message_end", message: { ...message, durationMs: 0 } });
      expect(projection.read().responseMetrics).toEqual({ startedAt: 100, durationMs: 700, outputTokens: 3 });
    } finally {
      clock.mockRestore();
    }
  });

  it("estimates growing output when streamed usage stays at the initial count", () => {
    const projection = new ConversationProjection();
    const message = { role: "assistant", timestamp: 100, content: [], usage: { output: 1 } };
    projection.applyEvent({ type: "message_start", message });
    projection.applyEvent({ type: "message_update", usage: message.usage, assistantMessageEvent: { type: "text_start", contentIndex: 0 } });
    for (const [added, expected] of [[400, 100], [3_600, 1_000]] as const) {
      projection.applyEvent({ type: "message_update", usage: message.usage, assistantMessageEvent: {
        type: "text_delta", contentIndex: 0, delta: "a".repeat(added),
      } });
      expect(projection.read().responseMetrics).toMatchObject({ outputTokens: expected, estimated: true });
    }
    projection.applyEvent({ type: "message_end", message: { ...message,
      content: [{ type: "text", text: "a".repeat(4_000) }], usage: { output: 937 }, durationMs: 2_500, stopReason: "stop",
    } });
    expect(projection.read().responseMetrics).toEqual({ startedAt: 100, outputTokens: 937, durationMs: 2_500 });
  });

  it("tracks output for each response and freezes Pi's final measurement", () => {
    const projection = new ConversationProjection();
    const first = { role: "assistant", id: "first", timestamp: 100, content: [] };
    projection.applyEvent({ type: "message_start", message: first });
    expect(projection.read().responseMetrics).toEqual({ startedAt: 100 });
    projection.applyEvent({ type: "message_update", assistantMessageEvent: { type: "text_start", contentIndex: 0 } });
    projection.applyEvent({ type: "message_update", usage: { output: 3 }, assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "Hello" } });
    expect(projection.read().responseMetrics).toEqual({ startedAt: 100, outputTokens: 2, estimated: true });
    projection.applyEvent({ type: "message_end", message: { ...first, usage: { output: 8 }, durationMs: 400, stopReason: "toolUse" } });
    expect(projection.read().responseMetrics).toEqual({ startedAt: 100, durationMs: 400, outputTokens: 8 });

    const next = { ...first, id: "next", timestamp: 700 };
    projection.applyEvent({ type: "message_start", message: next });
    projection.applyEvent({ type: "message_end", message: { ...first, usage: { output: 99 }, durationMs: 900 } });
    expect(projection.read().responseMetrics).toEqual({ startedAt: 700 });
    projection.applyEvent({ type: "message_end", message: { ...next, usage: { output: 10 }, durationMs: 500, stopReason: "stop" } });
    projection.applyEvent({ type: "agent_settled" });
    expect(projection.read().responseMetrics).toEqual({ startedAt: 700, durationMs: 500, outputTokens: 10 });
    projection.replaceEntries([], []);
    expect(projection.read().responseMetrics).toBeUndefined();
  });

  it("keeps the final estimate when Pi supplies no positive output count", () => {
    const projection = new ConversationProjection();
    projection.applyEvent({ type: "message_end", message: {
      role: "assistant", timestamp: 100, content: "finished", usage: { output: 0 }, durationMs: 800, stopReason: "stop",
    } });
    expect(projection.read().responseMetrics).toEqual({ startedAt: 100, outputTokens: 2, durationMs: 800, estimated: true });
  });

  it("clears the failed attempt before retrying with a new estimate", () => {
    const projection = new ConversationProjection();
    const failed = { role: "assistant", timestamp: 100, content: "abcd" };
    projection.applyEvent({ type: "message_start", message: failed });
    projection.applyEvent({ type: "message_end", message: { ...failed, stopReason: "error", errorMessage: "Offline" } });
    projection.applyEvent({ type: "agent_end", willRetry: true });
    projection.applyEvent({ type: "auto_retry_start", attempt: 2 });
    expect(projection.read().responseMetrics).toBeUndefined();
    projection.applyEvent({ type: "message_start", message: { ...failed, timestamp: 500, content: "retrying" } });
    expect(projection.read().responseMetrics).toEqual({ startedAt: 500, estimated: true, outputTokens: 2 });
    projection.applyEvent({ type: "agent_settled", aborted: true });
    expect(projection.read().responseMetrics).toBeUndefined();
  });

  it("clears an aborted response and discards a live timer when the process stops", () => {
    const projection = new ConversationProjection();
    const message = { role: "assistant", timestamp: 100, content: [] };
    projection.applyEvent({ type: "message_start", message });
    projection.applyEvent({ type: "message_end", message: { ...message, usage: { output: 9 }, durationMs: 250, stopReason: "aborted" } });
    expect(projection.read().responseMetrics).toBeUndefined();
    projection.applyEvent({ type: "message_start", message: { ...message, timestamp: 400 } });
    projection.finalizeLiveState();
    expect(projection.read().responseMetrics).toBeUndefined();
  });

  it("keeps thinking and text from a buffered response in its token estimate", () => {
    const projection = new ConversationProjection();
    const message = { role: "assistant", timestamp: 1_000, content: [] };
    projection.applyEvent({ type: "message_start", message });
    projection.applyEvent({ type: "message_update", assistantMessageEvent: { type: "thinking_start", contentIndex: 0 } });
    projection.applyEvent({ type: "message_update", assistantMessageEvent: { type: "thinking_delta", contentIndex: 0, delta: "abcd".repeat(200) } });
    expect(projection.read().responseMetrics).toMatchObject({ outputTokens: 200, estimated: true });
    projection.applyEvent({ type: "message_update", assistantMessageEvent: { type: "text_start", contentIndex: 1 } });
    projection.applyEvent({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 1, delta: "abcd".repeat(220) } });
    expect(projection.read().responseMetrics).toEqual({
      startedAt: 1_000, outputTokens: 420, estimated: true,
    });
    projection.applyEvent({ type: "message_end", message: { ...message, usage: { output: 420 }, durationMs: 3_500, stopReason: "stop" } });
    expect(projection.read().responseMetrics).toEqual({ startedAt: 1_000, outputTokens: 420, durationMs: 3_500 });
  });

  it("does not report content changes for lifecycle events with no projected effect", () => {
    const projection = new ConversationProjection();
    const initialRevision = projection.read().contentRevision;

    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "agent_settled" });

    expect(projection.read().contentRevision).toBe(initialRevision);
  });

  it("projects every qualifying cache miss at its assistant message_end boundary", () => {
    const projection = new ConversationProjection();
    projection.configureCacheMissNotices(true);
    projection.appendUserPrompt("Run tools", [], 1);
    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "Run tools", timestamp: 1 } });

    applyCompletedAssistant(projection, cacheAssistant("m1", 2, 29_000, 0, 1_000, "toolUse"));
    expect(cacheMissNotices(projection)).toEqual([]);

    applyCompletedAssistant(projection, cacheAssistant("m2", 3, 25_000, 5_000, 0, "toolUse"));
    expect(cacheMissNotices(projection)).toHaveLength(1);

    applyCompletedAssistant(projection, cacheAssistant("m3", 4, 27_000, 3_000, 0, "stop"));
    expect(cacheMissNotices(projection)).toHaveLength(2);
    const lastItem = projection.read().items.flatMap((item) => item.type === "turn" ? item.items : [item]).at(-1);
    expect(lastItem?.type).toBe("notice");
  });

  it("rebuilds cache notices from history without duplicating a live notice on persisted takeover", () => {
    const projection = new ConversationProjection();
    projection.configureCacheMissNotices(true);
    projection.replaceEntries([
      userEntry("u1", null, "Run tools", 1),
      cacheAssistantEntry("a1", "u1", cacheAssistant("m1", 2, 29_000, 0, 1_000, "toolUse")),
    ], []);

    applyCompletedAssistant(projection, cacheAssistant("m2", 3, 25_000, 5_000, 0, "stop"));
    expect(cacheMissNotices(projection)).toHaveLength(1);

    expect(projection.reconcileEntries([
      cacheAssistantEntry("a2", "a1", cacheAssistant("m2", 3, 25_000, 5_000, 0, "stop")),
    ], [])).toBe("applied");
    expect(cacheMissNotices(projection)).toHaveLength(1);

    const rebuilt = new ConversationProjection();
    rebuilt.configureCacheMissNotices(true);
    rebuilt.replaceEntries([
      userEntry("u1", null, "Run tools", 1),
      cacheAssistantEntry("a1", "u1", cacheAssistant("m1", 2, 29_000, 0, 1_000, "toolUse")),
      cacheAssistantEntry("a2", "a1", cacheAssistant("m2", 3, 25_000, 5_000, 0, "stop")),
    ], []);
    expect(cacheMissNotices(rebuilt).map((notice) => notice.text)).toEqual([
      expect.stringContaining("25k"),
    ]);
  });

  it("resets once when a live compaction is later adopted by its persisted entry", () => {
    const projection = new ConversationProjection();
    projection.configureCacheMissNotices(true);
    projection.replaceEntries([
      userEntry("u1", null, "Compact", 1),
      cacheAssistantEntry("a1", "u1", cacheAssistant("m1", 2, 49_000, 0, 1_000, "toolUse")),
    ], []);
    projection.applyEvent({
      type: "compaction_end",
      result: { summary: "Compact", tokensBefore: 50_000, firstKeptEntryId: "kept-1" },
    });

    applyCompletedAssistant(projection, cacheAssistant("m2", 3, 29_000, 0, 1_000, "toolUse"));
    expect(projection.reconcileEntries([
      entry("compaction", "c1", "a1", {
        summary: "Compact",
        tokensBefore: 50_000,
        firstKeptEntryId: "kept-1",
        timestamp: 2,
      }),
    ], [])).toBe("applied");
    applyCompletedAssistant(projection, cacheAssistant("m3", 4, 25_000, 5_000, 0, "stop"));

    expect(cacheMissNotices(projection).map((notice) => notice.text)).toEqual([
      expect.stringContaining("25k"),
    ]);
  });

  it("resets historical analysis at a branch summary", () => {
    const projection = new ConversationProjection();
    projection.configureCacheMissNotices(true);
    projection.replaceEntries([
      userEntry("u1", null, "Branch", 1),
      cacheAssistantEntry("a1", "u1", cacheAssistant("m1", 2, 49_000, 0, 1_000, "toolUse")),
      entry("branch_summary", "s1", "a1", { summary: "Other path", timestamp: 3 }),
      cacheAssistantEntry("a2", "s1", cacheAssistant("m2", 4, 30_000, 0, 0, "stop")),
    ], []);

    expect(cacheMissNotices(projection)).toEqual([]);
  });

  it("uses failed requests as the next baseline without displaying their cache miss", () => {
    const projection = new ConversationProjection();
    projection.configureCacheMissNotices(true);
    projection.appendUserPrompt("Retry", [], 1);
    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "Retry", timestamp: 1 } });

    applyCompletedAssistant(projection, cacheAssistant("m1", 2, 49_000, 0, 1_000, "toolUse"));
    applyCompletedAssistant(projection, cacheAssistant("m2", 3, 30_000, 0, 0, "error"));
    applyCompletedAssistant(projection, cacheAssistant("m3", 4, 25_000, 25_000, 0, "stop"));

    expect(cacheMissNotices(projection)).toEqual([]);
  });

  it("removes derived cache notices when the Pi setting is disabled", () => {
    const projection = new ConversationProjection();
    projection.configureCacheMissNotices(true);
    projection.replaceEntries([
      userEntry("u1", null, "Run tools", 1),
      cacheAssistantEntry("a1", "u1", cacheAssistant("m1", 2, 29_000, 0, 1_000, "toolUse")),
      cacheAssistantEntry("a2", "a1", cacheAssistant("m2", 3, 25_000, 5_000, 0, "stop")),
    ], []);
    expect(cacheMissNotices(projection)).toHaveLength(1);

    projection.configureCacheMissNotices(false);

    expect(cacheMissNotices(projection)).toEqual([]);
  });

  it("reports model-switch and idle misses as separate notices", () => {
    const projection = new ConversationProjection();
    projection.configureCacheMissNotices(true);
    projection.setCacheModels(cacheModels);
    projection.replaceEntries([
      userEntry("u1", null, "Continue", 1),
      cacheAssistantEntry("a1", "u1", cacheAssistant("m1", 1, 49_000, 0, 1_000, "toolUse")),
      cacheAssistantEntry("a2", "a1", cacheAssistant(
        "m2",
        2,
        30_000,
        0,
        0,
        "toolUse",
        { provider: "openai", model: "gpt", inputCost: 0.06 },
      )),
      cacheAssistantEntry("a3", "a2", cacheAssistant(
        "m3",
        5 * 60 * 1_000 + 2,
        25_000,
        5_000,
        0,
        "stop",
        { provider: "openai", model: "gpt", inputCost: 0.05, cacheReadCost: 0.001 },
      )),
    ], []);

    expect(cacheMissNotices(projection)).toHaveLength(2);
  });

  it("preserves active-path order across turns, branch edges, boundaries, and custom blocks", () => {
    const projection = new ConversationProjection();
    projection.replaceEntries([
      userEntry("u1", null, "Start", 1),
      assistantEntry("a1", "u1", [{ type: "text", text: "Done" }], "stop", 2),
      entry("compaction", "c1", "a1", { summary: "Earlier context", tokensBefore: 1200, timestamp: 3 }),
      entry("custom_message", "custom1", "c1", {
        customType: "session-prune",
        display: true,
        content: [
          { type: "text", text: "before" },
          { type: "image", data: "AA==", mimeType: "image/png" },
          { type: "text", text: "after" },
        ],
        timestamp: 4,
      }),
      entry("branch_summary", "summary1", "custom1", { summary: "Other path", timestamp: 5 }),
      userEntry("u2", "summary1", "Continue", 6),
    ], [{ branchPointId: "a1", activeChildEntryId: "c1", pathCount: 2 }]);

    const items = projection.read().items;
    expect(items.map((item) => item.type)).toEqual([
      "turn",
      "branchControl",
      "compaction",
      "customMessage",
      "branchSummary",
      "turn",
    ]);
    expect(items[3]).toMatchObject({
      id: "custom1",
      type: "customMessage",
      blocks: [
        { type: "text", text: "before" },
        { type: "images", images: [expect.objectContaining({ id: "custom1-image-1" })] },
        { type: "text", text: "after" },
      ],
    });
    expect(turns(items).map((turn) => turn.userMessage?.sourceEntryId)).toEqual(["u1", "u2"]);
  });

  it("places a non-user branch edge inside its visual turn and updates the existing tool call", () => {
    const projection = new ConversationProjection();
    projection.replaceEntries([
      userEntry("u1", null, "Inspect", 1),
      assistantEntry("a1", "u1", [{ type: "toolCall", id: "t1", name: "read", arguments: { path: "a.ts" } }], "toolUse", 2),
      toolResultEntry("r1", "a1", "t1", "body", 3),
      assistantEntry("a2", "r1", [{ type: "text", text: "Finished" }], "stop", 4),
    ], [{ branchPointId: "a1", activeChildEntryId: "r1", pathCount: 2 }]);

    const [turn] = turns(projection.read().items);
    expect(turn?.items.map((item) => item.type)).toEqual(["tool", "branchControl", "response"]);
    expect(turn?.items[0]).toMatchObject({
      type: "tool",
      tool: {
        id: "t1",
        status: "complete",
        output: "body",
        recognized: { location: { path: "a.ts" } },
      },
    });
  });

  it("pairs equal live prompts with persisted user entries in protocol order without rebuilding turns", () => {
    const projection = new ConversationProjection();
    const firstTurnId = runLiveTurn(projection, "repeat", 10, "assistant-1", "First");
    const secondTurnId = runLiveTurn(projection, "repeat", 10, "assistant-2", "Second");

    projection.reconcileEntries([
      userEntry("u1", null, "repeat", 100),
      assistantEntry("a1", "u1", [{ type: "text", text: "First" }], "stop", 101, "assistant-1"),
      userEntry("u2", "a1", "repeat", 100),
      assistantEntry("a2", "u2", [{ type: "text", text: "Second" }], "stop", 102, "assistant-2"),
    ], []);

    const projectedTurns = turns(projection.read().items);
    expect(projectedTurns.map((turn) => turn.id)).toEqual([firstTurnId, secondTurnId]);
    expect(projectedTurns.map((turn) => turn.userMessage?.sourceEntryId)).toEqual(["u1", "u2"]);
    expect(projectedTurns.map((turn) => turn.items.filter((item) => item.type === "response").length)).toEqual([1, 1]);
  });

  it("moves a matched live turn behind its newly persisted entering edge", () => {
    const projection = new ConversationProjection();
    projection.replaceEntries([
      userEntry("u1", null, "Start", 1),
      assistantEntry("a1", "u1", [{ type: "text", text: "Done" }], "stop", 2),
    ], []);
    const liveTurnId = projection.appendUserPrompt("Branch", [], 3);
    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "Branch", timestamp: 3 } });

    expect(projection.reconcileEntries([
      userEntry("u2", "a1", "Branch", 3),
    ], [{ branchPointId: "a1", activeChildEntryId: "u2", pathCount: 2 }])).toBe("applied");

    expect(projection.read().items.map((item) => [item.type, item.id])).toEqual([
      ["turn", "turn-u1"],
      ["branchControl", "branch-control:a1:u2"],
      ["turn", liveTurnId],
    ]);
  });

  it("keeps persisted boundaries between matched live turns", () => {
    const projection = new ConversationProjection();
    const firstTurnId = runLiveTurn(projection, "first", 10, "assistant-1", "First");
    const secondTurnId = runLiveTurn(projection, "second", 20, "assistant-2", "Second");

    projection.reconcileEntries([
      userEntry("u1", null, "first", 100),
      assistantEntry("a1", "u1", [{ type: "text", text: "First" }], "stop", 101, "assistant-1"),
      entry("branch_summary", "summary1", "a1", { summary: "Previous path", timestamp: 102 }),
      entry("custom_message", "custom1", "summary1", { display: true, content: "Custom", timestamp: 103 }),
      userEntry("u2", "custom1", "second", 104),
      assistantEntry("a2", "u2", [{ type: "text", text: "Second" }], "stop", 105, "assistant-2"),
    ], [{ branchPointId: "a1", activeChildEntryId: "summary1", pathCount: 2 }]);

    expect(projection.read().items.map((item) => [item.type, item.id])).toEqual([
      ["turn", firstTurnId],
      ["branchControl", "branch-control:a1:summary1"],
      ["branchSummary", "summary1"],
      ["customMessage", "custom1"],
      ["turn", secondTurnId],
    ]);
  });

  it("does not consume the next queued follow-up after agent_start already promoted one", () => {
    const projection = new ConversationProjection();
    const firstTurnId = projection.appendUserPrompt("first", [], 1);
    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "first", timestamp: 1 } });
    projection.enqueueFollowUp("second", [], 2);
    projection.enqueueFollowUp("third", [], 3);
    projection.applyEvent({ type: "agent_settled" });

    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "second", timestamp: 2 } });
    expect(projection.read().queuedFollowUps.map((item) => item.text)).toEqual(["third"]);

    projection.applyEvent({ type: "agent_settled" });
    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "third", timestamp: 3 } });
    projection.reconcileEntries([
      userEntry("u1", null, "first", 1),
      userEntry("u2", "u1", "second", 2),
      userEntry("u3", "u2", "third", 3),
    ], []);

    expect(turns(projection.read().items).map((turn) => [turn.id, turn.userMessage?.sourceEntryId])).toEqual([
      [firstTurnId, "u1"],
      [expect.any(String), "u2"],
      [expect.any(String), "u3"],
    ]);
  });

  it("promotes steering prompts before follow-ups when Pi injects queued user messages", () => {
    const projection = new ConversationProjection();
    projection.appendUserPrompt("first", [], 1);
    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "first", timestamp: 1 } });
    projection.enqueueFollowUp("afterward", [], 2);
    const steerId = projection.enqueueSteer("redirect now", [], 3);

    projection.applyEvent({ type: "message_start", message: { role: "user", content: "redirect now", timestamp: 3 } });
    expect(projection.read().queuedSteers).toEqual([]);
    expect(projection.read().queuedFollowUps.map((item) => item.text)).toEqual(["afterward"]);
    expect(turns(projection.read().items).at(-1)?.id).toBe(steerId);

    projection.applyEvent({ type: "message_start", message: { role: "user", content: "afterward", timestamp: 2 } });
    expect(turns(projection.read().items).map((turn) => userText(turn))).toEqual(["first", "redirect now", "afterward"]);
    expect(projection.read().queuedFollowUps).toEqual([]);
  });

  it("promotes queued follow-ups from consecutive user events without agent_start", () => {
    const projection = new ConversationProjection();
    projection.appendUserPrompt("first", [], 1);
    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "first", timestamp: 1 } });
    projection.enqueueFollowUp("second", [], 2);
    projection.enqueueFollowUp("third", [], 3);

    projection.applyEvent({ type: "message_start", message: { role: "user", content: "second", timestamp: 2 } });
    expect(projection.read().queuedFollowUps.map((item) => item.text)).toEqual(["third"]);
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "third", timestamp: 3 } });

    expect(turns(projection.read().items).map((turn) => userText(turn))).toEqual(["first", "second", "third"]);
    expect(projection.read().queuedFollowUps).toEqual([]);
  });

  it("keeps late recovered deliveries and new images authoritative without borrowing queued content", () => {
    const projection = new ConversationProjection();
    projection.appendUserPrompt("initial", [], 1);
    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "initial", timestamp: 1 } });
    const oldId = projection.enqueueSteer("old", [], 2);
    projection.beginQueueRecovery();
    projection.removeQueuedPrompt(oldId);
    const data = "aGVsbG8=";
    projection.enqueueSteer("new", [{ id: "new-image", name: "new.png", mimeType: "image/png", data, size: 5 }], 3);

    projection.applyEvent({ type: "message_start", message: { role: "user", content: "old", timestamp: 2 } });
    const delivered = turns(projection.read().items);
    expect(delivered.map(userText)).toEqual(["initial", "old"]);
    expect(delivered[1]?.userMessage?.blocks).toEqual([{ type: "text", text: "old" }]);
    // Queue membership at this race boundary is not a cancellation acknowledgement.
    // A full persisted refresh during the run must not restore the old content policy.
    projection.replaceEntries([userEntry("u1", null, "initial", 1), userEntry("u2", "u1", "old", 2)], []);
    const newContent = [{ type: "text", text: "new" }, { type: "image", mimeType: "image/png", data }];
    projection.applyEvent({ type: "message_start", message: { role: "user", content: newContent, timestamp: 3 } });
    projection.reconcileEntries([userEntry("u3", "u2", newContent, 3)], []);

    const finalTurns = turns(projection.read().items);
    expect(finalTurns.map(userText)).toEqual(["initial", "old", "new"]);
    expect(finalTurns.map((turn) => turn.userMessage?.sourceEntryId)).toEqual(["u1", "u2", "u3"]);
    expect(finalTurns[2]?.userMessage?.blocks.some((block) => block.type === "images" && block.images.length === 1)).toBe(true);
  });

  it("does not lose a recovered delivery when there is no new queued prompt", () => {
    const projection = new ConversationProjection();
    projection.appendUserPrompt("initial", [], 1);
    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "initial", timestamp: 1 } });
    const id = projection.enqueueFollowUp("late", [], 2);
    projection.beginQueueRecovery();
    projection.removeQueuedPrompt(id);
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "late", timestamp: 2 } });
    expect(turns(projection.read().items).map(userText)).toEqual(["initial", "late"]);
  });

  it("adopts an awaiting initial prompt, avoids phantom retry turns, and restores normal next-run promotion", () => {
    const projection = new ConversationProjection();
    const initialId = projection.appendUserPrompt("initial", [], 1);
    projection.applyEvent({ type: "agent_start" });
    projection.beginQueueRecovery();
    projection.enqueueFollowUp("queued", [], 2);
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "initial", timestamp: 1 } });
    projection.applyEvent({ type: "agent_start" });
    expect(turns(projection.read().items).map((turn) => turn.id)).toEqual([initialId]);
    expect(projection.read().queuedFollowUps.map((prompt) => prompt.text)).toEqual(["queued"]);
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "queued", timestamp: 2 } });
    expect(turns(projection.read().items).map(userText)).toEqual(["initial", "queued"]);
    projection.applyEvent({ type: "agent_settled" });

    projection.enqueueFollowUp("/template args", [], 3);
    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "expanded prompt", timestamp: 3 } });
    expect(turns(projection.read().items).map(userText)).toEqual(["initial", "queued", "/template args"]);
    expect(projection.read().queuedFollowUps).toEqual([]);
  });

  it("never promotes local-only held prompts on agent_start or user message events", () => {
    const projection = new ConversationProjection();
    const heldId = projection.enqueueFollowUp("held for compaction", [], 1);
    projection.holdQueuedPrompt(heldId);
    expect(projection.hasPromotableQueuedPrompts()).toBe(false);

    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({
      type: "message_start",
      message: { role: "custom", customType: "notice", content: "background done", display: true, timestamp: 2 },
    });
    expect(turns(projection.read().items)).toEqual([]);
    expect(projection.read().queuedFollowUps.map((prompt) => prompt.text)).toEqual(["held for compaction"]);
  });

  it("keeps an initial optimistic user turn when a steer queues before agent_start arrives", () => {
    const projection = new ConversationProjection();
    const firstTurnId = projection.appendUserPrompt("first", [], 1);
    projection.enqueueSteer("second steer", [], 2);

    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "first", timestamp: 1 } });
    expect(turns(projection.read().items).map((turn) => [turn.id, userText(turn)])).toEqual([[firstTurnId, "first"]]);
    expect(projection.read().queuedSteers.map((prompt) => prompt.text)).toEqual(["second steer"]);
  });

  it("does not reuse a completed turn's assistant correlation for the next turn", () => {
    const projection = new ConversationProjection();
    const firstTurnId = projection.appendUserPrompt("first", [], 1);
    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "first", timestamp: 1 } });
    projection.applyEvent({
      type: "message_start",
      message: { role: "assistant", content: [{ type: "text", text: "partial" }], timestamp: 10 },
    });
    expect(projection.completeTurn(firstTurnId, "error", 11)).toBe(true);

    projection.appendUserPrompt("second", [], 2);
    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "second", timestamp: 2 } });
    projection.applyEvent({
      type: "message_end",
      message: { role: "assistant", content: [{ type: "text", text: "final" }], stopReason: "stop", timestamp: 20 },
    });

    expect(turns(projection.read().items).map((turn) => (
      turn.items.filter((item) => item.type === "response").map(responseText)
    ))).toEqual([["partial"], ["final"]]);
  });

  it("does not attach a rejected optimistic prompt to a later identical persisted prompt", () => {
    const projection = new ConversationProjection();
    const rejectedTurnId = projection.appendUserPrompt("repeat", [], 10);
    projection.completeTurn(rejectedTurnId, "error", 11);
    const acceptedTurnId = runLiveTurn(projection, "repeat", 10, "assistant-1", "Accepted");

    projection.reconcileEntries([
      userEntry("u1", null, "repeat", 100),
      assistantEntry("a1", "u1", [{ type: "text", text: "Accepted" }], "stop", 101, "assistant-1"),
    ], []);

    const projectedTurns = turns(projection.read().items);
    expect(projectedTurns.find((turn) => turn.id === rejectedTurnId)?.userMessage?.sourceEntryId).toBeUndefined();
    expect(projectedTurns.find((turn) => turn.id === acceptedTurnId)?.userMessage?.sourceEntryId).toBe("u1");
  });

  it("reconciles a live compaction to one persisted boundary while preserving its view identity", () => {
    const projection = new ConversationProjection();
    projection.applyEvent({
      type: "compaction_end",
      result: { summary: "Compact", tokensBefore: 500, firstKeptEntryId: "kept-1" },
    });
    const liveId = projection.read().items[0]?.id;

    projection.reconcileEntries([
      entry("compaction", "c1", null, {
        summary: "Compact",
        tokensBefore: 500,
        firstKeptEntryId: "kept-1",
        timestamp: 1,
      }),
    ], []);

    expect(projection.read().items).toEqual([
      expect.objectContaining({ id: liveId, type: "compaction", summary: "Compact" }),
    ]);
  });

  it("rejects persisted custom images that exceed Host projection limits", () => {
    const projection = new ConversationProjection(1, 12);

    expect(() => projection.replaceEntries([
      entry("custom_message", "custom1", null, {
        customType: "extension",
        display: true,
        content: [{ type: "image", data: "AAAA", mimeType: "image/png" }],
      }),
    ], [])).toThrow("image limit");
  });

  it("rejects persisted assistant messages above the image-count limit", () => {
    const projection = new ConversationProjection(1024, 12);

    expect(() => projection.replaceEntries([
      userEntry("u1", null, "Show images", 1),
      assistantEntry("a1", "u1", Array.from({ length: 13 }, () => ({
        type: "image",
        data: "AA==",
        mimeType: "image/png",
      })), "stop", 2),
    ], [])).toThrow("more than 12 images");
  });

  it("requests a full rebuild when a new branch control belongs before the appended segment", () => {
    const projection = new ConversationProjection();
    projection.replaceEntries([
      userEntry("u1", null, "Start", 1),
      assistantEntry("a1", "u1", [{ type: "text", text: "Done" }], "stop", 2),
    ], []);

    expect(projection.reconcileEntries([
      entry("custom_message", "custom1", "a1", { display: true, content: "Appended" }),
    ], [
      { branchPointId: null, activeChildEntryId: "u1", pathCount: 2 },
    ])).toBe("reload");
    expect(projection.read().items.some((item) => item.id === "custom1")).toBe(false);
  });

  it("keeps provider retry in one user turn and converges to full replacement", () => {
    const entries = [
      userEntry("u1", null, "Retry", 1),
      assistantEntry("a1", "u1", [{ type: "text", text: "partial" }], "error", 2, undefined, "transient"),
      assistantEntry("a2", "a1", [{ type: "text", text: "final" }], "stop", 3),
    ];
    const projection = new ConversationProjection();
    projection.appendUserPrompt("Retry", [], 1);
    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "Retry", timestamp: 1 } });
    projection.applyEvent({
      type: "message_end",
      message: { role: "assistant", content: [{ type: "text", text: "partial" }], stopReason: "error", errorMessage: "transient", timestamp: 2 },
    });
    projection.applyEvent({ type: "agent_end", willRetry: true, messages: [] });
    projection.applyEvent({ type: "auto_retry_start", attempt: 2, maxAttempts: 3, delayMs: 0, errorMessage: "transient" });
    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({
      type: "message_end",
      message: { role: "assistant", content: [{ type: "text", text: "final" }], stopReason: "stop", timestamp: 3 },
    });
    projection.applyEvent({ type: "agent_end", willRetry: false, messages: [] });
    projection.applyEvent({ type: "agent_settled" });

    expect(projection.reconcileEntries(entries, [])).toBe("applied");
    const [turn] = turns(projection.read().items);
    expect(turn?.status).toBe("completed");
    expect(turn?.items.filter((item) => item.type === "response").map(responseText)).toEqual([
      "partial",
      "transient",
      "final",
    ]);
    expect(turn?.items.filter((item) => item.type === "notice")).toHaveLength(1);

    const replacement = new ConversationProjection();
    replacement.replaceEntries(entries, []);
    expect(normalizePersistedProjection(projection)).toEqual(normalizePersistedProjection(replacement));
  });

  it("keeps tool calls that end with stop in one user turn, as Pi runs them", () => {
    // Gemini behind an OpenAI-compatible gateway reports finish_reason "stop" with tool calls.
    // Pi's openai-completions path keeps that stopReason and Pi still runs the calls.
    const read = (id: string) => ({ type: "toolCall", id, name: "read", arguments: { path: `${id}.ts` } });
    const entries = [
      userEntry("u1", null, "Look around", 1),
      assistantEntry("a1", "u1", [{ type: "thinking", thinking: "plan" }, read("c1")], "stop", 2),
      toolResultEntry("r1", "a1", "c1", "one", 3),
      assistantEntry("a2", "r1", [read("c2"), read("c3")], "stop", 4),
      toolResultEntry("r2", "a2", "c2", "two", 5),
      toolResultEntry("r3", "r2", "c3", "three", 6),
      assistantEntry("a3", "r3", [{ type: "text", text: "done" }], "stop", 7),
    ];
    const history = new ConversationProjection();
    history.replaceEntries(entries, []);
    const [turn, ...rest] = turns(history.read().items);
    expect(rest).toEqual([]);
    expect(turn?.status).toBe("completed");
    expect(turn?.items.map((item) => item.type)).toEqual(["reasoning", "tool", "tool", "tool", "response"]);
    expect(turn?.items.filter((item) => item.type === "tool").map((item) => item.tool.status)).toEqual(["complete", "complete", "complete"]);

    const live = new ConversationProjection();
    live.appendUserPrompt("Look around", [], 1);
    live.applyEvent({ type: "agent_start" });
    live.applyEvent({ type: "message_start", message: { role: "user", content: "Look around", timestamp: 1 } });
    for (const persisted of entries.slice(1)) {
      const message = persisted.message as Record<string, unknown>;
      if (message.role === "assistant") {
        applyCompletedAssistant(live, message);
        if (message.timestamp === 2) expect(turns(live.read().items)[0]?.status).toBe("running");
      } else {
        live.applyEvent({ type: "tool_execution_start", toolCallId: message.toolCallId, toolName: "read", args: {} });
        live.applyEvent({ type: "tool_execution_end", toolCallId: message.toolCallId, toolName: "read", result: { content: message.content }, isError: false });
      }
    }
    live.applyEvent({ type: "agent_end", messages: [] });
    live.applyEvent({ type: "agent_settled" });
    expect(live.reconcileEntries(entries, [])).toBe("applied");
    expect(normalizePersistedProjection(live)).toEqual(normalizePersistedProjection(history));
  });

  it("finalizes failed-attempt tool calls as cancelled when the agent retries", () => {
    const projection = new ConversationProjection();
    projection.appendUserPrompt("Retry", [], 1);
    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "Retry", timestamp: 1 } });
    projection.applyEvent({ type: "message_start", message: { role: "assistant", content: [], timestamp: 2 } });
    const toolCall = { type: "toolCall", id: "call-1", name: "write", arguments: { path: "a.ts" } };
    projection.applyEvent({
      type: "message_update",
      assistantMessageEvent: { type: "toolcall_end", contentIndex: 0, toolCall },
    });
    projection.applyEvent({
      type: "message_end",
      message: { role: "assistant", content: [toolCall], stopReason: "error", errorMessage: "transient", timestamp: 2 },
    });
    projection.applyEvent({ type: "agent_end", willRetry: true, messages: [] });

    let [turn] = turns(projection.read().items);
    expect(turn?.status).toBe("running");
    expect(turn?.items.map((item) => item.type)).toEqual(["tool", "response"]);
    expect(turn?.items[0]).toMatchObject({
      id: "assistant-2:tool:0",
      tool: { state: "bound", id: "call-1", status: "cancelled" },
    });

    // A later live execution event restores running status if Pi still executes one.
    projection.applyEvent({ type: "tool_execution_start", toolCallId: "call-1", toolName: "write", args: { path: "a.ts" } });
    [turn] = turns(projection.read().items);
    expect(turn?.items[0]).toMatchObject({ tool: { status: "running" } });
  });

  it("finalizes a retry error only when Pi will not continue", () => {
    const entries = [
      userEntry("u1", null, "Fail", 1),
      assistantEntry("a1", "u1", [{ type: "text", text: "partial" }], "error", 2, undefined, "failed"),
    ];
    const projection = new ConversationProjection();
    projection.appendUserPrompt("Fail", [], 1);
    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "Fail", timestamp: 1 } });
    projection.applyEvent({
      type: "message_end",
      message: { role: "assistant", content: [{ type: "text", text: "partial" }], stopReason: "error", errorMessage: "failed", timestamp: 2 },
    });
    expect(turns(projection.read().items)[0]?.status).toBe("running");
    projection.applyEvent({ type: "agent_end", willRetry: false, messages: [] });
    expect(turns(projection.read().items)[0]?.status).toBe("error");
    projection.applyEvent({ type: "agent_settled" });
    projection.reconcileEntries(entries, []);

    const replacement = new ConversationProjection();
    replacement.replaceEntries(entries, []);
    expect(normalizePersistedProjection(projection)).toEqual(normalizePersistedProjection(replacement));
    expect(turns(replacement.read().items)[0]?.status).toBe("error");
  });

  it("returns reload before mutation when two persisted entries could adopt one timestamp identity", () => {
    const projection = new ConversationProjection();
    projection.appendUserPrompt("Collision", [], 1);
    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "Collision", timestamp: 1 } });
    projection.applyEvent({
      type: "message_end",
      message: { role: "assistant", content: [{ type: "text", text: "live" }], stopReason: "stop", timestamp: 2 },
    });
    const before = projection.read().items;
    const entries = [
      userEntry("u1", null, "Collision", 1),
      assistantEntry("a1", "u1", [{ type: "text", text: "first" }], "stop", 2),
      assistantEntry("a2", "a1", [{ type: "text", text: "second" }], "stop", 2),
    ];

    expect(projection.reconcileEntries(entries, [])).toBe("reload");
    expect(projection.read().items).toBe(before);

    projection.replaceEntries(entries, []);
    expect(turns(projection.read().items).flatMap((turn) => turn.items).filter((item) => item.type === "response")).toHaveLength(2);
  });

  it("keeps no-live timestamp collisions incremental and distinct", () => {
    const entries = [
      userEntry("u1", null, "Collision", 1),
      assistantEntry("a1", "u1", [{ type: "text", text: "first" }], "stop", 2),
      assistantEntry("a2", "a1", [{ type: "text", text: "second" }], "stop", 2),
    ];
    const projection = new ConversationProjection();

    expect(projection.reconcileEntries(entries, [])).toBe("applied");
    expect(turns(projection.read().items).flatMap((turn) => turn.items).filter((item) => item.type === "response")).toHaveLength(2);

    const replacement = new ConversationProjection();
    replacement.replaceEntries(entries, []);
    expect(normalizePersistedProjection(projection)).toEqual(normalizePersistedProjection(replacement));
  });

  it("finalizes unresolved tools after complete history replacement without inventing a result", () => {
    const projection = new ConversationProjection();
    projection.replaceEntries([
      userEntry("u1", null, "Inspect", 1),
      assistantEntry("a1", "u1", [{ type: "toolCall", id: "t1", name: "read", arguments: { path: "a.ts" } }], "toolUse", 2),
    ], []);

    const [tool] = turns(projection.read().items)[0]?.items.filter((item) => item.type === "tool") ?? [];
    expect(tool?.tool).toMatchObject({
      state: "bound",
      id: "t1",
      status: "cancelled",
      args: { path: "a.ts" },
      isError: false,
    });
    if (tool?.tool.state !== "bound") throw new Error("Expected a bound tool");
    expect(tool.tool.output).toBeUndefined();
    expect(tool.tool.endedAt).toBeUndefined();
  });

  it("measures live tools from execution events and preserves the value through settle reconciliation", () => {
    vi.useFakeTimers();
    try {
      const projection = new ConversationProjection();
      projection.appendUserPrompt("Run tools", [], 1);
      projection.applyEvent({ type: "agent_start" });
      projection.applyEvent({ type: "message_start", message: { role: "user", content: "Run tools", timestamp: 1 } });
      const firstTool = { type: "toolCall", id: "t1", name: "read", arguments: { path: "a.ts" } };
      const secondTool = { type: "toolCall", id: "t2", name: "read", arguments: { path: "b.ts" } };
      projection.applyEvent({
        type: "message_end",
        message: {
          id: "assistant-1",
          role: "assistant",
          content: [firstTool, secondTool],
          stopReason: "toolUse",
          timestamp: 100,
        },
      });

      vi.setSystemTime(1_000);
      projection.applyEvent({ type: "tool_execution_start", toolCallId: "t1", toolName: "read", args: firstTool.arguments });
      vi.setSystemTime(2_000);
      projection.applyEvent({ type: "tool_execution_start", toolCallId: "t2", toolName: "read", args: secondTool.arguments });
      vi.setSystemTime(2_500);
      projection.applyEvent({ type: "tool_execution_end", toolCallId: "t1", toolName: "read", result: "first", isError: false });
      vi.setSystemTime(3_500);
      projection.applyEvent({ type: "tool_execution_end", toolCallId: "t2", toolName: "read", result: "second", isError: false });

      expect(projectedTool(projection, "t1")).toMatchObject({ startedAt: 1_000, endedAt: 2_500 });
      expect(projectedTool(projection, "t2")).toMatchObject({ startedAt: 2_000, endedAt: 3_500 });

      projection.applyEvent({ type: "agent_settled" });
      expect(projection.reconcileEntries([
        userEntry("u1", null, "Run tools", 1),
        assistantEntry("a1", "u1", [firstTool, secondTool], "toolUse", 100, "assistant-1"),
      ], [])).toBe("applied");
      expect(projectedTool(projection, "t1")).toMatchObject({ startedAt: 1_000, endedAt: 2_500 });
      expect(projectedTool(projection, "t2")).toMatchObject({ startedAt: 2_000, endedAt: 3_500 });
    } finally {
      vi.useRealTimers();
    }
  });

  it("labels a shell command tool with its command instead of repeating the tool name", () => {
    const projection = new ConversationProjection();
    projection.appendUserPrompt("Run two commands", [], 1);
    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({
      type: "message_end",
      message: {
        id: "assistant-1",
        role: "assistant",
        content: [
          { type: "toolCall", id: "t1", name: "powershell", arguments: { command: "git status --short" } },
          { type: "toolCall", id: "t2", name: "bash", arguments: { command: "git status --short" } },
        ],
        stopReason: "toolUse",
        timestamp: 100,
      },
    });

    // `powershell` is the same shell operation as `bash` on Pi's Windows shell, so both cards
    // read out the command; the tool name stays as it arrived.
    expect(projectedTool(projection, "t1")).toMatchObject({ name: "powershell", label: "git status --short" });
    expect(projectedTool(projection, "t2")).toMatchObject({ name: "bash", label: "git status --short" });
  });

  it("gives each tool of a multi-call assistant message its own recorded duration", () => {
    const projection = new ConversationProjection();
    projection.replaceEntries([
      userEntry("u1", null, "Run two commands", 1),
      assistantEntry("a1", "u1", [
        { type: "toolCall", id: "t1", name: "bash", arguments: { command: "first" } },
        { type: "toolCall", id: "t2", name: "bash", arguments: { command: "second" } },
      ], "toolUse", 100),
      toolResultEntry("r1", "a1", "t1", "first done", 1_200, false, undefined, 200),
      toolResultEntry("r2", "a1", "t2", "second done", 2_400, false, undefined, 1_200),
    ], []);

    // Both calls share one assistant timestamp, so only Pi's per-call duration separates them.
    expect(projectedTool(projection, "t1")).toMatchObject({ status: "complete", durationMs: 200 });
    expect(projectedTool(projection, "t2")).toMatchObject({ status: "complete", durationMs: 1_200 });
  });

  it("takes the live tool duration from Pi's execution event and keeps it through a legacy result", () => {
    vi.useFakeTimers();
    try {
      const projection = new ConversationProjection();
      projection.appendUserPrompt("Run", [], 1);
      projection.applyEvent({ type: "agent_start" });
      const tool = { type: "toolCall", id: "t1", name: "bash", arguments: { command: "make" } };
      projection.applyEvent({
        type: "message_end",
        message: { id: "assistant-1", role: "assistant", content: [tool], stopReason: "toolUse", timestamp: 100 },
      });
      vi.setSystemTime(1_000);
      projection.applyEvent({ type: "tool_execution_start", toolCallId: "t1", toolName: "bash", args: tool.arguments });
      vi.setSystemTime(3_000);
      projection.applyEvent({ type: "tool_execution_end", toolCallId: "t1", toolName: "bash", result: "built", isError: false, durationMs: 1_900 });
      expect(projectedTool(projection, "t1")).toMatchObject({ durationMs: 1_900 });

      projection.applyEvent({ type: "agent_settled" });
      // A result recorded before Pi reported durations must not erase the live measurement.
      expect(projection.reconcileEntries([
        userEntry("u1", null, "Run", 1),
        assistantEntry("a1", "u1", [tool], "toolUse", 100, "assistant-1"),
        toolResultEntry("r1", "a1", "t1", "built", 3_000),
      ], [])).toBe("applied");
      expect(projectedTool(projection, "t1")).toMatchObject({ status: "complete", durationMs: 1_900 });
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaves a legacy session without a recorded duration to the timestamp estimate", () => {
    const projection = new ConversationProjection();
    projection.replaceEntries([
      userEntry("u1", null, "Inspect", 1),
      assistantEntry("a1", "u1", [{ type: "toolCall", id: "t1", name: "read", arguments: {} }], "toolUse", 2),
      toolResultEntry("r1", "a1", "t1", "body", 3),
    ], []);

    expect(projectedTool(projection, "t1")).toMatchObject({ status: "complete", startedAt: 2, endedAt: 3 });
    expect(projectedTool(projection, "t1")?.durationMs).toBeUndefined();
  });

  it("preserves settled tool state through assistant takeover and accepts a later authoritative result", () => {
    const projection = new ConversationProjection();
    projection.appendUserPrompt("Inspect", [], 1);
    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "Inspect", timestamp: 1 } });
    projection.applyEvent({
      type: "message_end",
      message: {
        id: "assistant-1",
        role: "assistant",
        content: [{ type: "toolCall", id: "t1", name: "read", arguments: { path: "a.ts" } }],
        stopReason: "toolUse",
        timestamp: 2,
      },
    });
    projection.applyEvent({
      type: "tool_execution_update",
      toolCallId: "t1",
      toolName: "read",
      args: { path: "a.ts" },
      partialResult: [{ type: "text", text: "partial" }],
    });
    projection.applyEvent({ type: "agent_settled" });
    expect(projectedTool(projection, "t1")).toMatchObject({ status: "cancelled", output: "partial", isError: false });

    expect(projection.reconcileEntries([
      userEntry("u1", null, "Inspect", 1),
      assistantEntry(
        "a1",
        "u1",
        [{ type: "toolCall", id: "t1", name: "read", arguments: { path: "a.ts" } }],
        "toolUse",
        2,
        "assistant-1",
      ),
    ], [])).toBe("applied");
    expect(projectedTool(projection, "t1")).toMatchObject({ status: "cancelled", output: "partial", isError: false });

    expect(projection.reconcileEntries([
      toolResultEntry("r1", "a1", "t1", "final", 3),
    ], [])).toBe("applied");
    expect(projectedTool(projection, "t1")).toMatchObject({ status: "complete", output: "final", isError: false, endedAt: 3 });
  });

  it.each(["read", "browser"])("keeps %s images on their call during execution, reconciliation and restore", (toolName) => {
    const projection = new ConversationProjection();
    const calls = [{ type: "toolCall", id: "t1", name: toolName, arguments: {} }];
    const user = userEntry("u1", null, "Inspect", 1);
    const assistant = assistantEntry("a1", "u1", calls, "toolUse", 2, "assistant-1");
    const image = { type: "image", data: "AA==", mimeType: "image/png" };
    const finalImage = { type: "image", data: "AQI=", mimeType: "image/gif" };
    const content = [{ type: "text", text: "Captured" }, finalImage, image];
    const result = entry("message", "r1", "a1", { message: {
      role: "toolResult", toolCallId: "t1", toolName, content, timestamp: 3,
    } });

    projection.appendUserPrompt("Inspect", [], 1);
    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "Inspect", timestamp: 1 } });
    projection.applyEvent({ type: "message_end", message: assistant.message });
    projection.applyEvent({ type: "tool_execution_update", toolCallId: "t1", toolName, partialResult: { content: [image] } });
    expect(projection.reconcileEntries([user, assistant], [])).toBe("applied");
    const partial = projectedTool(projection, "t1");
    expect(partial).toMatchObject({ status: "running", output: "" });
    expect(partial?.images).toEqual([{ id: expect.any(String) as string, name: "Image 1", mimeType: "image/png", size: 1 }]);
    const partialId = partial!.images![0]!.id;
    expect(projection.toolImage("t1", partialId)?.dataUrl).toBe("data:image/png;base64,AA==");

    projection.applyEvent({ type: "tool_execution_end", toolCallId: "t1", toolName, result: { content }, isError: false });
    function checkFinalImages(source: ConversationProjection) {
      const tool = projectedTool(source, "t1");
      expect(tool).toMatchObject({ status: "complete", output: "Captured" });
      expect(tool?.images).toEqual([
        { id: expect.any(String) as string, name: "Image 1", mimeType: "image/gif", size: 2 },
        { id: expect.any(String) as string, name: "Image 2", mimeType: "image/png", size: 1 },
      ]);
      expect(tool!.images!.map((ref) => source.toolImage("t1", ref.id)?.dataUrl)).toEqual([
        "data:image/gif;base64,AQI=", "data:image/png;base64,AA==",
      ]);
      expect(JSON.stringify(source.read())).not.toMatch(/data:image|AQI=|AA==/);
    }
    checkFinalImages(projection);
    expect(projection.toolImage("t1", partialId)).toBeUndefined();

    const restored = new ConversationProjection();
    restored.replaceEntries([user, assistant, result], []);
    checkFinalImages(restored);
    expect(projection.reconcileEntries([result], [])).toBe("applied");
    projection.applyEvent({ type: "tool_execution_end", toolCallId: "t1", toolName, result: "stale", isError: false });
    expect(projectedToolsInProjection(projection)).toHaveLength(1);
    checkFinalImages(projection);
  });

  it("keeps references for unchanged live images and rejects changed, foreign and reset references", () => {
    function update(projection: ConversationProjection, call: string, text: string, data: string) {
      projection.applyEvent({
        type: "tool_execution_update", toolCallId: call, toolName: "browser",
        partialResult: { content: [{ type: "text", text }, { type: "image", mimeType: "image/png", data }] },
      });
      return projectedTool(projection, call)!.images![0]!.id;
    }
    const projection = new ConversationProjection();
    const first = update(projection, "call", "first", "AA==");
    expect(update(projection, "call", "more text", "AA==")).toBe(first);
    const other = update(projection, "other", "other tool", "Ag==");
    expect(projection.toolImage("call", other)).toBeUndefined();
    expect(projection.toolImage("other", first)).toBeUndefined();

    const second = update(projection, "call", "different image of the same size", "AQ==");
    expect(second).not.toBe(first);
    expect(projection.toolImage("call", first)).toBeUndefined();
    expect(projection.toolImage("call", second)?.dataUrl).toBe("data:image/png;base64,AQ==");

    projection.replaceEntries([], []);
    const afterReset = update(projection, "call", "new branch", "AQ==");
    expect(afterReset).not.toBe(second);
    expect(projection.toolImage("call", second)).toBeUndefined();
    const replacement = new ConversationProjection();
    expect(update(replacement, "call", "replacement runtime", "AA==")).not.toBe(first);
    expect(replacement.toolImage("call", first)).toBeUndefined();
  });

  it("keeps usable tool output when images are invalid or exceed configured limits", () => {
    const projection = new ConversationProjection(2, 1);
    const image = { type: "image", mimeType: "image/png", data: "AQI=" };
    const content = [
      { ...image, mimeType: "image/svg+xml" }, { ...image, data: "!@#$" }, { ...image, data: "AAEC" },
      { type: "text", text: "Status" }, image, image,
    ];
    projection.applyEvent({ type: "tool_execution_update", toolCallId: "t1", toolName: "browser", partialResult: { content } });
    const partial = projectedTool(projection, "t1");
    expect(partial?.output).toBe("Status\n4 images could not be displayed.");
    expect(partial?.images).toEqual([{ id: expect.any(String) as string, name: "Image 4", mimeType: "image/png", size: 2 }]);
    const imageId = partial!.images![0]!.id;
    expect(projection.toolImage("t1", imageId)?.dataUrl).toBe("data:image/png;base64,AQI=");
    projection.applyEvent({ type: "tool_execution_end", toolCallId: "t1", toolName: "browser", result: "Done", isError: false });
    expect(projectedTool(projection, "t1")).toMatchObject({ output: "Done", images: [] });
    expect(projection.toolImage("t1", imageId)).toBeUndefined();
  });

  it("projects per-call diffs from live and persisted tool results", () => {
    const liveProjection = new ConversationProjection();
    liveProjection.appendUserPrompt("Edit", [], 1);
    liveProjection.applyEvent({ type: "agent_start" });
    liveProjection.applyEvent({
      type: "message_end",
      message: {
        role: "assistant",
        content: [{ type: "toolCall", id: "t1", name: "edit", arguments: { path: "a.ts" } }],
        stopReason: "toolUse",
        timestamp: 2,
      },
    });
    liveProjection.applyEvent({
      type: "tool_execution_end",
      toolCallId: "t1",
      toolName: "edit",
      result: {
        content: [{ type: "text", text: "edited" }],
        details: { diff: "-1 old\n+1 new", patch: "unused" },
      },
      isError: false,
    });

    expect(projectedTool(liveProjection, "t1")?.recognized).toMatchObject({
      location: { path: "a.ts" },
      diff: "-1 old\n+1 new",
    });

    const persistedProjection = new ConversationProjection();
    persistedProjection.replaceEntries([
      userEntry("u1", null, "Edit", 1),
      assistantEntry("a1", "u1", [{ type: "toolCall", id: "t1", name: "edit", arguments: { path: "a.ts" } }], "toolUse", 2),
      toolResultEntry("r1", "a1", "t1", "edited", 3, false, { diff: "-1 old\n+1 new" }),
    ], []);

    expect(projectedTool(persistedProjection, "t1")?.recognized).toMatchObject({
      location: { path: "a.ts" },
      diff: "-1 old\n+1 new",
    });
  });

  it("keeps persisted tool failures authoritative", () => {
    const projection = new ConversationProjection();
    projection.replaceEntries([
      userEntry("u1", null, "Inspect", 1),
      assistantEntry("a1", "u1", [{ type: "toolCall", id: "t1", name: "read", arguments: {} }], "toolUse", 2),
      toolResultEntry("r1", "a1", "t1", "failed", 3, true),
    ], []);

    expect(projectedTool(projection, "t1")).toMatchObject({ status: "error", output: "failed", isError: true, endedAt: 3 });
  });

  it("ignores stale assistant and compaction replay after persisted replacement", () => {
    const projection = new ConversationProjection();
    projection.replaceEntries([
      userEntry("u1", null, "Done", 1),
      assistantEntry("a1", "u1", [{ type: "toolCall", id: "t1", name: "read", arguments: {} }], "toolUse", 2),
      toolResultEntry("r1", "a1", "t1", "body", 3),
      assistantEntry("a2", "r1", [{ type: "text", text: "answer" }], "stop", 4),
      entry("compaction", "c1", "a2", {
        summary: "compact",
        tokensBefore: 100,
        firstKeptEntryId: "kept-1",
        timestamp: 5,
      }),
    ], []);
    projection.applyEvent({
      type: "message_end",
      message: { role: "assistant", content: [{ type: "text", text: "answer" }], stopReason: "stop", timestamp: 4 },
    });
    projection.applyEvent({
      type: "tool_execution_end",
      toolCallId: "t1",
      toolName: "read",
      result: [{ type: "text", text: "late body" }],
      isError: false,
    });
    projection.applyEvent({
      type: "compaction_end",
      result: { summary: "compact", tokensBefore: 100, firstKeptEntryId: "kept-1" },
    });

    const [turn] = turns(projection.read().items);
    expect(turns(projection.read().items)).toHaveLength(1);
    expect(turn?.items.filter((item) => item.type === "response")).toHaveLength(1);
    const tools = turn?.items.filter((item) => item.type === "tool") ?? [];
    expect(tools).toHaveLength(1);
    expect(tools[0]?.tool).toMatchObject({ state: "bound", id: "t1", output: "body" });
    expect(projection.read().items.filter((item) => item.type === "compaction")).toHaveLength(1);
  });

  it("does not create an empty turn when a buffered lifecycle is already persisted", () => {
    const projection = new ConversationProjection();
    projection.replaceEntries([
      userEntry("u1", null, "Done", 1),
      assistantEntry("a1", "u1", [{ type: "text", text: "answer" }], "stop", 2),
    ], []);

    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "Done", timestamp: 1 } });
    projection.applyEvent({
      type: "message_start",
      message: { role: "assistant", content: [{ type: "text", text: "answer" }], stopReason: "stop", timestamp: 2 },
    });
    projection.applyEvent({
      type: "message_end",
      message: { role: "assistant", content: [{ type: "text", text: "answer" }], stopReason: "stop", timestamp: 2 },
    });
    projection.applyEvent({ type: "agent_settled" });

    expect(turns(projection.read().items)).toHaveLength(1);
    expect(turns(projection.read().items)[0]?.items.filter((item) => item.type === "response")).toHaveLength(1);
  });

  it("reloads before reconciling a compaction without a structural correlation key", () => {
    const projection = new ConversationProjection();
    projection.applyEvent({
      type: "compaction_end",
      result: { summary: "live", tokensBefore: 100, firstKeptEntryId: "kept" },
    });
    const before = projection.read().items;
    const persisted = entry("compaction", "c1", null, {
      summary: "persisted",
      tokensBefore: 100,
      timestamp: 1,
    });

    expect(projection.reconcileEntries([persisted], [])).toBe("reload");
    expect(projection.read().items).toBe(before);

    projection.replaceEntries([persisted], []);
    expect(projection.read().items).toEqual([
      expect.objectContaining({ id: "c1", type: "compaction", summary: "persisted" }),
    ]);
  });

  it("keeps overflow continuation through an empty refresh after live success", () => {
    const prefix = [
      userEntry("u1", null, "Long", 1),
      assistantEntry("a1", "u1", [{ type: "text", text: "overflow" }], "error", 2),
      entry("compaction", "c1", "a1", {
        summary: "compact",
        tokensBefore: 100,
        firstKeptEntryId: "kept-1",
        timestamp: 3,
      }),
    ];
    const success = assistantEntry("a2", "c1", [{ type: "text", text: "final" }], "stop", 4);
    const projection = new ConversationProjection();
    projection.appendUserPrompt("Long", [], 1);
    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "Long", timestamp: 1 } });
    projection.applyEvent({
      type: "message_end",
      message: { role: "assistant", content: [{ type: "text", text: "overflow" }], stopReason: "error", timestamp: 2 },
    });
    projection.applyEvent({ type: "agent_end", willRetry: false, messages: [] });
    projection.applyEvent({
      type: "compaction_end",
      willRetry: true,
      result: { summary: "compact", tokensBefore: 100, firstKeptEntryId: "kept-1" },
    });
    expect(projection.reconcileEntries(prefix, [])).toBe("applied");

    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({
      type: "message_end",
      message: { role: "assistant", content: [{ type: "text", text: "final" }], stopReason: "stop", timestamp: 4 },
    });
    projection.applyEvent({ type: "agent_settled" });
    expect(projection.reconcileEntries([], [])).toBe("applied");
    expect(projection.reconcileEntries([success], [])).toBe("applied");

    const [turn] = turns(projection.read().items);
    expect(turns(projection.read().items)).toHaveLength(1);
    expect(turn?.status).toBe("completed");
    expect(turn?.items.map((item) => item.type)).toEqual(["response", "compaction", "response"]);
  });

  it("keeps overflow compaction continuation in one turn with stable activity order", () => {
    const entries = [
      userEntry("u1", null, "Long", 1),
      assistantEntry("a1", "u1", [{ type: "text", text: "overflow" }], "error", 2),
      entry("compaction", "c1", "a1", {
        summary: "compact",
        tokensBefore: 100,
        firstKeptEntryId: "kept-1",
        timestamp: 3,
      }),
      assistantEntry("a2", "c1", [{ type: "text", text: "final" }], "stop", 4),
    ];
    const projection = new ConversationProjection();
    expect(projection.reconcileEntries(entries.slice(0, 2), [])).toBe("applied");
    expect(turns(projection.read().items)[0]?.status).toBe("running");
    expect(projection.reconcileEntries(entries.slice(2, 3), [])).toBe("applied");
    expect(projection.reconcileEntries(entries.slice(3), [])).toBe("applied");

    const [turn] = turns(projection.read().items);
    expect(turn?.status).toBe("completed");
    expect(turn?.items.map((item) => item.type)).toEqual(["response", "compaction", "response"]);
    expect(projection.read().items).toHaveLength(1);

    const replacement = new ConversationProjection();
    replacement.replaceEntries(entries, []);
    expect(normalizePersistedProjection(projection)).toEqual(normalizePersistedProjection(replacement));
  });

  it("joins adjacent thinking blocks into one reasoning activity and drops empty ones", () => {
    const projection = new ConversationProjection();
    projection.replaceEntries([
      userEntry("u1", null, "Explain the split", 1),
      assistantEntry("a1", "u1", [
        { type: "thinking", thinking: "First thought." },
        { type: "thinking", thinking: "" },
        { type: "thinking", thinking: "Second thought." },
        { type: "text", text: "Answer" },
        { type: "thinking", thinking: "After the answer." },
        { type: "thinking", thinking: "   " },
      ], "stop", 2),
    ], []);

    const [turn] = turns(projection.read().items);
    const reasoning = turn?.items.flatMap((item) => item.type === "reasoning" ? [{ id: item.id, text: item.text }] : []);
    expect(reasoning).toEqual([
      { id: "assistant-a1:reasoning:0", text: "First thought.\n\nSecond thought." },
      { id: "assistant-a1:reasoning:4", text: "After the answer." },
    ]);
  });

  it("preserves Markdown whitespace while joining live thinking blocks", () => {
    const projection = new ConversationProjection();
    projection.appendUserPrompt("Explain", [], 1);
    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_start", message: { role: "assistant", content: [], timestamp: 2 } });
    projection.applyEvent({ type: "message_update", assistantMessageEvent: { type: "thinking_start", contentIndex: 0 } });
    projection.applyEvent({ type: "message_update", assistantMessageEvent: { type: "thinking_delta", contentIndex: 0, delta: "    code\n" } });
    const first = turns(projection.read().items)[0]?.items[0];
    expect(first).toMatchObject({ type: "reasoning", text: "    code\n" });

    projection.applyEvent({ type: "message_update", assistantMessageEvent: { type: "thinking_start", contentIndex: 1 } });
    projection.applyEvent({ type: "message_update", assistantMessageEvent: { type: "thinking_delta", contentIndex: 1, delta: "Next thought.\n" } });
    const [turn] = turns(projection.read().items);
    expect(turn?.items).toHaveLength(1);
    expect(turn?.items[0]).toMatchObject({ id: first?.id, type: "reasoning", text: "    code\n\n\nNext thought.\n" });
  });

  it("projects one indexed tool card through preparation, binding, execution, final replacement, and persisted takeover", () => {
    const projection = new ConversationProjection();
    projection.appendUserPrompt("Inspect", [], 1);
    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_start", message: { role: "user", content: "Inspect", timestamp: 1 } });
    projection.applyEvent({ type: "message_start", message: { role: "assistant", content: [], timestamp: 2 } });
    projection.applyEvent({ type: "message_update", assistantMessageEvent: { type: "thinking_start", contentIndex: 2 } });
    projection.applyEvent({ type: "message_update", assistantMessageEvent: { type: "text_start", contentIndex: 0 } });
    projection.applyEvent({ type: "message_update", assistantMessageEvent: { type: "thinking_delta", contentIndex: 2, delta: "Reason" } });
    projection.applyEvent({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "Draft" } });
    projection.applyEvent({ type: "message_update", assistantMessageEvent: { type: "toolcall_start", contentIndex: 1 } });
    projection.applyEvent({ type: "message_update", assistantMessageEvent: { type: "toolcall_delta", contentIndex: 1, delta: '{"path":' } });

    let [turn] = turns(projection.read().items);
    expect(turn?.items.map((item) => item.id)).toEqual([
      "assistant-2:response:0",
      "assistant-2:tool:1",
      "assistant-2:reasoning:2",
    ]);
    expect(turn?.items[1]).toMatchObject({
      id: "assistant-2:tool:1",
      tool: { state: "preparing", rawArguments: '{"path":' },
    });

    const toolCall = { type: "toolCall", id: "call-1", name: "read", arguments: { path: "a.ts" } };
    projection.applyEvent({
      type: "message_update",
      assistantMessageEvent: { type: "toolcall_end", contentIndex: 1, toolCall },
    });
    projection.applyEvent({ type: "tool_execution_start", toolCallId: "call-1", toolName: "read", args: { path: "a.ts" } });
    projection.applyEvent({
      type: "message_end",
      message: {
        role: "assistant",
        content: [
          { type: "text", text: "Final" },
          toolCall,
          { type: "thinking", thinking: "Reasoned" },
        ],
        stopReason: "toolUse",
        timestamp: 2,
      },
    });
    projection.applyEvent({
      type: "tool_execution_end",
      toolCallId: "call-1",
      toolName: "read",
      result: [{ type: "text", text: "body" }],
      isError: false,
    });

    [turn] = turns(projection.read().items);
    expect(turn?.items.map((item) => item.id)).toEqual([
      "assistant-2:response:0",
      "assistant-2:tool:1",
      "assistant-2:reasoning:2",
    ]);
    expect(turn?.items[1]).toMatchObject({
      id: "assistant-2:tool:1",
      tool: { state: "bound", id: "call-1", status: "complete", output: "body" },
    });
    expect(responseTexts(projection)).toContain("Final");

    const persisted = [
      userEntry("u1", null, "Inspect", 1),
      assistantEntry("a1", "u1", [
        { type: "text", text: "Final" },
        toolCall,
        { type: "thinking", thinking: "Reasoned" },
      ], "toolUse", 2),
      toolResultEntry("r1", "a1", "call-1", "persisted body", 3),
    ];
    expect(projection.reconcileEntries(persisted, [])).toBe("applied");
    projection.applyEvent({
      type: "message_end",
      message: { role: "assistant", content: [{ type: "text", text: "late" }], stopReason: "stop", timestamp: 2 },
    });

    [turn] = turns(projection.read().items);
    expect(turn?.items.filter((item) => item.type === "tool")).toHaveLength(1);
    expect(turn?.items.find((item) => item.type === "tool")).toMatchObject({
      id: "assistant-2:tool:1",
      tool: { state: "bound", id: "call-1", output: "persisted body" },
    });
    expect(responseTexts(projection)).toContain("Final");
    expect(responseTexts(projection)).not.toContain("late");
  });

  it("removes a provisional tool when the authoritative final message omits it", () => {
    const projection = new ConversationProjection();
    projection.appendUserPrompt("Draft", [], 1);
    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_start", message: { role: "assistant", content: [], timestamp: 2 } });
    projection.applyEvent({ type: "message_update", assistantMessageEvent: { type: "toolcall_start", contentIndex: 0 } });
    projection.applyEvent({ type: "message_update", assistantMessageEvent: { type: "toolcall_delta", contentIndex: 0, delta: "partial" } });
    expect(projectedToolsInProjection(projection)).toHaveLength(1);

    projection.applyEvent({
      type: "message_end",
      message: {
        role: "assistant",
        content: [{ type: "text", text: "No tool needed" }],
        stopReason: "stop",
        timestamp: 2,
      },
    });

    projection.applyEvent({
      type: "message_update",
      message: { role: "assistant", content: [{ type: "text", text: "late cumulative" }], timestamp: 2 },
      assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "late cumulative" },
    });

    expect(projectedToolsInProjection(projection)).toHaveLength(0);
    expect(responseTexts(projection).at(-1)).toBe("No tool needed");
  });

  it("does not carry an unfinished indexed retry attempt into the successful attempt", () => {
    const projection = new ConversationProjection();
    projection.appendUserPrompt("Retry", [], 1);
    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_start", message: { role: "assistant", content: [], timestamp: 2 } });
    projection.applyEvent({ type: "message_update", assistantMessageEvent: { type: "text_start", contentIndex: 0 } });
    projection.applyEvent({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "failed partial" } });
    projection.applyEvent({ type: "message_update", assistantMessageEvent: { type: "error", reason: "error" } });
    projection.applyEvent({ type: "agent_end", willRetry: true });
    projection.applyEvent({ type: "auto_retry_start", attempt: 2 });
    projection.applyEvent({ type: "agent_start" });
    projection.applyEvent({ type: "message_start", message: { role: "assistant", content: [], timestamp: 3 } });
    projection.applyEvent({ type: "message_update", assistantMessageEvent: { type: "text_start", contentIndex: 0 } });
    projection.applyEvent({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "success" } });
    projection.applyEvent({
      type: "message_end",
      message: { role: "assistant", content: [{ type: "text", text: "success" }], stopReason: "stop", timestamp: 3 },
    });

    expect(responseTexts(projection)).toEqual(["failed partial", "success"]);
  });

  it("isolates indexed partial content at every Projection reset boundary", () => {
    const boundaries: Array<{ name: string; apply(projection: ConversationProjection, turnId: string): void }> = [
      { name: "replacement start", apply: (projection) => projection.applyEvent({ type: "message_start", message: { role: "assistant", content: [], timestamp: 50 } }) },
      { name: "agent settled", apply: (projection) => projection.applyEvent({ type: "agent_settled" }) },
      { name: "completed turn", apply: (projection, turnId) => { projection.completeTurn(turnId); } },
      { name: "history replacement", apply: (projection) => projection.replaceEntries([], []) },
    ];

    for (const [index, boundary] of boundaries.entries()) {
      const projection = new ConversationProjection();
      const turnId = projection.appendUserPrompt(boundary.name, [], index + 1);
      projection.applyEvent({ type: "agent_start" });
      projection.applyEvent({ type: "message_start", message: { role: "assistant", content: [], timestamp: 10 + index } });
      projection.applyEvent({ type: "message_update", assistantMessageEvent: { type: "text_start", contentIndex: 0 } });
      projection.applyEvent({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "old" } });

      boundary.apply(projection, turnId);
      const beforeLateUpdate = responseTexts(projection);
      projection.applyEvent({
        type: "message_update",
        assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "late" },
      });
      expect(responseTexts(projection), boundary.name).toEqual(beforeLateUpdate);

      projection.applyEvent({ type: "message_start", message: { role: "assistant", content: [], timestamp: 100 + index } });
      projection.applyEvent({ type: "message_update", assistantMessageEvent: { type: "text_start", contentIndex: 1 } });
      projection.applyEvent({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 1, delta: "new" } });

      expect(responseTexts(projection).at(-1), boundary.name).toBe("new");
    }
  });
});

function projectedTool(projection: ConversationProjection, toolCallId: string): BoundToolCallView | undefined {
  for (const turn of turns(projection.read().items)) {
    for (const item of turn.items) {
      if (item.type === "tool" && item.tool.state === "bound" && item.tool.id === toolCallId) return item.tool;
    }
  }
  return undefined;
}

function projectedToolsInProjection(projection: ConversationProjection) {
  return turns(projection.read().items).flatMap((turn) => turn.items.filter((item) => item.type === "tool"));
}

function responseText(item: Extract<AgentTurnView["items"][number], { type: "response" }>): string {
  return item.blocks.map((block) => block.type === "text" || block.type === "error" ? block.text : "").join("");
}

function responseTexts(projection: ConversationProjection): string[] {
  return turns(projection.read().items).flatMap((turn) => turn.items.flatMap((item) => item.type === "response" ? responseText(item) : []));
}

function normalizePersistedProjection(projection: ConversationProjection): unknown {
  return projection.read().items.map((item) => {
    if (item.type !== "turn") return { type: item.type };
    return {
      type: "turn",
      sourceEntryId: item.userMessage?.sourceEntryId,
      status: item.status,
      items: item.items.filter((turnItem) => turnItem.type !== "notice").map((turnItem) => {
        if (turnItem.type === "response") {
          return { type: turnItem.type, status: turnItem.status, text: responseText(turnItem) };
        }
        if (turnItem.type === "reasoning") return { type: turnItem.type, status: turnItem.status, text: turnItem.text };
        if (turnItem.type === "tool") {
          return {
            type: turnItem.type,
            toolId: turnItem.tool.state === "bound" ? turnItem.tool.id : undefined,
            status: turnItem.tool.status,
          };
        }
        if (turnItem.type === "compaction") return { type: turnItem.type, summary: turnItem.summary };
        return { type: turnItem.type };
      }),
    };
  });
}

function runLiveTurn(
  projection: ConversationProjection,
  prompt: string,
  timestamp: number,
  assistantId: string,
  response: string,
): string {
  const turnId = projection.appendUserPrompt(prompt, [], timestamp);
  projection.applyEvent({ type: "agent_start" });
  projection.applyEvent({ type: "message_start", message: { role: "user", content: prompt, timestamp: 100 } });
  projection.applyEvent({
    type: "message_end",
    message: { id: assistantId, role: "assistant", content: [{ type: "text", text: response }], stopReason: "stop", timestamp: timestamp + 1 },
  });
  projection.applyEvent({ type: "agent_settled" });
  return turnId;
}

const cacheModels: RpcModel[] = [
  { provider: "anthropic", id: "claude", cost: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 } },
  { provider: "openai", id: "gpt", cost: { input: 2, output: 8, cacheRead: 0.2, cacheWrite: 2 } },
];

function applyCompletedAssistant(projection: ConversationProjection, message: Record<string, unknown>): void {
  projection.applyEvent({
    type: "message_start",
    message: { role: "assistant", id: message.id, timestamp: message.timestamp, content: [] },
  });
  projection.applyEvent({ type: "message_end", message });
}

function cacheAssistant(
  id: string,
  timestamp: number,
  input: number,
  cacheRead: number,
  cacheWrite: number,
  stopReason: string,
  options: {
    provider?: string;
    model?: string;
    inputCost?: number;
    cacheReadCost?: number;
    cacheWriteCost?: number;
  } = {},
): Record<string, unknown> {
  return {
    id,
    role: "assistant",
    provider: options.provider ?? "anthropic",
    model: options.model ?? "claude",
    timestamp,
    stopReason,
    content: [{ type: "text", text: id }],
    usage: {
      input,
      output: 0,
      cacheRead,
      cacheWrite,
      totalTokens: input + cacheRead + cacheWrite,
      cost: {
        input: options.inputCost ?? 0,
        output: 0,
        cacheRead: options.cacheReadCost ?? 0,
        cacheWrite: options.cacheWriteCost ?? 0,
        total: 0,
      },
    },
  };
}

function cacheAssistantEntry(
  id: string,
  parentId: string | null,
  message: Record<string, unknown>,
): RpcSessionEntry {
  return { type: "message", id, parentId, timestamp: message.timestamp, message };
}

function cacheMissNotices(projection: ConversationProjection): SessionNoticeView[] {
  return projection.read().items
    .flatMap((item) => item.type === "turn" ? item.items : [item])
    .filter((item): item is SessionNoticeView => (
      item.type === "notice" && item.id.startsWith("cache-miss-")
    ));
}

function turns(items: readonly { type: string }[]): AgentTurnView[] {
  return items.filter((item): item is AgentTurnView => item.type === "turn");
}

function userText(turn: AgentTurnView): string {
  return turn.userMessage?.blocks
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("") ?? "";
}

function userEntry(id: string, parentId: string | null, content: string | unknown[], timestamp: number): RpcSessionEntry {
  return {
    type: "message",
    id,
    parentId,
    timestamp,
    message: { role: "user", content, timestamp },
  };
}

function assistantEntry(
  id: string,
  parentId: string | null,
  content: unknown[],
  stopReason: string,
  timestamp: number,
  messageId?: string,
  errorMessage?: string,
): RpcSessionEntry {
  return {
    type: "message",
    id,
    parentId,
    timestamp,
    message: {
      ...(messageId ? { id: messageId } : {}),
      ...(errorMessage ? { errorMessage } : {}),
      role: "assistant",
      content,
      stopReason,
      timestamp,
    },
  };
}

function toolResultEntry(
  id: string,
  parentId: string,
  toolCallId: string,
  output: string,
  timestamp: number,
  isError = false,
  details?: Record<string, unknown>,
  durationMs?: number,
): RpcSessionEntry {
  return {
    type: "message",
    id,
    parentId,
    timestamp,
    message: {
      role: "toolResult",
      toolCallId,
      toolName: "read",
      content: [{ type: "text", text: output }],
      ...(details ? { details } : {}),
      isError,
      timestamp,
      ...(durationMs === undefined ? {} : { durationMs }),
    },
  };
}

function entry(
  type: string,
  id: string,
  parentId: string | null,
  fields: Record<string, unknown>,
): RpcSessionEntry {
  return { type, id, parentId, ...fields };
}

it("keeps a tool result larger than the Desktop frame out of ordinary conversation updates", () => {
  const projection = new ConversationProjection();
  projection.appendUserPrompt("Inspect recorded screenshots", [], 1);
  const data = Buffer.alloc(3 * 1024 * 1024, 1).toString("base64");
  projection.applyEvent({ type: "tool_execution_end", toolCallId: "many", toolName: "browser", isError: false,
    result: { content: Array.from({ length: 12 }, () => ({ type: "image", mimeType: "image/png", data })) },
  });
  const view = projectedTool(projection, "many");
  expect(view?.images).toHaveLength(12);
  expect(Buffer.byteLength(JSON.stringify(projection.read()))).toBeLessThan(8000);
  expect(JSON.stringify(projection.read()).includes("dataUrl")).toBe(false);
  expect(projection.toolImage("many", view!.images![11]!.id)?.size).toBe(3 * 1024 * 1024);
});
