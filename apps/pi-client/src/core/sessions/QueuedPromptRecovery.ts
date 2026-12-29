import { randomUUID } from "node:crypto";

import type { PiRpcApi, RpcClearQueueResult, RpcImageContent, RpcRemoveQueuedMessageResult, StreamingBehavior } from "@frostime/pi-rpc";

import type { WebviewImageInput } from "../../shared/bridge/webviewToHost.js";
import type { ComposerDraftImageView } from "../../shared/model/composerDraftModel.js";
import type { QueuedPromptRecoveryOutcome, QueuedPromptRecoveryView, QueuedPromptRecoveryWarning } from "../../shared/model/queuedPromptRecoveryModel.js";
import type { AttachmentLimitsView } from "../../shared/model/sessionViewModel.js";
import { normalizeImageAttachments } from "../attachments/normalizeImageAttachment.js";
import type { RuntimeCompatibility } from "../configuration/runtimeCompatibility.js";
import type { ConversationProjection } from "../conversation/ConversationProjection.js";

export interface HeldQueuedPrompt {
  queuedId: string;
  text: string;
  images: WebviewImageInput[];
  streamingBehavior: StreamingBehavior;
}

interface RecoveryOptions {
  api: Pick<PiRpcApi, "clearQueue" | "removeOmpQueuedMessage">;
  runtime: RuntimeCompatibility;
  conversation: ConversationProjection;
  readAvailability(): "ready" | "compacting" | "unavailable";
  getAttachmentLimits(): AttachmentLimitsView;
  onChange(): void;
  held?: () => readonly HeldQueuedPrompt[];
  releaseHeld?: (queuedIds: readonly string[]) => void;
  waitForDrain?: () => Promise<void>;
}

/** One child process's non-aborting recovery, not a second queue or an agent-turn lock. */
export class QueuedPromptRecovery {
  readonly #options: RecoveryOptions;
  readonly #admissions = new Set<Promise<void>>();
  #recovering = false;
  #disposed = false;

  constructor(options: RecoveryOptions) {
    this.#options = options;
  }

  get view(): QueuedPromptRecoveryView {
    if (this.#disposed) return { state: "unavailable", reason: "session-unavailable" };
    if (this.#recovering) return { state: "recovering" };
    const reason = this.#unavailableReason();
    return reason ? { state: "unavailable", reason } : { state: "ready" };
  }

  admitQueuedPrompt(submit: () => Promise<void>): Promise<void> {
    this.#assertCurrent();
    if (this.#recovering) throw new Error("Wait for pending-message recovery before sending another queued message.");
    // Register before starting the RPC, including when submit throws synchronously.
    const admission = Promise.resolve().then(() => {
      this.#assertCurrent();
      return submit();
    });
    this.#admissions.add(admission);
    return admission.finally(() => this.#admissions.delete(admission));
  }

  async recoverAll(): Promise<QueuedPromptRecoveryOutcome> {
    this.#assertAvailable();
    if (this.#recovering) throw new Error("Pending-message recovery is already in progress.");
    this.#recovering = true;
    this.#options.onChange();
    try {
      await this.#options.waitForDrain?.();
      await Promise.allSettled([...this.#admissions]);
      this.#assertAvailable();
      if (this.#allPendingHeld()) return this.#withdrawHeld();
      const { queuedSteers, queuedFollowUps } = this.#options.conversation.read();
      const candidates = [
        ...queuedSteers.map((prompt) => ({ prompt, queue: "steering" as const })),
        ...queuedFollowUps.map((prompt) => ({ prompt, queue: "followUp" as const })),
      ];
      const outcome: QueuedPromptRecoveryOutcome = {
        certainty: this.#options.runtime === "pi" ? "best-effort" : "confirmed",
        content: { text: "", images: [] }, recoveredCount: 0, notRemovedCount: 0, warnings: [],
      };
      if (candidates.length === 0) return outcome;
      this.#options.conversation.beginQueueRecovery();
      if (this.#options.runtime === "pi") {
        let cleared: RpcClearQueueResult;
        try {
          cleared = await this.#options.api.clearQueue();
        } catch {
          this.#assertCurrent();
          throw new Error("Pi did not confirm queue recovery. Some input may already have been removed; do not retry automatically.");
        }
        this.#assertCurrent();
        for (const { prompt } of candidates) this.#options.conversation.removeQueuedPrompt(prompt.id);
        const texts = [...cleared.steering, ...cleared.followUp];
        outcome.content.text = texts.join("\n\n");
        outcome.recoveredCount = texts.length;
        outcome.warnings.push("delivery-uncertain");
        return outcome;
      }

      const texts: string[] = [];
      const warnings = new Set<QueuedPromptRecoveryWarning>();
      for (const { prompt, queue } of candidates) {
        let result: RpcRemoveQueuedMessageResult;
        try {
          result = await this.#options.api.removeOmpQueuedMessage(prompt.text, queue);
        } catch {
          this.#assertCurrent();
          warnings.add("request-failed");
          // Preserve earlier confirmed removals; never retry a text-based mutation.
          outcome.notRemovedCount = candidates.length - outcome.recoveredCount;
          break;
        }
        this.#assertCurrent();
        if (!result.removed) {
          outcome.notRemovedCount += 1;
          warnings.add("not-removed");
          continue;
        }
        this.#options.conversation.removeQueuedPrompt(prompt.id);
        texts.push(prompt.text);
        outcome.recoveredCount += 1;
        if (result.imagesDropped || (prompt.images.length > 0 && !result.images?.length)) warnings.add("images-dropped");
        try {
          const images = this.#draftImages(result.images ?? []);
          if (images.length + outcome.content.images.length > this.#options.getAttachmentLimits().maxImages) {
            warnings.add("images-dropped");
          } else {
            outcome.content.images.push(...images);
          }
        } catch {
          // Removal already happened. Return the text and an explicit partial result.
          warnings.add("images-dropped");
        }
      }
      outcome.content.text = texts.join("\n\n");
      outcome.warnings = [...warnings];
      return outcome;
    } finally {
      this.#recovering = false;
      if (!this.#disposed) this.#options.onChange();
    }
  }

  dispose(): void {
    this.#disposed = true;
  }

  #unavailableReason(): QueuedPromptRecoveryView["reason"] {
    const availability = this.#options.readAvailability();
    if (availability === "unavailable") return "session-unavailable";
    const allHeld = this.#allPendingHeld();
    if (availability === "compacting" && !allHeld) return "compacting";
    const { queuedSteers, queuedFollowUps } = this.#options.conversation.read();
    const imageCount = [...queuedSteers, ...queuedFollowUps].reduce((count, prompt) => count + prompt.images.length, 0);
    if (this.#options.runtime === "pi" && imageCount > 0 && !allHeld) return "images-not-supported";
    if (imageCount > this.#options.getAttachmentLimits().maxImages) return "image-limit";
    return undefined;
  }

  /** True when every pending bubble is still held locally (waiting for manual compaction), never sent to Pi. */
  #allPendingHeld(): boolean {
    const held = this.#options.held?.() ?? [];
    if (held.length === 0) return false;
    const heldIds = new Set(held.map((prompt) => prompt.queuedId));
    const { queuedSteers, queuedFollowUps } = this.#options.conversation.read();
    const pending = [...queuedSteers, ...queuedFollowUps];
    return pending.length > 0 && pending.every((prompt) => heldIds.has(prompt.id));
  }

  #withdrawHeld(): QueuedPromptRecoveryOutcome {
    const held = [...(this.#options.held?.() ?? [])];
    const { maxImageBytes, maxImages } = this.#options.getAttachmentLimits();
    const recoveredImages: ComposerDraftImageView[] = [];
    const texts: string[] = [];
    const removedIds: string[] = [];
    for (const prompt of held) {
      if (!this.#options.conversation.removeQueuedPrompt(prompt.queuedId)) continue;
      removedIds.push(prompt.queuedId);
      if (prompt.text) texts.push(prompt.text);
      for (const image of prompt.images) {
        if (recoveredImages.length >= maxImages) continue;
        recoveredImages.push({
          id: `recovered-${randomUUID()}`,
          name: image.name,
          mimeType: image.mimeType,
          data: image.data,
          size: image.size,
        });
      }
    }
    this.#options.releaseHeld?.(removedIds);
    if (recoveredImages.length > 0) normalizeImageAttachments(recoveredImages, maxImageBytes);
    return {
      certainty: "confirmed",
      content: { text: texts.join("\n\n"), images: recoveredImages },
      recoveredCount: removedIds.length,
      notRemovedCount: 0,
      warnings: [],
    };
  }

  #assertAvailable(): void {
    this.#assertCurrent();
    const reason = this.#unavailableReason();
    if (reason === "compacting") throw new Error("Wait for compaction to finish before recovering pending messages.");
    if (reason === "images-not-supported") throw new Error("Pi cannot return queued images. Pending messages were not changed.");
    if (reason === "image-limit") throw new Error("Pending images exceed the Composer image limit. Pending messages were not changed.");
    if (reason) throw new Error("This session is not available for pending-message recovery.");
  }

  #assertCurrent(): void {
    if (this.#disposed) throw new Error("The session process changed during pending-message recovery.");
  }

  #draftImages(images: RpcImageContent[]): ComposerDraftImageView[] {
    const { maxImageBytes, maxImages } = this.#options.getAttachmentLimits();
    if (images.length > maxImages) throw new Error("Too many recovered images.");
    const inputs = images.map((image, index): ComposerDraftImageView => ({
      id: `recovered-${randomUUID()}`,
      name: `Recovered image ${index + 1}`,
      mimeType: image.mimeType as ComposerDraftImageView["mimeType"],
      data: image.data,
      size: Buffer.byteLength(image.data, "base64"),
    }));
    normalizeImageAttachments(inputs, maxImageBytes);
    return inputs;
  }
}
