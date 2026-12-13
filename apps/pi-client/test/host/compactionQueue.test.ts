import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import type { SessionViewModel } from "../../src/shared/model/sessionViewModel.js";
import { queuedRecoveryHost, waitForRecovery } from "../fixtures/queuedRecoveryHost.js";

const image = {
  id: "original", name: "pixel.png", mimeType: "image/png" as const,
  data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7nkAAAAASUVORK5CYII=", size: 68,
};

function userPrompts(session: SessionViewModel | null): string[] {
  return (session?.conversationItems ?? []).flatMap((item) => item.type === "turn" && item.userMessage
    ? [item.userMessage.blocks.map((block) => block.type === "text" ? block.text : "").join("")]
    : []);
}

function pending(session: SessionViewModel | null): string[] {
  return [...session?.queuedSteers ?? [], ...session?.queuedFollowUps ?? []].map((prompt) => prompt.text);
}

describe("prompts sent while Pi compacts the context", () => {
  const fixtures: Awaited<ReturnType<typeof queuedRecoveryHost>>[] = [];
  afterEach(async () => { await Promise.all(fixtures.splice(0).map((fixture) => fixture.dispose())); });

  async function host(extraArgs: string[] = []) {
    const fixture = await queuedRecoveryHost("pi", (dir) => [
      "--recovery-compact-release", join(dir, "compact"),
      "--recovery-release", join(dir, "release"),
      "--recovery-notice-release", join(dir, "notice"),
      ...extraArgs,
    ]);
    fixtures.push(fixture);
    const view = () => fixture.registry.sessionView(fixture.sessionId);
    await waitForRecovery(() => view()?.status === "ready");
    return {
      ...fixture,
      view,
      release: (name: "compact" | "release" | "notice") => writeFile(join(fixture.directory, name), "1"),
      clearBarrier: (name: "compact" | "release" | "notice") => rm(join(fixture.directory, name), { force: true }),
    };
  }

  it("answers /compact from the Composer once compaction starts, so the next message can be sent", async () => {
    const fixture = await host();
    const { sessionId, view, release } = fixture;
    const surface = fixture.presentation();
    surface.send({ type: "ready" });
    const result = (requestId: string) => surface.messages.find((message) => message.type === "promptResult" && message.requestId === requestId);
    const send = (requestId: string, text: string, draftRevision: number) =>
      surface.send({ type: "sendPrompt", requestId, sessionId, text, images: [], draftRevision, streamingBehavior: "followUp" });

    send("compact", "/compact", 1);
    await waitForRecovery(() => result("compact") !== undefined);
    expect(view()?.isCompacting).toBe(true);
    expect(result("compact")).toMatchObject({ ok: true });

    send("next", "after compaction", 2);
    await waitForRecovery(() => result("next") !== undefined);
    expect(result("next")).toMatchObject({ ok: true });
    expect(pending(view())).toEqual(["after compaction"]);

    await release("compact");
    await release("release");
    await waitForRecovery(() => view()?.isStreaming === false && userPrompts(view()).length === 1);
    expect(userPrompts(view())).toEqual(["after compaction"]);
    expect(fixture.errors).toEqual([]);
  });

  it("preserves Turn 1/2 order for [followUp, steer] when real Pi responds before emitting agent_start", async () => {
    const { registry, sessionId, view, release, errors } = await host(["--respond-before-agent-start"]);
    const firstText = "Review ref:`docs/my file.md:10-20` first";
    const secondText = "second steer";
    await registry.sendPrompt(sessionId, "/compact", []);
    await waitForRecovery(() => view()?.isCompacting === true);

    await registry.sendPrompt(sessionId, firstText, [], "followUp");
    await registry.sendPrompt(sessionId, secondText, [], "steer");
    expect(pending(view()).sort()).toEqual([firstText, secondText].sort());
    expect(userPrompts(view())).toEqual([]);

    await release("compact");
    // Turn 1 must stay anchored to the first follow-up even though steer was sent before agent_start.
    await waitForRecovery(() => view()?.isStreaming === true && userPrompts(view()).length === 1 && pending(view()).length === 1);
    expect(userPrompts(view())).toEqual([firstText]);
    expect(pending(view())).toEqual([secondText]);

    await release("release");
    await waitForRecovery(() => view()?.isStreaming === false && userPrompts(view()).length === 2);
    expect(userPrompts(view())).toEqual([firstText, secondText]);
    expect(pending(view())).toEqual([]);
    expect(view()?.conversationItems.filter((item) => item.type === "notice" && item.level === "error")).toEqual([]);
    expect(errors).toEqual([]);
  });

  it("keeps a held prompt pending when an extension message starts a run during a manual compaction", async () => {
    const { registry, sessionId, view, release, errors } = await host();
    await registry.sendPrompt(sessionId, "/compact", []);
    await waitForRecovery(() => view()?.isCompacting === true);
    await registry.sendPrompt(sessionId, "held", [], "followUp");

    await release("notice");
    await waitForRecovery(() => view()?.isStreaming === true);
    expect(userPrompts(view())).toEqual([]);
    expect(pending(view())).toEqual(["held"]);

    await release("compact");
    await waitForRecovery(() => view()?.isCompacting === false);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(view()?.isStreaming).toBe(true);
    expect(pending(view())).toEqual(["held"]);
    await release("release");
    await waitForRecovery(() => view()?.isStreaming === false && userPrompts(view()).length === 1);
    expect(userPrompts(view())).toEqual(["held"]);
    expect(pending(view())).toEqual([]);
    const heldTurn = view()?.conversationItems.find((item) => item.type === "turn" && item.userMessage !== undefined);
    expect(heldTurn?.type === "turn" && heldTurn.items.some((item) => item.type === "customMessage")).toBe(false);
    expect(view()?.conversationItems.filter((item) => item.type === "notice" && item.level === "error")).toEqual([]);
    expect(errors).toEqual([]);
  });

  it("queues a prompt in Pi during an automatic compaction inside a run", async () => {
    const { registry, sessionId, view, release, errors } = await host();
    await registry.sendPrompt(sessionId, "auto-compact", []);
    await waitForRecovery(() => view()?.isCompacting === true);

    await registry.sendPrompt(sessionId, "steer me", [], "steer");
    expect(pending(view())).toEqual(["steer me"]);

    await release("compact");
    await release("release");
    await waitForRecovery(() => view()?.isStreaming === false && userPrompts(view()).length === 2);
    expect(userPrompts(view())).toEqual(["auto-compact", "steer me"]);
    expect(errors).toEqual([]);
  });

  it("withdraws held prompts into the Composer during compaction, preserving ref markers and images", async () => {
    const fixture = await host();
    const { registry, sessionId, view, release } = fixture;
    const surface = fixture.presentation();
    surface.send({ type: "ready" });
    await registry.sendPrompt(sessionId, "/compact", []);
    await waitForRecovery(() => view()?.isCompacting === true);
    await registry.sendPrompt(sessionId, "Check ref:`docs/my file.md:10-20`", [image], "followUp");
    await registry.sendPrompt(sessionId, "second", [], "steer");
    expect(view()?.queuedPromptRecovery).toEqual({ state: "ready" });

    surface.send({ type: "restoreQueuedPrompts", sessionId, requestId: "withdraw", draftImageCount: 0 });
    await waitForRecovery(() => surface.messages.some((message) => message.type === "restoreQueuedPromptsResult"));
    const result = surface.messages.find((message) => message.type === "restoreQueuedPromptsResult");
    expect(result).toMatchObject({
      ok: true,
      outcome: {
        certainty: "confirmed", recoveredCount: 2, notRemovedCount: 0, warnings: [],
        content: {
          text: "Check ref:`docs/my file.md:10-20`\n\nsecond",
          images: [{ name: "pixel.png", mimeType: "image/png", data: image.data }],
        },
      },
    });
    expect(pending(view())).toEqual([]);

    await release("compact");
    await waitForRecovery(() => view()?.isCompacting === false);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(userPrompts(view())).toEqual([]);
  });

  it("keeps withdrawal unavailable during an automatic compaction, when Pi holds the queue", async () => {
    const { registry, sessionId, view, release } = await host();
    await registry.sendPrompt(sessionId, "auto-compact", []);
    await waitForRecovery(() => view()?.isCompacting === true);
    await registry.sendPrompt(sessionId, "steer me", [], "steer");
    expect(view()?.queuedPromptRecovery).toEqual({ state: "unavailable", reason: "compacting" });
    await release("compact");
    await release("release");
  });

  it("drops held prompts on compaction abort and still delivers prompts held during a subsequent compaction", async () => {
    const { registry, sessionId, view, release, clearBarrier } = await host();
    await registry.sendPrompt(sessionId, "/compact", []);
    await waitForRecovery(() => view()?.isCompacting === true);
    await registry.sendPrompt(sessionId, "dropped on abort", []);

    await registry.abort(sessionId);
    await waitForRecovery(() => view()?.isCompacting === false);
    expect(pending(view())).toEqual([]);
    expect(userPrompts(view())).toEqual([]);

    // Next /compact without an intervening run must not inherit a stale abort flag.
    await clearBarrier("compact");
    await registry.sendPrompt(sessionId, "/compact", []);
    await waitForRecovery(() => view()?.isCompacting === true);
    await registry.sendPrompt(sessionId, "delivered after second compact", []);
    expect(pending(view())).toEqual(["delivered after second compact"]);

    await release("compact");
    await release("release");
    await waitForRecovery(() => view()?.isCompacting === false && view()?.isStreaming === false && userPrompts(view()).length === 1);
    expect(userPrompts(view())).toEqual(["delivered after second compact"]);
    expect(pending(view())).toEqual([]);
  });

  it("completes an immediate extension command executed during manual compaction", async () => {
    const { registry, sessionId, view, release } = await host(["--with-ext-command"]);
    await waitForRecovery(() => (view()?.commands.some((cmd) => cmd.name === "ping")) === true);
    await registry.sendPrompt(sessionId, "/compact", []);
    await waitForRecovery(() => view()?.isCompacting === true);

    await registry.sendPrompt(sessionId, "/ping", []);
    await waitForRecovery(() => {
      const turn = view()?.conversationItems.find((item) => item.type === "turn");
      return turn?.type === "turn" && turn.status === "completed";
    });
    expect(view()?.isCompacting).toBe(true);
    await release("compact");
    await waitForRecovery(() => view()?.isCompacting === false);
  });

  it("still refuses a FrostPi host command during compaction", async () => {
    const { registry, sessionId, view, release } = await host();
    await registry.sendPrompt(sessionId, "/compact", []);
    await waitForRecovery(() => view()?.isCompacting === true);
    await expect(registry.sendPrompt(sessionId, "/compact", [])).rejects.toThrow("Wait for context compaction to finish");
    await release("compact");
    await waitForRecovery(() => view()?.isCompacting === false);
  });
});
