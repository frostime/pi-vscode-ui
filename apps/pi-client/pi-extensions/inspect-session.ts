import { rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const INSPECT_SESSION_COMMAND = "frostpi.inspect-session";
export const INSPECT_SESSION_TOKEN_ENV = "FROSTPI_INSPECT_SESSION_TOKEN";
export const INSPECT_SESSION_RESULT_DIR_ENV = "FROSTPI_INSPECT_SESSION_RESULT_DIR";

const MAX_ENCODED_REQUEST_LENGTH = 4_096;
const MAX_RESULT_BYTES = 2 * 1024 * 1024;
const IDENTIFIER_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

type InspectRequest = {
  token: string;
  requestId: string;
};

type RawSourceInfo = {
  path?: string;
  source?: string;
  scope?: string;
};

type RawToolInfo = {
  name: string;
  description?: string;
  parameters?: unknown;
  sourceInfo?: RawSourceInfo;
};

type RawCommandInfo = {
  name: string;
  description?: string;
  source?: string;
  sourceInfo?: RawSourceInfo;
};

type ContextToolSnapshot = {
  name: string;
  active: boolean;
  description: string;
  source: "built-in" | "extension";
  sourcePath?: string;
  parameters?: unknown;
};

type ContextSkillSnapshot = {
  name: string;
  description: string;
  scope?: string;
  path?: string;
};

type ContextSnapshotPayload = {
  capturedAt: number;
  systemPrompt: string | null;
  systemPromptAvailable: boolean;
  promptOrigin: "effective" | "base";
  tools: ContextToolSnapshot[];
  toolsAvailable: boolean;
  skills: ContextSkillSnapshot[];
  skillsAvailable: boolean;
  truncated?: boolean;
};

type InspectSessionResult = {
  version: 1;
  requestId: string;
  status: "committed" | "failed";
  snapshot?: ContextSnapshotPayload;
  error?: string;
};

type EventContext = {
  getSystemPrompt?(): string;
};

type ExtensionApi = {
  on?(event: "session_start" | "agent_start", handler: (_event: unknown, context: EventContext) => void): void;
  registerCommand(
    name: string,
    options: { description: string; handler(args: string, context: EventContext): Promise<void> },
  ): void;
  getAllTools?(): RawToolInfo[];
  getActiveTools?(): string[];
  getCommands?(): RawCommandInfo[];
};

export default function inspectSessionExtension(pi: ExtensionApi): void {
  // Capture the effective prompt at `agent_start`, after all `before_agent_start`
  // hooks have run and Pi has stored the active run's prompt options.
  let lastEffectivePrompt: string | undefined;

  pi.on?.("session_start", () => {
    lastEffectivePrompt = undefined;
  });

  pi.on?.("agent_start", (_event, context) => {
    if (typeof context.getSystemPrompt === "function") {
      lastEffectivePrompt = String(context.getSystemPrompt() ?? "");
    }
  });

  pi.registerCommand(INSPECT_SESSION_COMMAND, {
    description: "FrostPi private read-only session context inspector",
    handler: async (args, context) => {
      const request = decodeRequest(args);
      const token = requiredEnvironment(INSPECT_SESSION_TOKEN_ENV);
      if (request.token !== token) throw new Error("Invalid FrostPi inspect-session token");

      const resultDirectory = requiredEnvironment(INSPECT_SESSION_RESULT_DIR_ENV);
      try {
        const hasGetSystemPrompt = typeof context.getSystemPrompt === "function";
        const systemPromptAvailable = lastEffectivePrompt !== undefined || hasGetSystemPrompt;
        const promptOrigin: ContextSnapshotPayload["promptOrigin"] =
          lastEffectivePrompt !== undefined ? "effective" : "base";
        const systemPrompt = lastEffectivePrompt !== undefined
          ? lastEffectivePrompt
          : hasGetSystemPrompt
            ? String(context.getSystemPrompt!() ?? "")
            : null;

        const toolsAvailable = typeof pi.getAllTools === "function";
        const hasActiveToolList = typeof pi.getActiveTools === "function";
        const activeNames = new Set(
          hasActiveToolList
            ? pi.getActiveTools!().filter((name): name is string => typeof name === "string")
            : [],
        );

        const tools: ContextToolSnapshot[] = toolsAvailable
          ? pi.getAllTools!()
            .filter((tool): tool is RawToolInfo => isRecord(tool) && typeof tool.name === "string" && tool.name.length > 0)
            .map((tool) => {
              const sourcePath = typeof tool.sourceInfo?.path === "string" && tool.sourceInfo.path
                ? tool.sourceInfo.path
                : undefined;
              const rawSource = typeof tool.sourceInfo?.source === "string" ? tool.sourceInfo.source.toLowerCase() : "";
              const isExtension = Boolean(sourcePath) || (rawSource !== "" && rawSource !== "builtin" && rawSource !== "built-in");
              const source: ContextToolSnapshot["source"] = isExtension ? "extension" : "built-in";
              const parameters = safeJsonValue(tool.parameters);
              return {
                name: tool.name,
                active: hasActiveToolList ? activeNames.has(tool.name) : true,
                description: typeof tool.description === "string" ? tool.description : "",
                source,
                ...(sourcePath ? { sourcePath } : {}),
                ...(parameters !== undefined ? { parameters } : {}),
              };
            })
            .sort((left, right) => Number(right.active) - Number(left.active) || left.name.localeCompare(right.name))
          : [];

        const skillsAvailable = typeof pi.getCommands === "function";
        const skills: ContextSkillSnapshot[] = skillsAvailable
          ? pi.getCommands!()
            .filter((command): command is RawCommandInfo => isRecord(command) && command.source === "skill" && typeof command.name === "string" && command.name.length > 0)
            .map((command) => {
              const cleanName = command.name.startsWith("skill:") ? command.name.slice("skill:".length) : command.name;
              const scope = typeof command.sourceInfo?.scope === "string" && command.sourceInfo.scope
                ? command.sourceInfo.scope
                : undefined;
              const path = typeof command.sourceInfo?.path === "string" && command.sourceInfo.path
                ? command.sourceInfo.path
                : undefined;
              return {
                name: cleanName || command.name,
                description: typeof command.description === "string" ? command.description : "",
                ...(scope ? { scope } : {}),
                ...(path ? { path } : {}),
              };
            })
            .sort((left, right) => left.name.localeCompare(right.name))
          : [];

        const body = fitResult({
          version: 1,
          requestId: request.requestId,
          status: "committed",
          snapshot: {
            capturedAt: Date.now(),
            systemPrompt,
            systemPromptAvailable,
            promptOrigin,
            tools,
            toolsAvailable,
            skills,
            skillsAvailable,
          },
        });
        await writeJsonFile(resultDirectory, request.requestId, body);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await writeJsonFile(
          resultDirectory,
          request.requestId,
          JSON.stringify({
            version: 1,
            requestId: request.requestId,
            status: "failed",
            error: message.slice(0, 512),
          } satisfies InspectSessionResult),
        ).catch(() => undefined);
        throw error;
      }
    },
  });
}

function decodeRequest(encoded: string): InspectRequest {
  if (!encoded || encoded.length > MAX_ENCODED_REQUEST_LENGTH || !/^[A-Za-z0-9_-]+$/.test(encoded)) {
    throw new Error("Invalid FrostPi inspect-session request encoding");
  }
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    throw new Error("Invalid FrostPi inspect-session request payload");
  }
  if (
    !isRecord(value)
    || Object.keys(value).some((key) => key !== "token" && key !== "requestId")
    || typeof value.token !== "string"
    || !IDENTIFIER_PATTERN.test(value.requestId as string)
  ) {
    throw new Error("Invalid FrostPi inspect-session request fields");
  }
  return value as InspectRequest;
}

function fitResult(result: InspectSessionResult): string {
  let body = JSON.stringify(result);
  if (Buffer.byteLength(body, "utf8") <= MAX_RESULT_BYTES || !result.snapshot) return body;

  // Drop tool parameter schemas first so the system prompt stays intact when possible.
  const withoutSchemas: InspectSessionResult = {
    ...result,
    snapshot: {
      ...result.snapshot,
      truncated: true,
      tools: result.snapshot.tools.map((tool) => ({
        name: tool.name,
        active: tool.active,
        description: tool.description,
        source: tool.source,
        ...(tool.sourcePath ? { sourcePath: tool.sourcePath } : {}),
      })),
    },
  };
  body = JSON.stringify(withoutSchemas);
  if (Buffer.byteLength(body, "utf8") <= MAX_RESULT_BYTES) return body;

  const snapshot = withoutSchemas.snapshot!;
  if (snapshot.systemPrompt) {
    const emptyBytes = Buffer.byteLength(JSON.stringify({
      ...withoutSchemas,
      snapshot: { ...snapshot, systemPrompt: "" },
    }), "utf8");
    const allowedBytes = Math.max(0, MAX_RESULT_BYTES - emptyBytes - 128);
    let truncatedPrompt = snapshot.systemPrompt;
    while (truncatedPrompt.length > 0 && Buffer.byteLength(JSON.stringify(truncatedPrompt), "utf8") > allowedBytes) {
      truncatedPrompt = truncatedPrompt.slice(0, Math.floor(truncatedPrompt.length * 0.75));
    }
    return JSON.stringify({
      ...withoutSchemas,
      snapshot: { ...snapshot, systemPrompt: truncatedPrompt, truncated: true },
    });
  }

  return JSON.stringify({
    ...withoutSchemas,
    snapshot: { ...snapshot, tools: [], skills: [], truncated: true },
  });
}

async function writeJsonFile(directory: string, requestId: string, body: string): Promise<void> {
  if (Buffer.byteLength(body, "utf8") > MAX_RESULT_BYTES) throw new Error("FrostPi inspect-session result is too large");
  const resultPath = join(directory, `${requestId}.json`);
  const temporaryPath = `${resultPath}.tmp`;
  await writeFile(temporaryPath, body, { encoding: "utf8", mode: 0o600, flag: "wx" });
  await rename(temporaryPath, resultPath);
}

function safeJsonValue(value: unknown): unknown {
  if (value === undefined) return undefined;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return undefined;
  }
}

function requiredEnvironment(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
