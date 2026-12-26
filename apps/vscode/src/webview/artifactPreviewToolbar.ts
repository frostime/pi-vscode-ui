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
      image.addEventListener("load", () => enableInspection(image), { once: true });
      image.src = url;
    } else {
      showError();
    }
  } catch {
    showError();
  }
}

function enableInspection(image: HTMLImageElement) {
  const stage = image.parentElement!;
  const zoomIn = document.querySelector<HTMLButtonElement>("#zoom-in")!;
  const zoomOut = document.querySelector<HTMLButtonElement>("#zoom-out")!;
  const level = document.getElementById("zoom-level")!;
  let zoom = 1;
  let x = 0;
  let y = 0;
  let drag: { pointerId: number; startX: number; startY: number } | undefined;

  function position() {
    image.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
  }

  function setZoom(value: number) {
    zoom = Math.max(1, Math.min(8, value));
    if (zoom === 1) {
      x = y = 0;
      drag = undefined;
    }
    zoomOut.disabled = zoom === 1;
    zoomIn.disabled = zoom === 8;
    level.textContent = `${zoom * 100}%`;
    stage.classList.toggle("pannable", zoom > 1);
    position();
  }

  zoomIn.addEventListener("click", () => setZoom(zoom + 0.25));
  zoomOut.addEventListener("click", () => setZoom(zoom - 0.25));
  document.getElementById("fit")!.addEventListener("click", () => setZoom(1));
  stage.addEventListener("wheel", (event) => {
    event.preventDefault();
    setZoom(zoom - Math.sign(event.deltaY) * 0.25);
  }, { passive: false });

  stage.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || zoom === 1) return;
    stage.setPointerCapture(event.pointerId);
    drag = { pointerId: event.pointerId, startX: event.clientX - x, startY: event.clientY - y };
  });
  stage.addEventListener("pointermove", (event) => {
    if (drag?.pointerId !== event.pointerId) return;
    x = event.clientX - drag.startX;
    y = event.clientY - drag.startY;
    position();
  });
  stage.addEventListener("lostpointercapture", (event) => {
    if (drag?.pointerId === event.pointerId) drag = undefined;
  });

  setZoom(1);
  document.getElementById("zoom-controls")!.hidden = false;
}
