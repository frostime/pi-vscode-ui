/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, waitFor } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  VSCODE_CLIENT_UI_CAPABILITIES,
  type ClientUiCapabilities,
} from "$shared/model/clientUiCapabilities";
import type { SessionViewModel } from "$shared/model/sessionViewModel";
import MarkdownHtml from "$ui/features/conversation/markdown/MarkdownHtml.svelte";
import { clientCapabilities } from "$ui/state/clientCapabilities.svelte";
import { EMPTY_PRESENTATION, presentationStore } from "$ui/state/sessionViewStore.svelte";

const bridge = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("$ui/bridge/hostBridge", () => ({ postToHost: bridge.post }));

/** Desktop declares no native webview context menu, so shared Markdown offers one. */
const DESKTOP_CAPABILITIES: ClientUiCapabilities = {
  ...VSCODE_CLIENT_UI_CAPABILITIES,
  nativeLinkContextMenu: false,
  filePreviewOverlay: true,
  filePreviewTab: false,
};

function rightClick(element: Element): MouseEvent {
  const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
  element.dispatchEvent(event);
  return event;
}

function transcriptLinkMenu(): HTMLElement | null {
  return document.querySelector<HTMLElement>(".transcript-link-menu");
}

function menuItem(): HTMLButtonElement {
  const menu = transcriptLinkMenu();
  expect(menu).not.toBeNull();
  return menu!.querySelector<HTMLButtonElement>('[role="menuitem"]')!;
}

function setDisplayedCwd(cwd: string): void {
  presentationStore.set({ ...EMPTY_PRESENTATION, displayedSession: { cwd } as SessionViewModel });
}

describe("shared Markdown transcript link menu", () => {
  beforeEach(() => {
    clientCapabilities.set(DESKTOP_CAPABILITIES);
    setDisplayedCwd("C:\\repo");
  });

  afterEach(() => {
    cleanup();
    bridge.post.mockReset();
  });

  it("copies a web link's address instead of opening it", async () => {
    const view = render(MarkdownHtml, { props: { content: "[the **docs**](https://example.com/docs)" } });
    const event = rightClick(view.container.querySelector("strong")!);

    // The embedder's own context menu must not sit under the transcript link menu.
    expect(event.defaultPrevented).toBe(true);
    expect(menuItem().textContent).toContain("Copy Link Address");
    expect(document.activeElement).toBe(menuItem());
    expect(view.container.querySelectorAll("[data-vscode-context]")).toHaveLength(0);

    await fireEvent.click(menuItem());

    expect(bridge.post).toHaveBeenCalledTimes(1);
    expect(bridge.post).toHaveBeenCalledWith({ type: "copyText", text: "https://example.com/docs" });
    expect(transcriptLinkMenu()).toBeNull();
  });

  it("offers Copy Path for a file reference resolved from the displayed Session, including its location", async () => {
    const view = render(MarkdownHtml, { props: { content: "[source](src/a.ts#L7-L9)" } });
    const link = view.container.querySelector("a[data-file-path]")!;

    rightClick(link);
    await fireEvent.click(view.getByRole("menuitem", { name: "Copy Path" }));
    expect(bridge.post).toHaveBeenCalledWith({ type: "copyText", text: "C:\\repo\\src\\a.ts:7-9" });

    // The offered path names the Session it was resolved from; a different cwd
    // retires the menu instead of leaving the old path to be copied.
    rightClick(link);
    setDisplayedCwd("/repo");
    await waitFor(() => expect(transcriptLinkMenu()).toBeNull());

    rightClick(link);
    await fireEvent.click(view.getByRole("menuitem", { name: "Copy Path" }));
    expect(bridge.post).toHaveBeenLastCalledWith({ type: "copyText", text: "/repo/src/a.ts:7-9" });
  });

  it("keeps the source range for default, explicit preview and external editor actions", async () => {
    const view = render(MarkdownHtml, { props: { content: "[source](src/a.ts#L7-L9)" } });
    const link = view.container.querySelector("a[data-file-path]")!;
    const reference = { type: "openFile", path: "src/a.ts", line: 7, endLine: 9 };
    await fireEvent.click(link);
    expect(bridge.post).toHaveBeenLastCalledWith({ ...reference, artifactMode: "prefer" });
    rightClick(link);
    await fireEvent.click(view.getByRole("menuitem", { name: "Preview in FrostPi" }));
    expect(bridge.post).toHaveBeenLastCalledWith({ ...reference, artifactMode: "preview" });
    rightClick(link);
    await fireEvent.click(view.getByRole("menuitem", { name: "Open in VS Code" }));
    expect(bridge.post).toHaveBeenLastCalledWith({ ...reference, artifactMode: "original" });
  });

  it("offers separate one-time media open actions without treating them as a setting", async () => {
    const view = render(MarkdownHtml, { props: { content: "[figure](reports/diagram.svg)" } });
    const link = view.container.querySelector("a[data-file-path]")!;
    await fireEvent.click(link);
    expect(bridge.post).toHaveBeenLastCalledWith({ type: "openFile", path: "reports/diagram.svg", artifactMode: "prefer" });

    rightClick(link);
    await fireEvent.click(view.getByRole("menuitem", { name: "Preview in FrostPi" }));
    expect(bridge.post).toHaveBeenLastCalledWith({ type: "openFile", path: "reports/diagram.svg", artifactMode: "preview" });

    rightClick(link);
    await fireEvent.click(view.getByRole("menuitem", { name: "Open with Default App" }));
    expect(bridge.post).toHaveBeenLastCalledWith({ type: "openFile", path: "reports/diagram.svg", artifactMode: "original" });
  });

  it("keeps an open menu while another message mounts in the same Session", async () => {
    const first = render(MarkdownHtml, { props: { content: "[existing](https://example.com/existing)" } });
    rightClick(first.container.querySelector("a")!);
    expect(transcriptLinkMenu()).not.toBeNull();

    render(MarkdownHtml, { props: { content: "A new streamed message segment" } });
    await tick();

    expect(transcriptLinkMenu()).not.toBeNull();
    await fireEvent.click(menuItem());
    expect(bridge.post).toHaveBeenCalledWith({ type: "copyText", text: "https://example.com/existing" });
  });

  it("retires the menu for a different Session even at the same cwd", async () => {
    presentationStore.set({
      ...EMPTY_PRESENTATION,
      displayedSession: { id: "session-a", cwd: "C:\\repo" } as SessionViewModel,
    });
    const view = render(MarkdownHtml, { props: { content: "[source](src/a.ts)" } });
    rightClick(view.container.querySelector("a[data-file-path]")!);
    expect(transcriptLinkMenu()).not.toBeNull();

    presentationStore.set({
      ...EMPTY_PRESENTATION,
      displayedSession: { id: "session-b", cwd: "C:\\repo" } as SessionViewModel,
    });
    await waitFor(() => expect(transcriptLinkMenu()).toBeNull());
  });

  it("leaves the menu open for other changes in the same Session", async () => {
    presentationStore.set({
      ...EMPTY_PRESENTATION,
      displayedSession: { id: "session-a", cwd: "C:\\repo" } as SessionViewModel,
    });
    const view = render(MarkdownHtml, { props: { content: "[source](src/a.ts)" } });
    rightClick(view.container.querySelector("a[data-file-path]")!);
    expect(transcriptLinkMenu()).not.toBeNull();

    // Streaming, navigation and drafts update the same presentation, not the
    // Session the copied path belongs to.
    presentationStore.set({
      ...EMPTY_PRESENTATION,
      activeSessionId: "session-a",
      workspaceName: "repo",
      displayedSession: { id: "session-a", cwd: "C:\\repo" } as SessionViewModel,
    });
    await tick();

    expect(transcriptLinkMenu()).not.toBeNull();
    await fireEvent.click(view.getByRole("menuitem", { name: "Copy Path" }));
    expect(bridge.post).toHaveBeenCalledWith({ type: "copyText", text: "C:\\repo\\src\\a.ts" });
  });

  it("keeps one menu at a time and dismisses it without copying", async () => {
    const first = render(MarkdownHtml, { props: { content: "[first](https://example.com/first)" } });
    const second = render(MarkdownHtml, { props: { content: "[second](https://example.com/second)" } });
    const firstLink = first.container.querySelector("a")!;
    const secondLink = second.container.querySelector("a")!;

    rightClick(firstLink);
    rightClick(secondLink);
    expect(document.querySelectorAll(".transcript-link-menu")).toHaveLength(1);
    await fireEvent.click(menuItem());
    expect(bridge.post).toHaveBeenCalledTimes(1);
    expect(bridge.post).toHaveBeenCalledWith({ type: "copyText", text: "https://example.com/second" });
    expect(document.activeElement).toBe(secondLink);

    rightClick(firstLink);
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(transcriptLinkMenu()).toBeNull();
    expect(document.activeElement).toBe(firstLink);

    for (const dismiss of [
      () => fireEvent.pointerDown(document.body),
      () => fireEvent.scroll(window),
      () => fireEvent.resize(window),
    ]) {
      rightClick(firstLink);
      await dismiss();
      expect(transcriptLinkMenu()).toBeNull();
    }
    expect(bridge.post).toHaveBeenCalledTimes(1);
  });

  it("retires the menu with the message that owns it, not with unrelated ones", () => {
    const owner = render(MarkdownHtml, { props: { content: "[owner](https://example.com/owner)" } });
    const unrelated = render(MarkdownHtml, { props: { content: "[unrelated](https://example.com/unrelated)" } });

    // The owner's message is removed while another message remains mounted.
    rightClick(owner.container.querySelector("a")!);
    owner.unmount();
    expect(transcriptLinkMenu()).toBeNull();

    // The remaining message's menu outlives a message that is not its owner.
    const bystander = render(MarkdownHtml, { props: { content: "[bystander](https://example.com/bystander)" } });
    rightClick(unrelated.container.querySelector("a")!);
    bystander.unmount();
    expect(transcriptLinkMenu()).not.toBeNull();
    unrelated.unmount();
    expect(transcriptLinkMenu()).toBeNull();
  });

  it("leaves areas and links FrostPi cannot copy to the host's own menu", () => {
    const view = render(MarkdownHtml, { props: { content: "Plain text and [mail](mailto:someone@example.com)" } });
    const paragraph = rightClick(view.container.querySelector("p")!);
    expect(transcriptLinkMenu()).toBeNull();
    expect(paragraph.defaultPrevented).toBe(false);

    const mail = rightClick(view.container.querySelector("a")!);
    expect(transcriptLinkMenu()).toBeNull();
    expect(mail.defaultPrevented).toBe(false);

    // A product that cannot open file references never offers a Copy Path for them.
    clientCapabilities.set({ ...DESKTOP_CAPABILITIES, openReferencedLocation: false });
    const fileView = render(MarkdownHtml, { props: { content: "[source](src/a.ts)" } });
    expect(rightClick(fileView.container.querySelector("a[data-file-path]")!).defaultPrevented).toBe(false);
    expect(transcriptLinkMenu()).toBeNull();
  });

  it("adds no menu beside the VS Code webview context menu", () => {
    clientCapabilities.set(VSCODE_CLIENT_UI_CAPABILITIES);
    const view = render(MarkdownHtml, { props: { content: "[site](https://example.com/docs) and [source](src/a.ts)" } });
    const site = rightClick(view.container.querySelector("a[href^='https://']")!);

    expect(transcriptLinkMenu()).toBeNull();
    expect(site.defaultPrevented).toBe(false);
    expect(view.container.querySelector("a[href^='https://']")!.getAttribute("data-vscode-context")).toContain("frostpiWebLink");
    expect(view.container.querySelector("a[data-file-path]")!.getAttribute("data-vscode-context")).toBeNull();

    rightClick(view.container.querySelector("a[data-file-path]")!);
    expect(transcriptLinkMenu()).toBeNull();
    expect(view.container.querySelector("a[data-file-path]")!.getAttribute("data-vscode-context")).toContain("frostpiFileLink");
  });
});
