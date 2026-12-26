import { get } from "svelte/store";

import { postToHost } from "../../../bridge/hostBridge";
import { presentationStore } from "../../../state/sessionViewStore.svelte";

/**
 * The link kinds the transcript link menu can act on. The current item labels
 * match the VS Code manifest's hidden `frostpi.copyLinkAddress` /
 * `frostpi.copyLinkPath` commands, so both products name the same action.
 */
export type TranscriptLinkKind = "web" | "file";

export interface TranscriptLinkTarget {
  kind: TranscriptLinkKind;
  /**
   * Resolved text the link preview shows and the current item copies. It is a
   * presentation value, never a navigation payload: navigation keeps reading
   * the anchor's own href / file reference through the existing `openExternal`
   * and `openFile` routes.
   */
  displayText: string;
}

export interface TranscriptLinkMenuOptions {
  anchor: Element;
  target: TranscriptLinkTarget;
  /** The Markdown container the link lives in; removing it retires the menu. */
  owner: Element;
  artifactActions?: { originalLabel: string; preview: () => void; original: () => void } | undefined;
}

const MENU_GAP_PX = 4;
const VIEWPORT_MARGIN_PX = 8;

const ITEM_LABEL: Record<TranscriptLinkKind, string> = {
  web: "Copy Link Address",
  file: "Copy Path",
};

const ITEM_ICON: Record<TranscriptLinkKind, string> = {
  web: "codicon-link",
  file: "codicon-file",
};

/** The displayed Session fields a transcript link target is resolved from. */
interface TranscriptLinkSession {
  id: string | undefined;
  cwd: string | undefined;
}

// The one menu element of this document. It lives on the body, outside every
// transcript, so no message scroll container can clip it; a closing menu takes
// its listeners with it. The owner container and the displayed Session it was
// resolved from decide when the menu stops being valid.
let menuElement: HTMLDivElement | undefined;
let stopListening: (() => void) | undefined;
let trigger: Element | undefined;
let menuOwner: Element | undefined;
let menuSession: TranscriptLinkSession | undefined;
let stopWatchingSession: (() => void) | undefined;

/**
 * Opens the transcript link menu for an already-resolved target. Only a product
 * that declares no native link context menu calls this; the caller owns target
 * resolution, and the menu itself owns its lifetime.
 */
export function openTranscriptLinkMenu({ anchor, target, owner, artifactActions }: TranscriptLinkMenuOptions): void {
  closeTranscriptLinkMenu();
  trigger = anchor;
  menuOwner = owner;
  menuSession = displayedSession();
  const menu = createMenu(target, artifactActions);
  document.body.append(menu);
  menuElement = menu;
  positionMenu(menu, anchor);
  stopListening = listenForDismissal();
  stopWatchingSession = watchDisplayedSession();
  menu.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
}

/** Retires the menu when the Markdown container that owns its link goes away. */
export function closeTranscriptLinkMenuOwnedBy(owner: Element): void {
  if (menuOwner === owner) closeTranscriptLinkMenu();
}

/** Dismisses the menu. `returnFocus` puts keyboard users back on the link. */
export function closeTranscriptLinkMenu(options: { returnFocus?: boolean } = {}): void {
  if (!menuElement && !stopListening) return;
  stopListening?.();
  stopListening = undefined;
  stopWatchingSession?.();
  stopWatchingSession = undefined;
  menuElement?.remove();
  menuElement = undefined;
  menuOwner = undefined;
  menuSession = undefined;
  const previousTrigger = trigger;
  trigger = undefined;
  if (options.returnFocus && previousTrigger instanceof HTMLElement) {
    previousTrigger.focus({ preventScroll: true });
  }
}

function displayedSession(): TranscriptLinkSession {
  const session = get(presentationStore).displayedSession;
  return { id: session?.id, cwd: session?.cwd };
}

// A file target belongs to the Session it was resolved from, so another Session
// or cwd retires the menu. One subscription while the menu is open leaves
// unrelated transcript and streaming updates alone.
function watchDisplayedSession(): () => void {
  return presentationStore.subscribe((presentation) => {
    if (!menuSession) return;
    const session = presentation.displayedSession;
    if (session?.id !== menuSession.id || session?.cwd !== menuSession.cwd) closeTranscriptLinkMenu();
  });
}

function createMenu(target: TranscriptLinkTarget, actions: TranscriptLinkMenuOptions["artifactActions"]): HTMLDivElement {
  const menu = document.createElement("div");
  menu.className = "transcript-link-menu";
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", "Link actions");

  if (actions) {
    menu.append(
      createMenuItem("Preview in FrostPi", "codicon-open-preview", actions.preview),
      createMenuItem(actions.originalLabel, "codicon-link-external", actions.original),
    );
  }
  menu.append(createMenuItem(ITEM_LABEL[target.kind], ITEM_ICON[target.kind], () => {
    postToHost({ type: "copyText", text: target.displayText });
  }));
  return menu;
}

function createMenuItem(text: string, iconClass: string, act: () => void): HTMLButtonElement {
  const item = document.createElement("button");
  item.type = "button";
  item.className = "transcript-link-menu-item";
  item.setAttribute("role", "menuitem");

  const icon = document.createElement("span");
  icon.className = `codicon ${iconClass}`;
  icon.setAttribute("aria-hidden", "true");
  const label = document.createElement("span");
  label.className = "transcript-link-menu-label";
  label.textContent = text;

  item.addEventListener("click", () => {
    closeTranscriptLinkMenu({ returnFocus: true });
    act();
  });

  item.append(icon, label);
  return item;
}

// Same measured placement as the link preview: aligned with the link, flipped
// above it when it would leave the viewport, and clamped horizontally.
function positionMenu(menu: HTMLElement, anchor: Element): void {
  menu.style.left = "0px";
  const anchorRect = anchor.getBoundingClientRect();
  const { width, height } = menu.getBoundingClientRect();
  const maxLeft = window.innerWidth - width - VIEWPORT_MARGIN_PX;
  const left = Math.min(Math.max(VIEWPORT_MARGIN_PX, anchorRect.left), Math.max(VIEWPORT_MARGIN_PX, maxLeft));
  const below = anchorRect.bottom + MENU_GAP_PX;
  const above = anchorRect.top - height - MENU_GAP_PX;
  const top = below + height > window.innerHeight - VIEWPORT_MARGIN_PX && above >= VIEWPORT_MARGIN_PX ? above : below;
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;
}

function listenForDismissal(): () => void {
  const dismissOutside = (event: PointerEvent): void => {
    if (event.target instanceof Node && menuElement?.contains(event.target)) return;
    closeTranscriptLinkMenu();
  };
  // The menu is fixed to a link's geometry, which scroll and resize invalidate.
  const dismissOnViewportChange = (): void => closeTranscriptLinkMenu();
  const dismissOnEscape = (event: KeyboardEvent): void => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    closeTranscriptLinkMenu({ returnFocus: true });
  };
  // Window capture keeps every dismissal in one place: pointer, scroll and
  // resize all reach it, whether they target the document or an element.
  window.addEventListener("pointerdown", dismissOutside, true);
  window.addEventListener("scroll", dismissOnViewportChange, true);
  window.addEventListener("resize", dismissOnViewportChange);
  window.addEventListener("keydown", dismissOnEscape, true);
  return () => {
    window.removeEventListener("pointerdown", dismissOutside, true);
    window.removeEventListener("scroll", dismissOnViewportChange, true);
    window.removeEventListener("resize", dismissOnViewportChange);
    window.removeEventListener("keydown", dismissOnEscape, true);
  };
}
