import {
  currentCompletions,
  setSelectedCompletion,
  type Completion,
  type CompletionSection,
} from "@codemirror/autocomplete";
import { EditorView } from "@codemirror/view";
import type { RpcCommandDescriptor } from "@frostime/pi-rpc";

import {
  SLASH_COMMAND_GROUPS,
  slashCommandGroupId,
  slashCommandGroupInfo,
  type SlashCommandGroupId,
  type SlashCommandGroupInfo,
} from "./slashCommandGroups";

const SWITCH_BAR_CLASS = "frostpi-command-switch";
const SECTION_HEADER_CLASS = "frostpi-command-section-header";
const OPTION_CLASS = "frostpi-command-option";
const CHIP_CLASS = "frostpi-command-group-chip";

const SECTION_BY_GROUP = new Map<SlashCommandGroupId, CompletionSection>();
const GROUP_BY_SECTION = new WeakMap<CompletionSection, SlashCommandGroupId>();

for (const [index, group] of SLASH_COMMAND_GROUPS.entries()) {
  const section: CompletionSection = {
    // Dynamic rank puts the best-matching group first once the query narrows.
    // Equal scores fall back to the section name, so the index prefix preserves
    // the default FrostPi → Prompt → Extension → Skill → Other order for `/`.
    name: `${index}-${group.id}`,
    rank: "dynamic",
    header: () => renderSectionHeader(group),
  };
  SECTION_BY_GROUP.set(group.id, section);
  GROUP_BY_SECTION.set(section, group.id);
}

export function slashCommandSection(command: Pick<RpcCommandDescriptor, "source">): CompletionSection {
  return SECTION_BY_GROUP.get(slashCommandGroupId(command))!;
}

export function slashCommandOptionClass(completion: Pick<Completion, "section" | "type">): string {
  const group = slashCommandGroupOfSection(completion.section);
  if (group) return `${OPTION_CLASS} frostpi-command-group-${group}`;
  return completion.type === "frostpi-status" ? "frostpi-completion-status" : "";
}

function slashCommandGroupOfSection(section: Completion["section"]): SlashCommandGroupId | null {
  return typeof section === "object" && section !== null ? GROUP_BY_SECTION.get(section) ?? null : null;
}

function renderSectionHeader(group: SlashCommandGroupInfo): HTMLElement {
  const header = document.createElement("div");
  header.className = `${SECTION_HEADER_CLASS} frostpi-command-group-${group.id}`;
  header.dataset.commandGroup = group.id;
  header.addEventListener("mousedown", (event) => event.preventDefault());
  const dot = document.createElement("span");
  dot.className = "frostpi-command-group-dot";
  dot.setAttribute("aria-hidden", "true");
  const label = document.createElement("span");
  label.textContent = group.label;
  header.append(dot, label);
  queueMicrotask(() => attachSwitchBar(header));
  return header;
}

interface RenderedGroup {
  group: SlashCommandGroupInfo;
  count: number;
}

interface SwitchBarState {
  bar: HTMLElement;
  list: HTMLElement;
  cleanup(): void;
}

const BAR_STATES = new WeakMap<HTMLElement, SwitchBarState>();
const TOOLTIP_OBSERVERS = new WeakMap<HTMLElement, MutationObserver>();

function attachSwitchBar(header: HTMLElement): void {
  const list = header.closest("ul");
  const tooltip = list?.closest<HTMLElement>(".cm-tooltip-autocomplete");
  if (!list || !tooltip || !list.isConnected) return;
  syncSwitchBar(tooltip, list);
}

function syncSwitchBar(tooltip: HTMLElement, list: HTMLElement): void {
  const groups = groupsForBar(list);
  const existingBar = directChild(tooltip, SWITCH_BAR_CLASS);
  if (groups.length < 2) {
    hideSwitchBar(existingBar);
    return;
  }

  let bar = existingBar;
  if (!bar) {
    bar = document.createElement("div");
    bar.className = SWITCH_BAR_CLASS;
    bar.setAttribute("role", "group");
    bar.setAttribute("aria-label", "Slash command groups");
    bar.addEventListener("mousedown", (event) => event.preventDefault());
    tooltip.insertBefore(bar, list);
    observeTooltip(tooltip);
  } else if (bar.nextElementSibling !== list) {
    tooltip.insertBefore(bar, list);
  }
  bar.hidden = false;

  const previous = BAR_STATES.get(bar);
  if (previous?.list === list) return;
  previous?.cleanup();
  BAR_STATES.delete(bar);

  const signature = groups.map(({ group, count }) => `${group.id}:${count}`).join("|");
  if (bar.dataset.groups !== signature) {
    renderGroupChips(bar, groups);
    bar.dataset.groups = signature;
  }

  const selectionObserver = new MutationObserver(() => syncSelectedGroup(bar));
  selectionObserver.observe(list, { attributes: true, attributeFilter: ["aria-selected"], subtree: true });
  const onScroll = () => syncScrolledGroup(bar);
  list.addEventListener("scroll", onScroll, { passive: true });
  BAR_STATES.set(bar, {
    bar,
    list,
    cleanup() {
      selectionObserver.disconnect();
      list.removeEventListener("scroll", onScroll);
    },
  });

  setActiveGroup(bar, activeGroupForViewport(bar, list) ?? groups[0]!.group.id);
}

function observeTooltip(tooltip: HTMLElement): void {
  if (TOOLTIP_OBSERVERS.has(tooltip)) return;
  const observer = new MutationObserver(() => reconcileTooltip(tooltip));
  observer.observe(tooltip, { childList: true });
  TOOLTIP_OBSERVERS.set(tooltip, observer);
}

function reconcileTooltip(tooltip: HTMLElement): void {
  const list = [...tooltip.children].find((child): child is HTMLElement => child.tagName === "UL") ?? null;
  if (!list || !list.querySelector(`li.${OPTION_CLASS}`)) {
    hideSwitchBar(directChild(tooltip, SWITCH_BAR_CLASS));
    return;
  }
  syncSwitchBar(tooltip, list);
}

function hideSwitchBar(bar: HTMLElement | null): void {
  if (!bar) return;
  BAR_STATES.get(bar)?.cleanup();
  BAR_STATES.delete(bar);
  bar.hidden = true;
  bar.replaceChildren();
  delete bar.dataset.groups;
}

function groupsForBar(list: HTMLElement): RenderedGroup[] {
  const view = editorViewForList(list);
  if (view) {
    const groups = groupsFromCompletions(currentCompletions(view.state));
    if (groups.length) return groups;
  }
  return groupsFromRenderedOptions(list);
}

function groupsFromCompletions(completions: readonly Completion[]): RenderedGroup[] {
  const counts = new Map<SlashCommandGroupId, number>();
  const ordered: SlashCommandGroupId[] = [];
  for (const completion of completions) {
    const id = slashCommandGroupOfSection(completion.section);
    if (!id) continue;
    if (!counts.has(id)) {
      counts.set(id, 0);
      ordered.push(id);
    }
    counts.set(id, counts.get(id)! + 1);
  }
  return ordered.map((id) => ({ group: slashCommandGroupInfo(id), count: counts.get(id)! }));
}

function groupsFromRenderedOptions(list: HTMLElement): RenderedGroup[] {
  const counts = new Map<SlashCommandGroupId, number>();
  const ordered: SlashCommandGroupId[] = [];
  for (const option of list.querySelectorAll<HTMLElement>(`li.${OPTION_CLASS}`)) {
    const id = groupOfOption(option);
    if (!id) continue;
    if (!counts.has(id)) {
      counts.set(id, 0);
      ordered.push(id);
    }
    counts.set(id, counts.get(id)! + 1);
  }
  return ordered.map((id) => ({ group: slashCommandGroupInfo(id), count: counts.get(id)! }));
}

function editorViewForList(list: HTMLElement): EditorView | null {
  if (!list.id) return null;
  const document = list.ownerDocument;
  const content = [...document.querySelectorAll<HTMLElement>("[aria-controls]")]
    .find((element) => element.getAttribute("aria-controls") === list.id);
  const editor = content?.closest<HTMLElement>(".cm-editor");
  return editor ? EditorView.findFromDOM(editor) : null;
}

function renderGroupChips(bar: HTMLElement, groups: readonly RenderedGroup[]): void {
  bar.replaceChildren();
  for (const { group, count } of groups) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = `${CHIP_CLASS} frostpi-command-group-${group.id}`;
    chip.dataset.commandGroup = group.id;
    chip.title = `Jump to ${group.label} commands`;
    chip.setAttribute("aria-pressed", "false");

    const dot = document.createElement("span");
    dot.className = "frostpi-command-group-dot";
    dot.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.textContent = group.label;
    const countElement = document.createElement("span");
    countElement.className = "frostpi-command-group-count";
    countElement.textContent = String(count);
    chip.append(dot, label, countElement);

    chip.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      jumpToGroup(bar, group.id);
    });
    bar.append(chip);
  }
}

function jumpToGroup(bar: HTMLElement, groupId: SlashCommandGroupId): void {
  const state = BAR_STATES.get(bar);
  if (!state) return;
  const view = editorViewForList(state.list);
  const index = view
    ? currentCompletions(view.state).findIndex((completion) => slashCommandGroupOfSection(completion.section) === groupId)
    : -1;
  if (view && index >= 0) {
    // Selection scrolls the row into view and may replace the virtualized list.
    // Align the group only afterward, using the currently rendered list.
    view.dispatch({ effects: setSelectedCompletion(index) });
  }
  const list = bar.parentElement?.querySelector<HTMLElement>(":scope > ul");
  if (!list) return;
  const header = list.querySelector<HTMLElement>(`.${SECTION_HEADER_CLASS}[data-command-group="${groupId}"]`);
  const option = list.querySelector<HTMLElement>(`li.${OPTION_CLASS}.frostpi-command-group-${groupId}`);
  const target = header ?? option;
  if (!target) return;
  const offset = target.getBoundingClientRect().top - list.getBoundingClientRect().top;
  scrollListTo(list, Math.max(0, list.scrollTop + offset));
  setActiveGroup(bar, groupId);
}

function syncSelectedGroup(bar: HTMLElement): void {
  const state = BAR_STATES.get(bar);
  if (!state) return;
  const group = groupOfOption(selectedOption(state.list));
  if (group) setActiveGroup(bar, group);
}

function syncScrolledGroup(bar: HTMLElement): void {
  const state = BAR_STATES.get(bar);
  if (!state) return;
  const group = activeGroupForViewport(bar, state.list);
  if (group) setActiveGroup(bar, group);
}

function activeGroupForViewport(bar: HTMLElement, list: HTMLElement): SlashCommandGroupId | null {
  const selected = selectedOption(list);
  if (selected && isVisibleInList(selected, list)) {
    const group = groupOfOption(selected);
    if (group) return group;
  }
  const listRect = list.getBoundingClientRect();
  for (const option of list.querySelectorAll<HTMLElement>(`li.${OPTION_CLASS}`)) {
    if (option.getBoundingClientRect().bottom > listRect.top + 1) return groupOfOption(option);
  }
  const firstChip = bar.querySelector<HTMLElement>(`.${CHIP_CLASS}`);
  return groupOfOption(selected ?? list.querySelector<HTMLElement>(`li.${OPTION_CLASS}`))
    ?? (firstChip?.dataset.commandGroup as SlashCommandGroupId | undefined)
    ?? null;
}

function isVisibleInList(option: HTMLElement, list: HTMLElement): boolean {
  const listRect = list.getBoundingClientRect();
  const rect = option.getBoundingClientRect();
  return rect.bottom > listRect.top + 1 && rect.top < listRect.bottom - 1;
}

function setActiveGroup(bar: HTMLElement, groupId: SlashCommandGroupId): void {
  for (const chip of bar.querySelectorAll<HTMLElement>(`.${CHIP_CLASS}`)) {
    chip.setAttribute("aria-pressed", String(chip.dataset.commandGroup === groupId));
  }
}

function selectedOption(list: HTMLElement): HTMLElement | null {
  return list.querySelector<HTMLElement>('li[aria-selected="true"]');
}

function groupOfOption(element: HTMLElement | null): SlashCommandGroupId | null {
  if (!element) return null;
  for (const group of SLASH_COMMAND_GROUPS) {
    if (element.classList.contains(`frostpi-command-group-${group.id}`)) return group.id;
  }
  return null;
}

function directChild(parent: HTMLElement, className: string): HTMLElement | null {
  for (const child of parent.children) {
    if (child.classList.contains(className)) return child as HTMLElement;
  }
  return null;
}

function scrollListTo(list: HTMLElement, top: number): void {
  const reduceMotion = list.ownerDocument.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  if (typeof list.scrollTo === "function") {
    list.scrollTo({ top, behavior: reduceMotion ? "auto" : "smooth" });
  } else {
    list.scrollTop = top;
  }
}
