import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  stat: vi.fn(), read: vi.fn(), resolve: vi.fn(), createPanel: vi.fn(),
}));

vi.mock("vscode", () => ({
  Uri: { file: (path: string) => path, joinPath: (...parts: string[]) => parts.join("/") },
  ViewColumn: { Active: 1 },
  workspace: { fs: { stat: mocks.stat, readFile: mocks.read } },
  window: { createWebviewPanel: mocks.createPanel },
}));
vi.mock("@frostime/pi-client/host/bridge/resolveArtifactPreviewFile", () => ({ resolveArtifactPreviewFile: mocks.resolve }));

import { FilePreviewPanel } from "../../src/extension/webview-host/FilePreviewPanel";

let receive: (message: unknown) => Promise<void>;
const webview = {
  html: "",
  cspSource: "https://vscode-resource.example",
  asWebviewUri: (uri: string) => uri,
  onDidReceiveMessage: (handler: typeof receive) => { receive = handler; },
};
const panel = { webview, onDidDispose: vi.fn(), reveal: vi.fn(), dispose: vi.fn(), title: "" };

beforeEach(() => {
  vi.clearAllMocks();
  webview.html = "";
  mocks.createPanel.mockReturnValue(panel);
  mocks.resolve.mockResolvedValue({ path: "/project/report.html", kind: "html" });
  mocks.stat.mockResolvedValue({ size: 128 });
});

it("opens the file payload in a script-only sandbox and refreshes the same panel from disk", async () => {
  mocks.read.mockResolvedValueOnce(new TextEncoder().encode('<p title="report">First &amp; ready</p>'));
  mocks.read.mockResolvedValueOnce(new TextEncoder().encode("<p>New version</p>"));
  const preview = new FilePreviewPanel("extension" as never);
  await preview.open("report.html", "/project");

  expect(mocks.createPanel).toHaveBeenCalledExactlyOnceWith("frostpi.filePreview", "report.html", 1, {
    enableScripts: true,
    localResourceRoots: ["extension/dist/artifact-preview"],
  });
  expect(webview.html).toContain('iframe sandbox="allow-scripts"');
  expect(webview.html).not.toContain("allow-same-origin");
  expect(webview.html).toContain('&lt;p title=&quot;report&quot;&gt;First &amp;amp; ready&lt;/p&gt;');
  expect(webview.html).not.toContain('<p title="report">');
  // A toolbar intent is scoped to the current rendered document.
  const token = /data-toolbar-token="([0-9a-f]+)"/.exec(webview.html)?.[1];
  expect(token).toHaveLength(48);
  await receive({ type: "refresh", token });
  expect(mocks.read).toHaveBeenCalledTimes(2);
  expect(mocks.createPanel).toHaveBeenCalledTimes(1);
  expect(webview.html).toContain("New version");
  await receive({ type: "refresh", token });
  expect(mocks.read).toHaveBeenCalledTimes(2);
});

it("shows a size error before reading oversized HTML and rechecks the size on refresh", async () => {
  const tooLarge = 4 * 1024 * 1024 + 1;
  mocks.stat.mockResolvedValueOnce({ size: tooLarge });
  const preview = new FilePreviewPanel("extension" as never);
  await preview.open("report.html", "/project");
  expect(mocks.read).not.toHaveBeenCalled();
  expect(webview.html).toContain('role="alert"');
  expect(webview.html).toContain("4 MiB");
  expect(webview.html).not.toContain("<iframe");

  mocks.read.mockResolvedValueOnce(new TextEncoder().encode("<p>Smaller</p>"));
  const token = /data-toolbar-token="([0-9a-f]+)"/.exec(webview.html)?.[1];
  await receive({ type: "refresh", token });
  expect(webview.html).toContain("Smaller");
});

it("rejects an SVG that grew between stat and read", async () => {
  mocks.resolve.mockResolvedValueOnce({ path: "/project/chart.svg", kind: "svg" });
  mocks.read.mockResolvedValueOnce(new Uint8Array(4 * 1024 * 1024 + 1));
  await new FilePreviewPanel("extension" as never).open("chart.svg", "/project");
  expect(webview.html).toContain("4 MiB");
  expect(webview.html).not.toContain('id="svg-source"');
});
