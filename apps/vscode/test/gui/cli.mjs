import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { connectGui } from "./driver.mjs";
import { launchGui } from "./launcher.mjs";
import { runSmoke } from "./smoke.mjs";

const usage = "pnpm --silent gui:vscode <open|smoke> [--ttl SECONDS]\n"
  + "  Build with pnpm build:vscode first. The runner uses installed Windows VS Code and fake Pi.\n"
  + "  open   Print a JSON CDP target; quit with Ctrl+C, by closing the window, or after expiry.\n"
  + "  smoke  Verify Cancel and Confirm in the real workbench using VS Code's custom dialog.\n"
  + "  --ttl  Open-mode lifetime after readiness, 1–1800 seconds (default: 600).\n"
  + "  FROSTPI_VSCODE_EXECUTABLE can override the installed Code.exe location.";

async function writeFailure(stage, error, gui, client) {
  const directory = await mkdtemp(path.join(tmpdir(), "frostpi-vscode-gui-evidence-"));
  const result = { ok: false, dialog: "custom", stage, error: error.message, evidence: directory };
  let screenshotError;
  if (client && !client.workbench.isClosed()) {
    try {
      await client.workbench.screenshot({ path: path.join(directory, "workbench.png"), timeout: 2500 });
    } catch (error) {
      screenshotError = error.message;
    }
  }
  await writeFile(path.join(directory, "result.json"), JSON.stringify({
    ...result, screenshotError, vscode: gui?.diagnostics() ?? error.launchDiagnostics ?? error.cause?.launchDiagnostics,
  }, null, 2));
  return result;
}

async function waitOpen(exited, signal, ttl) {
  let timer;
  let onAbort;
  try {
    await Promise.race([
      exited.then(result => {
        if (result.error || result.code !== 0) throw new Error("The isolated VS Code window exited unexpectedly");
      }),
      new Promise(resolve => { timer = setTimeout(resolve, ttl * 1000); }),
      new Promise(resolve => {
        onAbort = resolve;
        if (signal.aborted) resolve();
        else signal.addEventListener("abort", onAbort, { once: true });
      }),
    ]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
  }
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { help: { type: "boolean", short: "h" }, ttl: { type: "string" } },
  });
  const [mode] = positionals;
  if (values.help || !mode) {
    console.log(usage);
    return;
  }
  if (positionals.length !== 1 || !["open", "smoke"].includes(mode)) throw new Error(usage);
  if (values.ttl !== undefined && mode !== "open") throw new Error("--ttl only applies to open");
  const ttl = values.ttl === undefined ? 600 : Number(values.ttl);
  if (!Number.isInteger(ttl) || ttl < 1 || ttl > 1800) throw new Error("--ttl must be between 1 and 1800 seconds");

  const start = Date.now();
  const controller = new AbortController();
  const { signal } = controller;
  const abort = () => controller.abort(new Error("GUI verification interrupted"));
  process.once("SIGINT", abort);
  process.once("SIGTERM", abort);
  let gui;
  let client;
  let stage = "launch isolated VS Code";
  let result;
  let didReportTarget = false;

  try {
    gui = await launchGui({ signal });
    stage = "connect to owned workbench";
    client = await connectGui(gui.target, { signal });
    if (mode === "open") {
      await client.disconnect();
      client = undefined;
      console.log(JSON.stringify({ ...gui.target, expiresInSeconds: ttl }));
      didReportTarget = true;
      stage = "wait for open window";
      await waitOpen(gui.exited, signal, ttl);
    } else {
      const assertions = await runSmoke({
        workbench: client.workbench,
        fixturePid: gui.fixturePid,
        signal,
        step: value => { stage = value; },
      });
      signal.throwIfAborted();
      result = { ok: true, dialog: "custom", elapsedMs: Date.now() - start, ...assertions };
    }
  } catch (error) {
    result = await writeFailure(stage, error, gui, client).catch(evidenceError => ({
      ok: false, dialog: "custom", stage, error: error.message, evidenceError: evidenceError.message,
    }));
  } finally {
    const cleanupErrors = [];
    for (const cleanup of [() => client?.disconnect(), () => gui?.close()]) {
      try {
        await cleanup();
      } catch (error) {
        cleanupErrors.push(error.message);
      }
    }
    if (cleanupErrors.length) {
      result = { ...result, ok: false, stage: result?.ok === false ? result.stage : "cleanup", cleanupErrors };
    }
    process.removeListener("SIGINT", abort);
    process.removeListener("SIGTERM", abort);
  }

  if (result?.ok === false) {
    process.exitCode = 1;
    (didReportTarget ? console.error : console.log)(JSON.stringify(result));
  } else if (mode === "smoke") {
    console.log(JSON.stringify(result));
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
