import { postToHost } from "../../../bridge/hostBridge";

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

// The one menu element of this document. It lives on the body, outside every
// transcript, so no message scroll container can clip it; a closing menu takes
// its listeners with it.
let menuElement: HTMLDivElement | undefined;
let stopListening: (() => void) | undefined;
let trigger: Element | undefined;

/**
 * Offers the link's already-resolved target for copying. Only a product that
 * declares no native link context menu calls this; the caller owns target
 * resolution, and retires the menu when that target stops being current.
 */
export function openLinkCopyMenu(anchor: Element, target: LinkCopyTarget): void {
  closeLinkCopyMenu();
  trigger = anchor;
  const menu = createMenu(target);
  document.body.append(menu);
  menuElement = menu;
  positionMenu(menu, anchor);
  stopListening = listenForDismissal();
  menu.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
}

/** Dismisses the menu. `returnFocus` puts keyboard users back on the link. */
export function closeLinkCopyMenu(options: { returnFocus?: boolean } = {}): void {
  if (!menuElement && !stopListening) return;
  stopListening?.();
  stopListening = undefined;
  menuElement?.remove();
  menuElement = undefined;
  const previousTrigger = trigger;
  trigger = undefined;
  if (options.returnFocus && previousTrigger instanceof HTMLElement) {
    previousTrigger.focus({ preventScroll: true });
  }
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
