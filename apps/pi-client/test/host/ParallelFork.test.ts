import { describe, expect, it, vi } from "vitest";

import { ParallelFork } from "../../src/host/ParallelFork.js";

describe("ParallelFork cancellation", () => {
  it("settles cleanly without an unhandled rejection when cancelled during live entry lookup", async () => {
    let rejectLookup!: (error: Error) => void;
    const lookup = new Promise<string>((_resolve, reject) => { rejectLookup = reject; });
    const sourceRuntime = { resolveLiveForkEntry: vi.fn(() => lookup) };
    const helperRuntime = {
      id: "fork-op",
      cwd: "/workspace",
      view: { pendingExtensionUi: [] },
      stop: vi.fn(() => Promise.resolve()),
      dispose: vi.fn(() => Promise.resolve()),
    };
    const host = {
      logger: { info: vi.fn(), error: vi.fn() },
      changed: vi.fn(),
      enqueue: vi.fn(),
    };
    const fork = new ParallelFork(
      {
        runtime: sourceRuntime as never,
        sessionId: "source-session",
        sessionFile: "/workspace/source.jsonl",
        modelChoice: { model: null, thinkingLevel: "off" },
      },
      helperRuntime as never,
      { messageId: "live-msg-1" },
      host,
    );

    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => { unhandled.push(reason); };
    process.on("unhandledRejection", onUnhandled);
    try {
      const running = fork.run("Fork: Source");
      await fork.cancel();
      await expect(running).resolves.toBeUndefined();

      rejectLookup(new Error("late lookup failure"));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(unhandled).toEqual([]);
      expect(host.enqueue).not.toHaveBeenCalled();
      expect(helperRuntime.dispose).toHaveBeenCalledTimes(1);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });
});
