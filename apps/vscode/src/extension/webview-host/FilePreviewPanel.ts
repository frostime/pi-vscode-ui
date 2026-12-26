import { randomBytes } from "node:crypto";
import { basename } from "node:path";

import { embedArtifactSiblingAssets, PreviewAssetLimitError } from "@frostime/pi-client/host/bridge/embedArtifactSiblingAssets";
import { resolveArtifactPreviewFile } from "@frostime/pi-client/host/bridge/resolveArtifactPreviewFile";
import * as vscode from "vscode";

const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024;

class PreviewDocumentLimitError extends Error {
  constructor() {
    super("This file exceeds the 4 MiB preview limit.");
  }
}

interface PreviewTarget { path: string; cwd: string }
interface PreviewPanel {
  panel: vscode.WebviewPanel;
  target: PreviewTarget;
  token: string;
  generation: number;
  source: vscode.Uri | undefined;
}

/** One reusable editor tab. Only the trusted toolbar can ask to refresh or open the current source. */
export class FilePreviewPanel implements vscode.Disposable {
  readonly #extensionUri: vscode.Uri;
  #active: PreviewPanel | undefined;

  constructor(extensionUri: vscode.Uri) {
    this.#extensionUri = extensionUri;
  }

  async open(path: string, cwd: string): Promise<void> {
    const target = { path, cwd };
    const title = basename(path);
    let active = this.#active;
    if (!active) {
      const panel = vscode.window.createWebviewPanel("frostpi.filePreview", title, vscode.ViewColumn.Active, {
        enableScripts: true,
        localResourceRoots: [vscode.Uri.joinPath(this.#extensionUri, "dist", "artifact-preview")],
      });
      const created: PreviewPanel = { panel, target, token: "", generation: 0, source: undefined };
      this.#active = active = created;
      panel.onDidDispose(() => {
        if (this.#active === created) this.#active = undefined;
      });
      panel.webview.onDidReceiveMessage((message: unknown) => this.#handleToolbar(created, message));
    } else {
      active.target = target;
      active.panel.title = title;
      active.panel.reveal();
    }
    await this.#reload(active);
  }

  dispose(): void {
    this.#active?.panel.dispose();
  }

  async #reload(active: PreviewPanel): Promise<void> {
    const generation = ++active.generation;
    const target = active.target;
    active.token = "";
    let source: vscode.Uri | undefined;
    let body: string;
    try {
      const file = await resolveArtifactPreviewFile(target.path, target.cwd, ["svg", "html"]);
      source = vscode.Uri.file(file.path);
      const info = await vscode.workspace.fs.stat(source);
      if (info.size > MAX_DOCUMENT_BYTES) throw new PreviewDocumentLimitError();
      const bytes = await vscode.workspace.fs.readFile(source);
      if (bytes.byteLength > MAX_DOCUMENT_BYTES) throw new PreviewDocumentLimitError();
      if (this.#active !== active || active.generation !== generation) return;
      body = file.kind === "html"
        ? `<iframe sandbox="allow-scripts" referrerpolicy="no-referrer" title="HTML preview" srcdoc="${escapeHtml(await embedArtifactSiblingAssets(
            new TextDecoder().decode(bytes), file.path, (asset) => vscode.workspace.fs.readFile(vscode.Uri.file(asset)),
          ))}"></iframe>`
        : `<section class="svg-view"><img id="preview-image" draggable="false" alt="${escapeHtml(basename(target.path))}" /><p id="svg-error" role="alert" hidden>Could not display the SVG.</p></section>
          <template id="svg-source">${Buffer.from(bytes).toString("base64")}</template>`;
    } catch (error) {
      const message = error instanceof PreviewDocumentLimitError || error instanceof PreviewAssetLimitError
        ? error.message
        : "Could not read this preview. Check that the file exists and is a supported local file.";
      body = `<p role="alert">${escapeHtml(message)}</p>`;
    }
    if (this.#active !== active || active.generation !== generation) return;
    active.source = source;
    const token = randomBytes(24).toString("hex");
    const { webview } = active.panel;
    const script = webview.asWebviewUri(vscode.Uri.joinPath(this.#extensionUri, "dist", "artifact-preview", "toolbar.js"));
    active.token = token;
    webview.html = renderArtifactPreviewDocument({
      body, token, script: script.toString(), cspSource: webview.cspSource, sourceAvailable: active.source !== undefined,
    });
  }

  async #handleToolbar(active: PreviewPanel, message: unknown): Promise<void> {
    if (this.#active !== active || typeof message !== "object" || message === null) return;
    const { token, type } = message as { token?: unknown; type?: unknown };
    if (!active.token || token !== active.token) return;
    if (type === "refresh") await this.#reload(active);
    if (type === "openSource" && active.source) {
      try {
        const document = await vscode.workspace.openTextDocument(active.source);
        if (this.#active !== active || token !== active.token) return;
        await vscode.window.showTextDocument(document, { preview: true });
      } catch {
        if (this.#active === active && token === active.token) void vscode.window.showErrorMessage("Could not open the preview source.");
      }
    }
  }
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
}

function renderArtifactPreviewDocument(options: {
  body: string; token: string; script: string; cspSource: string; sourceAvailable: boolean;
}): string {
  const { body, token, script, cspSource, sourceAvailable } = options;
  // This is a dedicated preview Webview, not the conversation Webview. The
  // srcdoc inherits this CSP but runs in a script-only sandbox (opaque origin).
  // All document bytes stay inside its escaped attribute; the outer chrome is trusted.
  const csp = `default-src 'none'; base-uri 'none'; form-action 'none'; script-src ${cspSource} 'unsafe-inline' data: https:; img-src data: blob: https:; style-src 'unsafe-inline' data: https:; font-src data: https:; connect-src https:; frame-src about:;`;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>FrostPi preview</title>
  <style>
    body { margin: 0; padding: 0; display: flex; flex-direction: column; height: 100vh; color: var(--vscode-editor-foreground); }
    nav { display: flex; flex-wrap: wrap; gap: 8px; padding: 8px; color: var(--vscode-foreground); background: var(--vscode-editor-background); }
    button { padding: 5px 9px; background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); border: 1px solid var(--vscode-contrastBorder, transparent); }
    button:enabled { cursor: pointer; }
    button:enabled:hover { background: var(--vscode-button-secondaryHoverBackground); }
    button:disabled { opacity: 0.55; }
    #zoom-controls:not([hidden]) { display: flex; gap: 4px; align-items: center; }
    output { min-width: 4.5ch; text-align: center; font-variant-numeric: tabular-nums; }
    button:focus-visible { outline: 1px solid var(--vscode-focusBorder); }
    main { flex: 1; min-height: 0; }
    iframe { display: block; border: 0; width: 100%; height: 100%; background: white; }
    .svg-view { height: 100%; display: grid; place-items: center; overflow: hidden; touch-action: none; user-select: none; }
    .svg-view.pannable { cursor: grab; }
    .svg-view.pannable:active { cursor: grabbing; }
    .svg-view img { width: 100%; height: 100%; min-width: 0; min-height: 0; object-fit: contain; pointer-events: none; }
    p[role=alert] { padding: 12px; }
  </style>
</head>
<body data-toolbar-token="${token}">
  <nav aria-label="Preview actions">
    <button id="refresh" type="button">Refresh</button>
    <button id="open-source" type="button"${sourceAvailable ? "" : " disabled"}>Open Source</button>
    <div id="zoom-controls" role="group" aria-label="SVG zoom" hidden>
      <button id="zoom-out" type="button" aria-label="Zoom out">−</button>
      <output id="zoom-level" aria-label="Zoom level"></output>
      <button id="zoom-in" type="button" aria-label="Zoom in">+</button>
      <button id="fit" type="button" aria-label="Fit to window">Fit</button>
    </div>
  </nav>
  <main>${body}</main>
  <script src="${escapeHtml(script)}"></script>
</body>
</html>`;
}
