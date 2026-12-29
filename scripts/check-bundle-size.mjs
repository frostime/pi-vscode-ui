import { readdirSync, statSync } from "node:fs";
import { resolve } from "node:path";

import { root } from "./lib.mjs";

const budgets = new Map([
  ["apps/vscode/dist/extension/extension.cjs", 1_200_000],
  // CodeMirror composer and completion runtime; Session Tab header, side questions and focus view.
  // Start-page session launcher, extension request title disclosure, file-reference tags, and docked pending panel.
  ["apps/vscode/dist/webview/webview.js", 878_000],
  ["apps/vscode/dist/webview/webview.css", 172_000],
]);
let failed = false;
for (const [relative, budget] of budgets) {
  const size = statSync(resolve(root, relative)).size;
  console.log(`${relative}: ${(size / 1024).toFixed(1)} KiB / ${(budget / 1024).toFixed(1)} KiB`);
  if (size > budget) failed = true;
}
// Entry budgets protect the cold path. Report the full local distribution as a separate
// number, so relocating bytes to chunks or vendor assets does not look like deletion.
const webview = resolve(root, "apps/vscode/dist/webview");
const resources = readdirSync(webview, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && !entry.name.endsWith(".map"))
  .map((entry) => {
    const absolute = resolve(entry.parentPath, entry.name);
    return { absolute, size: statSync(absolute).size };
  });
for (const extension of [".js", ".css"]) {
  const size = resources.filter((entry) => entry.absolute.endsWith(extension)).reduce((sum, entry) => sum + entry.size, 0);
  console.log("Webview distributed", extension, size, "B (all chunks and vendor files)");
}
console.log("Webview distributed total:", resources.reduce((sum, entry) => sum + entry.size, 0), "B");
if (failed) {
  console.log("Largest distributed Webview files:");
  for (const entry of resources.sort((a, b) => b.size - a.size).slice(0, 8)) {
    console.log(entry.size, "B", entry.absolute.slice(webview.length + 1));
  }
  throw new Error("A production bundle exceeded its size budget.");
}
