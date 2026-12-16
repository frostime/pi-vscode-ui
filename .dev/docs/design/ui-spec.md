---
title: UI Design Specification
description: Cross-feature layout, stylesheet ownership, user-owned state, and motion red lines.
scope:
  - apps/pi-client/src/ui/**
  - apps/desktop/src/renderer/**
updated: 2026-12-10
---

# UI Design Specification

Governs only rules that span shared UI features across both products. Presentation/bridge authority belongs to `apps/pi-client/src/shared/bridge/webview-bridge.SPEC.md`; Desktop outer-shell rules belong to `apps/desktop/SPEC.md`; single-component constraints live in local `[SPEC]` comments.

## Layout & theming

- **280px width & theme floor:** Shared UI must remain usable down to 280px width and across VS Code light, dark, and high-contrast themes. Controls may wrap or relocate, never require horizontal scrolling.
- **Shared theme vocabulary:** Use semantic FrostPi variables mapped from `--vscode-*`, existing font settings, and Codicons. Do not rename theme vocabulary, duplicate shared styles per product, or rely on VS Code Workbench internals (unsupported API).

## Stylesheet ownership

- **Scoped by default:** Component-private chrome belongs in that Svelte component's scoped style; never append a single-feature rule to a global sheet merely because one exists.
- **Single global entry (`apps/pi-client/src/ui/styles/`):** Keep shared primitives/tokens, cross-tree shell selectors, generated Markdown styles, and `body`-mounted surfaces (such as CodeMirror tooltips) in `apps/pi-client/src/ui/styles/` consumed through one common entry by both products—never maintain parallel import lists.

- **Separate shared responsibilities:** `tokens.css` declares shared variables; `shell.css`, `primitives.css` and `conversation.css` own the cross-component rules for shell layout, reusable controls and transcript chrome. New private rules belong to the owning component rather than these sheets.
- **Host owns the Codicon map:** VS Code loads the built-in glyph subset from `apps/vscode/src/webview/webviewCodicons.css`; add a mapping from the pinned Codicon release when using a new `codicon-*` class there. Desktop keeps the full upstream map because user-defined labels can reference arbitrary `$(icon)` names.

## User-owned state & motion

- **Preserve user state across live updates:** Streaming content and scalar status refreshes must not reopen collapsed sections, discard unfinished input, or pull the viewport back once the user scrolls away (follow output only on initial display, Session switch, or a new turn).
- **Keep indefinite-wait activity under reduced motion:** Never remove loading indicators when `prefers-reduced-motion` is enabled—an indefinite wait without visible motion makes the interface look frozen.
