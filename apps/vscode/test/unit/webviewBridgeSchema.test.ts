import { describe, expect, it } from "vitest";

import { BRIDGE_VERSION } from "@frostime/pi-client/shared/bridge/bridgeVersion";
import { webviewToHostSchema } from "@frostime/pi-client/shared/bridge/webviewToHost";

describe("Webview bridge validation", () => {
  it("accepts a correlated image prompt", () => {
    const parsed = webviewToHostSchema.safeParse({
      bridgeVersion: BRIDGE_VERSION, type: "sendPrompt", requestId: "request-1", sessionId: "session-1", text: "inspect",
      images: [{ id: "image-1", name: "shot.png", mimeType: "image/png", data: "AA==", size: 1 }], draftRevision: 1, streamingBehavior: "steer",
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects uncorrelated prompt submissions and excessive attachments", () => {
    expect(webviewToHostSchema.safeParse({ bridgeVersion: BRIDGE_VERSION, type: "sendPrompt", sessionId: "s", text: "x", images: [], draftRevision: 0, streamingBehavior: "followUp" }).success).toBe(false);
    const images = Array.from({ length: 13 }, (_, index) => ({ id: String(index), name: `${index}.png`, mimeType: "image/png", data: "AA==", size: 1 }));
    expect(webviewToHostSchema.safeParse({ bridgeVersion: BRIDGE_VERSION, type: "sendPrompt", requestId: "r", sessionId: "s", text: "x", images, draftRevision: 0, streamingBehavior: "followUp" }).success).toBe(false);
    expect(webviewToHostSchema.safeParse({ bridgeVersion: BRIDGE_VERSION, type: "sendPrompt", requestId: "r", sessionId: "s", text: "x", images: [], draftRevision: 0, streamingBehavior: "later" }).success).toBe(false);
  });

  it("accepts local session, panel, draft, history, copy, composer-editor, and correlated message-fork actions", () => {
    expect(webviewToHostSchema.safeParse({ bridgeVersion: BRIDGE_VERSION, type: "resumeSession" }).success).toBe(true);
    expect(webviewToHostSchema.safeParse({
      bridgeVersion: BRIDGE_VERSION,
      type: "openSessionPanel",
      sessionId: "session-1",
      draft: { revision: 2, text: "handoff", images: [] },
    }).success).toBe(true);
    expect(webviewToHostSchema.safeParse({
      bridgeVersion: BRIDGE_VERSION,
      type: "openSessionPanel",
      sessionId: "session-1",
    }).success).toBe(false);
    expect(webviewToHostSchema.safeParse({
      bridgeVersion: BRIDGE_VERSION,
      type: "updateComposerDraft",
      sessionId: "session-1",
      draft: { revision: 3, text: "draft", imageIds: [], addedImages: [] },
    }).success).toBe(true);
    expect(webviewToHostSchema.safeParse({
      bridgeVersion: BRIDGE_VERSION,
      type: "openComposerEditor",
      sessionId: "session-1",
      text: "draft",
    }).success).toBe(true);
    expect(webviewToHostSchema.safeParse({ bridgeVersion: BRIDGE_VERSION, type: "copyText", text: "raw **Markdown**" }).success).toBe(true);
    expect(webviewToHostSchema.safeParse({ bridgeVersion: BRIDGE_VERSION, type: "loadHistory", sessionId: "session-1" }).success).toBe(true);
    expect(webviewToHostSchema.safeParse({ bridgeVersion: BRIDGE_VERSION, type: "cancelFork", sessionId: "session-1" }).success).toBe(true);
    expect(webviewToHostSchema.safeParse({
      bridgeVersion: BRIDGE_VERSION,
      type: "forkMessage",
      requestId: "fork-1",
      sessionId: "session-1",
      entryId: "entry-1",
    }).success).toBe(true);
  });

  it("names a forked message by exactly one of its Pi entry id and its view id", () => {
    const fork = { bridgeVersion: BRIDGE_VERSION, type: "forkMessage", requestId: "fork-1", sessionId: "session-1" };
    expect(webviewToHostSchema.safeParse({ ...fork, messageId: "local-user-1" }).success).toBe(true);
    expect(webviewToHostSchema.safeParse(fork).success).toBe(false);
    expect(webviewToHostSchema.safeParse({ ...fork, entryId: "entry-1", messageId: "local-user-1" }).success).toBe(false);
    expect(webviewToHostSchema.safeParse({ ...fork, messageId: "x".repeat(129) }).success).toBe(false);
  });

  it("accepts bounded Markdown image requests", () => {
    expect(webviewToHostSchema.safeParse({
      bridgeVersion: BRIDGE_VERSION,
      type: "loadMarkdownImage",
      requestId: "image-1",
      sessionId: "session-1",
      source: "./tmp/result.png",
    }).success).toBe(true);
    expect(webviewToHostSchema.safeParse({
      bridgeVersion: BRIDGE_VERSION,
      type: "loadMarkdownImage",
      requestId: "image-1",
      sessionId: "session-1",
      source: "x".repeat(32_769),
    }).success).toBe(false);
  });

  it("accepts the remote Markdown image flag only as an explicit true", () => {
    const request = {
      bridgeVersion: BRIDGE_VERSION,
      type: "loadMarkdownImage",
      requestId: "image-1",
      sessionId: "session-1",
      source: "https://images.example.com/result.png",
    };
    expect(webviewToHostSchema.safeParse({ ...request, remote: true }).success).toBe(true);
    for (const remote of [false, "true", 1, null]) {
      expect(webviewToHostSchema.safeParse({ ...request, remote }).success).toBe(false);
    }
  });

  it("accepts the Session Tab creation action", () => {
    expect(webviewToHostSchema.safeParse({ bridgeVersion: BRIDGE_VERSION, type: "createSessionPanel" }).success).toBe(true);
    expect(webviewToHostSchema.safeParse({ bridgeVersion: BRIDGE_VERSION, type: "createSessionPanel", ephemeral: true }).success).toBe(true);
    expect(webviewToHostSchema.safeParse({ bridgeVersion: BRIDGE_VERSION, type: "createSessionPanel", ephemeral: "true" }).success).toBe(false);
    for (const type of ["stopSession", "deleteSession"]) {
      expect(webviewToHostSchema.safeParse({ bridgeVersion: BRIDGE_VERSION, type, sessionId: "session-1" }).success).toBe(true);
      expect(webviewToHostSchema.safeParse({ bridgeVersion: BRIDGE_VERSION, type }).success).toBe(false);
    }
  });

  it("accepts bounded session-tree actions and rejects malformed fields", () => {
    expect(webviewToHostSchema.safeParse({
      bridgeVersion: BRIDGE_VERSION,
      type: "branchHere",
      sessionId: "session-1",
      entryId: "entry-1",
      hasDraft: true,
    }).success).toBe(true);
    expect(webviewToHostSchema.safeParse({
      bridgeVersion: BRIDGE_VERSION,
      type: "switchBranch",
      sessionId: "session-1",
      branchPointId: "branch-1",
      hasDraft: false,
    }).success).toBe(true);
    expect(webviewToHostSchema.safeParse({
      bridgeVersion: BRIDGE_VERSION,
      type: "switchBranch",
      sessionId: "session-1",
      branchPointId: null,
      hasDraft: false,
    }).success).toBe(true);
    expect(webviewToHostSchema.safeParse({
      bridgeVersion: BRIDGE_VERSION,
      type: "checkPiIntegration",
      sessionId: "session-1",
    }).success).toBe(true);
    expect(webviewToHostSchema.safeParse({
      bridgeVersion: BRIDGE_VERSION,
      type: "inspectSessionContext",
      requestId: "context-1",
      sessionId: "session-1",
    }).success).toBe(true);
    expect(webviewToHostSchema.safeParse({
      bridgeVersion: BRIDGE_VERSION,
      type: "inspectSessionContext",
      requestId: "",
      sessionId: "session-1",
    }).success).toBe(false);
    expect(webviewToHostSchema.safeParse({
      bridgeVersion: BRIDGE_VERSION,
      type: "branchHere",
      sessionId: "session-1",
      entryId: "x".repeat(129),
      hasDraft: true,
    }).success).toBe(false);
    expect(webviewToHostSchema.safeParse({
      bridgeVersion: BRIDGE_VERSION,
      type: "switchBranch",
      sessionId: "session-1",
      branchPointId: "branch-1",
    }).success).toBe(false);
  });

  it("accepts file locations with a line and column", () => {
    expect(webviewToHostSchema.safeParse({
      bridgeVersion: BRIDGE_VERSION,
      type: "openFile",
      path: "src/file.ts",
      line: 42,
      column: 5,
    }).success).toBe(true);
  });

  it("accepts an ordered file line range", () => {
    expect(webviewToHostSchema.safeParse({
      bridgeVersion: BRIDGE_VERSION,
      type: "openFile",
      path: "src/file.ts",
      line: 5,
      endLine: 10,
    }).success).toBe(true);
  });

  it.each([
    { column: 5 },
    { endLine: 10 },
    { line: 10, endLine: 5 },
    { line: 5, column: 2, endLine: 10 },
  ])("rejects an invalid file location: $column $line $endLine", (location) => {
    expect(webviewToHostSchema.safeParse({
      bridgeVersion: BRIDGE_VERSION,
      type: "openFile",
      path: "src/file.ts",
      ...location,
    }).success).toBe(false);
  });

  it("rejects malformed draft revisions and oversized draft text", () => {
    expect(webviewToHostSchema.safeParse({
      bridgeVersion: BRIDGE_VERSION,
      type: "updateComposerDraft",
      sessionId: "session-1",
      draft: { revision: -1, text: "draft", imageIds: [], addedImages: [] },
    }).success).toBe(false);
    expect(webviewToHostSchema.safeParse({
      bridgeVersion: BRIDGE_VERSION,
      type: "updateComposerDraft",
      sessionId: "session-1",
      draft: { revision: 1, text: "x".repeat(2_000_001), imageIds: [], addedImages: [] },
    }).success).toBe(false);
  });

  it("rejects incompatible bridge versions", () => {
    expect(webviewToHostSchema.safeParse({ bridgeVersion: "stale-version", type: "ready" }).success).toBe(false);
  });
});
