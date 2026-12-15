/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, waitFor } from "@testing-library/svelte";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import ArtifactImagePreview from "$ui/features/conversation/ArtifactImagePreview.svelte";
import { deliverMarkdownImageResult } from "$ui/features/conversation/markdown/markdownImageClient";
import { EMPTY_PRESENTATION, presentationStore } from "$ui/state/sessionViewStore.svelte";

interface ImageRequest { requestId: string; sessionId: string }
const bridge = vi.hoisted(() => ({ post: vi.fn<(request: ImageRequest) => void>() }));

function lastImageRequest(): ImageRequest {
  const request = bridge.post.mock.lastCall?.[0];
  if (!request) throw new Error("The preview did not request image bytes.");
  return request;
}
vi.mock("$ui/bridge/hostBridge", () => ({ postToHost: bridge.post }));
const createObjectURL = vi.fn();
const revokeObjectURL = vi.fn();

beforeEach(() => {
  presentationStore.set({ ...EMPTY_PRESENTATION, displayedSession: { id: "session-1" } as never });
  createObjectURL.mockReset().mockReturnValueOnce("blob:before").mockReturnValueOnce("blob:after");
  revokeObjectURL.mockClear();
  vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  bridge.post.mockClear();
});

it("refreshes the selected file in the same dialog and leaves the external opener explicit", async () => {
  const close = vi.fn();
  const view = render(ArtifactImagePreview, { props: { path: "reports/chart.png", onclose: close } });
  const request = lastImageRequest();
  expect(request).toMatchObject({ type: "loadMarkdownImage", sessionId: "session-1", source: "reports/chart.png", artifact: true });
  deliverMarkdownImageResult(request.requestId, request.sessionId, { ok: true, mimeType: "image/png", data: "AA==" });

  await waitFor(() => expect(view.getByRole("img").getAttribute("src")).toBe("blob:before"));
  const dialog = view.getByRole("dialog");
  await fireEvent.click(view.getByRole("button", { name: "Zoom in" }));
  expect(view.getByText("125%")).toBeTruthy();
  await fireEvent.click(view.getByRole("button", { name: "Fit" }));
  expect(view.getByText("100%")).toBeTruthy();

  await fireEvent.click(view.getByRole("button", { name: "Refresh" }));
  const refreshed = lastImageRequest();
  expect(refreshed.requestId).not.toBe(request.requestId);
  deliverMarkdownImageResult(refreshed.requestId, refreshed.sessionId, { ok: true, mimeType: "image/png", data: "AQ==" });

  await waitFor(() => expect(view.getByRole("img").getAttribute("src")).toBe("blob:after"));
  expect(view.getByRole("dialog")).toBe(dialog);
  expect(close).not.toHaveBeenCalled();
  expect(revokeObjectURL).toHaveBeenCalledWith("blob:before");
  await fireEvent.click(view.getByRole("button", { name: "Open with default app" }));
  expect(bridge.post).toHaveBeenLastCalledWith({ type: "openFile", path: "reports/chart.png", artifactMode: "original" });
});

it("shows a failed read in the preview without launching another application", async () => {
  const view = render(ArtifactImagePreview, { props: { path: "missing.svg", onclose: vi.fn() } });
  const request = lastImageRequest();
  deliverMarkdownImageResult(request.requestId, request.sessionId, { ok: false, reason: "notFound" });
  expect((await view.findByRole("alert")).textContent).toContain("not found");
  expect(bridge.post).toHaveBeenCalledTimes(1);
});
