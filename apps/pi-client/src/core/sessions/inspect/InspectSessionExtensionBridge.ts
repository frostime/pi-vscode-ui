import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, normalize, resolve } from "node:path";

import type { PiRpcApi, RpcCommandDescriptor } from "@frostime/pi-rpc";

import {
  MAX_SESSION_CONTEXT_RESULT_BYTES,
  type SessionContextSkillView,
  type SessionContextSnapshot,
  type SessionContextToolView,
} from "../../../shared/model/sessionContextModel.js";

const INSPECT_SESSION_COMMAND = "frostpi.inspect-session";
const INSPECT_SESSION_TOKEN_ENV = "FROSTPI_INSPECT_SESSION_TOKEN";
const INSPECT_SESSION_RESULT_DIR_ENV = "FROSTPI_INSPECT_SESSION_RESULT_DIR";

export interface InspectSessionBridgeResult {
  snapshot: SessionContextSnapshot;
  skillsAvailable: boolean;
}

export class InspectSessionExtensionBridge {
  readonly #artifactPath: string;
  readonly #token = randomBytes(32).toString("base64url");
  #resultDirectory: string | null = null;
  #commandName: string | null = null;

  constructor(artifactPath: string) {
    this.#artifactPath = resolve(artifactPath);
  }

  get available(): boolean {
    return this.#commandName !== null;
  }

  get commandName(): string | null {
    return this.#commandName;
  }

  async prepare(): Promise<void> {
    this.#resultDirectory ??= await mkdtemp(join(tmpdir(), "frostpi-inspect-session-"));
  }

  launchArguments(): string[] {
    return ["-e", this.#artifactPath];
  }

  launchEnvironment(): NodeJS.ProcessEnv {
    if (!this.#resultDirectory) throw new Error("Inspect-session extension bridge is not prepared");
    return {
      [INSPECT_SESSION_TOKEN_ENV]: this.#token,
      [INSPECT_SESSION_RESULT_DIR_ENV]: this.#resultDirectory,
    };
  }

  discover(commands: readonly RpcCommandDescriptor[]): RpcCommandDescriptor[] {
    const bundledCommands = commands.filter((command) => this.#matchesSource(command.sourceInfo?.path));
    this.#commandName = bundledCommands.find((command) => command.name === INSPECT_SESSION_COMMAND)?.name
      ?? bundledCommands[0]?.name
      ?? null;
    return commands.filter((command) => !bundledCommands.includes(command));
  }

  async inspectContext(api: PiRpcApi): Promise<InspectSessionBridgeResult> {
    if (!this.#commandName || !this.#resultDirectory) {
      throw new Error("Context inspection is unavailable in this Pi process. Update Pi, restart the session, and check FrostPi diagnostics.");
    }
    const requestId = randomUUID();
    const encoded = Buffer.from(JSON.stringify({ token: this.#token, requestId }), "utf8").toString("base64url");
    let commandError: unknown;
    try {
      await api.executeExtensionCommand(this.#commandName, encoded);
    } catch (error) {
      commandError = error;
    }

    const resultPath = join(this.#resultDirectory, `${requestId}.json`);
    try {
      const result = await this.#readResult(resultPath, requestId).catch((error: unknown) => {
        throw asError(commandError ?? error);
      });
      if (result.status === "failed") {
        throw asError(commandError ?? new Error(result.error || "Pi could not read the current session context."));
      }
      return { snapshot: result.snapshot, skillsAvailable: result.skillsAvailable };
    } finally {
      // System prompts are session content: delete the temporary snapshot file immediately after reading.
      await rm(resultPath, { force: true }).catch(() => undefined);
    }
  }

  async dispose(): Promise<void> {
    const directory = this.#resultDirectory;
    this.#resultDirectory = null;
    this.#commandName = null;
    if (directory) await rm(directory, { recursive: true, force: true });
  }

  async #readResult(
    path: string,
    requestId: string,
  ): Promise<
    | { status: "committed"; snapshot: SessionContextSnapshot; skillsAvailable: boolean }
    | { status: "failed"; error?: string }
  > {
    const body = await readFile(path, "utf8");
    if (Buffer.byteLength(body, "utf8") > MAX_SESSION_CONTEXT_RESULT_BYTES) {
      throw new Error("Session context snapshot exceeded the maximum supported size.");
    }
    const value: unknown = JSON.parse(body);
    if (!isRecord(value) || value.version !== 1 || value.requestId !== requestId) {
      throw new Error("Invalid inspect-session extension result");
    }
    if (value.status === "failed") {
      return { status: "failed", ...(typeof value.error === "string" ? { error: value.error } : {}) };
    }
    if (value.status !== "committed" || !isRecord(value.snapshot)) {
      throw new Error("Invalid inspect-session extension result");
    }
    const raw = value.snapshot;
    if (
      typeof raw.capturedAt !== "number"
      || typeof raw.systemPromptAvailable !== "boolean"
      || (raw.systemPrompt !== null && typeof raw.systemPrompt !== "string")
      || (raw.promptOrigin !== "effective" && raw.promptOrigin !== "base")
      || typeof raw.toolsAvailable !== "boolean"
      || !Array.isArray(raw.tools)
      || !Array.isArray(raw.skills)
    ) {
      throw new Error("Invalid session context snapshot fields");
    }
    const tools: SessionContextToolView[] = raw.tools.map((entry) => {
      if (
        !isRecord(entry)
        || typeof entry.name !== "string"
        || typeof entry.active !== "boolean"
        || typeof entry.description !== "string"
        || (entry.source !== "built-in" && entry.source !== "extension")
      ) {
        throw new Error("Invalid session context tool entry");
      }
      return {
        name: entry.name,
        active: entry.active,
        description: entry.description,
        source: entry.source,
        ...(typeof entry.sourcePath === "string" && entry.sourcePath ? { sourcePath: entry.sourcePath } : {}),
        ...(entry.parameters !== undefined ? { parameters: entry.parameters } : {}),
      };
    });
    const skills: SessionContextSkillView[] = raw.skills.map((entry) => {
      if (!isRecord(entry) || typeof entry.name !== "string" || typeof entry.description !== "string") {
        throw new Error("Invalid session context skill entry");
      }
      return {
        name: entry.name,
        description: entry.description,
        ...(typeof entry.scope === "string" && entry.scope ? { scope: entry.scope } : {}),
        ...(typeof entry.path === "string" && entry.path ? { path: entry.path } : {}),
      };
    });
    const snapshot: SessionContextSnapshot = {
      capturedAt: raw.capturedAt,
      systemPrompt: raw.systemPrompt,
      systemPromptAvailable: raw.systemPromptAvailable,
      promptOrigin: raw.promptOrigin,
      tools,
      toolsAvailable: raw.toolsAvailable,
      skills,
      ...(raw.truncated === true ? { truncated: true } : {}),
    };
    return {
      status: "committed",
      snapshot,
      skillsAvailable: raw.skillsAvailable !== false,
    };
  }

  #matchesSource(sourcePath: string | undefined): boolean {
    if (!sourcePath) return false;
    const expected = comparablePath(this.#artifactPath);
    const actual = comparablePath(sourcePath);
    return actual === expected
      || (basename(actual) === basename(expected) && comparablePath(dirname(actual)) === comparablePath(dirname(expected)));
  }
}

function comparablePath(path: string): string {
  const value = normalize(resolve(path));
  return process.platform === "win32" ? value.toLowerCase() : value;
}

function asError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
