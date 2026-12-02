import { randomUUID } from "node:crypto";
import type {
  AgentActivityView,
  AgentTurnItemView,
  AgentTurnStatus,
  AgentTurnView,
  ConversationItemView,
  CustomMessageView,
  ImageAttachmentView,
} from "../../shared/model/conversationModel.js";
import type { ToolCallView } from "../../shared/model/toolCallModel.js";
import { createToolView } from "./messageAssembler.js";

/** A Pi-provided clue used only to correlate live and persisted representations. */
export type MessageCorrelationKey = `id:${string}` | `timestamp:${number}`;

export type AssistantMessageSource =
  | {
      kind: "live";
      correlationKey: MessageCorrelationKey;
      fallbackViewMessageId: string;
    }
  | {
      kind: "persisted";
      entryId: string;
      correlationKey?: MessageCorrelationKey;
      fallbackViewMessageId: string;
    };

export type CompactionSource =
  | {
      kind: "live";
      firstKeptEntryId: string;
      fallbackViewId: string;
    }
  | {
      kind: "persisted";
      entryId: string;
      firstKeptEntryId: string;
      fallbackViewId: string;
    };

export interface PersistedOwnershipPreflight {
  assistantSources: readonly Extract<AssistantMessageSource, { kind: "persisted" }>[];
  compactionSources: readonly Extract<CompactionSource, { kind: "persisted" }>[];
  customSources: readonly { entryId: string; customType: string }[];
}

export type PlacementConflict = {
  kind: "conflict";
  reason:
    | "assistant-correlation-ambiguous"
    | "compaction-correlation-ambiguous"
    | "custom-message-order-mismatch";
};

export type AssistantPlacementResult =
  | { kind: "placed"; viewMessageId: string }
  | { kind: "ignored-persisted-owner"; viewMessageId: string }
  | PlacementConflict;

export type CompactionPlacementResult =
  | { kind: "placed"; viewId: string }
  | { kind: "ignored-persisted-owner"; viewId: string }
  | PlacementConflict;

export interface AssistantPlacement {
  turnId: string;
  source: AssistantMessageSource;
  buildActivities(viewMessageId: string): AgentActivityView[];
}

export interface CompactionPlacement {
  turnId?: string | undefined;
  source: CompactionSource;
  buildItem(viewId: string): Extract<AgentTurnItemView | ConversationItemView, { type: "compaction" }>;
}

export interface CustomMessagePlacement {
  turnId?: string | undefined;
  source:
    | { kind: "live" }
    | { kind: "entry-appended" | "persisted"; entryId: string };
  customType: string;
  fallbackViewId: string;
  buildItem?: (viewId: string) => CustomMessageView;
}

export interface ToolPlacementUpdate {
  source: { kind: "live" } | { kind: "persisted"; entryId: string };
  fallbackTurnId?: string | undefined;
  toolCallId: string;
  name: string;
  args: Record<string, unknown>;
  status: ToolCallView["status"];
  output?: string;
  images?: ImageAttachmentView[];
  diff?: string;
  isError: boolean;
  startedAt?: number;
  endedAt?: number;
  /** Pi's own measured execution time; see `ToolCallBase.durationMs`. */
  durationMs?: number;
  timestamp: number;
}

interface ItemLocation {
  turnId: string | undefined;
  itemId: string;
}

function isRunningToolActivity(
  item: AgentTurnItemView,
): item is Extract<AgentTurnItemView, { type: "tool" }> {
  return item.type === "tool" && item.tool.status === "running";
}

interface AssistantOwner {
  viewMessageId: string;
  locations: ItemLocation[];
  persistedEntryId?: string;
}

interface ToolOwner {
  location: ItemLocation;
  persistedEntryId?: string;
}

interface CompactionOwner {
  viewId: string;
  location?: ItemLocation;
  persistedEntryId?: string;
}

interface LiveCustomMessage {
  customType: string;
  location?: ItemLocation;
}

/**
 * Owns the single ordered conversation result and every message/tool location.
 * ConversationProjection decides lifecycle and visual-turn grouping.
 */
export class ConversationItemStore {
  #items: ConversationItemView[] = [];
  readonly #liveAssistants = new Map<MessageCorrelationKey, AssistantOwner>();
  readonly #persistedAssistants = new Map<string, AssistantOwner>();
  readonly #persistedAssistantKeys = new Map<MessageCorrelationKey, Set<string>>();
  readonly #toolItems = new Map<string, ToolOwner>();
  readonly #toolImages = new Map<string, ImageAttachmentView[]>();
  #imageSequence = 0;
  readonly #imageGeneration = randomUUID();
  readonly #liveCompactions = new Map<string, CompactionOwner>();
  readonly #persistedCompactions = new Map<string, CompactionOwner>();
  readonly #persistedCompactionKeys = new Map<string, Set<string>>();
  readonly #liveCustomMessages: LiveCustomMessage[] = [];
  readonly #entryAppendedCustomMessages = new Map<string, LiveCustomMessage>();

  read(): readonly ConversationItemView[] {
    return this.#items;
  }

  reset(): void {
    this.#items = [];
    this.#liveAssistants.clear();
    this.#persistedAssistants.clear();
    this.#persistedAssistantKeys.clear();
    this.#toolItems.clear();
    this.#toolImages.clear();
    this.#liveCompactions.clear();
    this.#persistedCompactions.clear();
    this.#persistedCompactionKeys.clear();
    this.#liveCustomMessages.length = 0;
    this.#entryAppendedCustomMessages.clear();
  }

  hasPersistedAssistantOwnership(correlationKey: MessageCorrelationKey): boolean {
    return (this.#persistedAssistantKeys.get(correlationKey)?.size ?? 0) > 0;
  }

  hasLiveCustomMessages(): boolean {
    return this.#liveCustomMessages.length > 0 || this.#entryAppendedCustomMessages.size > 0;
  }

  toolImage(toolCallId: string, imageId: string): ImageAttachmentView | undefined {
    const owner = this.#toolItems.get(toolCallId);
    const current = owner ? this.turnItem(owner.location.turnId, owner.location.itemId) : undefined;
    if (current?.type !== "tool" || current.tool.state !== "bound"
      || !current.tool.images?.some((image) => image.id === imageId)) return undefined;
    return this.#toolImages.get(toolCallId)?.find((image) => image.id === imageId);
  }

  hasTool(toolCallId: string): boolean {
    return this.#toolItems.has(toolCallId);
  }

  finalizeUnresolvedTools(): void {
    let changed = false;
    const finalizedItems = this.#items.map((item) => {
      if (item.type !== "turn" || !item.items.some(isRunningToolActivity)) return item;
      changed = true;
      return {
        ...item,
        items: item.items.map((turnItem) => isRunningToolActivity(turnItem)
          ? { ...turnItem, tool: { ...turnItem.tool, status: "cancelled" as const, isError: false } }
          : turnItem),
      };
    });
    if (changed) this.#items = finalizedItems;
  }

  /** Detects ambiguous live adoption before any public item is mutated. */
  preflightPersistedOwnership(input: PersistedOwnershipPreflight): PlacementConflict | undefined {
    const assistantCounts = countByKey(input.assistantSources, (source) => source.correlationKey);
    for (const [key, count] of assistantCounts) {
      const liveOwner = this.#liveAssistants.get(key);
      if (count > 1 && liveOwner && liveOwner.persistedEntryId === undefined) {
        return { kind: "conflict", reason: "assistant-correlation-ambiguous" };
      }
    }

    const compactionCounts = countByKey(input.compactionSources, (source) => source.firstKeptEntryId);
    for (const [key, count] of compactionCounts) {
      const liveOwner = this.#liveCompactions.get(key);
      if (count > 1 && liveOwner && liveOwner.persistedEntryId === undefined) {
        return { kind: "conflict", reason: "compaction-correlation-ambiguous" };
      }
    }
    let customDeliveryIndex = 0;
    for (const source of input.customSources) {
      if (this.#entryAppendedCustomMessages.has(source.entryId)) continue;
      const live = this.#liveCustomMessages[customDeliveryIndex++];
      if (live && live.customType !== source.customType) {
        return { kind: "conflict", reason: "custom-message-order-mismatch" };
      }
    }
    return undefined;
  }

  placeAssistant(input: AssistantPlacement): AssistantPlacementResult {
    const source = input.source;
    if (source.kind === "live") {
      const persistedIds = this.#persistedAssistantKeys.get(source.correlationKey);
      if (persistedIds && persistedIds.size > 0) {
        const owner = this.#persistedAssistants.get(persistedIds.values().next().value as string);
        return { kind: "ignored-persisted-owner", viewMessageId: owner?.viewMessageId ?? source.fallbackViewMessageId };
      }
      const owner = this.#liveAssistants.get(source.correlationKey) ?? {
        viewMessageId: source.fallbackViewMessageId,
        locations: [],
      };
      this.#liveAssistants.set(source.correlationKey, owner);
      this.#publishAssistant(owner, input.turnId, input.buildActivities(owner.viewMessageId));
      return { kind: "placed", viewMessageId: owner.viewMessageId };
    }

    const existing = this.#persistedAssistants.get(source.entryId);
    if (existing) {
      this.#publishAssistant(
        existing,
        input.turnId,
        this.#preserveToolExecutionState(input.buildActivities(existing.viewMessageId)),
      );
      return { kind: "placed", viewMessageId: existing.viewMessageId };
    }

    const correlatedPersistedIds = source.correlationKey
      ? this.#persistedAssistantKeys.get(source.correlationKey)
      : undefined;
    const liveOwner = source.correlationKey && (!correlatedPersistedIds || correlatedPersistedIds.size === 0)
      ? this.#liveAssistants.get(source.correlationKey)
      : undefined;
    const owner: AssistantOwner = liveOwner ?? {
      viewMessageId: source.fallbackViewMessageId,
      locations: [],
    };
    owner.persistedEntryId = source.entryId;
    this.#persistedAssistants.set(source.entryId, owner);
    if (source.correlationKey) {
      addSetValue(this.#persistedAssistantKeys, source.correlationKey, source.entryId);
      if (liveOwner) this.#liveAssistants.set(source.correlationKey, owner);
    }
    this.#publishAssistant(
      owner,
      input.turnId,
      this.#preserveToolExecutionState(input.buildActivities(owner.viewMessageId)),
    );
    return { kind: "placed", viewMessageId: owner.viewMessageId };
  }

  upsertTool(input: ToolPlacementUpdate): void {
    const owner = this.#toolItems.get(input.toolCallId);
    if (input.source.kind === "live" && owner?.persistedEntryId) return;
    const location = owner?.location;
    const turnId = location?.turnId ?? input.fallbackTurnId;
    if (!turnId) return;
    const current = location ? this.turnItem(turnId, location.itemId) : undefined;
    const currentTool = current?.type === "tool" && current.tool.state === "bound" ? current.tool : undefined;
    const args = Object.keys(input.args).length > 0 ? input.args : currentTool?.args ?? {};
    const created = createToolView(
      input.toolCallId,
      input.name || currentTool?.name || "tool",
      args,
      input.startedAt ?? currentTool?.startedAt ?? input.timestamp,
    );
    const recognized = {
      ...currentTool?.recognized,
      ...created.recognized,
      ...(input.diff !== undefined ? { diff: input.diff } : {}),
    };
    const previousImages = this.#toolImages.get(input.toolCallId);
    const unchanged = input.images && previousImages && input.images.length === previousImages.length
      && input.images.every((image, index) => {
        const previous = previousImages[index]!;
        return image.dataUrl === previous.dataUrl && image.name === previous.name
          && image.mimeType === previous.mimeType && image.size === previous.size;
      });
    const images = unchanged ? previousImages : input.images?.map((image) => ({
      ...image, id: `${this.#imageGeneration}-${++this.#imageSequence}`,
    }));
    if (images?.length) this.#toolImages.set(input.toolCallId, images);
    else if (images) this.#toolImages.delete(input.toolCallId);
    const tool: ToolCallView = {
      ...created,
      ...currentTool,
      startedAt: input.startedAt ?? currentTool?.startedAt ?? created.startedAt,
      name: input.name || currentTool?.name || created.name,
      args,
      status: input.status,
      isError: input.isError,
      ...(input.output !== undefined ? { output: input.output } : currentTool?.output !== undefined ? { output: currentTool.output } : {}),
      ...(images ? { images: images.map((image) => ({ id: image.id, name: image.name, mimeType: image.mimeType, size: image.size })) } : {}),
      ...(Object.keys(recognized).length > 0 ? { recognized } : {}),
      ...(input.endedAt !== undefined ? { endedAt: input.endedAt } : currentTool?.endedAt !== undefined ? { endedAt: currentTool.endedAt } : {}),
      ...(input.durationMs !== undefined ? { durationMs: input.durationMs } : currentTool?.durationMs !== undefined ? { durationMs: currentTool.durationMs } : {}),
    };
    const activity: AgentActivityView = {
      id: location?.itemId ?? `tool-${input.toolCallId}`,
      type: "tool",
      tool,
      timestamp: current?.type === "tool" ? current.timestamp : tool.startedAt,
    };
    this.upsertTurnItem(turnId, activity);
    // Persisted tool-result content is authoritative; subsequent live tool
    // events are ignored by the guard at the start of this method.
    this.#toolItems.set(input.toolCallId, {
      location: { turnId, itemId: activity.id },
      ...(input.source.kind === "persisted"
        ? { persistedEntryId: input.source.entryId }
        : owner?.persistedEntryId ? { persistedEntryId: owner.persistedEntryId } : {}),
    });
  }

  placeCompaction(input: CompactionPlacement): CompactionPlacementResult {
    const source = input.source;
    if (source.kind === "live") {
      const persistedIds = this.#persistedCompactionKeys.get(source.firstKeptEntryId);
      if (persistedIds && persistedIds.size > 0) {
        const owner = this.#persistedCompactions.get(persistedIds.values().next().value as string);
        return { kind: "ignored-persisted-owner", viewId: owner?.viewId ?? source.fallbackViewId };
      }
      const owner = this.#liveCompactions.get(source.firstKeptEntryId) ?? { viewId: source.fallbackViewId };
      this.#liveCompactions.set(source.firstKeptEntryId, owner);
      this.#publishOwnedAnnotation(owner, input.turnId, input.buildItem(owner.viewId));
      return { kind: "placed", viewId: owner.viewId };
    }

    const existing = this.#persistedCompactions.get(source.entryId);
    if (existing) {
      this.#publishOwnedAnnotation(existing, input.turnId, input.buildItem(existing.viewId));
      return { kind: "placed", viewId: existing.viewId };
    }
    const correlatedPersistedIds = this.#persistedCompactionKeys.get(source.firstKeptEntryId);
    const liveOwner = (!correlatedPersistedIds || correlatedPersistedIds.size === 0)
      ? this.#liveCompactions.get(source.firstKeptEntryId)
      : undefined;
    const owner: CompactionOwner = liveOwner ?? { viewId: source.fallbackViewId };
    owner.persistedEntryId = source.entryId;
    this.#persistedCompactions.set(source.entryId, owner);
    addSetValue(this.#persistedCompactionKeys, source.firstKeptEntryId, source.entryId);
    if (liveOwner) this.#liveCompactions.set(source.firstKeptEntryId, owner);
    this.#publishOwnedAnnotation(owner, input.turnId, input.buildItem(owner.viewId));
    return { kind: "placed", viewId: owner.viewId };
  }

  placeCustomMessage(input: CustomMessagePlacement): void {
    // Boundary drafts emit entry_appended with an entry ID, not message_end.
    // Adopt those by entry ID; only ordinary deliveries participate in FIFO.
    // Pi's persisted timestamp differs from sendMessage time, and hidden
    // deliveries still reserve a slot so they cannot steal a visible owner.
    const source = input.source;
    const entryOwner = source.kind === "live" ? undefined : this.#entryAppendedCustomMessages.get(source.entryId);
    const liveOwner = source.kind === "persisted" && !entryOwner ? this.#liveCustomMessages[0] : undefined;
    const owner: LiveCustomMessage = entryOwner ?? liveOwner ?? { customType: input.customType };
    const item = input.buildItem?.(owner.location?.itemId ?? input.fallbackViewId);
    if (source.kind === "persisted") {
      if (entryOwner) this.#entryAppendedCustomMessages.delete(source.entryId);
      else this.#liveCustomMessages.shift();
    } else if (source.kind === "entry-appended") {
      this.#entryAppendedCustomMessages.set(source.entryId, owner);
    }
    if (item) this.#publishOwnedAnnotation(owner, input.turnId, item);
    else if (owner.location) this.#removeAt(owner.location);
    if (source.kind === "live") this.#liveCustomMessages.push(owner);
  }

  appendItem(item: ConversationItemView): void {
    this.#items = [...this.#items, item];
  }

  removeTopLevelItem(itemId: string): void {
    this.#items = this.#items.filter((item) => item.id !== itemId);
  }

  mapItems(mapper: (item: ConversationItemView) => ConversationItemView): void {
    this.#items = this.#items.map(mapper);
  }

  findTurn(turnId: string): AgentTurnView | undefined {
    const item = this.#items.find((candidate) => candidate.id === turnId);
    return item?.type === "turn" ? item : undefined;
  }

  turn(turnId: string): AgentTurnView {
    const turn = this.findTurn(turnId);
    if (!turn) throw new Error(`Unknown projected turn: ${turnId}`);
    return turn;
  }

  replaceTurn(next: AgentTurnView): void {
    this.#items = this.#items.map((item) => item.id === next.id ? next : item);
  }

  replaceTurnAtEnd(next: AgentTurnView): void {
    this.#items = [...this.#items.filter((item) => item.id !== next.id), next];
  }

  upsertTurnItem(turnId: string, item: AgentTurnItemView): void {
    const turn = this.turn(turnId);
    const itemIndex = turn.items.findIndex((current) => current.id === item.id);
    const items = [...turn.items];
    if (itemIndex === -1) items.push(item);
    else items[itemIndex] = item;
    this.replaceTurn({ ...turn, items });
  }

  setTurnStatus(turnId: string, status: AgentTurnStatus, endedAt?: number): void {
    const turn = this.turn(turnId);
    if (turn.status === status && (endedAt === undefined || turn.endedAt === endedAt)) return;
    this.replaceTurn({ ...turn, status, ...(endedAt === undefined ? {} : { endedAt }) });
  }

  turnItem(turnId: string | undefined, itemId: string): AgentTurnItemView | undefined {
    return turnId ? this.findTurn(turnId)?.items.find((item) => item.id === itemId) : undefined;
  }

  conversationItems(): AgentTurnItemView[] {
    return this.#items.flatMap((item) => item.type === "turn" ? item.items : [item]);
  }

  #preserveToolExecutionState(activities: AgentActivityView[]): AgentActivityView[] {
    return activities.map((activity) => {
      if (activity.type !== "tool" || activity.tool.state !== "bound") return activity;
      const owner = this.#toolItems.get(activity.tool.id);
      const current = owner ? this.turnItem(owner.location.turnId, owner.location.itemId) : undefined;
      if (current?.type !== "tool" || current.tool.state !== "bound") return activity;
      return {
        ...activity,
        tool: {
          ...activity.tool,
          status: current.tool.status,
          isError: current.tool.isError,
          startedAt: current.tool.startedAt,
          ...(current.tool.output !== undefined ? { output: current.tool.output } : {}),
          ...(current.tool.images !== undefined ? { images: current.tool.images } : {}),
          ...(current.tool.endedAt !== undefined ? { endedAt: current.tool.endedAt } : {}),
          ...(current.tool.durationMs !== undefined ? { durationMs: current.tool.durationMs } : {}),
        },
      };
    });
  }

  #publishAssistant(owner: AssistantOwner, turnId: string, activities: AgentActivityView[]): void {
    const staysInTurn = owner.locations.length > 0
      && owner.locations.every((location) => location.turnId === turnId);
    if (staysInTurn) {
      this.#replaceAssistantInTurn(owner, turnId, activities);
      return;
    }

    for (const location of owner.locations) {
      this.#removeOwnedAssistantLocation(location, activities);
    }
    const targetTurn = this.turn(turnId);
    this.replaceTurn({ ...targetTurn, items: [...targetTurn.items, ...activities] });
    this.#recordAssistantLocations(owner, turnId, activities);
  }

  /** Same-turn streaming updates preserve notices observed between message parts. */
  #replaceAssistantInTurn(owner: AssistantOwner, turnId: string, activities: AgentActivityView[]): void {
    const previousIds = new Set(owner.locations.map((location) => location.itemId));
    const replacements = new Map(activities.map((activity) => [activity.id, activity]));
    const turn = this.turn(turnId);
    const items = turn.items.flatMap((item) => {
      const replacement = replacements.get(item.id);
      if (replacement) return [replacement];
      return previousIds.has(item.id) ? [] : [item];
    });
    for (const [activityIndex, activity] of activities.entries()) {
      if (items.some((item) => item.id === activity.id)) continue;
      const nextId = activities.slice(activityIndex + 1).find((candidate) => items.some((item) => item.id === candidate.id))?.id;
      const insertionIndex = nextId ? items.findIndex((item) => item.id === nextId) : items.length;
      items.splice(insertionIndex, 0, activity);
    }
    for (const location of owner.locations) {
      for (const [toolCallId, toolOwner] of this.#toolItems) {
        if (sameLocation(toolOwner.location, location)
          && !activities.some((activity) => activity.type === "tool" && activity.tool.state === "bound" && activity.tool.id === toolCallId)) {
          this.#toolItems.delete(toolCallId);
          this.#toolImages.delete(toolCallId);
        }
      }
    }
    this.replaceTurn({ ...turn, items });
    this.#recordAssistantLocations(owner, turnId, activities);
  }

  #removeOwnedAssistantLocation(location: ItemLocation, activities: AgentActivityView[]): void {
    this.#removeAt(location);
    for (const [toolCallId, toolOwner] of this.#toolItems) {
      if (sameLocation(toolOwner.location, location)
        && !activities.some((activity) => activity.type === "tool" && activity.tool.state === "bound" && activity.tool.id === toolCallId)) {
        this.#toolItems.delete(toolCallId);
        this.#toolImages.delete(toolCallId);
      }
    }
  }

  #recordAssistantLocations(owner: AssistantOwner, turnId: string, activities: AgentActivityView[]): void {
    owner.locations = activities.map((activity) => ({ turnId, itemId: activity.id }));
    for (const activity of activities) {
      if (activity.type === "tool" && activity.tool.state === "bound") {
        this.#toolItems.set(activity.tool.id, { ...this.#toolItems.get(activity.tool.id), location: { turnId, itemId: activity.id } });
      }
    }
  }

  #publishOwnedAnnotation(
    owner: { location?: ItemLocation },
    turnId: string | undefined,
    item: Extract<AgentTurnItemView | ConversationItemView, { type: "compaction" | "customMessage" }>,
  ): void {
    const existingIndex = owner.location?.turnId === turnId
      ? turnId
        ? this.turn(turnId).items.findIndex((candidate) => candidate.id === owner.location?.itemId)
        : this.#items.findIndex((candidate) => candidate.id === owner.location?.itemId)
      : -1;
    if (owner.location) this.#removeAt(owner.location);
    if (turnId) {
      const turn = this.turn(turnId);
      const items = [...turn.items];
      items.splice(existingIndex < 0 ? items.length : existingIndex, 0, item);
      this.replaceTurn({ ...turn, items });
    } else {
      const items = [...this.#items];
      items.splice(existingIndex < 0 ? items.length : existingIndex, 0, item);
      this.#items = items;
    }
    owner.location = { turnId, itemId: item.id };
  }

  #removeAt(location: ItemLocation): void {
    if (location.turnId) {
      const turn = this.findTurn(location.turnId);
      if (turn) this.replaceTurn({ ...turn, items: turn.items.filter((item) => item.id !== location.itemId) });
      return;
    }
    this.#items = this.#items.filter((item) => item.id !== location.itemId);
  }
}

function countByKey<T, K>(values: readonly T[], keyOf: (value: T) => K | undefined): Map<K, number> {
  const counts = new Map<K, number>();
  for (const value of values) {
    const key = keyOf(value);
    if (key === undefined) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

function addSetValue<K, V>(map: Map<K, Set<V>>, key: K, value: V): void {
  const values = map.get(key) ?? new Set<V>();
  values.add(value);
  map.set(key, values);
}

function sameLocation(left: ItemLocation, right: ItemLocation): boolean {
  return left.turnId === right.turnId && left.itemId === right.itemId;
}
