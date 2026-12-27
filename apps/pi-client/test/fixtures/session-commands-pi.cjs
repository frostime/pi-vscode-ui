#!/usr/bin/env node
// A scripted Pi child for /new and the session tree. It keeps a real entry tree, model
// state and session identity, and answers FrostPi's private tree adapter command the
// way the bundled extensions do, so Registry and Runtime run unmodified against it.
const fs = require("node:fs");
const path = require("node:path");

const args = process.argv.slice(2);
const extensionPaths = args.flatMap((arg, index) => arg === "-e" ? [args[index + 1]] : []);
const treeExtension = extensionPaths.find((file) => path.basename(file) === "session-tree.js");
const vetoNewSession = args.includes("--veto-new-session");
const noSession = args.includes("--no-session");
const resumedFile = args.includes("--session") ? args[args.indexOf("--session") + 1] : undefined;
// `new_session` waits, like Pi behind an extension dialog, until the next `get_commands`.
const holdNewSession = args.includes("--hold-new-session");
// The first `get_state` after a committed `new_session` fails.
const failStateAfterNewSession = args.includes("--fail-state-after-new-session");
// The bundled extensions were passed but did not load in this process.
const adaptersNotLoaded = args.includes("--adapters-not-loaded");
// `fork` writes `fork-waiting` in its working directory and waits for `fork-release` there,
// so a test can act while a Fork's own process has not forked yet.
const holdFork = args.includes("--hold-fork");
const rejectForkModel = args.includes("--reject-fork-model");
const timeoutForkModel = args.includes("--timeout-fork-model");
const confirmForkModel = args.includes("--confirm-fork-model");

const MODELS = [
  { provider: "fake", id: "default", name: "Default", reasoning: true },
  { provider: "fake", id: "other", name: "Other", reasoning: true },
];
let generation = 1;
let header = newHeader();
let pendingFork;
let pendingForkModel;
function newHeader(parentSession) {
  return { type: "session", version: 3, id: require("node:crypto").randomUUID(), cwd: process.cwd(), parentSession };
}
let model = MODELS[0];
let thinkingLevel = "medium";
let sessionName;
let entries = [];
let leafId = null;
let sequence = 0;
let streaming = false;
let reloads = 0;
let finishHeldTurn;
let pendingMessages = [];
let releaseNewSession;
let failNextState = false;
let forked = false;

// A resumed process reports the file it was given; a new conversation gets a name no
// other process reuses, so a test can tell "reopened" from "started fresh".
function sessionFile() {
  if (noSession) return undefined;
  if (resumedFile && generation === 1) return resumedFile;
  return path.join(process.cwd(), `fake-session-${process.pid}-${generation}.jsonl`);
}

function respond(id, data) {
  process.stdout.write(`${JSON.stringify({ type: "response", id, success: true, ...(data === undefined ? {} : { data }) })}\n`);
}

function fail(id, command, error) {
  process.stdout.write(`${JSON.stringify({ type: "response", id, command, success: false, error })}\n`);
}

function event(value) {
  if (value.type === "agent_start") streaming = true;
  if (value.type === "agent_settled") streaming = false;
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

// Like Pi, the session file holds the entries, so a second process can open it.
function save() {
  const file = sessionFile();
  if (file) fs.writeFileSync(file, [header, ...entries].map((entry) => JSON.stringify(entry)).join("\n") + "\n");
}

function appendToFile(entry) {
  const file = sessionFile();
  if (!file) return;
  // As in Pi, initialize an empty file with its header, then append without
  // truncating the history while a parallel Fork may be reading it.
  if (fs.statSync(file, { throwIfNoEntry: false })?.size) fs.appendFileSync(file, `${JSON.stringify(entry)}\n`);
  else save();
}

if (resumedFile && fs.existsSync(resumedFile)) {
  // Pi initializes a new session at an explicitly opened empty path.
  const saved = fs.readFileSync(resumedFile, "utf8");
  if (saved.length) [header, ...entries] = saved.trimEnd().split("\n").map((line) => JSON.parse(line));
  leafId = entries.at(-1)?.id ?? null;
}

function append(message) {
  const id = `entry-${process.pid}-${generation}-${++sequence}`;
  const entry = { type: "message", id, parentId: leafId, timestamp: new Date(sequence * 1000).toISOString(), message };
  entries.push(entry);
  leafId = id;
  appendToFile(entry);
  return id;
}

function decode(message) {
  return JSON.parse(Buffer.from(message.slice(message.indexOf(" ") + 1), "base64url").toString("utf8"));
}

function privateCommands() {
  if (adaptersNotLoaded) return [];
  const source = (file) => ({ path: file, source: "local", scope: "temporary", origin: "top-level" });
  return [
    ...(treeExtension ? [{ name: "frostpi.session-tree", source: "extension", sourceInfo: source(treeExtension) }] : []),
  ];
}

function handle(command) {
  const id = command.id;
  switch (command.type) {
    case "get_state":
      if (failNextState) {
        failNextState = false;
        fail(id, "get_state", "transient get_state failure");
        return;
      }
      respond(id, {
        model, thinkingLevel, isStreaming: streaming, isCompacting: false, pendingMessageCount: pendingMessages.length,
        sessionFile: sessionFile(), sessionId: header.id, ...(sessionName ? { sessionName } : {}),
      });
      return;
    case "get_entries": {
      const sinceIndex = typeof command.since === "string" ? entries.findIndex((entry) => entry.id === command.since) : -1;
      // Like Pi, a cursor this session does not contain is an error, not "everything".
      if (typeof command.since === "string" && sinceIndex < 0) {
        fail(id, "get_entries", `Entry not found: ${command.since}`);
        return;
      }
      respond(id, { entries: sinceIndex >= 0 ? entries.slice(sinceIndex + 1) : entries, leafId });
      return;
    }
    case "get_messages": respond(id, { messages: [] }); return;
    case "get_available_models": respond(id, { models: MODELS }); return;
    case "get_commands":
      releaseNewSession?.();
      respond(id, { commands: [...privateCommands(), { name: "visible", description: "User command", source: "extension" }, ...(reloads > 0 ? [{ name: "added-by-reload", description: "Loaded on reload", source: "extension" }] : [])] });
      return;
    case "get_session_stats":
      respond(id, {
        sessionFile: sessionFile(), sessionId: header.id, userMessages: 0, assistantMessages: 0, toolCalls: 0,
        toolResults: 0, totalMessages: entries.length, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }, cost: 0,
      });
      return;
    case "set_model":
      if (forked && rejectForkModel) {
        fail(id, "set_model", "Model not found");
        return;
      }
      if (forked && timeoutForkModel) return;
      if (forked && confirmForkModel && !command.confirmed) {
        pendingForkModel = command;
        event({ type: "extension_ui_request", id: "fork-model-title", method: "setTitle", title: "Model hook title" });
        event({ type: "extension_ui_request", id: "fork-model-select", method: "confirm", title: "Confirm forked model?" });
        return;
      }
      model = MODELS.find((candidate) => candidate.provider === command.provider && candidate.id === command.modelId) ?? model;
      // Like Pi, a model switch falls back to that model's default thinking level.
      thinkingLevel = "medium";
      respond(id, model);
      return;
    case "set_thinking_level": thinkingLevel = command.level; respond(id); return;
    case "set_session_name": sessionName = command.name; respond(id); return;
    case "abort":
      pendingMessages = [];
      finishHeldTurn?.();
      respond(id);
      return;
    case "new_session": {
      const finish = () => {
        releaseNewSession = undefined;
        if (vetoNewSession) {
          respond(id, { cancelled: true });
          return;
        }
        generation += 1;
        header = newHeader();
        pendingMessages = [];
        entries = [];
        leafId = null;
        sequence = 0;
        model = MODELS[0];
        thinkingLevel = "medium";
        sessionName = undefined;
        failNextState = failStateAfterNewSession;
        respond(id, { cancelled: false });
      };
      if (holdNewSession) releaseNewSession = finish;
      else finish();
      return;
    }
    case "extension_ui_response":
      if (pendingFork && command.id === "before-fork") {
        const held = pendingFork;
        pendingFork = undefined;
        if (command.confirmed) handle({ ...held, confirmed: true });
        else respond(held.id, { cancelled: true });
      } else if (pendingForkModel && command.id === "fork-model-select") {
        const held = pendingForkModel;
        pendingForkModel = undefined;
        handle({ ...held, confirmed: true });
      }
      return;
    case "fork": {
      if (args.includes("--confirm-fork") && !command.confirmed) {
        pendingFork = command;
        event({ type: "extension_ui_request", id: "before-fork", method: "confirm", title: "Fork?" });
        return;
      }
      // Pi's fork from a user message: a new session with the path before it, the prompt's text returned.
      const target = entries.find((entry) => entry.id === command.entryId);
      if (!target || target.message.role !== "user") {
        process.stdout.write(`${JSON.stringify({ type: "response", id, command: "fork", success: false, error: "Invalid entry ID for forking" })}\n`);
        return;
      }
      if (holdFork && !fs.existsSync(path.join(process.cwd(), "fork-release"))) {
        fs.writeFileSync(path.join(process.cwd(), "fork-waiting"), String(process.pid));
        const timer = setInterval(() => {
          if (!fs.existsSync(path.join(process.cwd(), "fork-release"))) return;
          clearInterval(timer);
          handle(command);
        }, 5);
        return;
      }
      const kept = [];
      for (let entryId = target.parentId; entryId; entryId = entries.find((entry) => entry.id === entryId)?.parentId ?? null) {
        kept.unshift(entries.find((entry) => entry.id === entryId));
      }
      header = newHeader(sessionFile());
      generation += 1;
      entries = kept;
      leafId = kept.at(-1)?.id ?? null;
      sessionName = undefined;
      // The fork point precedes the source's model and thinking changes.
      model = MODELS[0];
      thinkingLevel = "medium";
      forked = true;
      save();
      respond(id, { text: target.message.content, cancelled: false });
      return;
    }
    case "compact": {
      // Pi records a compaction as an entry on the active path.
      const id = `entry-${process.pid}-${generation}-${++sequence}`;
      const entry = { type: "compaction", id, parentId: leafId, timestamp: new Date(sequence * 1000).toISOString(), summary: "Earlier work", firstKeptEntryId: leafId, tokensBefore: 1000 };
      entries.push(entry);
      leafId = id;
      appendToFile(entry);
      respond(id === undefined ? command.id : command.id, { summary: "Earlier work", firstKeptEntryId: leafId, tokensBefore: 1000 });
      return;
    }
    case "prompt": prompt(command); return;
    default: respond(id);
  }
}

function prompt(command) {
  const id = command.id;
  const text = command.message;
  if (text.startsWith("/frostpi.session-tree ")) {
    const request = decode(text);
    if (request.action === "reload") {
      // Like Pi's reload: extensions load again, so the command list may change.
      reloads += 1;
      fs.writeFileSync(
        path.join(process.env.FROSTPI_SESSION_TREE_RESULT_DIR, `${request.requestId}.json`),
        JSON.stringify({ version: 1, requestId: request.requestId, status: "committed", leafId }),
      );
      respond(id);
      return;
    }
    const target = entries.find((entry) => entry.id === request.targetId);
    leafId = target?.message.role === "user" ? target.parentId : request.targetId;
    fs.writeFileSync(
      path.join(process.env.FROSTPI_SESSION_TREE_RESULT_DIR, `${request.requestId}.json`),
      JSON.stringify({ version: 1, requestId: request.requestId, status: "committed", leafId }),
    );
    respond(id);
    return;
  }

  // A follow-up accepted during the held turn stays queued until that turn is
  // stopped. It must not start a second reply merely because its RPC was read.
  if (streaming && command.streamingBehavior) {
    pendingMessages.push(command);
    respond(id);
    return;
  }
  respond(id);
  const userMessage = { role: "user", content: text, timestamp: (sequence + 1) * 1000 };
  event({ type: "agent_start" });
  event({ type: "message_start", message: userMessage });
  event({ type: "message_end", message: userMessage });
  append(userMessage);
  const finish = () => {
    finishHeldTurn = undefined;
    // A "bulk" prompt gets a long reply, to make the session file large. It stays below
    // the 1 MiB RPC frame, which this fake does not split the way Pi does.
    const reply = text.startsWith("bulk") ? `Reply to ${text} ${"x".repeat(700 * 1024)}` : `Reply to ${text}`;
    const assistant = { role: "assistant", stopReason: "stop", timestamp: (sequence + 1) * 1000, content: [{ type: "text", text: reply }] };
    event({ type: "message_start", message: assistant });
    event({ type: "message_end", message: assistant });
    append(assistant);
    event({ type: "agent_end", messages: [], willRetry: false });
    event({ type: "agent_settled" });
  };
  if (text === "hold") finishHeldTurn = finish;
  else finish();
}

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  for (let index = buffer.indexOf("\n"); index >= 0; index = buffer.indexOf("\n")) {
    const line = buffer.slice(0, index).trim();
    buffer = buffer.slice(index + 1);
    if (line) handle(JSON.parse(line));
  }
});
process.on("SIGTERM", () => process.exit(0));
