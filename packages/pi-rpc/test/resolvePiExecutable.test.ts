import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { normalizeWindowsInvocation, resolvePiExecutable } from "../src/process/resolvePiExecutable.js";
import { PiRpcProcessError } from "../src/protocol/protocolErrors.js";

const temporary: string[] = [];
afterEach(() => { for (const path of temporary.splice(0)) rmSync(path, { recursive: true, force: true }); });

function temporaryDirectory(prefix = "frostpi-path-"): string {
  // Keep each PATH entry inside its own container so the sibling `../lib`
  // lookup never reaches shared OS temp directories.
  const container = mkdtempSync(join(tmpdir(), prefix));
  temporary.push(container);
  const entry = join(container, "entry");
  mkdirSync(entry);
  return entry;
}

describe("Pi executable resolution", () => {
  it("uses the configured command without rewriting it", () => {
    expect(resolvePiExecutable({ command: "/opt/pi", commandArgs: ["--flag"] })).toEqual({ command: "/opt/pi", args: ["--flag"], source: "configured" });
  });

  it("launches a globally installed CLI with the user's Node runtime, not VS Code's embedded Node", () => {
    const prefix = temporaryDirectory();
    const cli = join(prefix, "..", "lib", "node_modules", "@earendil-works", "pi-coding-agent", "dist", "cli.js");
    mkdirSync(join(cli, ".."), { recursive: true });
    writeFileSync(cli, "");
    expect(resolvePiExecutable({ path: prefix, platform: "linux", currentScript: "/extension/host.js" })).toEqual({ command: "node", args: [cli], source: "path-module" });
  });

  it("resolves an existing Windows command on PATH instead of returning a bare .cmd", () => {
    const prefix = temporaryDirectory();
    const executable = join(prefix, "pi.exe");
    writeFileSync(executable, "");
    expect(resolvePiExecutable({ path: prefix, platform: "win32", currentScript: "/extension/host.js" })).toEqual({
      command: executable, args: [], source: "path-command",
    });
  });

  it("prefers pi.exe over pi.cmd within the same PATH entry", () => {
    const prefix = temporaryDirectory();
    writeFileSync(join(prefix, "pi.cmd"), "");
    const executable = join(prefix, "pi.exe");
    writeFileSync(executable, "");
    expect(resolvePiExecutable({ path: prefix, platform: "win32", currentScript: "/extension/host.js" })).toEqual({
      command: executable, args: [], source: "path-command",
    });
  });

  it("keeps PATH order when an earlier entry only holds pi.cmd", () => {
    const first = temporaryDirectory();
    const second = temporaryDirectory();
    const script = join(first, "pi.cmd");
    writeFileSync(script, "");
    writeFileSync(join(second, "pi.exe"), "");
    expect(resolvePiExecutable({ path: `${first}${delimiter}${second}`, platform: "win32", currentScript: "/extension/host.js" })).toEqual({
      command: script, args: [], source: "path-command",
    });
  });

  it("returns a missing-command error target when Windows PATH has no Pi launcher", () => {
    const prefix = temporaryDirectory();
    expect(resolvePiExecutable({ path: prefix, platform: "win32", currentScript: "/extension/host.js" })).toEqual({
      command: "pi.exe", args: [], source: "path-command",
    });
  });
});

describe("Windows script invocation normalization", () => {
  function npmShimLayout(entry: readonly string[] = ["dist", "cli.js"]): { directory: string; script: string; cli: string } {
    const directory = temporaryDirectory("frostpi-shim-");
    const script = join(directory, "pi.cmd");
    writeFileSync(script, "");
    const cli = join(directory, "node_modules", "@earendil-works", "pi-coding-agent", ...entry);
    mkdirSync(join(cli, ".."), { recursive: true });
    writeFileSync(cli, "");
    return { directory, script, cli };
  }

  it("launches a standard npm shim through the sibling node CLI", () => {
    const { script, cli } = npmShimLayout();
    expect(normalizeWindowsInvocation(
      { command: script, args: [], source: "path-command" },
      { platform: "win32" },
    )).toEqual({ command: "node.exe", args: [cli], source: "path-command" });
  });

  it("accepts the bundled CLI layout used by newer npm shims", () => {
    const { script, cli } = npmShimLayout(["dist", "bundle", "cli.js"]);
    expect(normalizeWindowsInvocation(
      { command: script, args: ["--session", "a.jsonl"], source: "configured" },
      { platform: "win32" },
    )).toEqual({ command: "node.exe", args: [cli, "--session", "a.jsonl"], source: "configured" });
  });

  it("resolves a bare shim name through PATH before looking for its node CLI", () => {
    const { directory, cli } = npmShimLayout();
    expect(normalizeWindowsInvocation(
      { command: "pi.cmd", args: [], source: "configured" },
      { platform: "win32", path: directory },
    )).toEqual({ command: "node.exe", args: [cli], source: "configured" });
  });

  it("rejects a .cmd without a sibling node CLI with an actionable error", () => {
    const directory = temporaryDirectory("frostpi-shim-");
    const script = join(directory, "pi.cmd");
    writeFileSync(script, "");
    let failure: unknown;
    try {
      normalizeWindowsInvocation({ command: script, args: [], source: "configured" }, { platform: "win32" });
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(PiRpcProcessError);
    expect((failure as Error).message).toContain(script);
    expect((failure as Error).message).toContain("frostpi.pi.executable");
  });

  it("leaves native executables and non-Windows commands unchanged", () => {
    expect(normalizeWindowsInvocation(
      { command: "C:\\Tools\\pi.exe", args: [], source: "configured" },
      { platform: "win32" },
    )).toEqual({ command: "C:\\Tools\\pi.exe", args: [], source: "configured" });
    expect(normalizeWindowsInvocation(
      { command: "/usr/local/bin/pi.cmd", args: [], source: "configured" },
      { platform: "linux" },
    )).toEqual({ command: "/usr/local/bin/pi.cmd", args: [], source: "configured" });
  });
});
