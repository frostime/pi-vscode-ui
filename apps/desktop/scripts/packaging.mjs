import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Runtime resource inventory and constants shared by the Desktop build and MSI packaging. */
export const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
export const desktopRoot = resolve(repositoryRoot, "apps/desktop");
export const buildOutput = resolve(desktopRoot, "dist");
export const artifactsRoot = resolve(repositoryRoot, "artifacts");
export const productName = "FrostPi";
export const targetPlatform = "win32";
export const targetArch = "x64";

export const piExtensionNames = ["session-tree", "question-tool", "inspect-session", "side-question"];

// Release executables resolve the backend and Pi extensions beside themselves.
// The development executable and the MSI share these runtime copies.
export function copyRuntimeFiles(destination, source = buildOutput) {
  mkdirSync(join(destination, "pi-extensions"), { recursive: true });
  cpSync(join(source, "backend.cjs"), join(destination, "backend.cjs"));
  for (const name of piExtensionNames) {
    cpSync(join(source, "pi-extensions", `${name}.js`), join(destination, "pi-extensions", `${name}.js`));
  }
}

const versionSource = resolve(repositoryRoot, "apps/vscode/package.json");

/** The product version keeps its single authority in the extension manifest. */
export function productVersion() {
  return JSON.parse(readFileSync(versionSource, "utf8")).version;
}

/**
 * The runtime package.json travels beside backend.cjs and the Pi extensions. Its
 * `type: module` marks the extension files as ESM, so the build output layout and
 * the MSI install directory must both carry it.
 */
export function runtimePackageMetadata() {
  return { name: "frostpi-desktop", private: true, type: "module", version: productVersion() };
}

export function writeRuntimePackageJson(destination) {
  writeFileSync(destination, `${JSON.stringify(runtimePackageMetadata())}\n`);
}

// MSI delivery reuses the runtime inventory. The updater target is fixed because
// the Rust updater selects this exact platform key.
export const updateTarget = "windows-x86_64-msi";
export const updateManifestName = "FrostPi-desktop-update.json";
// Everything the MSI must install beside the bundled executable. package.json is
// runtime metadata, not a notice, so the inventory keeps an accurate name.
export const msiSupportFiles = ["LICENSE", "THIRD_PARTY_NOTICES.md", "NATIVE_NOTICES.md", "Cargo.lock", "package.json"];
export const msiSupportDirectory = resolve(buildOutput, "msi");
export const msiBundleDirectory = resolve(desktopRoot, "src-tauri/target/release/bundle/msi");

/** Local release assets for one MSI build. The update manifest is shared by versions. */
export function msiAssetPaths(version = productVersion(), root = artifactsRoot) {
  const base = resolve(root, `${productName}-${version}-${targetPlatform}-${targetArch}`);
  return {
    msi: `${base}.msi`,
    signature: `${base}.msi.sig`,
    manifest: resolve(root, updateManifestName),
  };
}

/** The versioned release URL clients receive through the update manifest. */
// Keep the repository/tag shape aligned with plugins.updater.endpoints in tauri.conf.json.
export function msiDownloadUrl(version = productVersion()) {
  return `https://github.com/frostime/pi-vscode-ui/releases/download/v${version}/${productName}-${version}-${targetPlatform}-${targetArch}.msi`;
}
