import { get } from "svelte/store";

import { BRIDGE_VERSION } from "$shared/bridge/bridgeVersion";
import type { CollectionDelta, ConversationDelta, HostToWebviewMessage } from "$shared/bridge/hostToWebview";
import type { ConversationItemView } from "$shared/model/conversationModel";
import type { ChatTypographyView } from "$shared/model/chatTypography";
import type { SessionViewModel } from "$shared/model/sessionViewModel";

import { clientCapabilities } from "../state/clientCapabilities.svelte";
import { applyComposerSeed } from "../features/composer/composerSeedClient";
import { applyHostDraft, insertDraftText, mergeRecoveredDraftContent, setDraftText } from "../features/composer/composerDraftSync";
import { deliverWorkspaceFileSuggestions } from "../features/composer/fileSuggestionClient";
import { deliverSessionContextResult } from "../features/context-inspector/sessionContextClient";
import { promptSubmissionResult } from "../features/composer/promptSubmissionStore.svelte";
import { claimQueuedPromptRecoveryResult } from "../features/composer/queuedPromptRecoveryStore.svelte";
import { resolveForkResult } from "../features/conversation/forkMessageClient";
import { filePreviewTarget } from "../features/conversation/filePreviewTarget";
import { deliverMarkdownImageResult } from "../features/conversation/markdown/markdownImageClient";
import { composerFocusTick, presentationStore, showToast } from "../state/sessionViewStore.svelte";

export function applyHostMessage(message: HostToWebviewMessage): void {
  if (message.bridgeVersion !== BRIDGE_VERSION) {
    showToast("error", "FrostPi UI and extension host are incompatible. Reload the window.");
    return;
  }
  switch (message.type) {
    case "setChatTypography":
      applyChatTypography(message.typography);
      break;
    case "setContentMaxWidth":
      document.documentElement.style.setProperty("--content-max-width", message.maxWidth);
      break;
    case "snapshot":
      presentationStore.set(message.presentation);
      if (message.presentation.displayedSession && message.draft) {
        applyHostDraft(message.presentation.displayedSession.id, message.draft);
      }
      applyComposerSeed(message.presentation.displayedSession, message.presentation.composerDraftAuthority);
      break;
    case "presentationDelta": {
      let displayedSession: SessionViewModel | null = null;
      presentationStore.update((current) => {
        const incoming = message.presentation.displayedSession;
        const existing = current.displayedSession?.id === incoming?.base.id ? current.displayedSession : null;
        displayedSession = incoming ? {
          ...incoming.base,
          conversationItems: mergeConversation(existing?.conversationItems ?? [], incoming.conversationItems),
        } : null;
        return { ...message.presentation, displayedSession };
      });
      applyComposerSeed(displayedSession, message.presentation.composerDraftAuthority);
      break;
    }
    case "draftReplacement":
      applyHostDraft(message.sessionId, message.draft);
      break;
    case "replaceComposerText":
      setDraftText(message.sessionId, "webview", message.text);
      break;
    case "insertPromptText":
      insertDraftText(message.sessionId, "webview", message.text);
      break;
    case "focusComposer":
      composerFocusTick.update((value) => value + 1);
      break;
    case "promptResult":
      promptSubmissionResult.set(message);
      if (!message.ok && message.error) showToast("error", message.error);
      break;
    case "restoreQueuedPromptsResult": {
      // Validate correlation first: stale or duplicated replies must not touch a draft.
      const claim = claimQueuedPromptRecoveryResult(message);
      if (claim.kind === "ignored") break;
      if (claim.merge) mergeRecoveredDraftContent(claim.sessionId, claim.merge);
      showToast(claim.feedback.level, [claim.feedback.headline, ...claim.feedback.details].join(" "));
      if (claim.focus && get(presentationStore).displayedSession?.id === claim.sessionId) {
        composerFocusTick.update((value) => value + 1);
      }
      break;
    }
    case "showArtifactImage":
    case "showSourcePreview":
      if (get(clientCapabilities).filePreviewOverlay && get(presentationStore).displayedSession?.id === message.sessionId) {
        filePreviewTarget.set(message.type === "showArtifactImage"
          ? { kind: "image", path: message.path, sessionId: message.sessionId }
          : { kind: "text", reference: message.reference, requestId: message.requestId, sessionId: message.sessionId });
      }
      break;
    case "sourcePreviewResult": {
      const target = get(filePreviewTarget);
      if (target?.kind === "text" && target.requestId === message.requestId && target.sessionId === message.sessionId
        && get(presentationStore).displayedSession?.id === message.sessionId) {
        filePreviewTarget.set({ ...target, result: message.result });
      }
      break;
    }
    case "markdownImageResult":
      deliverMarkdownImageResult(message.requestId, message.sessionId, message.result);
      break;
    case "forkResult":
      resolveForkResult(message);
      break;
    case "workspaceFileSuggestions": {
      const mentionSpecials = get(clientCapabilities).editorMentionSpecials;
      deliverWorkspaceFileSuggestions(
        message.requestId,
        message.items,
        message.error,
        mentionSpecials ? message.specials : undefined,
      );
      break;
    }
    case "sessionContextResult":
      deliverSessionContextResult(message.requestId, message.sessionId, message.result);
      break;
    case "toast":
      showToast(message.level, message.message);
      break;
  }
}

function applyChatTypography(typography: ChatTypographyView): void {
  const style = document.documentElement.style;
  setOptionalCssProperty(style, "--frostpi-chat-message-font-family", typography.message.fontFamily);
  style.setProperty("--frostpi-chat-message-font-size", `${typography.message.fontSize}px`);
  setOptionalCssProperty(style, "--frostpi-chat-composer-font-family", typography.composer.fontFamily);
  style.setProperty("--frostpi-chat-composer-font-size", `${typography.composer.fontSize}px`);
}

function setOptionalCssProperty(style: CSSStyleDeclaration, name: string, value: string | undefined): void {
  if (value) style.setProperty(name, value);
  else style.removeProperty(name);
}

/** Unchanged turns and steps keep their objects, so the conversation renders only what changed. */
export function mergeConversation(current: readonly ConversationItemView[], delta: ConversationDelta): ConversationItemView[] {
  const merged = mergeCollection(current, delta);
  if (!delta.turnPatches?.length) return merged;
  const patches = new Map(delta.turnPatches.map((patch) => [patch.turn.id, patch]));
  return merged.map((item) => {
    const patch = patches.get(item.id);
    return patch && item.type === "turn" ? { ...patch.turn, items: mergeCollection(item.items, patch.items) } : item;
  });
}

export function mergeCollection<T extends { id: string }>(current: readonly T[], delta: CollectionDelta<T>): T[] {
  if (delta.mode === "replace") return [...delta.items];
  if (delta.items.length === 0) return [...current];
  const updates = new Map(delta.items.map((item) => [item.id, item]));
  const merged = current.map((item) => updates.get(item.id) ?? item);
  const known = new Set(current.map((item) => item.id));
  for (const item of delta.items) if (!known.has(item.id)) merged.push(item);
  return merged;
}
