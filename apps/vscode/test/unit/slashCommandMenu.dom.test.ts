import { currentCompletions, selectedCompletion, setSelectedCompletion, startCompletion } from "@codemirror/autocomplete";
import { EditorView } from "@codemirror/view";
import type { RpcCommandDescriptor } from "@frostime/pi-rpc";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";

import PromptEditor from "$ui/features/composer/PromptEditor.svelte";

const commands: RpcCommandDescriptor[] = [
  { name: "skill:deploy", source: "skill", description: "Deploy" },
  { name: "inspect", source: "prompt", description: "Inspect" },
  { name: "preset", source: "extension", description: "Preset" },
  { name: "compact", source: "frostpi", description: "Compact" },
];

function openCompletion(value = "/", available: RpcCommandDescriptor[] = commands) {
  const view = render(PromptEditor, {
    sessionId: "session",
    value,
    commands: available,
    placeholder: "Message Pi",
    onchange: () => {},
    sendOnEnter: true,
    currentStreamingBehavior: "steer",
    onsubmit: () => {},
    onpasteimages: () => {},
  });
  const editor = EditorView.findFromDOM(view.container.querySelector(".cm-editor")!)!;
  editor.dispatch({ selection: { anchor: value.length } });
  startCompletion(editor);
  return { view, editor };
}

function sectionGroups(): string[] {
  return [...document.querySelectorAll<HTMLElement>(".frostpi-command-section-header")]
    .map((header) => header.dataset.commandGroup ?? "");
}

function chips(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(".frostpi-command-group-chip")];
}

afterEach(() => cleanup());

describe("slash command completion menu", () => {
  it("groups commands by source in default priority order with a switch bar", async () => {
    const { editor } = openCompletion();
    await waitFor(() => expect(currentCompletions(editor.state).map((item) => item.label))
      .toEqual(["/compact", "/inspect", "/preset", "/skill:deploy"]));
    await waitFor(() => expect(chips()).toHaveLength(4));

    expect(sectionGroups()).toEqual(["frostpi", "prompt", "extension", "skill"]);
    expect(chips().map((chip) => chip.dataset.commandGroup)).toEqual(["frostpi", "prompt", "extension", "skill"]);
    expect(chips().map((chip) => chip.querySelector(".frostpi-command-group-count")?.textContent))
      .toEqual(["1", "1", "1", "1"]);
  });

  it("reorders groups by match quality after typing", async () => {
    const { editor } = openCompletion("/pr", [
      { name: "report", source: "frostpi" },
      { name: "preset", source: "extension" },
    ]);
    await waitFor(() => expect(currentCompletions(editor.state).map((item) => item.label))
      .toEqual(["/preset", "/report"]));
    await waitFor(() => expect(sectionGroups()).toEqual(["extension", "frostpi"]));
  });

  it("jumps to a group from the switch bar and highlights the selected group", async () => {
    const { editor } = openCompletion();
    await waitFor(() => expect(chips()).toHaveLength(4));
    const list = document.querySelector<HTMLElement>(".cm-tooltip-autocomplete > ul")!;
    const scrollTo = vi.fn<(options?: ScrollToOptions) => void>();
    Object.defineProperty(list, "scrollTo", { value: scrollTo, configurable: true });
    const promptChip = document.querySelector<HTMLElement>('.frostpi-command-group-chip[data-command-group="prompt"]')!;
    const skillChip = document.querySelector<HTMLElement>('.frostpi-command-group-chip[data-command-group="skill"]')!;

    await fireEvent.click(skillChip);
    expect(skillChip.getAttribute("aria-pressed")).toBe("true");
    expect(selectedCompletion(editor.state)?.label).toBe("/skill:deploy");
    expect(scrollTo).toHaveBeenCalled();

    const promptIndex = currentCompletions(editor.state).findIndex((item) => item.label === "/inspect");
    editor.dispatch({ effects: setSelectedCompletion(promptIndex) });
    await waitFor(() => expect(promptChip.getAttribute("aria-pressed")).toBe("true"));
    expect(skillChip.getAttribute("aria-pressed")).toBe("false");
  });

  it("prevents focus-moving mouse presses on section headers and switch bar gaps", async () => {
    openCompletion();
    await waitFor(() => expect(chips()).toHaveLength(4));
    const bar = document.querySelector<HTMLElement>(".frostpi-command-switch")!;
    const headerLabel = document.querySelector<HTMLElement>(".frostpi-command-section-header > span:last-child")!;

    expect(await fireEvent.mouseDown(bar)).toBe(false);
    expect(await fireEvent.mouseDown(headerLabel)).toBe(false);
  });

  it("omits the switch bar when only one group is present", async () => {
    const { editor } = openCompletion("/", [{ name: "compact", source: "frostpi" }]);
    await waitFor(() => expect(currentCompletions(editor.state)).toHaveLength(1));
    await waitFor(() => expect(sectionGroups()).toEqual(["frostpi"]));
    expect(document.querySelector(".frostpi-command-switch")).toBeNull();
  });
});
