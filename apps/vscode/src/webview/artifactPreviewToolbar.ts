import { sanitizeMarkdownSvg } from "@frostime/pi-client/ui/features/conversation/markdown/sanitizeMarkdownSvg";

declare function acquireVsCodeApi(): { postMessage(message: { token: string; type: "refresh" | "openSource" }): void };

const vscode = acquireVsCodeApi();
const token = document.body.dataset["toolbarToken"];
if (token) {
  document.getElementById("refresh")?.addEventListener("click", () => vscode.postMessage({ token, type: "refresh" }));
  document.getElementById("open-source")?.addEventListener("click", () => vscode.postMessage({ token, type: "openSource" }));
}

const svgSource = document.querySelector<HTMLTemplateElement>("template#svg-source");
const image = document.querySelector<HTMLImageElement>("#preview-image");
if (svgSource && image) {
  const showError = () => {
    image.hidden = true;
    document.getElementById("svg-error")?.removeAttribute("hidden");
  };
  try {
    const bytes = Uint8Array.from(atob(svgSource.content.textContent ?? ""), (character) => character.charCodeAt(0));
    const result = sanitizeMarkdownSvg(new TextDecoder().decode(bytes));
    if (result.ok) {
      const url = URL.createObjectURL(new Blob([result.svg], { type: "image/svg+xml" }));
      image.addEventListener("error", showError, { once: true });
      addEventListener("pagehide", () => URL.revokeObjectURL(url), { once: true });
      image.src = url;
    } else {
      showError();
    }
  } catch {
    showError();
  }
}
