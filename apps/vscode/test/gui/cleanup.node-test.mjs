import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { test } from "node:test";
import { closeOwnedGuiProcess, processIsAlive, waitFor } from "./launcher.mjs";

test("normal close waits for the owned process before cleaning up", { timeout: 10_000 }, async () => {
  const app = spawn(process.execPath, ["-e", "process.stdin.resume()"], {
    windowsHide: true, stdio: ["pipe", "pipe", "pipe"],
  });
  const exited = once(app, "exit");
  const calls = [];
  try {
    await closeOwnedGuiProcess(app, {
      stop: async child => {
        assert.equal(child, app);
        calls.push("stop");
        child.stdin.end();
        assert.deepEqual(await exited, [0, null]);
      },
      clean: () => {
        assert.equal(app.exitCode, 0);
        calls.push("clean");
      },
    });
    assert.deepEqual(calls, ["stop", "clean"]);
    assert.equal(app.stdout.destroyed, true);
    assert.equal(app.stderr.destroyed, true);
    await closeOwnedGuiProcess(app, {
      stop: () => assert.fail("an already exited process must not be stopped again"),
      clean: () => calls.push("clean"),
    });
    assert.deepEqual(calls, ["stop", "clean", "clean"]);
  } finally {
    if (app.exitCode === null && app.signalCode === null) app.kill();
    await exited;
  }
});

test("cleanup failure reports and exits while an owned child would keep the pipes open", { timeout: 22_000 }, async () => {
  // Run the cleanup in its own Node process so an event-loop hang is observable. The
  // owned fixture self-expires; it does not launch VS Code or change any files.
  const launcher = JSON.stringify(new URL("./launcher.mjs", import.meta.url).href);
  const source = [
    'import { spawn } from "node:child_process";',
    'import { once } from "node:events";',
    "import { closeOwnedGuiProcess } from " + launcher + ";",
    'const app = spawn(process.execPath, ["-e", "console.log(\'ready\'); setTimeout(() => {}, 8000);"],',
    '  { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });',
    'await once(app.stdout, "data");',
    "let cleaned = false;",
    "try {",
    "  await closeOwnedGuiProcess(app, {",
    '    stop: () => { throw new Error("synthetic taskkill failure"); },',
    "    clean: () => { cleaned = true; },",
    "  });",
    "} catch (error) {",
    "  process.exitCode = 1;",
    "  console.log(JSON.stringify({ message: error.message, cleaned, ownedPid: app.pid }));",
    "}",
  ].join("\n");
  const runner = spawn(process.execPath, ["--input-type=module", "-e", source], {
    windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
  });
  const finished = once(runner, "exit");
  let stdout = "";
  let stderr = "";
  let ownedPid;
  runner.stdout.setEncoding("utf8").on("data", chunk => { stdout += chunk; });
  runner.stderr.setEncoding("utf8").on("data", chunk => { stderr += chunk; });

  try {
    const failure = await waitFor("the synthetic failure diagnostic", () => {
      if (stdout.includes("\n")) return JSON.parse(stdout.trim());
      if (runner.exitCode !== null) throw new Error("Synthetic runner exited without a diagnostic: " + stderr);
      return undefined;
    }, { timeout: 6000 });
    ownedPid = failure.ownedPid;
    assert.equal(failure.message, "synthetic taskkill failure");
    assert.equal(failure.cleaned, false, "do not remove data while stopping the owned process has failed");
    await waitFor("the synthetic runner to exit without waiting for the fixture", () => runner.exitCode !== null, {
      timeout: 3500,
    });
    assert.deepEqual(await finished, [1, null]);
  } finally {
    if (runner.exitCode === null && runner.signalCode === null) runner.kill();
    await finished;
    if (ownedPid) await waitFor("the owned fixture to self-expire", () => !processIsAlive(ownedPid), { timeout: 9000 });
  }
});
