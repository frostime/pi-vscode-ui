import { render } from "svelte/server";
import { describe, expect, it } from "vitest";

import type {
  BoundToolCallView,
  PreparingToolCallView,
  ToolCallView,
} from "@frostime/pi-client/shared/model/toolCallModel";
import ToolActivity from "$ui/features/conversation/ToolActivity.svelte";

/**
 * The card is pinned through its rendered markup instead of a mounted tree: the section set and
 * the section a card opens on are the whole of what a first render decides. The reader's own
 * section choice, and the latch that fixes it when the card is first expanded, are component
 * state and are not covered here.
 */
describe("ToolActivity sections", () => {
  it("shows the change size in place of the check for a successful edit", () => {
    const card = renderCard(bound({ diff: "-old\n+new 1\n+new 2", args: { path: "a.ts" } }));

    expect(card).toContain("tool-diffstat-add");
    expect(card).toContain("tool-diffstat-del");
    expect(card).not.toContain("codicon-check");
  });

  it("summarizes any tool whose result carries a diff, not just edit", () => {
    const card = renderCard(bound({ name: "apply-patch", diff: "-old\n+new", args: { patch: "…" } }));

    expect(card).toContain("tool-diffstat-add");
    expect(card).toContain("tool-diffstat-del");
    expect(card).not.toContain("codicon-check");
  });

  it("shows written line count for a successful write", () => {
    const card = renderCard(bound({ name: "write", args: { path: "a.ts", content: "a\nb\n" } }));

    expect(card).toContain("tool-diffstat-add");
    expect(card).not.toContain("codicon-check");
  });

  it("keeps the check while a call runs without its result", () => {
    const card = renderCard(bound({ status: "running", diff: "-old\n+new", args: { path: "a.ts" } }));

    expect(card).not.toContain("tool-diffstat");
  });

  it("shows no change size for a call without a diff", () => {
    const card = renderCard(bound({ args: { command: "pnpm build" } }));

    expect(card).not.toContain("tool-diffstat");
  });

  it("replaces the breathing dot with an elapsed timer on a listed tool", () => {
    const card = renderCard(bound({
      name: "bash",
      args: { command: "pnpm build" },
      status: "running",
      startedAt: Date.now() - 3_000,
    }));

    expect(card).toContain("tool-timer");
    expect(card).not.toContain("running-dot");
  });

  it("keeps the breathing dot on a tool outside the elapsed list", () => {
    const card = renderCard(bound({
      name: "read",
      args: { path: "a.ts" },
      status: "running",
      startedAt: Date.now() - 3_000,
    }));

    expect(card).toContain("running-dot");
    expect(card).not.toContain("tool-timer");
  });

  it("keeps the final duration beside the check on a completed listed tool", () => {
    const card = renderCard(bound({
      name: "bash",
      args: { command: "pnpm build" },
      startedAt: Date.now() - 10_000,
      endedAt: Date.now(),
    }));

    expect(card).toContain("tool-duration");
    expect(card).toContain("codicon-check");
  });

  it("pairs the final duration with the diffstat when a listed tool carries a diff", () => {
    const card = renderCard(bound({
      name: "bash",
      args: { patch: "…" },
      diff: "-old\n+new",
      startedAt: Date.now() - 10_000,
      endedAt: Date.now(),
    }));

    expect(card).toContain("tool-duration");
    expect(card).toContain("tool-diffstat-add");
  });

  it("keeps the duration on a failed listed tool", () => {
    const card = renderCard(bound({
      name: "bash",
      args: { command: "pnpm test" },
      status: "error",
      output: "boom",
      startedAt: Date.now() - 10_000,
      endedAt: Date.now(),
    }));

    expect(card).toContain("tool-duration");
    expect(card).toContain("codicon-error");
  });

  it("reads the duration Pi measured instead of the span between timestamps", () => {
    const startedAt = Date.now() - 90_000;
    const card = renderCard(bound({
      name: "bash",
      args: { command: "pnpm build" },
      startedAt,
      endedAt: startedAt + 12_000,
      durationMs: 11_000,
    }));

    expect(card).toContain("11s");
    expect(card).not.toContain("12s");
  });

  it("shows a recorded duration even when no usable start timestamp survived", () => {
    const card = renderCard(bound({
      name: "bash",
      args: { command: "pnpm build" },
      startedAt: 0,
      durationMs: 7_000,
    }));

    expect(card).toContain("tool-duration");
    expect(card).toContain("7s");
  });

  it("keeps the timestamp estimate when Pi recorded no duration", () => {
    const startedAt = Date.now() - 10_000;
    const card = renderCard(bound({
      name: "bash",
      args: { command: "pnpm build" },
      startedAt,
      endedAt: startedAt + 10_000,
    }));

    expect(card).toContain("tool-duration");
    expect(card).toContain("10s");
  });

  it("shows no duration for an interrupted call without an end time", () => {
    const card = renderCard(bound({
      name: "bash",
      args: { command: "pnpm build" },
      status: "cancelled",
      startedAt: Date.now() - 10_000,
    }));

    expect(card).not.toContain("tool-duration");
  });

  it("shows no duration when the persisted timestamps are missing", () => {
    const card = renderCard(bound({
      name: "bash",
      args: { command: "pnpm build" },
      startedAt: 0,
      endedAt: Date.now(),
    }));

    expect(card).not.toContain("tool-duration");
  });

  it("offers a wrap toggle over the change preview", () => {
    const card = renderCard(bound({ diff: "-old\n+new", args: { path: "a.ts" } }));

    expect(card).toContain("tool-wrap-btn");
    expect(card).toContain('aria-pressed="false"');
  });

  it("shows no wrap toggle where no diff is previewed", () => {
    const card = renderCard(bound({ args: { command: "pnpm build" } }));

    expect(card).not.toContain("tool-wrap-btn");
  });

  it("offers every section the call has content for", () => {
    const card = renderCard(bound({ diff: "--- a\n+++ b", args: { path: "a.ts" }, output: "ok" }));

    expect(tabLabels(card)).toEqual(["Changes", "Input", "Output"]);
  });

  it("presents one section at a time", () => {
    const card = renderCard(bound({ diff: "--- a\n+++ b", args: { path: "a.ts" }, output: "ok" }));

    expect(panels(card).filter((panel) => !panel.hidden)).toHaveLength(1);
  });

  it("opens a change on the diff it produced", () => {
    const card = renderCard(bound({ diff: "--- a\n+++ b", args: { path: "a.ts" }, output: "ok" }));

    expect(selectedTab(card)).toBe("Changes");
    expect(card.indexOf("--- a")).toBeGreaterThan(panels(card)[0]!.index);
  });

  it("opens a failed call on its result rather than its diff", () => {
    const card = renderCard(bound({
      status: "error",
      diff: "--- a\n+++ b",
      args: { path: "a.ts" },
      output: "boom",
    }));

    expect(selectedTab(card)).toBe("Output");
    expect(panels(card).map((panel) => panel.hidden)).toEqual([true, true, false]);
    expect(card.indexOf("tool-output")).toBeGreaterThan(panels(card)[2]!.index);
  });

  it("shows a lone section without offering a choice", () => {
    const card = renderCard(bound({ status: "error", output: "boom" }));

    expect(tabLabels(card)).toEqual([]);
    expect(card).toContain('class="tool-tab-static');
    expect(staticLabel(card)).toBe("Output");
  });

  it("falls back to the arguments while a call has no result yet", () => {
    const card = renderCard(bound({ args: { command: "pnpm build" } }));

    expect(staticLabel(card)).toBe("Input");
  });

  it("labels an argument by its name inside the input section", () => {
    const card = renderCard(bound({ args: { edits: [{ oldText: "a", newText: "b" }] } }));

    expect(card).toContain('class="tool-arg-key');
    expect(argumentKeys(card)).toEqual(["edits"]);
  });

  it("shows a call that is still streaming its arguments as input", () => {
    const card = renderCard(preparing('{ "command": "pnpm build"'));

    expect(card).toContain("Preparing tool call");
    expect(tabLabels(card)).toEqual([]);
    expect(staticLabel(card)).toBe("Input");
    expect(card).toContain("pnpm build");
  });

  it("offers the recognized file as an action", () => {
    const card = renderCard(bound({ args: { path: "a.ts" }, location: { path: "a.ts", line: 4 } }));

    expect(card).toContain("Open file");
  });

  it("offers no action for a call that names no file", () => {
    const card = renderCard(bound({ args: { command: "pnpm build" } }));

    expect(card).not.toContain("tool-action");
  });
});

describe("ToolActivity header", () => {
  it("presents every shell command tool with the terminal icon", () => {
    for (const name of ["bash", "powershell"]) {
      const card = renderCard(bound({ name, args: { command: "git status --short" } }));

      expect(card).toContain("codicon-terminal");
      expect(card).not.toContain("codicon-tools");
    }
  });

  it("keeps the tools icon for a call outside the shell set", () => {
    const card = renderCard(bound({ name: "apply-patch", args: { patch: "…" } }));

    expect(card).toContain("codicon-tools");
    expect(card).not.toContain("codicon-terminal");
  });
});

function renderCard(tool: ToolCallView): string {
  return render(ToolActivity, { props: { activity: activity(tool), sessionId: "session" } }).body;
}

function tabLabels(card: string): string[] {
  return matches(card, /role="tab"[^>]*>([\s\S]*?)<\/button>/g).map(stripMarkers);
}

function selectedTab(card: string): string | null {
  const selected = card.match(/aria-selected="true"[^>]*>([\s\S]*?)<\/button>/);
  return selected ? stripMarkers(selected[1]!) : null;
}

function staticLabel(card: string): string | null {
  const label = card.match(/class="tool-tab-static[^"]*"[^>]*>([\s\S]*?)<\/span>/);
  return label ? stripMarkers(label[1]!) : null;
}

function argumentKeys(card: string): string[] {
  return matches(card, /class="tool-arg-key[^"]*"[^>]*>([\s\S]*?)<\/div>/g).map(stripMarkers);
}

/** Section panels keep their markup while hidden, so the assertions need their positions. */
function panels(card: string): { hidden: boolean; index: number }[] {
  return [...card.matchAll(/role="tabpanel"([^>]*)>/g)].map((match) => ({
    hidden: match[1]!.includes("hidden"),
    index: match.index,
  }));
}

function matches(card: string, pattern: RegExp): string[] {
  return [...card.matchAll(pattern)].map((match) => match[1]!);
}

/** Svelte leaves block markers between static and dynamic content. */
function stripMarkers(html: string): string {
  return html.replace(/<!--[\s\S]*?-->/g, "").trim();
}

function activity(tool: ToolCallView) {
  return { id: "a1", type: "tool" as const, tool, timestamp: 0 };
}

function preparing(rawArguments: string): PreparingToolCallView {
  return { state: "preparing", rawArguments, status: "running", isError: false, startedAt: 0 };
}

function bound(options: {
  status?: BoundToolCallView["status"];
  name?: string;
  args?: Record<string, unknown>;
  output?: string;
  diff?: string;
  location?: { path: string; line?: number };
  startedAt?: number;
  endedAt?: number;
  durationMs?: number;
}): BoundToolCallView {
  const recognized = options.diff !== undefined || options.location !== undefined
    ? {
      ...(options.diff !== undefined ? { diff: options.diff } : {}),
      ...(options.location !== undefined ? { location: options.location } : {}),
    }
    : undefined;
  return {
    state: "bound",
    id: "tool-1",
    name: options.name ?? "edit",
    label: "a.ts",
    args: options.args ?? {},
    ...(options.output !== undefined ? { output: options.output } : {}),
    ...(recognized ? { recognized } : {}),
    status: options.status ?? "complete",
    isError: options.status === "error",
    startedAt: options.startedAt ?? 0,
    ...(options.endedAt !== undefined ? { endedAt: options.endedAt } : {}),
    ...(options.durationMs !== undefined ? { durationMs: options.durationMs } : {}),
  };
}
