import { beforeEach, describe, expect, it, vi } from "vitest";
import * as vscode from "vscode";

const commands = vi.hoisted(() => new Map<string, (...args: unknown[]) => Promise<unknown>>());
vi.mock("vscode", () => ({
  commands: {
    registerCommand: (name: string, handler: (...args: unknown[]) => Promise<unknown>) => {
      commands.set(name, handler);
      return { dispose() {} };
    },
  },
  window: {
    showInputBox: vi.fn(),
    showInformationMessage: vi.fn(),
    showErrorMessage: vi.fn(),
    showWarningMessage: vi.fn(),
  },
}));

import { registerCommands } from "../../src/extension/commands/registerCommands.js";

beforeEach(() => {
  commands.clear();
  vi.clearAllMocks();
  vi.mocked(vscode.window.showInputBox).mockResolvedValue("Renamed session");
});

function register(target: string | null = "target") {
  const registry = {
    sessionView: () => ({ title: "Original title", cwd: "C:/workspace" }),
    rename: vi.fn().mockResolvedValue(undefined),
    stopSession: vi.fn().mockResolvedValue(undefined),
    closeSession: vi.fn().mockResolvedValue(undefined),
    deleteSession: vi.fn().mockResolvedValue(undefined),
  };
  const coordinator = { commandTargetSessionId: vi.fn(() => target) };
  const artifactPreview = { open: vi.fn() };
  registerCommands(
    { subscriptions: [], secrets: {} } as never,
    registry as never,
    {} as never,
    coordinator as never,
    {} as never,
    artifactPreview,
  );
  return { registry, coordinator, artifactPreview };
}

it("opens the VS Code preview from the native context menu for the displayed session", async () => {
  const { artifactPreview } = register();
  const context = { webviewSection: "frostpiFileLink", frostpiArtifactPath: "report.html", frostpiArtifactSessionId: "target" };
  await commands.get("frostpi.previewLink")!(context);
  expect(artifactPreview.open).toHaveBeenCalledExactlyOnceWith("report.html", "C:/workspace");
  await commands.get("frostpi.previewLink")!({ ...context, frostpiArtifactSessionId: "closed" });
  expect(artifactPreview.open).toHaveBeenCalledTimes(1);
});

describe("Session management commands", () => {
  it.each([
    ["frostpi.renameSession", "rename"],
    ["frostpi.stopSession", "stopSession"],
    ["frostpi.closeSession", "closeSession"],
    ["frostpi.deleteSession", "deleteSession"],
  ] as const)("%s uses the common command target", async (name, method) => {
    const { registry, coordinator } = register();

    await commands.get(name)!();

    expect(coordinator.commandTargetSessionId).toHaveBeenCalledOnce();
    expect(registry[method].mock.calls[0]?.[0]).toBe("target");
    // Registry owns confirmation; commands must not add another native dialog.
    expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();
  });

  it("does not close anything when there is no command target", async () => {
    const { registry } = register(null);

    await commands.get("frostpi.closeSession")!();

    expect(registry.closeSession).not.toHaveBeenCalled();
    expect(vscode.window.showInformationMessage).toHaveBeenCalledWith("Open a FrostPi session first.");
  });

  it("reports a refused close through the existing native error message", async () => {
    const { registry } = register();
    registry.closeSession.mockRejectedValue(new Error("Cannot close this session during a Fork."));

    await commands.get("frostpi.closeSession")!();

    expect(vscode.window.showErrorMessage).toHaveBeenCalledWith("Cannot close this session during a Fork.");
  });
});
