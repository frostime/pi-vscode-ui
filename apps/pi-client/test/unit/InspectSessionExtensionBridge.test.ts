import { access, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { PiRpcApi, RpcCommandDescriptor } from "@frostime/pi-rpc";
import { afterEach, describe, expect, it } from "vitest";

import { InspectSessionExtensionBridge } from "../../src/core/sessions/inspect/InspectSessionExtensionBridge.js";

const bridges: InspectSessionExtensionBridge[] = [];

afterEach(async () => {
  await Promise.all(bridges.splice(0).map((bridge) => bridge.dispose()));
});

describe("InspectSessionExtensionBridge", () => {
  it("hides its bundled command from user completions, validates correlated snapshots, and deletes temp files immediately", async () => {
    const directory = await mkdtemp(join(tmpdir(), "frostpi-inspect-bridge-test-"));
    const artifactPath = join(directory, "inspect-session.js");
    const bridge = new InspectSessionExtensionBridge(artifactPath);
    bridges.push(bridge);
    await bridge.prepare();

    const environment = bridge.launchEnvironment();
    const visible = bridge.discover([
      command("frostpi.inspect-session", join(directory, "user-extension.js")),
      command("frostpi.inspect-session:1", artifactPath),
      command("visible", join(directory, "visible.js")),
    ]);

    expect(bridge.launchArguments()).toEqual(["-e", artifactPath]);
    expect(visible.map((item) => item.name)).toEqual(["frostpi.inspect-session", "visible"]);
    expect(bridge.available).toBe(true);
    expect(bridge.commandName).toBe("frostpi.inspect-session:1");

    let writtenPath = "";
    const api = {
      executeExtensionCommand: async (name: string, encoded: string) => {
        expect(name).toBe("frostpi.inspect-session:1");
        const request = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as {
          token: string;
          requestId: string;
        };
        expect(request.token).toBe(environment.FROSTPI_INSPECT_SESSION_TOKEN);
        writtenPath = join(environment.FROSTPI_INSPECT_SESSION_RESULT_DIR!, `${request.requestId}.json`);
        await writeFile(
          writtenPath,
          JSON.stringify({
            version: 1,
            requestId: request.requestId,
            status: "committed",
            snapshot: {
              capturedAt: 123,
              systemPrompt: "Effective prompt",
              systemPromptAvailable: true,
              promptOrigin: "effective",
              toolsAvailable: true,
              skillsAvailable: true,
              tools: [{ name: "read", active: true, description: "Read files", source: "built-in" }],
              skills: [{ name: "dual-maintenance", description: "Guide", scope: "project", path: "/skills/dual/SKILL.md" }],
            },
          }),
        );
      },
    };

    await expect(bridge.inspectContext(api as PiRpcApi)).resolves.toEqual({
      skillsAvailable: true,
      snapshot: {
        capturedAt: 123,
        systemPrompt: "Effective prompt",
        systemPromptAvailable: true,
        promptOrigin: "effective",
        toolsAvailable: true,
        tools: [{ name: "read", active: true, description: "Read files", source: "built-in" }],
        skills: [{ name: "dual-maintenance", description: "Guide", scope: "project", path: "/skills/dual/SKILL.md" }],
      },
    });
    await expect(access(writtenPath)).rejects.toThrow();

    const resultDirectory = environment.FROSTPI_INSPECT_SESSION_RESULT_DIR!;
    await bridge.dispose();
    await expect(access(resultDirectory)).rejects.toThrow();
  });
});

function command(name: string, path: string): RpcCommandDescriptor {
  return {
    name,
    source: "extension",
    sourceInfo: { path, source: "local", scope: "temporary", origin: "top-level" },
  };
}
