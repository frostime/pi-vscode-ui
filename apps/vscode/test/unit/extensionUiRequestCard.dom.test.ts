import { cleanup, fireEvent, render } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WebviewToHostPayload } from "$shared/bridge/webviewToHost";
import type { PendingStandardExtensionUiView } from "$shared/model/extensionUiModel";
import ExtensionUiRequestCard from "$ui/features/extension-ui/ExtensionUiRequestCard.svelte";

const bridge = vi.hoisted(() => ({ post: vi.fn<(message: WebviewToHostPayload) => void>() }));
vi.mock("$ui/bridge/hostBridge", () => ({ postToHost: bridge.post }));

const sessionId = "session";

// jsdom has no layout. The test supplies the two measurements the prompt reads - viewport
// line height and natural title height - and never attempts to emulate CSS wrapping.
const lineHeight = 20;
// Three versus four lines straddles the prompt's 3.5-line preview cut.
const threeLines = 3 * lineHeight;
const fourLines = 4 * lineHeight;

const resizeObservers = new Set<{ targets: Set<Element>; callback: ResizeObserverCallback }>();
let titleScrollHeight = threeLines;

beforeEach(() => {
  bridge.post.mockReset();
  titleScrollHeight = threeLines;
  resizeObservers.clear();
  vi.stubGlobal("ResizeObserver", class {
    targets = new Set<Element>();
    constructor(public callback: ResizeObserverCallback) { resizeObservers.add(this); }
    observe(target: Element) { this.targets.add(target); }
    unobserve(target: Element) { this.targets.delete(target); }
    disconnect() { this.targets.clear(); resizeObservers.delete(this); }
  });
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (this: HTMLElement) {
    return this.matches(".prompt-text") ? titleScrollHeight : 0;
  });
  const computedStyle = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((element: Element) => {
    const style = computedStyle(element);
    if (element.matches(".prompt-viewport")) Object.defineProperty(style, "lineHeight", { configurable: true, value: `${lineHeight}px` });
    return style;
  });
});

afterEach(() => {
  cleanup();
  resizeObservers.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function request(overrides: Partial<PendingStandardExtensionUiView> = {}): PendingStandardExtensionUiView {
  return { id: "request-1", method: "input", title: "Synthetic prompt", receivedAt: 1, ...overrides };
}

async function mount(overrides: Partial<PendingStandardExtensionUiView> = {}) {
  const initial = request(overrides);
  const view = render(ExtensionUiRequestCard, { sessionId, request: initial });
  await tick();
  return {
    ...view,
    initial,
    title: () => view.container.querySelector<HTMLElement>(".prompt-text")!,
    viewport: () => view.container.querySelector<HTMLElement>(".prompt-viewport")!,
    toggle: () => view.queryByRole("button", { name: /^(Expand|Collapse) text$/ }),
    async resize(titleHeight: number) {
      titleScrollHeight = titleHeight;
      for (const observer of resizeObservers) {
        const entries = [...observer.targets].map((target) => ({ target }) as ResizeObserverEntry);
        if (entries.length) observer.callback(entries, observer as unknown as ResizeObserver);
      }
      await tick();
    },
  };
}

type CardView = Awaited<ReturnType<typeof mount>>;

describe("extension UI title disclosure", () => {
  it("preserves the raw multiline title and toggles disclosure without answering the request", async () => {
    const rawTitle = "First line\nSecond line\nThird line\nFourth line";
    const view = await mount({ title: rawTitle });
    expect(view.title().textContent).toBe(rawTitle);
    expect(view.container.querySelector(".extension-ui-card")?.getAttribute("aria-labelledby")).toBe(view.title().id);
    expect(view.toggle()).toBeNull();

    await view.resize(fourLines);
    const expand = view.getByRole("button", { name: "Expand text" });
    expect(expand.getAttribute("aria-expanded")).toBe("false");
    expect(document.getElementById(expand.getAttribute("aria-controls") ?? "")).toBe(view.viewport());

    await fireEvent.click(expand);
    expect(view.getByRole("button", { name: "Collapse text" }).getAttribute("aria-expanded")).toBe("true");

    await fireEvent.click(view.getByRole("button", { name: "Collapse text" }));
    expect(view.getByRole("button", { name: "Expand text" }).getAttribute("aria-expanded")).toBe("false");
    expect(bridge.post).not.toHaveBeenCalled();
  });

  it("reveals the toggle when rendered geometry starts overflowing a wrapped title with no newline", async () => {
    const wrappedTitle = "A single-line title that wraps across several rendered lines once the card is narrow enough";
    const view = await mount({ title: wrappedTitle });
    expect(view.title().textContent).toBe(wrappedTitle);
    expect(view.toggle()).toBeNull();

    await view.resize(fourLines);
    await fireEvent.click(view.getByRole("button", { name: "Expand text" }));
    expect(view.getByRole("button", { name: "Collapse text" })).toBeTruthy();

    await view.resize(threeLines);
    expect(view.toggle()).toBeNull();
    await view.resize(fourLines);
    expect(view.getByRole("button", { name: "Collapse text" }).getAttribute("aria-expanded")).toBe("true");
    expect(bridge.post).not.toHaveBeenCalled();
  });

  it("keeps disclosure and typed input across a live update of the same request", async () => {
    const view = await mount({ title: "Explain the failing check" });
    await view.resize(fourLines);
    await fireEvent.click(view.getByRole("button", { name: "Expand text" }));
    await fireEvent.input(view.getByRole("textbox"), { target: { value: "typed answer" } });

    await view.rerender({ sessionId, request: request({ title: "Explain the failing check\nand name the affected file", prefill: "replacement prefill" }) });
    await view.resize(fourLines); // The live title re-measures after its text changed.

    expect(view.title().textContent).toBe("Explain the failing check\nand name the affected file");
    expect(view.getByRole("button", { name: "Collapse text" }).getAttribute("aria-expanded")).toBe("true");
    expect((view.getByRole("textbox") as HTMLInputElement).value).toBe("typed answer");
    expect(bridge.post).not.toHaveBeenCalled();
  });

  it("starts collapsed when the request id is replaced", async () => {
    const view = await mount({ title: "First request title" });
    await view.resize(fourLines);
    await fireEvent.click(view.getByRole("button", { name: "Expand text" }));

    await view.rerender({ sessionId, request: request({ id: "request-2", title: "Second request title" }) });

    expect(view.title().textContent).toBe("Second request title");
    expect(view.getByRole("button", { name: "Expand text" }).getAttribute("aria-expanded")).toBe("false");
    expect(view.queryByRole("button", { name: "Collapse text" })).toBeNull();
  });
});

type ResponseCase = {
  label: string;
  overrides: Partial<PendingStandardExtensionUiView>;
  fill?: string;
  respond: (view: CardView) => Promise<unknown>;
  response: { value: string } | { confirmed: boolean } | { cancelled: true };
};

const responseCases: ResponseCase[] = [
  {
    label: "returns the original option string for a select",
    overrides: { method: "select", options: ["Run the checks", "Skip for now"] },
    respond: (view) => fireEvent.click(view.getByRole("button", { name: "Skip for now" })),
    response: { value: "Skip for now" },
  },
  {
    label: "confirms with Yes",
    overrides: { method: "confirm", title: "Apply the change?" },
    respond: (view) => fireEvent.click(view.getByRole("button", { name: "Yes" })),
    response: { confirmed: true },
  },
  {
    label: "declines with No",
    overrides: { method: "confirm", title: "Apply the change?" },
    respond: (view) => fireEvent.click(view.getByRole("button", { name: "No" })),
    response: { confirmed: false },
  },
  {
    label: "submits typed input",
    overrides: { method: "input" },
    fill: "typed answer",
    respond: (view) => fireEvent.click(view.getByRole("button", { name: "Submit" })),
    response: { value: "typed answer" },
  },
  {
    label: "submits edited text",
    overrides: { method: "editor" },
    fill: "edited answer",
    respond: (view) => fireEvent.click(view.getByRole("button", { name: "Submit" })),
    response: { value: "edited answer" },
  },
  {
    label: "cancels without returning a value",
    overrides: { method: "input" },
    respond: (view) => fireEvent.click(view.getByRole("button", { name: "Cancel" })),
    response: { cancelled: true },
  },
];

describe("extension UI responses", () => {
  it.each(responseCases)("$label", async ({ overrides, fill, respond, response }) => {
    const view = await mount({ title: "A request with a long enough title to overflow the preview", ...overrides });
    await view.resize(fourLines);
    expect(view.getByRole("button", { name: "Expand text" })).toBeTruthy();
    if (fill !== undefined) await fireEvent.input(view.getByRole("textbox"), { target: { value: fill } });

    await respond(view);

    expect(bridge.post.mock.calls).toEqual([[{ type: "respondExtensionUi", sessionId, requestId: view.initial.id, response }]]);
  });
});
