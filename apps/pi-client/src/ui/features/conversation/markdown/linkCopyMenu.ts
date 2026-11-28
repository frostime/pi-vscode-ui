import { get } from "svelte/store";

import { postToHost } from "../../../bridge/hostBridge";
import { presentationStore } from "../../../state/sessionViewStore.svelte";

/**
 * The link kinds shared Markdown can offer for copying. The labels match the
 * VS Code manifest's hidden `frostpi.copyLinkAddress` / `frostpi.copyLinkPath`
 * commands, so both products name the same action for the same link.
 */
export type LinkCopyKind = "web" | "file";

export interface LinkCopyTarget {
  kind: LinkCopyKind;
  /** The text the item writes, already resolved by the caller. */
  text: string;
}

export interface LinkCopyMenuOptions {
  anchor: Element;
  target: LinkCopyTarget;
  /** The Markdown container the link lives in; removing it retires the menu. */
  owner: Element;
}

const MENU_GAP_PX = 4;
const VIEWPORT_MARGIN_PX = 8;

const ITEM_LABEL: Record<LinkCopyKind, string> = {
  web: "Copy Link Address",
  file: "Copy Path",
};

const ITEM_ICON: Record<LinkCopyKind, string> = {
  web: "codicon-link",
  file: "codicon-file",
};

/** The displayed Session fields a copied link target is resolved from. */
interface LinkCopySession {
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
let menuSession: LinkCopySession | undefined;
let stopWatchingSession: (() => void) | undefined;

/**
 * Offers the link's already-resolved target for copying. Only a product that
 * declares no native link context menu calls this; the caller owns target
 * resolution, and the menu itself owns its lifetime.
 */
export function openLinkCopyMenu({ anchor, target, owner }: LinkCopyMenuOptions): void {
  closeLinkCopyMenu();
  trigger = anchor;
  menuOwner = owner;
  menuSession = displayedSession();
  const menu = createMenu(target);
  document.body.append(menu);
  menuElement = menu;
  positionMenu(menu, anchor);
  stopListening = listenForDismissal();
  stopWatchingSession = watchDisplayedSession();
  menu.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
}

/** Retires the menu when the Markdown container that owns its link goes away. */
export function closeLinkCopyMenuOwnedBy(owner: Element): void {
  if (menuOwner === owner) closeLinkCopyMenu();
}

/** Dismisses the menu. `returnFocus` puts keyboard users back on the link. */
export function closeLinkCopyMenu(options: { returnFocus?: boolean } = {}): void {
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

function displayedSession(): LinkCopySession {
  const session = get(presentationStore).displayedSession;
  return { id: session?.id, cwd: session?.cwd };
}

// A copied file path belongs to the Session it was resolved from, so another
// Session or cwd retires the menu. One subscription while the menu is open
// leaves unrelated transcript and streaming updates alone.
function watchDisplayedSession(): () => void {
  return presentationStore.subscribe((presentation) => {
    if (!menuSession) return;
    const session = presentation.displayedSession;
    if (session?.id !== menuSession.id || session?.cwd !== menuSession.cwd) closeLinkCopyMenu();
  });
}

function createMenu(target: LinkCopyTarget): HTMLDivElement {
  const menu = document.createElement("div");
  menu.className = "link-copy-menu";
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", "Link actions");

  const item = document.createElement("button");
  item.type = "button";
  item.className = "link-copy-menu-item";
  item.setAttribute("role", "menuitem");

  const icon = document.createElement("span");
  icon.className = `codicon ${ITEM_ICON[target.kind]}`;
  icon.setAttribute("aria-hidden", "true");
  const label = document.createElement("span");
  label.className = "link-copy-menu-label";
  label.textContent = ITEM_LABEL[target.kind];

  // Copying is the menu's only effect: the link itself is never activated.
  item.addEventListener("click", () => {
    postToHost({ type: "copyText", text: target.text });
    closeLinkCopyMenu({ returnFocus: true });
  });

  item.append(icon, label);
  menu.append(item);
  return menu;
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
    closeLinkCopyMenu();
  };
  // The menu is fixed to a link's geometry, which scroll and resize invalidate.
  const dismissOnViewportChange = (): void => closeLinkCopyMenu();
  const dismissOnEscape = (event: KeyboardEvent): void => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    closeLinkCopyMenu({ returnFocus: true });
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
