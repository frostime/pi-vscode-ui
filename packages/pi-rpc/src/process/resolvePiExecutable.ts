import { accessSync, constants, existsSync, statSync } from "node:fs";
import { basename, delimiter, dirname, extname, join } from "node:path";

import { PiRpcProcessError } from "../protocol/protocolErrors.js";

export interface PiInvocation {
  command: string;
  args: string[];
  source: "configured" | "current-process" | "path-module" | "path-command";
}

export interface ResolvePiExecutableOptions {
  command?: string;
  commandArgs?: readonly string[];
  path?: string;
  currentScript?: string;
  platform?: NodeJS.Platform;
}

const WINDOWS_PATH_COMMANDS = ["pi.exe", "pi.cmd", "pi.bat"] as const;
const WINDOWS_SCRIPT_EXTENSIONS = new Set([".cmd", ".bat"]);
const PI_NODE_ENTRIES = [
  ["node_modules", "@earendil-works", "pi-coding-agent", "dist", "cli.js"],
  ["node_modules", "@earendil-works", "pi-coding-agent", "dist", "bundle", "cli.js"],
] as const;

export function resolvePiExecutable(options: ResolvePiExecutableOptions = {}): PiInvocation {
  if (options.command) {
    return {
      command: options.command,
      args: [...(options.commandArgs ?? [])],
      source: "configured",
    };
  }

  const currentScript = options.currentScript ?? process.argv[1];
  if (isPiCliScript(currentScript)) {
    return { command: process.execPath, args: [currentScript], source: "current-process" };
  }

  const platform = options.platform ?? process.platform;
  const pathValue = options.path ?? process.env.PATH ?? "";
  const installedCli = findInstalledPiCli(pathValue);
  if (installedCli) {
    return { command: platform === "win32" ? "node.exe" : "node", args: [installedCli], source: "path-module" };
  }

  if (platform === "win32") {
    // A bare "pi.cmd" cannot be spawned without a shell on supported Node
    // versions; resolve an existing launcher so the caller can launch it or
    // reject it with an actionable diagnostic.
    return { command: findWindowsPathCommand(pathValue) ?? "pi.exe", args: [], source: "path-command" };
  }

  return { command: "pi", args: [], source: "path-command" };
}

/**
 * Windows cannot spawn `.cmd`/`.bat` files with `shell: false`. Rewrite a
 * standard npm shim to the node CLI beside it; reject other shims explicitly
 * instead of starting a shell or letting `spawn` fail with a bare `EINVAL`.
 */
export function normalizeWindowsInvocation(
  invocation: PiInvocation,
  options: { platform?: NodeJS.Platform; path?: string } = {},
): PiInvocation {
  const platform = options.platform ?? process.platform;
  if (platform !== "win32" || !WINDOWS_SCRIPT_EXTENSIONS.has(extname(invocation.command).toLowerCase())) {
    return invocation;
  }
  const scriptPath = locateScript(invocation.command, options.path ?? process.env.PATH ?? "");
  if (scriptPath) {
    const directory = dirname(scriptPath);
    const cli = PI_NODE_ENTRIES
      .map((segments) => join(directory, ...segments))
      .find(isExistingFile);
    if (cli) {
      return { command: "node.exe", args: [cli, ...invocation.args], source: invocation.source };
    }
  }
  throw new PiRpcProcessError(
    `Windows cannot start the .cmd/.bat launcher ${scriptPath ?? invocation.command} without a shell. `
    + "Set frostpi.pi.executable to the Pi CLI .js file or an .exe, or make the installed node_modules layout available on PATH.",
  );
}

export function invocationExists(invocation: PiInvocation): boolean {
  if (invocation.source === "path-command") return true;
  try {
    accessSync(invocation.command, constants.X_OK);
    return true;
  } catch {
    return existsSync(invocation.command);
  }
}

function isPiCliScript(filePath: string | undefined): filePath is string {
  return Boolean(filePath && basename(filePath) === "cli.js" && filePath.includes("pi-coding-agent") && existsSync(filePath));
}

function findInstalledPiCli(pathValue: string): string | undefined {
  for (const pathEntry of pathValue.split(delimiter)) {
    if (!pathEntry) continue;
    const direct = join(pathEntry, "node_modules", "@earendil-works", "pi-coding-agent", "dist", "cli.js");
    if (existsSync(direct)) return direct;
    const sibling = join(pathEntry, "..", "lib", "node_modules", "@earendil-works", "pi-coding-agent", "dist", "cli.js");
    if (existsSync(sibling)) return sibling;
  }
  return undefined;
}

function findWindowsPathCommand(pathValue: string): string | undefined {
  for (const directory of pathValue.split(delimiter)) {
    if (!directory) continue;
    for (const name of WINDOWS_PATH_COMMANDS) {
      const candidate = join(directory, name);
      if (isExistingFile(candidate)) return candidate;
    }
  }
  return undefined;
}

function locateScript(command: string, pathValue: string): string | undefined {
  if (command.includes("\\") || command.includes("/")) {
    return isExistingFile(command) ? command : undefined;
  }
  for (const directory of pathValue.split(delimiter)) {
    if (!directory) continue;
    const candidate = join(directory, command);
    if (isExistingFile(candidate)) return candidate;
  }
  return undefined;
}

function isExistingFile(filePath: string): boolean {
  try {
    return statSync(filePath).isFile();
  } catch {
    return false;
  }
}
