---
title: Conversation Markdown Rendering
description: CSP and sanitization red lines, Host-mediated image loading, link routing, and source-text copy boundaries.
scope:
  - apps/pi-client/src/ui/features/conversation/markdown/**
  - apps/pi-client/src/host/bridge/markdown-images/**
updated: 2026-12-10
---

# Conversation Markdown Rendering

- **No network channel in rendered content (CSP red line):** Ordinary Markdown disables raw HTML and sanitizes output; Mermaid runs in strict mode, renders into the live DOM **before** SVG sanitization, and fails closed without injecting raw output. Because Mermaid touches the live DOM first, the document's Content Security Policy is the primary control: no product may grant remote image, font, style, frame, or connect sources.
- **SVG sanitizer defense-in-depth (`renderMarkdown.ts`):** Strip external resource references (`srcset`, `ping`, non-link URL attributes, external `url()`, `image-set()`, `@import`) while keeping same-document fragments and inline `data:`; fail the diagram closed if a stylesheet hides references behind CSS escapes or comments. Remove `<style>` inside HTML labels rather than rewriting them (HTML serializes `<style>` raw; only SVG-namespace stylesheets may be rewritten). Keep all sanitizer patterns linear-time against message-controlled input; diagram links leave the document only via explicit click.
- **Inert image placeholder & Host-only HTTPS fetch (`MarkdownImage.svelte`, `RemoteMarkdownImageLoader.ts`):** Markdown image syntax renders an inert sanitized placeholder before activation. Relative paths resolve from the displayed Session `cwd`; local and supported `data:` images load near the viewport. HTTPS images stay inert until an explicit `Load image` action, fetched by the Host (HTTPS-only including every redirect, no credentials/cookies/referrer, workspace proxy with no direct fallback, bounded deadline and attachment byte limit) and rendered from returned bytes, never the URL. HTTP and other schemes stay blocked.
- **Windows UNC / device-namespace refusal (`MarkdownImageResolver.ts`):** Refuse Windows network shares (`\\server\share`, `//server/share`, `file://server/...`) before any filesystem access unless the Session's own `cwd` is on that same share (prevents silent SMB/NTLM credential leaks), and always refuse device-namespace paths (`\\?\...`, `\\.\...`).
- **SVG image isolation (`sanitizeMarkdownSvg.ts`, `MarkdownImage.svelte`):** Strip `<script>` elements and render SVG images only as Blob URLs inside `<img>`—never inject SVG into rendered Markdown DOM; warn if scripts were removed. Identify Host-loaded images by content bytes rather than file extension, and keep conversation display formats separate from prompt-attachment formats.
- **Link routing & VS Code event quirk (`MarkdownHtml.svelte`):** File links, whitelisted inline-code references, and sent user-message `ref:` file-reference tags (enabled only on user messages; ordinary inline code and assistant/tool Markdown stay unchanged) route through validated `openFile` (same-document fragments stay anchors; hosts without file navigation strip link styling and action). HTTP(S) links open only via `openExternal`. FrostPi-routed clicks must stop propagation so VS Code's window listener (which ignores `defaultPrevented`) does not also trigger its built-in opener.
- **Copy boundary (`copyMessageClient.ts`):** Copy original protocol text in order only—never rendered DOM, HTML, SVG, math markup, images, reasoning, tools, or notices.
