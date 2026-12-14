import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  copyRuntimeFiles,
  msiSupportFiles,
  piExtensionNames,
  productVersion,
  repositoryRoot,
  runtimePackageMetadata,
  writeRuntimePackageJson,
} from "../scripts/packaging.mjs";

const temporaryDirectories = [];
function temporaryDirectory() {
  const directory = mkdtempSync(join(tmpdir(), "frostpi-runtime-layout-test-"));
  temporaryDirectories.push(directory);
  return directory;
}
afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("Desktop runtime layout", () => {
  it("replaces a stale backend and copies only the required runtime files", () => {
    const source = temporaryDirectory();
    const destination = temporaryDirectory();
    mkdirSync(join(source, "pi-extensions"));
    writeFileSync(join(source, "backend.cjs"), "current backend");
    writeFileSync(join(destination, "backend.cjs"), "stale backend");
    for (const name of piExtensionNames) writeFileSync(join(source, "pi-extensions", `${name}.js`), `current ${name}`);
    writeFileSync(join(source, "unrelated-build-output.txt"), "not a runtime resource");

    copyRuntimeFiles(destination, source);

    expect(readFileSync(join(destination, "backend.cjs"), "utf8")).toBe("current backend");
    for (const name of piExtensionNames) expect(readFileSync(join(destination, "pi-extensions", `${name}.js`), "utf8")).toBe(`current ${name}`);
    expect(readdirSync(destination).sort()).toEqual(["backend.cjs", "pi-extensions"].sort());
  });

  it("marks the extensions beside the executable as ESM in the installed layout", () => {
    // Pi loads pi-extensions/*.js as modules; the marker must travel with every
    // runnable layout, including the MSI install directory.
    const destination = temporaryDirectory();
    writeRuntimePackageJson(join(destination, "package.json"));

    expect(JSON.parse(readFileSync(join(destination, "package.json"), "utf8"))).toMatchObject({
      type: "module",
      version: productVersion(),
    });
    expect(runtimePackageMetadata().type).toBe("module");
    expect(msiSupportFiles).toContain("package.json");
  });

  it("rejects unsupported arguments before doing work", () => {
    // A regressed argument guard must not start a full JavaScript and Rust build.
    const directory = temporaryDirectory();
    writeFileSync(join(directory, "package.json"), '{"name":"command-fixture","private":true}\n');
    writeFileSync(join(directory, "pnpm-workspace.yaml"), "packages: []\n");
    for (const relative of ["scripts", "apps/desktop/scripts"]) {
      mkdirSync(join(directory, relative), { recursive: true });
      for (const name of readdirSync(join(repositoryRoot, relative))) {
        if (name.endsWith(".mjs")) copyFileSync(join(repositoryRoot, relative, name), join(directory, relative, name));
      }
    }
    symlinkSync(join(repositoryRoot, "node_modules"), join(directory, "node_modules"), "junction");
    const child = spawnSync(process.execPath, [join(directory, "apps/desktop/scripts/build.mjs"), "--skip-build"], {
      cwd: join(directory, "apps/desktop"), encoding: "utf8", windowsHide: true, timeout: 10_000,
    });
    expect(child.error).toBeUndefined();
    expect(child.status, child.stderr).toBe(1);
    expect(child.stderr).toContain("Usage:");
    expect(child.stdout).not.toMatch(/\[build/);
  });
});
