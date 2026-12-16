import { spawn, spawnSync } from "node:child_process";
import { constants } from "node:fs";
import { access, cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const extension = fileURLToPath(new URL("../../", import.meta.url));
const fixtureWorkspace = new URL("../e2e/fixtures/workspace/", import.meta.url);
const fakePi = fileURLToPath(new URL("../../../pi-client/test/fixtures/fake-pi.cjs", import.meta.url));
const rootPrefix = "frostpi-vscode-gui-";

export async function waitFor(label, check, { signal, timeout = 10_000 } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    signal?.throwIfAborted();
    const result = await check();
    if (result) return result;
    if (Date.now() >= deadline) throw new Error("Timed out waiting for " + label);
    await delay(100, undefined, { signal });
  }
}

export function processIsAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error.code === "ESRCH") return false;
    throw error;
  }
}

function running(app) {
  return app.exitCode === null && app.signalCode === null;
}

async function stopOwnedProcessTree(app) {
  // Never target Code by executable name; other IDE windows may be open.
  const result = spawnSync("taskkill.exe", ["/PID", String(app.pid), "/T", "/F"], {
    windowsHide: true, encoding: "utf8", timeout: 5000,
  });
  if (result.status !== 0 && processIsAlive(app.pid)) {
    const detail = result.error?.message || result.stderr?.trim() || "taskkill exited with status " + result.status;
    throw new Error("Could not stop owned VS Code process " + app.pid + ": " + detail);
  }
  await waitFor("owned VS Code process " + app.pid + " to exit", () => !running(app), { timeout: 5000 });
}

export async function closeOwnedGuiProcess(app, { stop = stopOwnedProcessTree, clean }) {
  try {
    if (app?.pid && running(app)) await stop(app);
    await clean();
  } finally {
    // A failed stop leaves the child running. Release both its process and pipe handles
    // so the caller can report the failure and exit without claiming it was stopped.
    app?.stdout?.destroy();
    app?.stderr?.destroy();
    app?.unref();
  }
}

async function present(file) {
  try {
    await access(file, constants.R_OK);
    return true;
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return false;
    throw error;
  }
}

async function findCode() {
  const override = process.env.FROSTPI_VSCODE_EXECUTABLE;
  if (override) {
    if (!path.isAbsolute(override) || path.extname(override).toLowerCase() !== ".exe" || !await present(override)) {
      throw new Error("FROSTPI_VSCODE_EXECUTABLE must name an existing absolute VS Code .exe path");
    }
    return override;
  }
  const candidates = [process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs")];
  candidates.push(process.env.ProgramFiles);
  const where = spawnSync("where.exe", ["code.cmd"], { encoding: "utf8", windowsHide: true, timeout: 4000 });
  if (where.status === 0) {
    for (const shim of where.stdout.trim().split(/\r?\n/).filter(Boolean)) {
      if (path.basename(path.dirname(shim)).toLowerCase() === "bin") {
        const executable = path.join(shim, "..", "..", "Code.exe");
        if (await present(executable)) return executable;
      }
    }
  }
  for (const location of candidates.filter(Boolean)) {
    const executable = path.join(location, "Microsoft VS Code", "Code.exe");
    if (await present(executable)) return executable;
  }
  throw new Error("VS Code is not installed in a known location; set FROSTPI_VSCODE_EXECUTABLE to Code.exe");
}

function isolatedEnv(home, pi) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    // Windows environment names are case-insensitive, unlike JavaScript object keys.
    if (/^(VSCODE_.*|ELECTRON_.*|NODE_OPTIONS|NODE_PATH|https?_proxy|all_proxy|no_proxy|home|userprofile|appdata|localappdata|pi_.*)$/i.test(key)) delete env[key];
  }
  return {
    ...env,
    HOME: home,
    USERPROFILE: home,
    APPDATA: path.join(home, "AppData", "Roaming"),
    LOCALAPPDATA: path.join(home, "AppData", "Local"),
    NO_PROXY: "127.0.0.1,localhost",
    PI_CODING_AGENT_DIR: pi,
    PI_OFFLINE: "1",
    VSCODE_DISABLE_TELEMETRY: "1",
  };
}

export async function launchGui({ signal } = {}) {
  if (process.platform !== "win32") throw new Error("This VS Code GUI runner currently supports Windows only");
  const executable = await findCode();
  for (const entry of ["dist/extension/extension.cjs", "dist/webview/webview.js"]) {
    if (!await present(path.join(extension, entry))) throw new Error("Missing " + entry + "; run pnpm build:vscode first");
  }
  signal?.throwIfAborted();
  const temp = await realpath(tmpdir());
  const directory = await mkdtemp(path.join(temp, rootPrefix));
  const profile = path.join(directory, "profile");
  const shared = path.join(directory, "app-shared");
  const workspace = path.join(directory, path.basename(directory));
  const home = path.join(directory, "home");
  const pi = path.join(directory, "pi");
  const extensions = path.join(directory, "extensions");
  const pidFile = path.join(pi, "fixture.pid");
  const wrapper = path.join(pi, "fake-pi.cjs");
  const stderr = [];
  const stdout = [];
  let app;
  let launchError;
  let exited;

  async function fixturePid() {
    if (!await present(pidFile)) return undefined;
    const pid = Number(await readFile(pidFile, "utf8"));
    if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error("Invalid fake Pi process marker");
    return pid;
  }

  async function close() {
    try {
      await closeOwnedGuiProcess(app, {
        clean: async () => {
          const pid = await fixturePid();
          if (pid) await waitFor("the fake Pi process to exit during cleanup", () => !processIsAlive(pid), { timeout: 3000 });
          const resolved = await realpath(directory);
          if (path.dirname(resolved).toLowerCase() !== temp.toLowerCase() || !path.basename(resolved).startsWith(rootPrefix)) {
            throw new Error("Refusing to clean an unexpected path: " + resolved);
          }
          await rm(resolved, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
        },
      });
    } catch (error) {
      throw new Error(error.message + "; temporary GUI test data may remain at " + directory, { cause: error });
    }
  }

  function append(lines, chunk) {
    lines.push(chunk.toString());
    if (lines.length > 40) lines.shift();
  }

  try {
    await cp(fixtureWorkspace, workspace, { recursive: true });
    const env = isolatedEnv(home, pi);
    await Promise.all([path.join(profile, "User"), shared, pi, extensions, env.APPDATA, env.LOCALAPPDATA]
      .map(dir => mkdir(dir, { recursive: true })));
    await writeFile(wrapper, "require('node:fs').writeFileSync(" + JSON.stringify(pidFile)
      + ", String(process.pid)); require(" + JSON.stringify(fakePi) + ");\n");
    await writeFile(path.join(profile, "User", "settings.json"), JSON.stringify({
      "chat.disableAIFeatures": true,
      "extensions.autoCheckUpdates": false,
      "extensions.autoUpdate": false,
      "frostpi.pi.executable": wrapper,
      "frostpi.session.startOnOpen": true,
      "telemetry.telemetryLevel": "off",
      "update.mode": "none",
      "window.dialogStyle": "custom",
      "workbench.enableExperiments": false,
      "workbench.startupEditor": "none",
    }));
    signal?.throwIfAborted();
    app = spawn(executable, [
      workspace, "--user-data-dir", profile, "--shared-data-dir", shared, "--extensions-dir", extensions,
      "--extensionDevelopmentPath", extension,
      // --extensionTestsPath would make VS Code suppress extension prompts.
      "--disable-extensions", "--disable-workspace-trust", "--disable-gpu", "--skip-welcome", "--skip-release-notes",
      "--disable-telemetry", "--disable-background-networking", "--locale=en",
      "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=0",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost", "--no-proxy-server",
    ], { cwd: workspace, env, stdio: ["ignore", "pipe", "pipe"] });
    app.stdout.on("data", chunk => append(stdout, chunk));
    app.stderr.on("data", chunk => append(stderr, chunk));
    exited = new Promise(resolve => {
      app.once("exit", (code, signal) => resolve({ code, signal }));
      app.once("error", error => {
        launchError = error;
        resolve({ error });
      });
    });
    const portFile = path.join(profile, "DevToolsActivePort");
    const endpoint = await waitFor("VS Code's loopback CDP endpoint", async () => {
      if (launchError) throw launchError;
      if (app.exitCode !== null || app.signalCode !== null) throw new Error("VS Code exited before CDP was ready");
      if (!await present(portFile)) return undefined;
      const [port, browserPath] = (await readFile(portFile, "utf8")).trim().split(/\r?\n/);
      if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535 || !/^\/devtools\/browser\/[\da-f-]+$/i.test(browserPath ?? "")) return undefined;
      const announced = stderr.join("").match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (!announced) return undefined;
      if (announced[1] !== "ws://127.0.0.1:" + port + browserPath) throw new Error("VS Code did not announce the expected loopback CDP address");
      return "http://127.0.0.1:" + port;
    }, { signal, timeout: 20_000 });

    return {
      target: { cdpEndpoint: endpoint, windowHint: path.basename(workspace) },
      exited,
      fixturePid,
      close,
      diagnostics: () => ({
        stdout: stdout.join("").slice(-4000),
        stderr: stderr.join("").slice(-4000),
      }),
    };
  } catch (error) {
    error.launchDiagnostics = { stdout: stdout.join("").slice(-4000), stderr: stderr.join("").slice(-4000) };
    try {
      await close();
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], error.message + "; " + cleanupError.message, { cause: error });
    }
    throw error;
  }
}
