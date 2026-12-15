import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  read: vi.fn(), resolve: vi.fn(), embed: vi.fn(), createPanel: vi.fn(),
}));

vi.mock("vscode", () => ({
  Uri: { file: (path: string) => path, joinPath: (...parts: string[]) => parts.join("/") },
  ViewColumn: { Active: 1 },
  workspace: { fs: { readFile: mocks.read } },
  window: { createWebviewPanel: mocks.createPanel },
}));
vi.mock("@frostime/pi-client/host/bridge/resolveArtifactPreviewFile", () => ({ resolveArtifactPreviewFile: mocks.resolve }));
vi.mock("@frostime/pi-client/host/bridge/embedArtifactSiblingAssets", () => ({ embedArtifactSiblingAssets: mocks.embed }));

import { ArtifactPreviewPanel } from "../../src/extension/webview-host/ArtifactPreviewPanel";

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
  mocks.embed.mockImplementation((html: string) => Promise.resolve(html));
});

it("opens the file payload in a script-only sandbox and refreshes the same panel from disk", async () => {
  mocks.read.mockResolvedValueOnce(new TextEncoder().encode('<p title="report">First &amp; ready</p>'));
  mocks.read.mockResolvedValueOnce(new TextEncoder().encode("<p>New version</p>"));
  const preview = new ArtifactPreviewPanel("extension" as never);
  await preview.open("report.html", "/project");

  expect(mocks.createPanel).toHaveBeenCalledExactlyOnceWith("frostpi.artifactPreview", "report.html", 1, {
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
