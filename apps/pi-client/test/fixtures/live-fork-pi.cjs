#!/usr/bin/env node
// Controlled RPC: every user message has the same timestamp. Entry IDs and the
// selected path, not dates or text, distinguish the initial prompt and steers.
const readline = require("node:readline");
const args = process.argv.slice(2);
const sessionFile = args[args.indexOf("--session") + 1];
const scenario = args[args.indexOf("--live-fork-case") + 1];
const userMessage = (content) => ({ role: "user", content, timestamp: 1 });
const entries = [{ type: "message", id: "base", parentId: null, message: userMessage("Earlier") }];
let leafId = "base";
let streaming = false;
let delivered = 0;
const emit = (event) => process.stdout.write(JSON.stringify(event) + "\n");
const append = (id, message, parentId = leafId) => {
  entries.push({ type: "message", id, parentId, message });
  leafId = id;
};

readline.createInterface({ input: process.stdin }).on("line", (line) => {
  const command = JSON.parse(line);
  const reply = (data) => emit({ type: "response", id: command.id, success: true, data });
  const reject = (error) => emit({ type: "response", id: command.id, success: false, error });
  switch (command.type) {
    case "get_state":
      reply({ model: null, sessionFile, sessionId: "live-fork", thinkingLevel: "off", isStreaming: streaming, isCompacting: false });
      break;
    case "get_entries": {
      const since = entries.findIndex(({ id }) => id === command.since);
      if (command.since !== undefined && since < 0) return reject("Unknown cursor");
      reply({ entries: entries.slice(since + 1), leafId });
      break;
    }
    case "get_commands": reply({ commands: [] }); break;
    case "get_available_models": reply({ models: [{ provider: "fake", id: "model", name: "Fake" }] }); break;
    case "prompt": {
      if (command.message === "reject") return reject("Prompt rejected");
      reply({});
      if (!streaming) {
        streaming = true;
        emit({ type: "agent_start" });
      }
      const message = userMessage(command.message);
      emit({ type: "message_start", message });
      if (scenario === "start-only") break;
      if (scenario === "silent-insert") append("extra", userMessage("Extension"));
      emit({ type: "message_end", message });
      if (scenario !== "not-saved") append(`delivery-${++delivered}`, message, scenario === "branch" ? null : leafId);
      break;
    }
    case "abort":
      streaming = false;
      emit({ type: "agent_settled", aborted: true });
      reply({});
      break;
    default: reply({});
  }
});
