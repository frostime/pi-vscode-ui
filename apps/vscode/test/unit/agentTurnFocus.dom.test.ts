import { cleanup, fireEvent, render } from "@testing-library/svelte";
import { afterEach, describe, expect, it } from "vitest";

import type { AgentTurnItemView, AgentTurnView } from "$shared/model/conversationModel";
import AgentTurn from "$ui/features/conversation/AgentTurn.svelte";

afterEach(cleanup);

function tool(id: string, name: string, label: string, status: "complete" | "running" = "complete"): AgentTurnItemView {
  return { id, type: "tool", timestamp: 0, tool: { state: "bound", id, name, args: {}, label, status, isError: false, startedAt: 0 } };
}

function turn(items: AgentTurnItemView[], status: AgentTurnView["status"] = "running"): AgentTurnView {
  return { id: "turn-focus", type: "turn", status, startedAt: 0, ...(status === "running" ? {} : { endedAt: 5_000 }), items };
}

function session(collapseRunningTurnTrace: boolean, collapseTurnTrace = true) {
  return { id: "session", collapseTurnTrace, collapseRunningTurnTrace } as never;
}

const reply: AgentTurnItemView = { id: "r1", type: "response", blocks: [{ type: "text", text: "Visible reply" }], status: "streaming", timestamp: 0 };

describe("turn folding", () => {
  it("folds a running turn's tool run into one row and keeps the reply readable", async () => {
    const view = render(AgentTurn, {
      turn: turn([tool("t1", "read", "a.ts"), tool("t2", "bash", "npm test", "running"), reply]),
      session: session(true),
    });

    const group = view.getByRole("button", { name: "Expand 2 steps: bash npm test" });
    expect(group.getAttribute("aria-expanded")).toBe("false");
    expect(view.container.querySelectorAll(".tool-activity-name")).toHaveLength(0);
    expect(view.getByRole("status", { name: "In progress" })).toBeTruthy();
    expect(view.container.textContent).toContain("Visible reply");

    await fireEvent.click(group);
    expect(view.getByRole("button", { name: "Collapse 2 steps: bash npm test" }).getAttribute("aria-expanded")).toBe("true");
    expect([...view.container.querySelectorAll(".tool-activity-name")].map((node) => node.textContent)).toEqual(["read", "bash"]);
  });

  it("keeps a group the reader opened open while more steps arrive", async () => {
    const view = render(AgentTurn, { turn: turn([tool("t1", "read", "a.ts"), tool("t2", "read", "b.ts")]), session: session(true) });
    await fireEvent.click(view.getByRole("button", { name: /^Expand 2 steps/ }));

    await view.rerender({ turn: turn([tool("t1", "read", "a.ts"), tool("t2", "read", "b.ts"), tool("t3", "bash", "ls", "running")]), session: session(true) });

    expect(view.getByRole("button", { name: /^Collapse 3 steps/ })).toBeTruthy();
    expect(view.container.querySelectorAll(".tool-activity-name")).toHaveLength(3);
  });

  it("shows every step of a running turn as its own row when collapseRunningTurnTrace is off", () => {
    const view = render(AgentTurn, {
      turn: turn([tool("t1", "read", "a.ts"), tool("t2", "bash", "npm test", "running"), reply]),
      session: session(false),
    });
    expect(view.container.querySelector(".turn-step-group")).toBeNull();
    expect(view.container.querySelectorAll(".tool-activity-name")).toHaveLength(2);
  });

  it("collapses a finished turn above its final reply, with a toggle at both ends", async () => {
    const interim: AgentTurnItemView = { id: "r0", type: "response", blocks: [{ type: "text", text: "Interim note" }], status: "complete", timestamp: 0 };
    const done: AgentTurnItemView = { id: "r1", type: "response", blocks: [{ type: "text", text: "Visible reply" }], status: "complete", timestamp: 0 };
    const view = render(AgentTurn, {
      turn: turn([tool("t1", "read", "a.ts"), tool("t2", "bash", "ls"), interim, tool("t3", "read", "c.ts"), tool("t4", "edit", "c.ts"), done], "completed"),
      session: session(false),
    });
    const summary = view.getByRole("button", { name: /^Expand work trace: 5 steps/ });
    expect(view.container.textContent).toContain("Worked");
    expect(view.container.textContent).not.toContain("Interim note");
    expect(view.container.textContent).toContain("Visible reply");
    expect(view.container.querySelector(".turn-step-group")).toBeNull();

    // The reply line before the final answer toggles the same trace, without scrolling up.
    const replyLine = view.getByRole("button", { name: "Expand work trace" });
    expect(replyLine.textContent).toContain("Reply");
    await fireEvent.click(replyLine);
    expect(summary.getAttribute("aria-expanded")).toBe("true");
    // Opened with collapseRunningTurnTrace off, every step and the interim reply show at once, with no group to open first.
    expect(view.container.textContent).toContain("Interim note");
    expect(view.container.querySelector(".turn-step-group")).toBeNull();
    expect([...view.container.querySelectorAll(".tool-activity-name")].map((node) => node.textContent)).toEqual(["read", "bash", "read", "edit"]);

    await fireEvent.click(view.getByRole("button", { name: /^Collapse work trace: 5 steps/ }));
    expect(view.container.textContent).not.toContain("Interim note");
    expect(view.container.querySelectorAll(".tool-activity-name")).toHaveLength(0);
  });

  it("groups the runs inside an opened summary when collapseRunningTurnTrace is on, keeping a run opened while the turn ran open", async () => {
    const interim: AgentTurnItemView = { id: "r0", type: "response", blocks: [{ type: "text", text: "Interim note" }], status: "complete", timestamp: 0 };
    const done: AgentTurnItemView = { id: "r1", type: "response", blocks: [{ type: "text", text: "Visible reply" }], status: "complete", timestamp: 0 };
    const steps = [tool("t1", "read", "a.ts"), tool("t2", "bash", "ls"), interim, tool("t3", "read", "c.ts")];
    const view = render(AgentTurn, { turn: turn([...steps, tool("t4", "edit", "c.ts", "running")]), session: session(true, true) });
    await fireEvent.click(view.getByRole("button", { name: "Expand 2 steps: read, bash" }));
    expect([...view.container.querySelectorAll(".tool-activity-name")].map((node) => node.textContent)).toEqual(["read", "bash"]);

    await view.rerender({ turn: turn([...steps, tool("t4", "edit", "c.ts"), done], "completed"), session: session(true, true) });
    expect(view.container.querySelectorAll(".tool-activity-name")).toHaveLength(0);
    await fireEvent.click(view.getByRole("button", { name: /^Expand work trace: 5 steps/ }));

    // Inside the summary each run is still one row, and the interim reply shows between them.
    expect(view.container.textContent).toContain("Interim note");
    expect(view.getByRole("button", { name: "Collapse 2 steps: read, bash" })).toBeTruthy();
    expect(view.getByRole("button", { name: "Expand 2 steps: read, edit" })).toBeTruthy();
    expect([...view.container.querySelectorAll(".tool-activity-name")].map((node) => node.textContent)).toEqual(["read", "bash"]);
  });

  it("keeps the run after a stopped turn's last reply folded when the turn ends", async () => {
    const note: AgentTurnItemView = { id: "r0", type: "response", blocks: [{ type: "text", text: "Checking now" }], status: "complete", timestamp: 0 };
    const before = [tool("t1", "read", "a.ts"), tool("t2", "bash", "ls"), note, tool("t3", "read", "c.ts")];
    const view = render(AgentTurn, { turn: turn([...before, tool("t4", "bash", "sleep 60", "running")]), session: session(true, true) });
    expect(view.getAllByRole("button", { name: /^Expand 2 steps/ })).toHaveLength(2);

    await view.rerender({ turn: turn([...before, tool("t4", "bash", "sleep 60")], "aborted"), session: session(true, true) });
    // The work before the reply is the Stopped summary; the run below the reply is still one row, not a list of tools.
    expect(view.getByRole("button", { name: /^Expand work trace: 2 steps/ })).toBeTruthy();
    expect(view.container.textContent).toContain("Stopped");
    expect(view.container.textContent).toContain("Checking now");
    expect(view.getByRole("button", { name: "Expand 2 steps: read, bash" })).toBeTruthy();
    expect(view.container.querySelectorAll(".tool-activity-name")).toHaveLength(0);

    await view.rerender({ turn: turn([...before, tool("t4", "bash", "sleep 60")], "aborted"), session: session(false, true) });
    expect(view.container.querySelector(".turn-step-group")).toBeNull();
    expect([...view.container.querySelectorAll(".tool-activity-name")].map((node) => node.textContent)).toEqual(["read", "bash"]);
  });

  it.each([
    { collapseRunningTurnTrace: false, collapseTurnTrace: false, summary: false, groups: 0, toolRows: 4 },
    { collapseRunningTurnTrace: false, collapseTurnTrace: true, summary: true, groups: 0, toolRows: 4 },
    { collapseRunningTurnTrace: true, collapseTurnTrace: false, summary: false, groups: 2, toolRows: 0 },
    { collapseRunningTurnTrace: true, collapseTurnTrace: true, summary: true, groups: 2, toolRows: 0 },
  ])(
    "shows a finished turn with collapseRunningTurnTrace $collapseRunningTurnTrace and collapseTurnTrace $collapseTurnTrace",
    async ({ collapseRunningTurnTrace, collapseTurnTrace, summary, groups, toolRows }) => {
      const interim: AgentTurnItemView = { id: "r0", type: "response", blocks: [{ type: "text", text: "Interim note" }], status: "complete", timestamp: 0 };
      const done: AgentTurnItemView = { id: "r1", type: "response", blocks: [{ type: "text", text: "Visible reply" }], status: "complete", timestamp: 0 };
      const view = render(AgentTurn, {
        turn: turn([tool("t1", "read", "a.ts"), tool("t2", "bash", "ls"), interim, tool("t3", "read", "c.ts"), tool("t4", "edit", "c.ts"), done], "completed"),
        session: session(collapseRunningTurnTrace, collapseTurnTrace),
      });

      // collapseTurnTrace alone decides whether there is a summary to open.
      const summaryRow = view.queryByRole("button", { name: /^Expand work trace: 5 steps/ });
      expect(summaryRow !== null).toBe(summary);
      if (summaryRow) await fireEvent.click(summaryRow);

      // With the work in view, collapseRunningTurnTrace alone decides whether each run is one row or every step shows.
      expect(view.container.textContent).toContain("Interim note");
      expect(view.container.querySelectorAll(".turn-step-group")).toHaveLength(groups);
      expect(view.container.querySelectorAll(".tool-activity-name")).toHaveLength(toolRows);
      expect(view.container.textContent).toContain("Visible reply");
    },
  );

  it("shows one summary, not a group inside it, for a finished turn with a single run", async () => {
    const done: AgentTurnItemView = { id: "r1", type: "response", blocks: [{ type: "text", text: "Visible reply" }], status: "complete", timestamp: 0 };
    const view = render(AgentTurn, { turn: turn([tool("t1", "read", "a.ts"), tool("t2", "bash", "ls"), done], "completed"), session: session(true) });
    await fireEvent.click(view.getByRole("button", { name: /^Expand work trace: 2 steps/ }));
    expect(view.container.querySelector(".turn-step-group")).toBeNull();
    expect(view.container.querySelectorAll(".tool-activity-name")).toHaveLength(2);
  });

  it("keeps a finished turn's runs folded when collapseTurnTrace is off, and flat when Focus View is off too", async () => {
    const done: AgentTurnItemView = { id: "r1", type: "response", blocks: [{ type: "text", text: "Visible reply" }], status: "complete", timestamp: 0 };
    const running = [tool("t1", "read", "a.ts"), tool("t2", "bash", "ls", "running")];
    const finished = [tool("t1", "read", "a.ts"), tool("t2", "bash", "ls"), done];
    const view = render(AgentTurn, { turn: turn(running), session: session(true, false) });
    await fireEvent.click(view.getByRole("button", { name: /^Expand 2 steps/ }));

    // The run opened while the turn ran stays open once it ends; it does not unfold into a flat list either way.
    await view.rerender({ turn: turn(finished, "completed"), session: session(true, false) });
    expect(view.queryByRole("button", { name: /work trace/ })).toBeNull();
    expect(view.getByRole("button", { name: /^Collapse 2 steps/ })).toBeTruthy();
    expect(view.container.querySelectorAll(".tool-activity-name")).toHaveLength(2);
    await fireEvent.click(view.getByRole("button", { name: /^Collapse 2 steps/ }));
    expect(view.container.querySelectorAll(".tool-activity-name")).toHaveLength(0);
    expect(view.container.textContent).toContain("Visible reply");

    await view.rerender({ turn: turn(finished, "completed"), session: session(false, false) });
    expect(view.container.querySelector(".turn-step-group")).toBeNull();
    expect(view.container.querySelectorAll(".tool-activity-name")).toHaveLength(2);
  });

  it("keeps an opened reasoning row open when its run folds into a group", async () => {
    const thinking: AgentTurnItemView = { id: "think", type: "reasoning", text: "**Plan**\nRead the parser first", status: "streaming", timestamp: 0 };
    const view = render(AgentTurn, { turn: turn([thinking]), session: session(true) });
    // Collapsed, the row already says what the model is thinking about.
    expect(view.container.querySelector(".reasoning-preview")?.textContent).toBe("Read the parser first");
    await fireEvent.click(view.getByRole("button", { name: /Thinking/ }));

    const done = { ...thinking, status: "complete" as const };
    await view.rerender({ turn: turn([done, tool("t1", "read", "parser.ts", "running")]), session: session(true) });
    await fireEvent.click(view.getByRole("button", { name: /^Expand 2 steps/ }));

    expect(view.container.querySelector(".reasoning-content")?.textContent).toContain("Read the parser first");
  });
});
