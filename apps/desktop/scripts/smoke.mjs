import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { createServer } from "node:net";
import { pathToFileURL } from "node:url";
import { markdownRasterImages } from "../../pi-client/test/fixtures/markdownRasterImages.ts";
import { devtoolsClient, openDebuggingSocket } from "./cdp-client.mjs";
import { powerShellLiteral, runPowerShell } from "./powershell.mjs";

const executable = resolve(process.argv.slice(2).find(arg => !arg.startsWith("--")) ?? "src-tauri/target/release/frostpi-desktop.exe");
assert.ok(existsSync(executable), "Build the Tauri executable first");
const directory = mkdtempSync(join(tmpdir(), "frostpi-tauri-smoke-"));
let profile = join(directory, "profile"); const project = join(directory, "project");
const secondProject = join(directory, "second-project"); const sessionsRoot = join(directory, "sessions");
for (const path of [profile, project, secondProject, sessionsRoot, join(directory, "pi-agent")]) mkdirSync(path);
const fixturePi = join(directory, "fixture-pi.cjs");
cpSync(resolve("../pi-client/test/fixtures/fake-pi.cjs"), fixturePi);
const settings = { "frostpi.pi.executable": fixturePi, "frostpi.session.startOnOpen": true, "frostpi.pi.arguments": ["--persist-session-fixture", "--session-dir", sessionsRoot, "--stream-084-release", join(directory, "release-stream")], "desktop.theme": "dark" };
writeFileSync(join(profile, "settings.json"), JSON.stringify(settings));
const checks = [];
const manualChecks = ["tray right-click Exit and confirmation, including after reopening", "visually confirm no WebView2 native context menu appears beneath the transcript link menu"];
let child; let client; let trayNoticeSeen = false;
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, label, timeout = 20000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await check()) return; await delay(100); }
  throw new Error(`Tauri smoke timed out: ${label}`);
}
// A cold WebView2 start on a slow host is latency; a browser that answered but
// never serves the app page is a defect. The two waits stay separate.
const WEBVIEW2_START_TIMEOUT_MS = Number(process.env.FROSTPI_SMOKE_WEBVIEW2_TIMEOUT_MS ?? 60000);
const RENDERER_MOUNT_TIMEOUT = 20000;

function withDiagnostics(error, diagnostics) {
  const wrapped = new Error(String(error?.message ?? error));
  wrapped.diagnostics = diagnostics;
  return wrapped;
}

function webView2RuntimeVersion() {
  try {
    const version = runPowerShell("(Get-ItemProperty 'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}' -ErrorAction SilentlyContinue).pv", { capture: true, timeout: 10000 }).trim();
    return version || "not-installed";
  } catch { return "unavailable"; }
}

/** Processes owned by the launched app: tells "WebView2 never started" from "started and stalled". */
function ownedProcesses() {
  try {
    const output = runPowerShell(ownedProcessQuery("$names = @($all | Where-Object { $owned -contains $_.ProcessId } | ForEach-Object { $_.Name }); ConvertTo-Json -InputObject $names -Compress"), { capture: true, timeout: 10000 });
    return JSON.parse(output || "[]");
  } catch { return "unavailable"; }
}

/**
 * Did the browser receive the debugging switch that the smoke relies on?
 * A WebView2 browser-arguments policy overrides the variable this test passes,
 * so the policy values are part of the evidence.
 */
function webView2LaunchEvidence(port) {
  try {
    const commandLineOutput = runPowerShell(ownedProcessQuery("$browsers = @($all | Where-Object { $owned -contains $_.ProcessId -and $_.Name -eq 'msedgewebview2.exe' } | ForEach-Object { $_.CommandLine }); ConvertTo-Json -Compress -InputObject @($browsers | Select-Object -First 2)"), { capture: true, timeout: 20000 });
    const commandLines = (JSON.parse(commandLineOutput || "[]") ?? []).map((line) => String(line));
    const policyOutput = runPowerShell("$paths = @('HKLM:\\SOFTWARE\\Policies\\Microsoft\\Edge\\WebView2','HKCU:\\SOFTWARE\\Policies\\Microsoft\\Edge\\WebView2','HKLM:\\SOFTWARE\\WOW6432Node\\Policies\\Microsoft\\Edge\\WebView2'); $found = @(); foreach ($path in $paths) { if (Test-Path $path) { $found += ($path + '=' + ((Get-ItemProperty $path).AdditionalBrowserArguments -join '')) } }; ConvertTo-Json -Compress -InputObject @($found)", { capture: true, timeout: 20000 });
    return {
      debuggingSwitchPresent: commandLines.some((line) => line.includes(`--remote-debugging-port=${port}`)),
      requestedArguments: `--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1`,
      browserArgumentsPolicies: JSON.parse(policyOutput || "[]"),
      // Keep the report readable: the switch matters more than the whole command line.
      browserCommandLines: commandLines.map((line) => line.slice(0, 600)),
    };
  } catch (error) { return { error: String(error).slice(0, 400) }; }
}

/** Shared process-tree preamble: $all and $owned for the launched app. */
function ownedProcessQuery(body) {
  return `$all = @(Get-CimInstance Win32_Process); $todo = @(${child.pid}); $owned = @(${child.pid}); while($todo.Count -gt 0) { $next = @(); foreach($parent in $todo) { foreach($p in $all) { if($p.ParentProcessId -eq $parent) { $next += $p.ProcessId; $owned += $p.ProcessId } } }; $todo = $next }; ${body}`;
}

/** Poll the DevTools endpoint until the app page appears, recording what it saw if it never does. */
async function waitForWebView2Page(port) {
  const observations = { port, attempts: 0, outcome: "no-response", pages: [] };
  const end = Date.now() + WEBVIEW2_START_TIMEOUT_MS;
  while (Date.now() < end) {
    observations.attempts += 1;
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1000) });
      const targets = await response.json();
      const pages = (Array.isArray(targets) ? targets : []).filter((entry) => entry.type === "page");
      observations.outcome = "answered";
      observations.pages = pages.map(({ url, title }) => ({ url, title }));
      const appPage = pages.find((entry) => /tauri\.localhost|tauri:\/\/localhost/.test(entry.url));
      if (appPage) return appPage;
    } catch (error) {
      observations.outcome = "connect-failed";
      observations.lastError = String(error);
    }
    await delay(100);
  }
  throw withDiagnostics(
    `Tauri smoke timed out after ${WEBVIEW2_START_TIMEOUT_MS / 1000}s waiting for a WebView2 page at tauri.localhost`,
    {
      webView2Endpoint: observations,
      webView2RuntimeVersion: webView2RuntimeVersion(),
      ownedProcesses: ownedProcesses(),
      webView2Launch: webView2LaunchEvidence(port),
    },
  );
}

async function captureScreenshot(name = "renderer-mount-failure.png") {
  try {
    const { data } = await client.command("Page.captureScreenshot", { format: "png" });
    if (!data) return undefined;
    const path = join(directory, name);
    writeFileSync(path, Buffer.from(data, "base64"));
    return path;
  } catch { return undefined; }
}

/** The browser is up; the shared client must mount on its own within the renderer budget. */
async function waitForRendererMount() {
  const observations = { attempts: 0, outcome: "not-probed" };
  try {
    await until(async () => {
      observations.attempts += 1;
      try {
        const mounted = await client.evaluate("Boolean(window.frostpiDesktop && document.querySelector('.desktop-shell'))");
        observations.outcome = mounted ? "mounted" : "not-mounted";
        if (!mounted) observations.lastProbe = await client.evaluate("({url:location.href,shell:!!document.querySelector('.desktop-shell'),appText:(document.getElementById('app')?.textContent ?? '').slice(0,200),scripts:[...document.scripts].map(s=>s.src)})");
        return mounted;
      } catch (error) {
        observations.outcome = "evaluation-failed";
        observations.lastError = String(error);
        return false;
      }
    }, "shared client mounts", RENDERER_MOUNT_TIMEOUT);
  } catch (error) {
    throw withDiagnostics(error, { rendererMount: observations, screenshot: await captureScreenshot() });
  }
}

const rows = "[...document.querySelectorAll('.project-row button.project-select')]";
async function launch(directories = [], extraEnvironment = {}) {
  trayNoticeSeen = false;
  const server = createServer(); await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port; await new Promise((resolve) => server.close(resolve));
  child = spawn(executable, directories, { cwd: directory, windowsHide: true, stdio: "ignore", env: {
    ...process.env, ...extraEnvironment, FROSTPI_DESKTOP_USER_DATA: profile, PI_CODING_AGENT_DIR: join(directory, "pi-agent"),
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1`,
  } });
  child.once("error", () => {});
  const page = await waitForWebView2Page(port);
  client = devtoolsClient(await openDebuggingSocket(page.webSocketDebuggerUrl));
  await waitForRendererMount();
}
function nativeWindow(action) {
  const output = runPowerShell(`& ${powerShellLiteral(resolve("scripts/native-window.ps1"))} -OwnerProcessId ${child.pid} -Action ${powerShellLiteral(action)}`, { capture: true, timeout: 15000 });
  return action === "state" ? JSON.parse(output) : undefined;
}
async function hideWindow() {
  nativeWindow("close");
  if (!trayNoticeSeen) { nativeDialog("accept", "", 1); trayNoticeSeen = true; }
  await until(() => !nativeWindow("state").visible, "X hides the window to its tray");
  assert.equal(child.exitCode, null);
}
async function closeAfterRendererFailure() {
  // Exercise the existing failure/disposal path without depending on Windows tray menus.
  // Tray Exit and its confirmation are accepted manually, not claimed by this runner.
  void client.command("Page.crash").catch(() => undefined);
  await until(() => child.exitCode !== null, "renderer failure drains backend and closes the native host");
  assert.equal(child.exitCode, 0);
  client.close(); client = undefined;
}
async function send(text) {
  await until(() => client.evaluate("Boolean(document.querySelector('.cm-content[aria-label=\"Message Pi\"]'))"), "composer mounts before typing");
  await client.typeIntoComposer(text);
  // Startup can disable Send between separate CDP calls. Check and click in the same renderer task.
  await until(() => client.evaluate("(() => { const button = document.querySelector('[aria-label=\"Send to Pi\"]'); if (!button || button.disabled) return false; button.click(); return true; })()"), "composer can send");
}
function nativeDialog(action, value = "", taskButtonId = 0) {
  runPowerShell(`& ${powerShellLiteral(resolve("scripts/native-dialog.ps1"))} -OwnerProcessId ${child.pid} -Action ${powerShellLiteral(action)} -Value ${powerShellLiteral(value)} -TaskButtonId ${taskButtonId}`, { capture: true, timeout: 20000 });
}
async function observeProjects() {
  await client.evaluate("window.__projectsUnsubscribe?.();window.__projectsUnsubscribe=window.frostpiDesktop.onProjects(view=>window.__projects=view);window.frostpiDesktop.requestProjects()");
  await until(() => client.evaluate("Boolean(window.__projects)"), "Project subscription");
}
async function selectProject(index) {
  await client.evaluate(`${rows}[${index}].click()`);
  await until(() => client.evaluate(`${rows}[${index}].getAttribute('aria-current')==='true'`), "Project selection");
}
async function newSession() {
  await until(() => client.evaluate("Boolean(document.querySelector('.session-launcher .new-session'))"), "empty Project New entry");
  await client.evaluate("document.querySelector('.session-launcher .new-session').click()");
  await until(() => client.evaluate("Boolean(document.querySelector('.cm-content'))"), "New session editor");
}
async function resumePicker() {
  await client.evaluate("document.querySelector('[aria-label=\"New or resume session\"]').click()");
  await until(() => client.evaluate("Boolean(document.querySelector('.session-launcher-menu'))"), "session launcher");
  await client.evaluate("[...document.querySelectorAll('.session-launcher-menu button')].find(b=>b.textContent.includes('Resume')).click()");
  await until(() => client.evaluate("Boolean(document.querySelector('.resume-choice'))"), "Resume choices");
}
async function verifyTrayBehavior() {
  assert.equal(nativeWindow("state").tray, true);
  await send("stream-084");
  await until(() => client.evaluate("Boolean(document.querySelector('[aria-label=\"Stop response\"]'))"), "task active before hide");
  await client.typeIntoComposer("tray-unsent-draft");
  await client.evaluate("window.__trayRoot=document.querySelector('.frostpi-root');window.__trayEditor=document.querySelector('.cm-editor')");
  await hideWindow();
  const sessionFile = join(project, readdirSync(project).find(name => name.endsWith(".jsonl")));
  const release = join(directory, "release-stream");
  const completedBefore = readFileSync(sessionFile, "utf8").split('"file body"').length;
  writeFileSync(release, "finish");
  await until(() => readFileSync(sessionFile, "utf8").split('"file body"').length > completedBefore, "Pi finishes and persists its result while the window is hidden");
  unlinkSync(release);
  nativeWindow("restore");
  await until(() => nativeWindow("state").visible && client.evaluate("!document.querySelector('[aria-label=\"Stop response\"]')"), "tray click restores the completed task");
  assert.equal(await client.evaluate("window.__trayRoot===document.querySelector('.frostpi-root') && window.__trayEditor===document.querySelector('.cm-editor') && document.querySelector('.cm-content').textContent==='tray-unsent-draft'"), true);
  checks.push("X hides without stopping Pi; tray click restores the same client and draft after background completion");
  await client.evaluate("document.querySelector('[aria-label=\"Send to Pi\"]').click()");
  await until(() => client.evaluate("Boolean(document.querySelector('.cm-placeholder')) && !document.querySelector('[aria-label=\"Stop response\"]')"), "retained draft sends normally after restore");
}
async function verifyParallelAndResume() {
  await observeProjects();
  await client.evaluate("window.__clientRoot=document.querySelector('.frostpi-root')");
  await send("stream-084");
  await until(() => client.evaluate("Boolean(document.querySelector('[aria-label=\"Stop response\"]'))"), "Project A streaming");
  await selectProject(1); await newSession(); await send("stream-084");
  await until(() => client.evaluate("Object.values(window.__projects.navigation.activity).filter(a=>a.running===1).length===2"), "two Projects stream concurrently");
  await client.evaluate("document.querySelector('[aria-label=\"Stop response\"]').click()");
  await until(() => client.evaluate("!document.querySelector('[aria-label=\"Stop response\"]') && Object.values(window.__projects.navigation.activity).filter(a=>a.running===1).length===1"), "Stop B leaves A running");
  await selectProject(0);
  await until(() => client.evaluate("Boolean(document.querySelector('[aria-label=\"Stop response\"]'))"), "switching back retains A turn");
  await client.evaluate("document.querySelector('[aria-label=\"Stop response\"]').click()");
  await until(() => client.evaluate("!document.querySelector('[aria-label=\"Stop response\"]') && Object.values(window.__projects.navigation.activity).every(a=>a.running===0)"), "Stop A settles both");
  assert.equal(await client.evaluate("window.__clientRoot===document.querySelector('.frostpi-root')"), true);
  checks.push("two Projects run concurrently; Stop and selection preserve session ownership");
  // The shared fixture writes into cwd; seed the configured catalog directory
  // with its actual persisted JSONL, as an installed Pi would store it there.
  for (const [index, root] of [project, secondProject].entries()) {
    const file = readdirSync(root).find(name => name.endsWith(".jsonl"));
    assert.ok(file); cpSync(join(root, file), join(sessionsRoot, `saved-${index}.jsonl`));
  }
  await client.typeIntoComposer("保留草稿");
  await client.evaluate("window.__resumeEditor=document.querySelector('.cm-editor')");
  await resumePicker();
  await client.evaluate("document.querySelector('.resume-search input').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
  await until(() => client.evaluate("!document.querySelector('.resume-overlay')"), "Resume cancellation");
  assert.equal(await client.evaluate("window.__resumeEditor===document.querySelector('.cm-editor') && document.querySelector('.cm-content').textContent==='保留草稿'"), true);
  if (process.argv.includes("--native-dialogs")) {
    await resumePicker();
    await client.evaluate("[...document.querySelectorAll('.resume-choice')].find(b=>b.textContent.includes('Browse')).click()"); nativeDialog("cancel");
    await until(() => client.evaluate("!document.querySelector('.resume-overlay')"), "native session-file cancel");
    await resumePicker();
    await client.evaluate("[...document.querySelectorAll('.resume-choice')].find(b=>b.textContent.includes('Browse')).click()");
    nativeDialog("path", join(project, readdirSync(project).find(name => name.endsWith(".jsonl"))));
    await until(() => client.evaluate("!document.querySelector('.resume-overlay')"), "native session-file selection");
    checks.push("native session-file dialog cancels and resumes a saved JSONL file");
  }
  await resumePicker();
  await selectProject(1);
  await until(() => client.evaluate("Boolean(document.querySelector('.resume-return')) && !document.querySelector('.resume-overlay')"), "Resume hides while switching Projects");
  await client.evaluate("document.querySelector('.resume-return').click()");
  await until(() => client.evaluate("Boolean(document.querySelector('.resume-choice'))"), "Resume returns to its owning Project");
  await client.evaluate("[...document.querySelectorAll('.resume-choice')].find(b=>!b.textContent.includes('Browse')).click()");
  await until(() => client.evaluate("!document.querySelector('.resume-overlay') && document.querySelector('.conversation-frame').textContent.includes('desktop-limit-draft')"), "Resume loads saved history");
  checks.push("Resume cancellation preserves editor/draft; Project switch and saved-history loading work");
}
// Standalone --project-git: ordinary smoke does not require Git or change its Project fixtures.
async function verifyProjectGit() {
  // Never inherit an invoking hook's repository, index, templates, or config overrides.
  const gitEnv = Object.fromEntries(Object.keys(process.env).filter(key => /^GIT_/i.test(key)).map(key => [key, undefined]));
  gitEnv.GIT_CONFIG_NOSYSTEM = "1";
  gitEnv.GIT_CONFIG_GLOBAL = join(directory, "empty.gitconfig");
  writeFileSync(gitEnv.GIT_CONFIG_GLOBAL, "");
  const git = (...args) => execFileSync("git", args, { cwd: project, env: { ...process.env, ...gitEnv }, windowsHide: true });
  git("init", "--template=", "-b", "main");
  writeFileSync(join(project, "tracked.txt"), "original\n");
  git("add", "tracked.txt");
  git("-c", "user.name=Smoke", "-c", "user.email=smoke@example.invalid", "commit", "-m", "Fixture");
  git("worktree", "add", "-b", "feature/project-preview", secondProject);
  writeFileSync(join(secondProject, "tracked.txt"), "replacement\nextra\n");
  writeFileSync(join(secondProject, "notes.txt"), "untracked\n");
  const nonGit = join(directory, "plain-folder");
  mkdirSync(nonGit);
  await launch([secondProject, nonGit], gitEnv);
  await until(() => client.evaluate("Boolean(document.querySelector('.project-context:enabled'))"), "linked Project active");
  await client.evaluate("document.querySelector('.project-row .row-action[title=\"Project actions\"]').click()");
  await until(() => client.evaluate("Boolean(document.querySelector('.project-menu .danger'))"), "sidebar Project menu");
  assert.equal(await client.evaluate("Boolean(document.querySelector('.project-menu .git-summary'))"), false);
  const escape = async () => {
    for (const type of ["keyDown", "keyUp"]) await client.command("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  };
  await escape();
  checks.push("sidebar Project menu has no Git summary");

  const actionRects = `[...document.querySelectorAll('.project-menu .menu-item:not(.git-summary), .project-menu .configure')].map(item => item.getBoundingClientRect().toJSON())`;
  const openDetail = async (theme) => {
    // Sample in the opening task, before even a fast real IPC response can arrive.
    const initial = await client.evaluate(`(async () => {
      document.querySelector('.project-context').click();
      await Promise.resolve();
      return { loading: !!document.querySelector('.project-menu .git-summary:not(button)'), actions: ${actionRects} };
    })()`);
    assert.ok(initial.loading && initial.actions.length >= 2, "actions available while Git is pending");
    await until(() => client.evaluate("document.querySelector('.project-menu button.git-summary')?.textContent.includes('feature/project-preview')"), "linked branch summary");
    assert.deepEqual(await client.evaluate(actionRects), initial.actions, "Git response must not move action targets");
    if (theme) assert.ok(await captureScreenshot(`git-menu-${theme}.png`));
    await client.evaluate("document.querySelector('.project-menu button.git-summary').click()");
    await until(() => client.evaluate(`document.querySelector('.git-detail[role=dialog] .changes')?.textContent.includes('tracked.txt') &&
      document.querySelector('.git-detail .changes').textContent.includes('notes.txt')`), "linked changes");
    assert.ok(await client.evaluate(`(() => {
      const detail = document.querySelector('.git-detail');
      const rect = detail.getBoundingClientRect(), anchor = document.querySelector('.project-context').getBoundingClientRect();
      return !document.querySelector('.project-menu') && detail.contains(document.activeElement) &&
        rect.top >= anchor.bottom && rect.top - anchor.bottom < 24 && Math.abs(rect.right - anchor.right) < 24 &&
        rect.left >= 0 && rect.right <= innerWidth + 0.5 && rect.bottom <= innerHeight + 0.5 && detail.scrollWidth <= detail.clientWidth;
    })()`), "focused detail replaces menu, anchored below trigger without overflow");
    if (theme) assert.ok(await captureScreenshot(`git-detail-${theme}.png`));
  };
  const closed = () => until(() => client.evaluate("!document.querySelector('.git-detail, .project-menu')"), "Git detail dismissed");
  await until(() => client.evaluate("document.body.classList.contains('vscode-dark')"), "dark layout");
  await openDetail("dark");
  const worktrees = "[...document.querySelectorAll('.git-detail button.worktree')]";
  assert.deepEqual(await client.evaluate(`${worktrees}.map(row => row.getAttribute('aria-pressed'))`), ["false", "true"]);
  await client.evaluate(`${worktrees}[0].click()`);
  await until(() => client.evaluate(`${worktrees}[0]?.getAttribute('aria-pressed') === 'true' &&
    /clean|no (local )?changes/i.test(document.querySelector('.git-detail .changes')?.textContent) && !document.querySelector('.git-detail').textContent.includes('notes.txt')`), "main checkout clean preview");
  await escape();
  await closed();
  await openDetail(); // Reopening must still target the linked Project, not the preview.
  await client.evaluate(`document.querySelector('[aria-label="Close Git details"]').click()`);
  await closed();
  checks.push("stable action targets, linked changes, main checkout preview only, Escape and close button");
  // A keyboard-driven Project change need not emit a dismissing pointerdown.
  await client.evaluate(`document.querySelector('.project-context').click(); ${rows}[1].click()`);
  await until(() => client.evaluate("document.querySelector('.project-context').textContent.includes('plain-folder') && !document.querySelector('.project-menu')"), "switch dismisses pending Git snapshot");
  await client.evaluate("document.querySelector('.project-context').click()");
  await until(() => client.evaluate("document.querySelector('.git-summary')?.textContent.includes('Not a Git') && !!document.querySelector('.project-menu .configure:enabled')"), "non-Git Project actions remain available");
  await escape();
  await client.evaluate(`${rows}[0].click()`);
  await until(() => client.evaluate("document.querySelector('.project-context').textContent.includes('second-project')"), "restore linked Project");
  checks.push("Project change discards pending snapshot; non-Git Project keeps actions");
  await client.evaluate("window.frostpiDesktop.settings({type:'read'}).then(view => window.frostpiDesktop.settings({type:'save',values:{...view.values,'desktop.theme':'light'}}))");
  await client.command("Emulation.setDeviceMetricsOverride", { width: 380, height: 560, deviceScaleFactor: 1, mobile: false });
  await until(() => client.evaluate(`document.body.classList.contains('vscode-light') && document.querySelector('.desktop-shell').dataset.narrow === 'true'`), "narrow light layout");
  await openDetail("light");
  for (const type of ["mousePressed", "mouseReleased"]) await client.command("Input.dispatchMouseEvent", { type, x: 2, y: 2, button: "left", clickCount: 1 });
  await closed();
  checks.push("anchored dark and narrow light Git details, outside dismissal (git-menu-*.png, git-detail-*.png)");
  const identity = ["-c", "user.name=Smoke", "-c", "user.email=smoke@example.invalid"];
  git("-C", secondProject, ...identity, "commit", "-am", "Linked edit");
  writeFileSync(join(project, "tracked.txt"), "competing edit\n");
  git(...identity, "commit", "-am", "Main edit");
  assert.throws(() => git("-C", secondProject, ...identity, "merge", "main"));
  await client.evaluate("document.querySelector('.project-context').click()");
  await until(() => client.evaluate("/Merge.*1 conflict/.test(document.querySelector('button.git-summary')?.textContent)"), "merge warning");
  await client.evaluate("document.querySelector('button.git-summary').click()");
  await until(() => client.evaluate("document.querySelector('.changes [data-kind=conflicts]')?.textContent.includes('tracked.txt')"), "conflict group");
  assert.ok(await captureScreenshot("git-conflict-light.png"));
  checks.push("conflict warning and file group after reopening");
  await closeAfterRendererFailure();
}

async function verifyProjectActions() {
  await client.evaluate("window.__actionProjects=null;window.__actionProjectsStop=window.frostpiDesktop.onProjects(view=>window.__actionProjects=view);window.frostpiDesktop.requestProjects()");
  await until(() => client.evaluate("Boolean(window.__actionProjects?.activeProjectId)"), "Project action context");
  const view = await client.evaluate("window.__actionProjects");
  const active = view.projects.find(entry => entry.id === view.activeProjectId);
  const other = view.projects.find(entry => entry.id !== view.activeProjectId);
  assert.ok(active && other, "Actions checks need two isolated Projects");
  await client.evaluate("document.querySelector('.project-row .row-action').click()");
  assert.equal(await client.evaluate("Boolean(document.querySelector('.project-menu .configure'))"), false);
  assert.equal(await client.evaluate("[...document.querySelectorAll('.project-menu .menu-heading')].some(e=>e.textContent==='Actions')"), false);
  await client.evaluate("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));document.querySelector('.project-context').click()");
  await until(() => client.evaluate("Boolean(document.querySelector('.project-menu .configure'))"), "main Project Actions menu");
  await client.evaluate("document.querySelector('.project-menu .configure').click()");
  await until(() => client.evaluate("Boolean(document.querySelector('.action-settings'))"), "gear opens Actions inside Settings");
  assert.equal(await client.evaluate("document.getElementById('settings-title').textContent"), "Settings");
  assert.deepEqual(await client.evaluate("[...document.querySelectorAll('.action-group .group-name')].map(element=>element.textContent)"), ["Global"]);
  await client.evaluate("document.querySelector('.action-group .group-add').click()");
  await until(() => client.evaluate("Boolean(document.querySelector('.action-editor input'))"), "add global command");
  const command = "[IO.File]::WriteAllText((Join-Path {{cwd}} 'action-proof.json'), (@{cwd=(Get-Location).ProviderPath; executable=[Diagnostics.Process]::GetCurrentProcess().MainModule.FileName} | ConvertTo-Json -Compress)); exit";
  await client.evaluate("(()=>{const field=document.querySelector('.action-editor input');field.value='Terminal proof';field.dispatchEvent(new Event('input',{bubbles:true}))})()");
  await client.evaluate(`(()=>{const field=document.querySelector('.action-editor textarea');field.value=${JSON.stringify(command)};field.dispatchEvent(new Event('input',{bubbles:true}))})()`);
  await client.evaluate(`(()=>{const select=document.querySelector('.add-target select');select.value=${JSON.stringify(other.id)};select.dispatchEvent(new Event('change',{bubbles:true}))})()`);
  await until(() => client.evaluate(`Boolean([...document.querySelectorAll('.action-group')].find(group=>group.getAttribute('aria-label')===${JSON.stringify(`${other.name} Actions`)})?.querySelector('.action-editor input'))`), "explicit Project command");
  await client.evaluate("(()=>{const field=document.querySelector('.action-editor input');field.value='Other Project only';field.dispatchEvent(new Event('input',{bubbles:true}))})()");
  await client.evaluate("(()=>{const field=document.querySelector('.action-editor textarea');field.value='Write-Output isolated';field.dispatchEvent(new Event('input',{bubbles:true}))})()");
  await client.evaluate("[...document.querySelectorAll('.settings-dialog .categories button')].find(b=>b.textContent.includes('Appearance')).click()");
  await client.evaluate("[...document.querySelectorAll('.settings-dialog .categories button')].find(b=>b.textContent.includes('Actions')).click()");
  await client.evaluate("[...document.querySelectorAll('.action-row')].find(row=>row.querySelector('.action-name').textContent==='Other Project only').click()");
  assert.equal(await client.evaluate("document.querySelector('.action-editor input').value"), "Other Project only");
  assert.equal(await client.evaluate("document.querySelector('.action-editor textarea').value"), "Write-Output isolated");
  assert.equal(await client.evaluate("document.querySelector('.action-editor').closest('.action-group').getAttribute('aria-label')"), `${other.name} Actions`);
  await client.evaluate("document.querySelector('.settings-dialog .save').click()");
  await until(() => client.evaluate("document.querySelector('.settings-dialog .save').disabled && document.querySelector('.save-status').textContent.includes('No unsaved')"), "central Settings saves Actions");
  assert.equal(await client.evaluate("document.querySelector('.project-context .context-name').textContent"), active.name);
  await client.evaluate("document.querySelector('.settings-dialog header button').click()");
  await until(() => client.evaluate("!document.querySelector('.settings-dialog')"), "close Settings after saving Actions");
  await client.evaluate("document.querySelector('.project-context').click()");
  await until(() => client.evaluate("[...document.querySelectorAll('.project-menu [role=menuitem]')].some(b=>b.textContent.trim()==='Terminal proof')"), "saved global Action refreshes menu");
  assert.equal(await client.evaluate("document.querySelector('.project-menu').textContent.includes('Other Project only')"), false);
  checks.push("Actions stay in one scoped Settings list, require explicit add targets, preserve drafts and refresh correctly scoped menus");
  const tools = JSON.parse(runPowerShell("@{ wt=[bool](Get-Command wt.exe -ErrorAction SilentlyContinue); pwsh=[bool](Get-Command pwsh.exe -ErrorAction SilentlyContinue); powershell=[bool](Get-Command powershell.exe -ErrorAction SilentlyContinue) } | ConvertTo-Json -Compress", { capture: true }));
  assert.equal(view.actions.some(action => action.id === "terminal"), tools.wt);
  if (tools.pwsh || tools.powershell) {
    await client.evaluate("[...document.querySelectorAll('.project-menu [role=menuitem]')].find(b=>b.textContent.trim()==='Terminal proof').click()");
    const proof = join(active.cwd, "action-proof.json");
    await until(() => existsSync(proof), "native terminal Action writes cwd proof");
    const result = JSON.parse(readFileSync(proof, "utf8"));
    assert.equal(result.cwd.toLowerCase(), active.cwd.toLowerCase());
    const shell = tools.pwsh ? "pwsh.exe" : "powershell.exe";
    assert.equal(basename(result.executable).toLowerCase(), shell);
    checks.push(`registered Action crosses real renderer/backend/native boundary with the clicked Project cwd (${tools.wt ? "Windows Terminal" : "direct shell"}, ${shell})`);
  } else {
    manualChecks.push("install PowerShell 7 or Windows PowerShell and verify external terminal Action launch");
    await client.evaluate("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
  }
  await client.evaluate("window.__actionProjectsStop()");
}
async function verifySettingsAndComposition() {
  await client.evaluate("document.querySelector('.settings-button').click()");
  await until(() => client.evaluate("Boolean(document.getElementById('setting-chat.fontSize'))"), "settings panel");
  await client.evaluate("document.querySelector('[aria-label=\"Details for Conversation text size\"]').click()");
  if (process.argv.includes("--native-dialogs")) {
    const ready = join(directory, "clipboard-ready"); const result = join(directory, "clipboard-result");
    const probe = spawn("powershell", ["-NoProfile", "-NonInteractive", "-STA", "-File", resolve("scripts/clipboard-probe.ps1"), "-ReadyPath", ready, "-ResultPath", result, "-Expected", "chat.fontSize"], { windowsHide: true, stdio: "ignore" });
    try {
      await until(() => { if (probe.exitCode !== null) throw new Error("Windows clipboard snapshot is unavailable in this desktop session"); return existsSync(ready); }, "clipboard probe preserves original data");
      await client.evaluate("document.querySelector('.copy-key').click()");
      await until(() => probe.exitCode !== null, "native clipboard round trip and restoration");
      assert.equal(probe.exitCode, 0); assert.equal(readFileSync(result, "utf8"), "ok");
    } finally { if (probe.exitCode === null) probe.kill(); }
    checks.push("native clipboard round trip restores original formats");
  }
  await client.evaluate("(()=>{const f=document.getElementById('setting-chat.fontSize');f.value='17';f.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('dialog header button').click()})()");
  await until(() => client.evaluate("Boolean(document.querySelector('.discard-dialog'))"), "unsaved settings close guard");
  await client.evaluate("document.querySelector('.discard-dialog button').click()");
  assert.equal(await client.evaluate("document.getElementById('setting-chat.fontSize').value"), "17");
  await client.evaluate("[...document.querySelectorAll('.settings-dialog .categories button')].find(b=>b.textContent.includes('Updates')).click()");
  await until(() => client.evaluate("Boolean(document.querySelector('.settings-dialog .update-section'))"), "Updates inside Settings");
  const update = await client.evaluate("window.frostpiDesktop.updates({type:'read'})");
  assert.equal(update.currentVersion, JSON.parse(readFileSync(resolve("../vscode/package.json"), "utf8")).version, "running exe reports the product version");
  assert.equal(update.checked, false, "Opening Settings must not perform a network update check");
  assert.equal(update.installBlock?.reason, "sessions");
  assert.equal(await client.evaluate("[...document.querySelectorAll('.update-section button')].find(b=>b.textContent.includes('Install')).disabled"), true);
  assert.equal(await client.evaluate("window.frostpiDesktop.updates({type:'install',path:'invalid.msi'}).then(()=>false,()=>true)"), true);
  for (const command of ["check", "download_and_install"]) {
    const denied = await client.evaluate(`window.__TAURI_INTERNALS__.invoke('plugin:updater|${command}',{rid:0}).then(()=>'',error=>String(error))`);
    assert.match(denied, /not allowed|denied/i, "Renderer must not bypass Node's Session gate through the updater plugin");
  }
  await client.evaluate("[...document.querySelectorAll('.settings-dialog .categories button')].find(b=>b.textContent.includes('Appearance')).click()");
  await until(() => client.evaluate("Boolean(document.getElementById('setting-chat.fontSize'))"), "return from Updates to settings draft");
  assert.equal(await client.evaluate("document.getElementById('setting-chat.fontSize').value"), "17");
  checks.push("Updates stays inside Settings, preserves its draft, blocks open Sessions and denies direct renderer updater commands");
  await client.evaluate("document.querySelector('dialog .save').click()");
  await until(() => client.evaluate("document.querySelector('dialog .save').disabled && document.querySelector('.save-status').textContent.includes('No unsaved')"), "settings UI saves");
  assert.equal((await client.evaluate("window.frostpiDesktop.settings({type:'read'})")).values["chat.fontSize"], 17);
  await client.evaluate("[...document.querySelectorAll('.settings-dialog .categories button')].find(b=>b.textContent.includes('Advanced')).click()");
  await until(() => client.evaluate("Boolean(document.getElementById('setting-frostpi.notifications.experimental.enabled'))"), "native notification switch");
  assert.deepEqual(await client.evaluate("(()=>{const f=document.getElementById('setting-frostpi.notifications.experimental.enabled');return {checked:f.checked,disabled:f.disabled}})()"), { checked: false, disabled: false });
  await client.evaluate("document.getElementById('setting-frostpi.notifications.experimental.enabled').click()");
  await until(() => client.evaluate("!document.querySelector('dialog .save').disabled"), "notification opt-in draft");
  await client.evaluate("document.querySelector('dialog .save').click()");
  await until(() => client.evaluate("!document.getElementById('setting-frostpi.notifications.experimental.enabled').disabled && document.querySelector('dialog .save').disabled"), "notification opt-in saved");
  assert.equal((await client.evaluate("window.frostpiDesktop.settings({type:'read'})")).values["frostpi.notifications.experimental.enabled"], true);
  const notificationDenied = await client.evaluate("window.__TAURI_INTERNALS__.invoke('plugin:notification|notify',{options:{title:'Must not display',body:'Renderer permission check'}}).then(()=>'',error=>String(error))");
  assert.match(notificationDenied, /not allowed|denied|(?:plugin|command)(?: notification| notify)? not found/i, "Renderer must not submit notifications through a plugin command");
  writeFileSync(join(directory, "native-notification-setting.png"), Buffer.from((await client.command("Page.captureScreenshot")).data, "base64"));
  await client.evaluate("document.getElementById('setting-frostpi.notifications.experimental.enabled').click()");
  await until(() => client.evaluate("!document.querySelector('dialog .save').disabled"), "disable notification draft");
  await client.evaluate("document.querySelector('dialog .save').click()");
  await until(() => client.evaluate("!document.getElementById('setting-frostpi.notifications.experimental.enabled').disabled && document.querySelector('dialog .save').disabled"), "notification opt-in disabled again");
  assert.equal((await client.evaluate("window.frostpiDesktop.settings({type:'read'})")).values["frostpi.notifications.experimental.enabled"], false);
  checks.push("native notifications default off, can be saved in Settings, and cannot bypass the backend through renderer plugin commands");
  await client.evaluate("document.querySelector('dialog header button').click()");
  await until(() => client.evaluate("!document.querySelector('#settings-title')"), "settings close");
  // Chromium composition delivery to the actual CodeMirror; no claim about every Windows IME.
  await client.evaluate("document.querySelector('.cm-content').focus()");
  await client.command("Input.imeSetComposition", { text: "中文输入", selectionStart: 4, selectionEnd: 4 });
  await client.command("Input.insertText", { text: "中文输入" });
  assert.equal(await client.evaluate("document.querySelector('.cm-content').textContent.endsWith('中文输入')"), true);
  await client.evaluate("window.__zoomEditor=document.querySelector('.cm-editor');window.__zoomDraft=document.querySelector('.cm-content').textContent");
  const before = await client.evaluate("innerWidth");
  await client.command("Input.dispatchKeyEvent", { type: "keyDown", modifiers: 2, key: "+", code: "Equal", windowsVirtualKeyCode: 187 });
  await client.command("Input.dispatchKeyEvent", { type: "keyUp", modifiers: 2, key: "+", code: "Equal", windowsVirtualKeyCode: 187 });
  await until(() => client.evaluate(`innerWidth < ${before}`), "Ctrl+plus native zoom shortcut");
  assert.equal(await client.evaluate("window.__zoomEditor===document.querySelector('.cm-editor') && window.__zoomDraft===document.querySelector('.cm-content').textContent"), true);
  checks.push("settings draft/save, Chinese composition and zoom preserve editor");
}
async function verifyNativeDialogs() {
  // Exercise real rfd dialogs in this owned process; no product test commands or native mocks.
  await client.evaluate("window.frostpiDesktop.addProject()"); nativeDialog("cancel");
  await until(() => client.evaluate(`${rows}.length===2`), "cancel Add Project");
  const added = join(directory, "added-project"); mkdirSync(added);
  await client.evaluate("window.frostpiDesktop.addProject()"); nativeDialog("path", added);
  await until(() => client.evaluate(`${rows}.length===3`), "native folder picker adds Project");
  await selectProject(0);
  await client.evaluate("document.querySelector('[aria-label=\"Remove Project project\"]').click()"); nativeDialog("cancel");
  assert.equal(await client.evaluate(`${rows}.length`), 3);
  await selectProject(1);
  await client.typeIntoComposer("keep-background-project-draft");
  await client.evaluate("window.__removeEditor=document.querySelector('.cm-editor');document.querySelector('[aria-label=\"Remove Project project\"]').click()"); nativeDialog("accept");
  await until(() => client.evaluate(`${rows}.length===2`), "native confirmation removes only its Project");
  assert.equal(await client.evaluate("window.__removeEditor===document.querySelector('.cm-editor') && document.querySelector('.cm-content').textContent==='keep-background-project-draft'"), true);
  assert.equal(existsSync(project), true);
  checks.push("native folder dialog cancel/select and Project removal cancel/confirm preserve other Project draft and files");
}
async function verifyInstalledPi() {
  profile = join(directory, "installed-pi-profile"); mkdirSync(profile);
  const extension = join(directory, "offline-command.mjs");
  writeFileSync(extension, `export default function(pi) {
    pi.registerCommand("package-check", {description:"Isolated offline verification", handler:async (_args,ctx)=>{
      const ok=await ctx.ui.confirm("Package verification","Confirm isolated SDK verification",{timeout:10000});
      pi.sendMessage({customType:"package-check",content:ok?"FROSTPI_REAL_RPC_OK":"FROSTPI_REAL_RPC_CANCELLED",display:true});
    }});
  }`);
  writeFileSync(join(profile, "settings.json"), JSON.stringify({ "frostpi.pi.arguments": ["--model", "openai/gpt-4o", "--no-extensions", "--no-mcp", "--no-skills", "--no-prompt-templates", "--no-themes", "--no-context-files", "-e", extension] }));
  await launch([project], { PI_OFFLINE: "1" });
  await newSession();
  await until(() => client.evaluate("document.querySelector('.session-heading .status-dot')?.getAttribute('aria-label')==='ready'"), "installed Pi starts");
  let temporary = false;
  for (let attempt = 0; attempt < 10 && !temporary; attempt++) {
    await client.evaluate("document.querySelector('[aria-label=\"New or resume session\"]').click()");
    await until(() => client.evaluate("Boolean(document.querySelector('[aria-label=\"New temporary session\"]'))"), "temporary session launcher");
    await client.evaluate("document.querySelector('[aria-label=\"New temporary session\"]').click()");
    temporary = await until(() => client.evaluate("Boolean(document.querySelector('.ephemeral-badge'))"), "temporary installed-Pi session", 1500).then(() => true, () => false);
    if (!temporary) await delay(200);
  }
  assert.equal(temporary, true, "installed Pi temporary session");
  await send("/package-check");
  await until(() => client.evaluate("document.querySelector('section.extension-ui-card')?.textContent.includes('Confirm isolated SDK verification')"), "installed Pi command requests confirmation");
  await client.evaluate("document.querySelector('.extension-ui-actions .primary').click()");
  await until(() => client.evaluate("[...document.querySelectorAll('.custom-message-trigger')].some(b=>b.textContent.includes('package-check'))"), "installed Pi custom message");
  await client.evaluate("[...document.querySelectorAll('.custom-message-trigger')].find(b=>b.textContent.includes('package-check')).click()");
  await until(() => client.evaluate("document.querySelector('.custom-message-content')?.textContent.includes('FROSTPI_REAL_RPC_OK')"), "installed Pi command result renders");
  await closeAfterRendererFailure();
  assert.deepEqual(JSON.parse(readFileSync(join(profile,"state.json"),"utf8")).workspaceState["frostpi.sessions.v1"].sessions, []);
  checks.push("installed Pi from desktop PATH: offline command, confirmation and ephemeral message; no model request");
}
async function verifySessionLamp(status) {
  await until(() => client.evaluate(`Boolean(document.querySelector('#desktop-sessions .session-row.active .status-${status}')) && Boolean(document.querySelector('.session-heading .status-${status}'))`), `both Session lamps show ${status}`);
  const lamps = await client.evaluate(`['#desktop-sessions .session-row.active .status-dot', '.session-heading .status-dot'].map(selector => {
    const style = getComputedStyle(document.querySelector(selector));
    return { color: style.backgroundColor, animation: style.animationName };
  })`);
  assert.deepEqual(lamps[0], lamps[1], 'sidebar and header share status color and animation');
  assert.notEqual(lamps[0].color, 'rgba(0, 0, 0, 0)', 'status lamp has a visible fill');
  assert.equal(lamps[0].animation, status === 'running' ? 'status-pulse' : 'none');
  checks.push(`Session lamps agree for ${status} in ${await client.evaluate("document.documentElement.dataset.desktopTheme")} theme`);
}

async function verifySidebarSections() {
  const measure = () => client.evaluate(`(() => {
    const sidebar = document.querySelector('#desktop-projects');
    const section = sidebar.querySelector('.sect.sessions');
    const splitter = sidebar.querySelector('.splitter');
    return {
      sized: sidebar.dataset.sessionsSized, height: section.offsetHeight,
      value: Number(splitter.getAttribute('aria-valuenow')), max: Number(splitter.getAttribute('aria-valuemax')),
      footerBottom: sidebar.querySelector('.sidebar-footer').getBoundingClientRect().bottom,
      sidebarBottom: sidebar.getBoundingClientRect().bottom,
      projectsHeight: sidebar.querySelector('.sect.projects').offsetHeight,
      projectsHeaderHeight: sidebar.querySelector('.projects > .sect-head').offsetHeight,
    };
  })()`);
  const press = (key) => client.evaluate(`document.querySelector('#desktop-projects .splitter').dispatchEvent(new KeyboardEvent('keydown', {key:${JSON.stringify(key)}, bubbles:true, cancelable:true}))`);
  await client.command('Emulation.setDeviceMetricsOverride', { width: 1200, height: 800, deviceScaleFactor: 1, mobile: false });
  try {
    await until(() => client.evaluate("Boolean(document.querySelector('#desktop-sessions .session-row'))"), 'Sessions section populated');
    await until(async () => { const size = await measure(); return size.height === size.value && size.max > size.height; }, 'initial Sessions measurement');
    const initial = await measure();
    assert.equal(initial.sized, 'false');
    const handle = await client.evaluate(`(() => { const r = document.querySelector('#desktop-projects .splitter').getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`);
    await client.command('Input.dispatchMouseEvent', { type: 'mousePressed', ...handle, button: 'left', clickCount: 1 });
    await client.command('Input.dispatchMouseEvent', { type: 'mouseReleased', ...handle, button: 'left', clickCount: 1 });
    assert.equal((await measure()).sized, 'false', 'clicking alone keeps content-fitting mode');
    await press('ArrowUp');
    await until(async () => (await measure()).height === initial.height + 12, 'ArrowUp grows Sessions from its rendered height');
    await press('End');
    await until(async () => { const size = await measure(); return size.height === size.max && size.value === size.height; }, 'Sessions reaches its reported maximum');
    await client.command('Emulation.setDeviceMetricsOverride', { width: 1200, height: 400, deviceScaleFactor: 1, mobile: false });
    let shortWindow;
    try {
      await until(async () => {
        shortWindow = await measure();
        return Math.abs(shortWindow.sidebarBottom - 400) <= 1 && shortWindow.footerBottom <= shortWindow.sidebarBottom + 1
          && shortWindow.projectsHeight > shortWindow.projectsHeaderHeight && shortWindow.height === shortWindow.max && shortWindow.value === shortWindow.height;
      }, 'short window retains the footer, Project rows, and accurate Sessions bounds');
    } catch (error) {
      throw withDiagnostics(error, { sidebar: shortWindow, viewport: await client.evaluate('({width:innerWidth,height:innerHeight,scale:devicePixelRatio})') });
    }
    checks.push('Sessions splitter keeps content-fitting clicks, keyboard direction, live bounds and footer visibility');
  } finally {
    await client.command('Emulation.clearDeviceMetricsOverride');
  }
}

async function verifyMarkdownImages() {
  const lines = [];
  for (const image of markdownRasterImages) {
    const path = join(directory, `image-fixture.${image.extension}`);
    writeFileSync(path, Buffer.from(image.base64, "base64"));
    lines.push(`![${image.extension} local](${pathToFileURL(path).href})`);
    lines.push(`![${image.extension} data](data:${image.mimeType};base64,${image.base64})`);
  }
  lines.push("![Remote consent](https://images.example.invalid/consent.png)");
  await send(lines.join("\n\n"));
  await until(() => client.evaluate("[...document.querySelectorAll('.remote-placeholder')].some(e=>e.textContent.includes('Remote consent')) && !document.querySelector('[aria-label=\"Stop response\"]')"), "image fixture turn completes");
  await client.evaluate("[...document.querySelectorAll('.message-user')].at(-1).scrollIntoView({block:'end'})");
  for (const image of markdownRasterImages) {
    for (const source of ["local", "data"]) {
      const selector = `img[alt="${image.extension} ${source}"]`;
      await until(() => client.evaluate(`(() => {const image=document.querySelector(${JSON.stringify(selector)});return image?.complete && image.naturalWidth===${image.width} && image.naturalHeight===${image.height} && image.src.startsWith('blob:');})()`), `${image.extension} ${source} decodes through the packaged client`);
    }
    await client.evaluate(`document.querySelector('img[alt="${image.extension} local"]').closest('.image-trigger').click()`);
    await until(() => client.evaluate(`document.querySelector('.image-lightbox img')?.naturalWidth===${image.width}`), `${image.extension} Lightbox decodes`);
    await client.evaluate("document.querySelector('.lightbox-close').click()");
  }
  assert.equal(await client.evaluate("[...document.querySelectorAll('.remote-placeholder')].some(e=>e.textContent.includes('Remote consent') && e.querySelector('button')?.textContent==='Load image')"), true);
  checks.push("AVIF/BMP local and inline images decode through native IPC/shared UI; Lightbox and remote consent remain available");

  const blocked = await client.evaluate(`new Promise(resolve => {
    const source='https://images.example.invalid/csp-probe.png';
    const finish=value=>{clearTimeout(timer);document.removeEventListener('securitypolicyviolation',onViolation);resolve(value)};
    const onViolation=event=>{if(event.blockedURI.startsWith('https://images.example.invalid'))finish(event.effectiveDirective==='img-src')};
    const timer=setTimeout(()=>finish(false),3000);
    document.addEventListener('securitypolicyviolation',onViolation);
    const image=new Image();image.src=source;
  })`);
  assert.equal(blocked, true, "native CSP blocks a direct remote image request");
  checks.push("native WebView2 CSP blocks remote image URLs while allowing packaged and Blob resources");
}

/**
 * I6 acceptance: real right-clicks on rendered transcript links open the shared
 * transcript link menu. Rendering and dismissal run on every smoke; the native
 * clipboard round trip is opt-in (--native-clipboard, or the broader
 * --native-dialogs) because its probe must preserve the user's original
 * clipboard formats.
 */
async function verifyTranscriptLinkMenu() {
  const webUrl = "https://copy.example.invalid/menu-target";
  const fileReference = "src/menu-copy-target.ts";
  const nativeClipboard = process.argv.includes("--native-clipboard") || process.argv.includes("--native-dialogs");
  const appUrl = await client.evaluate("location.href");
  // The copied path resolves against the displayed Session's cwd, which is the
  // active Project's cwd for this controlled session.
  await observeProjects();
  const sessionRoot = await client.evaluate("(() => { const view = window.__projects; return view.projects.find((project) => project.id === view.activeProjectId)?.cwd ?? null; })()");
  assert.ok(sessionRoot, "link copy fixture needs the displayed Project cwd");
  const expectedFileTarget = `${join(sessionRoot, fileReference)}:7-9`;

  await send(`Web copy target: [the target](${webUrl})\n\nFile copy target: [the source](${fileReference}#L7-L9)`);
  await until(() => client.evaluate(`[...document.querySelectorAll('.conversation-frame a[href^="https://copy.example.invalid/"]')].length > 0 && !document.querySelector('[aria-label="Stop response"]')`), "link copy fixture turn completes");
  // Window-level observer: runs after the message handler, so a trusted right
  // click must arrive claimed. It cannot prove the OS-level menu stayed away.
  await client.evaluate(`(() => {
    window.__linkEvents = [];
    window.__linkContextListener = (event) => {
      const anchor = event.target instanceof Element ? event.target.closest("a") : null;
      (window.__linkEvents ??= []).push({ isTrusted: event.isTrusted, defaultPrevented: event.defaultPrevented, href: anchor?.getAttribute("href") ?? null, filePath: anchor?.getAttribute("data-file-path") ?? null });
    };
    window.addEventListener("contextmenu", window.__linkContextListener);
  })()`);

  const rightClickAnchor = async (selector) => {
    const point = await client.evaluate(`(() => {
      const anchor = [...document.querySelectorAll(${JSON.stringify(selector)})].at(-1);
      if (!anchor) return null;
      anchor.scrollIntoView({ block: "center" });
      const rect = anchor.getBoundingClientRect();
      const left = Math.max(0, rect.left), right = Math.min(innerWidth, rect.right);
      const top = Math.max(0, rect.top), bottom = Math.min(innerHeight, rect.bottom);
      if (right <= left || bottom <= top) return null;
      return { x: (left + right) / 2, y: (top + bottom) / 2 };
    })()`);
    assert.ok(point, `visible transcript anchor ${selector}`);
    await client.evaluate("window.__linkEvents = []");
    await client.command("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "right", buttons: 2, clickCount: 1 });
    await client.command("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "right", buttons: 0, clickCount: 1 });
  };
  const expectMenu = async (kind, expected) => {
    await until(() => client.evaluate("Boolean(document.querySelector('.transcript-link-menu'))"), `${kind} transcript link menu opens`);
    const menu = await client.evaluate(`(() => {
      const menus = [...document.querySelectorAll(".transcript-link-menu")];
      const menu = menus[0];
      const rect = menu.getBoundingClientRect();
      const event = (window.__linkEvents ?? []).at(-1);
      return {
        count: menus.length,
        label: menu.querySelector(".transcript-link-menu-label")?.textContent ?? null,
        visible: rect.width > 0 && rect.height > 0 && getComputedStyle(menu).visibility !== "hidden",
        withinViewport: rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth + 0.5 && rect.bottom <= innerHeight + 0.5,
        bodyMounted: menu.parentElement === document.body,
        focused: document.activeElement === menu.querySelector('[role="menuitem"]'),
        trustedEvent: event?.isTrusted === true,
        claimedEvent: event?.defaultPrevented === true,
        eventHref: event?.href ?? null,
        eventFilePath: event?.filePath ?? null,
      };
    })()`);
    assert.equal(menu.count, 1, `${kind}: exactly one transcript link menu`);
    assert.equal(menu.label, expected.label, `${kind}: menu label`);
    assert.equal(menu.visible, true, `${kind}: menu is visible`);
    assert.equal(menu.withinViewport, true, `${kind}: menu stays inside the viewport`);
    assert.equal(menu.bodyMounted, true, `${kind}: menu sits outside transcript scroll containers`);
    assert.equal(menu.focused, true, `${kind}: menu item has focus`);
    assert.equal(menu.trustedEvent, true, `${kind}: a trusted contextmenu reached the window`);
    assert.equal(menu.claimedEvent, true, `${kind}: the app claimed the contextmenu default`);
    if (expected.href !== undefined) assert.equal(menu.eventHref, expected.href, `${kind}: contextmenu target href`);
    if (expected.filePath !== undefined) assert.equal(menu.eventFilePath, expected.filePath, `${kind}: contextmenu target file path`);
  };
  const captureMenu = async (name) => {
    const { data } = await client.command("Page.captureScreenshot", { format: "png" });
    assert.ok(data, "Page screenshot of the open transcript link menu");
    writeFileSync(join(directory, name), Buffer.from(data, "base64"));
  };
  const activateItem = async (button) => {
    const point = await client.evaluate(`(() => {
      const rect = document.querySelector('.transcript-link-menu [role="menuitem"]').getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    })()`);
    await client.command("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button, buttons: button === "left" ? 1 : 2, clickCount: 1 });
    await client.command("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button, buttons: 0, clickCount: 1 });
  };
  const pressEscape = async () => {
    for (const type of ["keyDown", "keyUp"]) await client.command("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  };
  // Same preserved-clipboard probe and handshake as the Settings check.
  const copyWithPreservedClipboard = async (slug, expected, activate) => {
    const ready = join(directory, `clipboard-${slug}-ready`); const result = join(directory, `clipboard-${slug}-result`);
    const probe = spawn("powershell", ["-NoProfile", "-NonInteractive", "-STA", "-File", resolve("scripts/clipboard-probe.ps1"), "-ReadyPath", ready, "-ResultPath", result, "-Expected", expected], { windowsHide: true, stdio: "ignore" });
    try {
      await until(() => { if (probe.exitCode !== null) throw new Error("Windows clipboard snapshot is unavailable in this desktop session"); return existsSync(ready); }, "clipboard probe preserves original data");
      await activate();
      await until(() => probe.exitCode !== null, "native clipboard round trip and restoration");
      assert.equal(probe.exitCode, 0); assert.equal(readFileSync(result, "utf8"), "ok");
    } finally { if (probe.exitCode === null) probe.kill(); }
  };

  await rightClickAnchor(`.conversation-frame a[href^="https://copy.example.invalid/"]`);
  await expectMenu("web", { label: "Copy Link Address", href: webUrl, filePath: null });
  await captureMenu("link-copy-web-menu.png");
  if (nativeClipboard) await copyWithPreservedClipboard("link-web", webUrl, () => activateItem("left"));
  else await pressEscape();
  await until(() => client.evaluate("!document.querySelector('.transcript-link-menu')"), "web transcript link menu closes");

  await rightClickAnchor(`.conversation-frame a[data-file-path="${fileReference}"]`);
  await expectMenu("file", { label: "Copy Path", filePath: fileReference });
  await captureMenu("link-copy-file-menu.png");
  if (nativeClipboard) await copyWithPreservedClipboard("link-file", expectedFileTarget, () => activateItem("left"));
  else await pressEscape();
  await until(() => client.evaluate("!document.querySelector('.transcript-link-menu')"), "file transcript link menu closes");

  assert.equal(await client.evaluate("location.href"), appUrl, "copied links never navigate or open anything");
  await client.evaluate("window.removeEventListener('contextmenu', window.__linkContextListener)");
  checks.push("transcript link menu: real transcript right-clicks open one focused, body-mounted, viewport-bounded menu with the per-kind label; Escape or the copy action closes it (screenshots link-copy-web-menu.png, link-copy-file-menu.png)");
  if (nativeClipboard) checks.push("link copy native clipboard: the web URL and the displayed-Session file path with line range arrive as real clipboard text while the probe preserves and restores the original formats");
}

async function verifyLinkNavigation() {
  const appUrl = await client.evaluate("location.href");
  await send("[Missing directory](missing-link-directory/) [Section](#link-navigation-check)");
  await until(() => client.evaluate("Boolean(document.querySelector('.message-user a[data-file-path=\"missing-link-directory/\"]')) && !document.querySelector('[aria-label=\"Stop response\"]')"), "directory link fixture renders");
  await client.evaluate("window.__navigationEditor = document.querySelector('.cm-editor')");

  const clickAnchor = async (selector) => {
    const point = await client.evaluate(`(() => {
      const anchor = document.querySelector(${JSON.stringify(selector)});
      anchor.scrollIntoView({ block: "center" });
      const rect = anchor.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    })()`);
    await client.command("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", buttons: 1, clickCount: 1 });
    await client.command("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", buttons: 0, clickCount: 1 });
  };
  await clickAnchor('.message-user a[data-file-path="missing-link-directory/"]');
  await until(() => client.evaluate("document.querySelector('.toast')?.textContent.includes('does not exist')"), "missing directory reports through the host");
  assert.equal(await client.evaluate("location.href"), appUrl, "directory links do not navigate the application");

  // Exercise the native boundary independently of Markdown's file recognition.
  const rejected = await client.command("Page.navigate", { url: new URL("unclaimed-directory/", appUrl).href });
  assert.equal(rejected.errorText, "net::ERR_ABORTED", "native shell rejects other same-origin documents");
  assert.equal(await client.evaluate("location.href"), appUrl);

  await clickAnchor('.message-user a[href="#link-navigation-check"]');
  await until(() => client.evaluate("location.hash === '#link-navigation-check'"), "same-document fragments remain usable");
  assert.equal(await client.evaluate("window.__navigationEditor === document.querySelector('.cm-editor') && Boolean(document.querySelector('.desktop-shell'))"), true, "navigation checks preserve the mounted application");
  await client.evaluate(`history.replaceState(null, "", ${JSON.stringify(appUrl)}); delete window.__navigationEditor`);
  checks.push("directory links report missing targets without navigation; native shell blocks other documents while same-document fragments preserve the mounted client");
}

async function verifyOversizedPrompt() {
  await client.typeIntoComposer("desktop-limit-draft");
  await client.evaluate(`(() => {
    window.__limitEditor = document.querySelector('.cm-content');
    const data = new Uint8Array(9 * 1024 * 1024);
    const png = atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLxLwAAAABJRU5ErkJggg==');
    data.set(Uint8Array.from(png, c => c.charCodeAt(0)));
    const clipboard = new DataTransfer();
    for(let i=0;i<3;i++) clipboard.items.add(new File([data], 'limit-'+i+'.png', {type:'image/png'}));
    window.__limitEditor.dispatchEvent(new ClipboardEvent('paste', {clipboardData:clipboard,bubbles:true,cancelable:true}));
  })()`);
  await until(() => client.evaluate("document.querySelectorAll('.attachment-item').length===3"), "three individually valid images reach the draft");
  await client.evaluate(`window.__limitFailures=0;window.__limitSubscription=window.frostpiDesktop.onClientMessage(message=>{if(message.type==='promptResult'&&!message.ok&&message.error?.includes('32 MiB'))window.__limitFailures++});document.querySelector('[aria-label="Send to Pi"]').click()`);
  await until(() => client.evaluate("window.__limitFailures===1 && document.querySelectorAll('.attachment-item').length===3 && document.querySelector('.cm-content').textContent==='desktop-limit-draft' && !document.querySelector('[aria-label=\"Send to Pi\"]').disabled"), "oversized prompt restores text/images and releases pending Send");
  assert.equal(await client.evaluate("window.__limitEditor===document.querySelector('.cm-content') && !document.querySelector('.transport-limit')"), true);
  assert.equal(await client.evaluate("document.querySelector('.conversation-frame').textContent.includes('desktop-limit-draft')"), false);
  assert.equal((await client.evaluate("window.frostpiDesktop.settings({type:'read'})")).values["desktop.theme"], "dark");
  await client.evaluate("[...document.querySelectorAll('.attachment-item button')].forEach(button=>button.click())");
  await until(() => client.evaluate("!document.querySelector('.attachment-item')"), "user removes oversized attachments");
  await client.evaluate("document.querySelector('[aria-label=\"Send to Pi\"]').click()");
  await until(() => client.evaluate("document.querySelector('.conversation-frame').textContent.includes('desktop-limit-draft') && !document.querySelector('[aria-label=\"Stop response\"]')"), "the retained draft sends normally after reducing attachments");
  await client.evaluate("window.__limitSubscription()");
  checks.push("32 MiB rejection preserves draft and backend; smaller resend succeeds");
}

async function verifyDesktop() {
  await launch([project, secondProject]);
  assert.equal(await client.evaluate("document.title"), "FrostPi Desktop");
  assert.equal(await client.evaluate("typeof window.require"), "undefined");
  assert.equal(await client.evaluate("typeof window.process"), "undefined");
  await until(() => client.evaluate(`${rows}.length === 2`), "startup Project");
  checks.push("actual WebView2 mounts shared client and isolated finite bridge");
  const read = await client.evaluate("window.frostpiDesktop.settings({type:'read'})");
  assert.equal(read.values["desktop.theme"], "dark");
  assert.equal(await client.evaluate("window.frostpiDesktop.settings({type:'arbitraryFileRead',path:'invalid'}).then(()=>false,()=>true)"), true);
  checks.push("settings read and invalid-operation rejection");
  await client.evaluate("document.querySelector('.session-launcher .new-session')?.click()");
  await until(() => client.evaluate("Boolean(document.querySelector('.cm-content[aria-label=\"Message Pi\"]'))"), "composer ready");
  await send("desktop-smoke-prompt");
  await until(() => client.evaluate("document.querySelector('.conversation')?.textContent.includes('desktop-smoke-prompt') || document.querySelector('.conversation-frame')?.textContent.includes('desktop-smoke-prompt')"), "conversation round trip");
  await until(() => client.evaluate("document.querySelector('.conversation-frame')?.textContent.includes('E2E response') && !document.querySelector('[aria-label=\"Stop response\"]')"), "assistant response completes");
  checks.push("controlled Pi prompt crosses Rust/Node/shared UI");
  await verifySessionLamp('ready');
  await verifySidebarSections();
  await send("mermaid");
  await until(() => client.evaluate("Boolean(document.querySelector('.mermaid-host svg'))"), "Mermaid vendor loads");
  checks.push("Mermaid bundled assets render in WebView2");
  await verifyMarkdownImages();
  await verifyTranscriptLinkMenu();
  await verifyLinkNavigation();
  await verifyTrayBehavior();
  await verifyOversizedPrompt();
  await verifyParallelAndResume();
  if (process.argv.includes("--native-dialogs")) await verifyNativeDialogs();
  await verifyProjectActions();
  await verifySettingsAndComposition();
  const initialWidth = await client.evaluate("innerWidth");
  const initialZoom = (await client.evaluate("window.frostpiDesktop.settings({type:'read'})")).values["desktop.zoomFactor"] ?? 1;
  await client.evaluate("window.frostpiDesktop.settings({type:'read'}).then(view => window.frostpiDesktop.settings({type:'save',values:{...view.values,'desktop.theme':'light','desktop.zoomFactor':1.2}}))");
  await until(() => client.evaluate("document.body.classList.contains('vscode-light')"), "live theme");
  await until(() => client.evaluate(`Math.abs(innerWidth * 1.2 - ${initialWidth * initialZoom}) <= 2`), "native WebView2 zoom scales viewport");
  checks.push("live settings/theme and measured native zoom");
  await verifySessionLamp('ready');
  await client.evaluate("document.querySelector('[aria-label=\"Send to Pi\"]').click()");
  await until(() => client.evaluate("Boolean(document.querySelector('.cm-placeholder')) && !document.querySelector('[aria-label=\"Stop response\"]')"), "composed draft sends before renderer failure");
  await send("stream-084");
  await until(() => client.evaluate("Boolean(document.querySelector('[aria-label=\"Stop response\"]'))"), "active task before renderer failure");
  await verifySessionLamp('running');
  await hideWindow();
  await closeAfterRendererFailure();
  const state = JSON.parse(readFileSync(join(profile, "state.json"), "utf8"));
  assert.equal(state.projects.length, 2);
  assert.ok(state.workspaceState["frostpi.sessions.v1"].sessions.length > 0);
  checks.push("renderer failure stops active Pi and flushes Project/session state");
  await launch();
  await until(() => client.evaluate(`${rows}.length === 2`), "restored Project");
  assert.equal((await client.evaluate("window.frostpiDesktop.settings({type:'read'})")).values["desktop.theme"], "light");
  checks.push("native reopen restores Projects/settings");
  await closeAfterRendererFailure();
  checks.push("renderer failure also disposes the reopened idle backend");
  await launch();
  await send("stream-084");
  await until(() => client.evaluate("document.querySelector('.conversation-frame')?.textContent.includes('stream-084')"), "Pi active before crash");
  const ownedNodes = JSON.parse(runPowerShell(`$all = @(Get-CimInstance Win32_Process); $todo = @(${child.pid}); $ids = @(); while($todo.Count -gt 0) { $next = @(); foreach($parent in $todo) { foreach($p in $all) { if($p.ParentProcessId -eq $parent) { $next += $p.ProcessId; if($p.Name -eq 'node.exe') { $ids += $p.ProcessId } } } }; $todo = $next }; ConvertTo-Json -InputObject @($ids) -Compress`, {capture:true,timeout:10000}));
  assert.ok(ownedNodes.length >= 2, "Expected a Node backend and a controlled Pi child");
  child.kill();
  client.close(); client = undefined;
  await until(() => ownedNodes.every((pid) => { try { process.kill(pid, 0); return false; } catch { return true; } }), "Job Object removes Node and Pi on shell crash");
  checks.push("forced shell exit kills backend and Pi descendants");
  if (process.argv.includes("--real-pi")) await verifyInstalledPi();
}

try {
  if (process.argv.includes("--project-git")) await verifyProjectGit();
  else await verifyDesktop();
  writeFileSync(join(directory, "result.json"), JSON.stringify({ ok: true, executable, checks, manualChecks }, null, 2));
  console.log(JSON.stringify({ ok: true, directory, checks, manualChecks }));
} catch (error) {
  let startup;
  try { startup = await client?.evaluate("({url:location.href,api:typeof window.frostpiDesktop,tauri:typeof window.__TAURI_INTERNALS__,shell:!!document.querySelector('.desktop-shell'),composerLength:document.querySelector('.cm-content')?.textContent.length,stopVisible:!!document.querySelector('[aria-label=\"Stop response\"]'),sendDisabled:document.querySelector('[aria-label=\"Send to Pi\"]')?.disabled,connectionError:document.getElementById('app')?.textContent.startsWith('FrostPi could not connect'),scripts:[...document.scripts].map(s=>s.src)})"); } catch { /* The child may already be gone. */ }
  if (startup?.connectionError) {
    try { startup.rpcError = await client.evaluate("Promise.race([window.__TAURI_INTERNALS__.invoke('desktop_connect',{channel:'__CHANNEL__:'+window.__TAURI_INTERNALS__.transformCallback(()=>{})}).then(()=>null,error=>String(error).slice(0,256)),new Promise(resolve=>setTimeout(()=>resolve('Connection retry still pending'),3000))])"); } catch { /* Diagnostic only. */ }
  }
  let nativeState;
  try { if (child?.exitCode === null) nativeState = nativeWindow("state"); } catch { /* The native host may already be exiting. */ }
  const failure = { ok: false, directory, error: String(error), diagnostics: error?.diagnostics, checks, manualChecks, startup, nativeState };
  writeFileSync(join(directory, "result.json"), JSON.stringify(failure, null, 2));
  console.log(JSON.stringify(failure));
  if (startup || nativeState) console.error(JSON.stringify({ startup, nativeState }));
  console.error(String(error)); console.error(`Tauri smoke artifacts: ${directory}`); process.exitCode = 1;
} finally {
  client?.close(); if (child && child.exitCode === null) child.kill();
}
