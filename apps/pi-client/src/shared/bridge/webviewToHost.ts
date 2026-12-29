import { z } from "zod";

import {
  MAX_QUESTION_COUNT,
  MAX_QUESTION_OPTIONS,
  type QuestionDraftSubmission,
} from "../question-tool/questionToolProtocol.js";
import { BRIDGE_VERSION } from "./bridgeVersion.js";

const MAX_IMAGE_BYTES = 50 * 1024 * 1024;
const MAX_ENCODED_IMAGE_CHARS = Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 8;

const imageSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(255),
  mimeType: z.enum(["image/png", "image/jpeg", "image/webp"]),
  data: z.string().min(1).max(MAX_ENCODED_IMAGE_CHARS),
  size: z.number().int().nonnegative().max(MAX_IMAGE_BYTES),
});

const questionDraftSubmissionSchema: z.ZodType<QuestionDraftSubmission> = z.object({
  answers: z.array(z.object({
    id: z.string().min(1).max(128),
    value: z.string().min(1).max(32_768),
    label: z.string().min(1).max(32_768),
    wasCustom: z.boolean(),
    index: z.number().int().min(1).max(MAX_QUESTION_OPTIONS).optional(),
  })).min(1).max(MAX_QUESTION_COUNT),
  extraNote: z.string().max(64 * 1024).optional(),
});

const openFileSchema = z.object({
  type: z.literal("openFile"),
  path: z.string().min(1).max(32_768),
  line: z.number().int().positive().optional(),
  column: z.number().int().positive().optional(),
  endLine: z.number().int().positive().optional(),
}).superRefine((message, context) => {
  if (message.column !== undefined && message.line === undefined) {
    context.addIssue({ code: "custom", message: "column requires line", path: ["column"] });
  }
  if (message.endLine !== undefined && message.line === undefined) {
    context.addIssue({ code: "custom", message: "endLine requires line", path: ["endLine"] });
  }
  if (message.endLine !== undefined && message.line !== undefined && message.endLine < message.line) {
    context.addIssue({ code: "custom", message: "endLine must not precede line", path: ["endLine"] });
  }
  if (message.endLine !== undefined && message.column !== undefined) {
    context.addIssue({ code: "custom", message: "line ranges cannot include a column", path: ["column"] });
  }
});

const usageActionSchemas = [
  z.object({ type: z.literal("listUsageProviders"), requestId: z.string().min(1).max(128) }),
  z.object({ type: z.literal("queryProviderUsage"), requestId: z.string().min(1).max(128), scope: z.string().min(1).max(128) }),
  z.object({ type: z.literal("cancelProviderUsage"), requestId: z.string().min(1).max(128) }),
] as const;

/**
 * A Fork names its user message by Pi entry id, or by view message id when the message
 * belongs to a running turn and the conversation has no entry id for it yet.
 */
const forkMessageSchema = z.object({
  type: z.literal("forkMessage"),
  requestId: z.string().min(1).max(128),
  sessionId: z.string().min(1).max(128),
  entryId: z.string().min(1).max(128).optional(),
  messageId: z.string().min(1).max(128).optional(),
}).superRefine((message, context) => {
  if ((message.entryId === undefined) === (message.messageId === undefined)) {
    context.addIssue({ code: "custom", message: "Fork needs exactly one of entryId and messageId", path: ["entryId"] });
  }
});

const payloadSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("loadToolImage"),
    requestId: z.string().min(1).max(128),
    sessionId: z.string().min(1).max(128),
    toolCallId: z.string().min(1),
    imageId: z.string().min(1).max(128),
  }),
  z.object({ type: z.literal("ready") }),
  ...usageActionSchemas,
  z.object({ type: z.literal("openFolder") }),
  z.object({ type: z.literal("createSession"), ephemeral: z.boolean().optional() }),
  z.object({ type: z.literal("createSessionWithArguments") }),
  z.object({ type: z.literal("resumeSession") }),
  // A new Session that opens in its own editor tab; from a Session Tab it joins that tab's group.
  z.object({ type: z.literal("createSessionPanel"), ephemeral: z.boolean().optional() }),
  z.object({
    type: z.literal("openSessionPanel"),
    sessionId: z.string().min(1).max(128),
    draft: z.object({
      revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
      text: z.string().max(2_000_000),
      images: z.array(imageSchema).max(12),
    }),
  }),
  z.object({ type: z.literal("revealSessionPanel"), sessionId: z.string().min(1).max(128) }),
  z.object({
    type: z.literal("updateComposerDraft"),
    sessionId: z.string().min(1).max(128),
    draft: z.object({
      revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
      text: z.string().max(2_000_000),
      imageIds: z.array(z.string().min(1).max(128)).max(12),
      addedImages: z.array(imageSchema).max(12),
    }),
  }),
  z.object({
    type: z.literal("openComposerEditor"),
    sessionId: z.string().min(1).max(128),
    text: z.string().max(2_000_000),
  }),
  z.object({ type: z.literal("activateSession"), sessionId: z.string().min(1).max(128) }),
  z.object({ type: z.literal("closeSession"), sessionId: z.string().min(1).max(128) }),
  // Stop keeps the Session listed; delete also removes Pi's session file.
  z.object({ type: z.literal("stopSession"), sessionId: z.string().min(1).max(128) }),
  z.object({ type: z.literal("deleteSession"), sessionId: z.string().min(1).max(128) }),
  z.object({ type: z.literal("renameSession"), sessionId: z.string().min(1).max(128), name: z.string().max(160) }),
  z.object({ type: z.literal("copyText"), text: z.string().min(1).max(2_000_000) }),
  z.object({
    type: z.literal("loadMarkdownImage"),
    requestId: z.string().min(1).max(128),
    sessionId: z.string().min(1).max(128),
    source: z.string().min(1).max(32_768),
    // Present only for the user's explicit `Load image` action on an HTTPS source.
    remote: z.literal(true).optional(),
  }),
  z.object({
    type: z.literal("sendPrompt"),
    requestId: z.string().min(1).max(128),
    sessionId: z.string().min(1).max(128),
    text: z.string().max(2_000_000),
    images: z.array(imageSchema).max(12),
    draftRevision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    streamingBehavior: z.enum(["steer", "followUp"]),
  }),
  z.object({
    type: z.literal("restoreQueuedPrompts"),
    requestId: z.string().min(1).max(128),
    sessionId: z.string().min(1).max(128),
    draftImageCount: z.number().int().min(0).max(12),
  }),
  z.object({ type: z.literal("abort"), sessionId: z.string().min(1).max(128) }),
  z.object({ type: z.literal("cancelFork"), sessionId: z.string().min(1).max(128) }),
  z.object({
    type: z.literal("branchHere"),
    sessionId: z.string().min(1).max(128),
    entryId: z.string().min(1).max(128),
    hasDraft: z.boolean(),
  }),
  z.object({
    type: z.literal("switchBranch"),
    sessionId: z.string().min(1).max(128),
    branchPointId: z.string().min(1).max(128).nullable(),
    hasDraft: z.boolean(),
  }),
  forkMessageSchema,
  z.object({
    type: z.literal("setModel"),
    sessionId: z.string().min(1).max(128),
    provider: z.string().min(1).max(256),
    modelId: z.string().min(1).max(512),
  }),
  z.object({
    type: z.literal("setThinkingLevel"),
    sessionId: z.string().min(1).max(128),
    level: z.enum(["off", "minimal", "low", "medium", "high", "xhigh", "max"]),
  }),
  z.object({
    type: z.literal("respondExtensionUi"),
    sessionId: z.string().min(1).max(128),
    requestId: z.string().min(1).max(256),
    response: z.union([
      z.object({ value: z.string().max(2_000_000) }),
      z.object({ confirmed: z.boolean() }),
      z.object({ cancelled: z.literal(true) }),
    ]),
  }),
  z.object({
    type: z.literal("respondQuestion"),
    sessionId: z.string().min(1).max(128),
    requestId: z.string().min(1).max(256),
    response: z.union([questionDraftSubmissionSchema, z.object({ cancelled: z.literal(true) })]),
  }),
  z.object({ type: z.literal("addSelection") }),
  z.object({ type: z.literal("addCurrentFile") }),
  openFileSchema,
  z.object({ type: z.literal("openDiff"), path: z.string().min(1).max(32_768) }),
  z.object({ type: z.literal("openExternal"), url: z.string().url().max(2_048) }),
  z.object({ type: z.literal("refreshCommands"), sessionId: z.string().min(1).max(128) }),
  z.object({ type: z.literal("checkPiIntegration"), sessionId: z.string().min(1).max(128) }),
  z.object({ type: z.literal("refreshModels"), sessionId: z.string().min(1).max(128) }),
  z.object({ type: z.literal("loadHistory"), sessionId: z.string().min(1).max(128) }),
  z.object({ type: z.literal("inspectSessionContext"), requestId: z.string().min(1).max(128), sessionId: z.string().min(1).max(128) }),
  z.object({ type: z.literal("searchWorkspaceFiles"), requestId: z.string().min(1).max(128), sessionId: z.string().min(1).max(128), query: z.string().max(1_024), limit: z.number().int().min(1).max(50) }),
  z.object({ type: z.literal("openSettings") }),
  z.object({ type: z.literal("openProxySettings") }),
  z.object({ type: z.literal("restartSession"), sessionId: z.string().min(1).max(128) }),
  z.object({ type: z.literal("configureExecutable") }),
  z.object({ type: z.literal("exportDiagnostics") }),
  z.object({ type: z.literal("retryStart"), sessionId: z.string().min(1).max(128).optional() }),
]);

const usageActionKeys = new Map<string, readonly string[]>(
  usageActionSchemas.map((schema) => [schema.shape.type.value, ["bridgeVersion", ...Object.keys(schema.shape)]]),
);

export const webviewToHostSchema = z.preprocess((raw, context) => {
  if (typeof raw === "object" && raw !== null && "type" in raw && typeof raw.type === "string") {
    const allowed = usageActionKeys.get(raw.type);
    if (allowed && Object.keys(raw).some((key) => !allowed.includes(key))) {
      context.addIssue({ code: "custom", message: "Unexpected provider usage request fields." });
    }
  }
  return raw;
}, z.intersection(
  z.object({ bridgeVersion: z.literal(BRIDGE_VERSION) }),
  payloadSchema,
));

export type WebviewToHostMessage = z.infer<typeof webviewToHostSchema>;
export type WebviewToHostPayload = z.infer<typeof payloadSchema>;
export type WebviewImageInput = z.infer<typeof imageSchema>;
