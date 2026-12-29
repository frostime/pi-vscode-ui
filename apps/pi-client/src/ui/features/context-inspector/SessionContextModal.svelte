<script lang="ts">
  import { onMount, tick } from "svelte";
  import type { SessionContextSnapshot, SessionContextToolView } from "$shared/model/sessionContextModel";
  import type { SessionViewModel } from "$shared/model/sessionViewModel";

  import { postToHost } from "../../bridge/hostBridge";
  import { requestSessionContext } from "./sessionContextClient";

  type InspectorTab = "prompt" | "tools" | "skills";

  interface TextSegment {
    text: string;
    match: boolean;
    matchIndex: number;
  }

  let { session, onclose }: { session: SessionViewModel; onclose: () => void } = $props();

  let activeTab = $state<InspectorTab>("prompt");
  let loading = $state(true);
  let error = $state("");
  let snapshot = $state<SessionContextSnapshot | null>(null);
  let query = $state("");
  let matchIndex = $state(0);
  let wrapPrompt = $state(true);
  let onlyActiveTools = $state(false);
  let expandedKeys = $state<Record<string, boolean>>({});
  let copiedKey = $state<string | null>(null);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  let activeRequest: { cancel(): void } | undefined;
  let requestNonce = 0;

  let closeButton = $state<HTMLButtonElement>();
  let promptContainer = $state<HTMLElement>();

  const modelLabel = $derived(session.model ? (session.model.name ?? session.model.id) : "");
  const contextPercent = $derived(
    session.stats?.contextUsage?.percent != null && Number.isFinite(session.stats.contextUsage.percent)
      ? `${Math.round(session.stats.contextUsage.percent)}%`
      : "",
  );
  const subtitle = $derived([modelLabel, contextPercent].filter(Boolean).join(" · "));

  const activeToolCount = $derived(snapshot ? snapshot.tools.filter((tool) => tool.active).length : 0);
  const totalToolCount = $derived(snapshot ? snapshot.tools.length : 0);
  const skillCount = $derived(snapshot ? snapshot.skills.length : 0);

  const promptText = $derived(snapshot?.systemPrompt ?? "");
  const promptLineCount = $derived(promptText ? promptText.split("\n").length : 0);
  const promptSizeKb = $derived((new TextEncoder().encode(promptText).length / 1024).toFixed(1));

  const promptSearch = $derived(buildSearchSegments(promptText, activeTab === "prompt" ? query : ""));
  const currentMatchIndex = $derived(
    promptSearch.matchCount > 0
      ? ((matchIndex % promptSearch.matchCount) + promptSearch.matchCount) % promptSearch.matchCount
      : 0,
  );

  const filteredTools = $derived.by(() => {
    if (!snapshot) return [];
    const needle = query.trim().toLowerCase();
    return snapshot.tools.filter((tool) => {
      if (onlyActiveTools && !tool.active) return false;
      if (!needle) return true;
      return tool.name.toLowerCase().includes(needle)
        || tool.description.toLowerCase().includes(needle)
        || (tool.sourcePath?.toLowerCase().includes(needle) ?? false);
    });
  });

  const filteredSkills = $derived.by(() => {
    if (!snapshot) return [];
    const needle = query.trim().toLowerCase();
    return snapshot.skills.filter((skill) => {
      if (!needle) return true;
      return skill.name.toLowerCase().includes(needle)
        || skill.description.toLowerCase().includes(needle)
        || (skill.path?.toLowerCase().includes(needle) ?? false);
    });
  });

  const footerText = $derived.by(() => {
    if (!snapshot) return "";
    if (activeTab === "prompt") {
      if (!snapshot.systemPromptAvailable) return "System prompt unavailable";
      const originLabel = snapshot.promptOrigin === "effective"
        ? "Effective prompt (last run)"
        : "Base prompt (no run yet; hooks not applied)";
      const suffix = snapshot.truncated ? ` · ${originLabel} · Truncated` : ` · ${originLabel}`;
      return `${promptSizeKb} KB · ${promptLineCount} lines${suffix}`;
    }
    if (activeTab === "tools") {
      if (!snapshot.toolsAvailable) return "Registered tools unavailable";
      return `${activeToolCount} active · ${totalToolCount} registered tools`;
    }
    return `${skillCount} loaded ${skillCount === 1 ? "skill" : "skills"}`;
  });

  onMount(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButton?.focus();
    void loadContext();

    const handleKeydown = (event: KeyboardEvent): void => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        onclose();
      }
    };
    window.addEventListener("keydown", handleKeydown);
    return () => {
      window.removeEventListener("keydown", handleKeydown);
      activeRequest?.cancel();
      if (copyTimer) clearTimeout(copyTimer);
      previouslyFocused?.focus();
    };
  });

  $effect(() => {
    if (activeTab !== "prompt" || promptSearch.matchCount === 0) return;
    const targetIndex = currentMatchIndex;
    void tick().then(() => {
      const mark = promptContainer?.querySelector<HTMLElement>(`mark[data-match-index="${targetIndex}"]`);
      if (mark && typeof mark.scrollIntoView === "function") mark.scrollIntoView({ block: "center" });
    });
  });

  async function loadContext(): Promise<void> {
    activeRequest?.cancel();
    const token = ++requestNonce;
    loading = true;
    error = "";
    const request = requestSessionContext(session.id);
    activeRequest = request;
    const result = await request.promise;
    if (token !== requestNonce) return;
    activeRequest = undefined;
    loading = false;
    if (result.ok) {
      snapshot = result.snapshot;
      error = "";
    } else {
      error = result.error;
    }
  }

  function selectTab(next: InspectorTab): void {
    if (activeTab === next) return;
    activeTab = next;
    query = "";
    matchIndex = 0;
  }

  function toggleExpanded(key: string): void {
    expandedKeys = { ...expandedKeys, [key]: !expandedKeys[key] };
  }

  function copyContent(key: string, text: string): void {
    if (!text) return;
    postToHost({ type: "copyText", text });
    copiedKey = key;
    if (copyTimer) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      if (copiedKey === key) copiedKey = null;
    }, 1_100);
  }

  function formatToolSchema(tool: SessionContextToolView): string {
    return tool.parameters === undefined ? "" : JSON.stringify(tool.parameters, null, 2);
  }

  function closeFromBackdrop(event: MouseEvent): void {
    if (event.target === event.currentTarget) onclose();
  }
</script>

<script lang="ts" module>
  function buildSearchSegments(text: string, rawQuery: string): { segments: TextSegment[]; matchCount: number } {
    const query = rawQuery.trim();
    if (!query || !text) return { segments: text ? [{ text, match: false, matchIndex: -1 }] : [], matchCount: 0 };

    const lowerText = text.toLowerCase();
    const lowerQuery = query.toLowerCase();
    const segments: TextSegment[] = [];
    let cursor = 0;
    let matchCount = 0;

    while (cursor < text.length) {
      const found = lowerText.indexOf(lowerQuery, cursor);
      if (found < 0) {
        segments.push({ text: text.slice(cursor), match: false, matchIndex: -1 });
        break;
      }
      if (found > cursor) {
        segments.push({ text: text.slice(cursor, found), match: false, matchIndex: -1 });
      }
      segments.push({ text: text.slice(found, found + query.length), match: true, matchIndex: matchCount });
      matchCount += 1;
      cursor = found + query.length;
    }
    return { segments, matchCount };
  }
</script>

<div
  class="context-lightbox"
  role="dialog"
  aria-modal="true"
  aria-labelledby="session-context-title"
  tabindex="-1"
  onclick={closeFromBackdrop}
  onkeydown={(event) => event.key === "Escape" && onclose()}
>
  <section class="context-dialog">
    <header class="context-header">
      <div class="context-title-group">
        <h2 id="session-context-title" class="context-title">Session Context</h2>
        {#if subtitle}
          <span class="context-subtitle" title={subtitle}>{subtitle}</span>
        {/if}
      </div>
      <div class="context-head-actions">
        <button
          class="context-icon-btn"
          type="button"
          disabled={loading}
          aria-label="Refresh session context"
          title="Refresh snapshot from Pi"
          onclick={() => void loadContext()}
        >
          <span class="codicon codicon-refresh" class:codicon-modifier-spin={loading} aria-hidden="true"></span>
        </button>
        <button
          bind:this={closeButton}
          class="context-icon-btn"
          type="button"
          aria-label="Close session context"
          title="Close (Esc)"
          onclick={onclose}
        >
          <span class="codicon codicon-close" aria-hidden="true"></span>
        </button>
      </div>
    </header>

    <div class="context-nav">
      <div class="context-tabs" role="tablist" aria-label="Session context sections">
        <button
          class="context-tab"
          class:active={activeTab === "prompt"}
          type="button"
          role="tab"
          aria-selected={activeTab === "prompt"}
          onclick={() => selectTab("prompt")}
        >
          Prompt
        </button>
        <button
          class="context-tab"
          class:active={activeTab === "tools"}
          type="button"
          role="tab"
          aria-selected={activeTab === "tools"}
          onclick={() => selectTab("tools")}
        >
          Tools
          {#if snapshot?.toolsAvailable}
            <span class="context-tab-count">{activeToolCount}/{totalToolCount}</span>
          {/if}
        </button>
        <button
          class="context-tab"
          class:active={activeTab === "skills"}
          type="button"
          role="tab"
          aria-selected={activeTab === "skills"}
          onclick={() => selectTab("skills")}
        >
          Skills
          {#if snapshot}
            <span class="context-tab-count">{skillCount}</span>
          {/if}
        </button>
      </div>

      {#if snapshot && !loading && !error}
        <div class="context-toolbar">
          <div class="context-search">
            <span class="codicon codicon-search" aria-hidden="true"></span>
            <input
              type="search"
              bind:value={query}
              placeholder={activeTab === "prompt" ? "Search prompt…" : activeTab === "tools" ? "Filter tools…" : "Filter skills…"}
              aria-label={activeTab === "prompt" ? "Search system prompt" : activeTab === "tools" ? "Filter tools" : "Filter skills"}
              oninput={() => { matchIndex = 0; }}
            />
            {#if activeTab === "prompt" && query.trim()}
              <span class="context-match-count">
                {promptSearch.matchCount > 0 ? `${currentMatchIndex + 1}/${promptSearch.matchCount}` : "0/0"}
              </span>
            {/if}
          </div>

          {#if activeTab === "prompt"}
            {#if query.trim() && promptSearch.matchCount > 0}
              <button class="context-soft-btn" type="button" aria-label="Previous match" title="Previous match" onclick={() => { matchIndex -= 1; }}>
                <span class="codicon codicon-arrow-up" aria-hidden="true"></span>
              </button>
              <button class="context-soft-btn" type="button" aria-label="Next match" title="Next match" onclick={() => { matchIndex += 1; }}>
                <span class="codicon codicon-arrow-down" aria-hidden="true"></span>
              </button>
            {/if}
            <button class="context-soft-btn" class:active={wrapPrompt} type="button" onclick={() => { wrapPrompt = !wrapPrompt; }}>
              Wrap
            </button>
            {#if snapshot.systemPromptAvailable && promptText}
              <button
                class="context-soft-btn"
                class:copied={copiedKey === "prompt"}
                type="button"
                onclick={() => copyContent("prompt", promptText)}
              >
                <span class="codicon codicon-copy" aria-hidden="true"></span>
                {copiedKey === "prompt" ? "Copied" : "Copy"}
              </button>
            {/if}
          {:else if activeTab === "tools" && snapshot.toolsAvailable}
            <button
              class="context-soft-btn"
              class:active={onlyActiveTools}
              type="button"
              onclick={() => { onlyActiveTools = !onlyActiveTools; }}
            >
              Active only
            </button>
          {/if}
        </div>
      {/if}
    </div>

    <div class="context-body" aria-busy={loading}>
      {#if loading && !snapshot}
        <div class="context-state" role="status" aria-live="polite">
          <span class="codicon codicon-loading codicon-modifier-spin" aria-hidden="true"></span>
          <strong>Reading session context…</strong>
          <p>Fetching Pi's current system prompt, registered tools, and loaded skills.</p>
        </div>
      {:else if error}
        <div class="context-state" role="status" aria-live="polite">
          <strong>Context unavailable</strong>
          <p>{error}</p>
          <button class="context-retry-btn" type="button" onclick={() => void loadContext()}>Try again</button>
        </div>
      {:else if snapshot}
        {#if activeTab === "prompt"}
          {#if !snapshot.systemPromptAvailable}
            <div class="context-state">
              <strong>System prompt unavailable</strong>
              <p>This Pi version does not expose <code>getSystemPrompt()</code> to extensions.</p>
            </div>
          {:else if !promptText}
            <div class="context-state">
              <strong>No system prompt</strong>
              <p>Pi has an empty system prompt for this session.</p>
            </div>
          {:else}
            <pre class="context-prompt-pre" class:nowrap={!wrapPrompt} bind:this={promptContainer}>{#each promptSearch.segments as segment, index (index)}{#if segment.match}<mark data-match-index={segment.matchIndex} class:current={segment.matchIndex === currentMatchIndex}>{segment.text}</mark>{:else}{segment.text}{/if}{/each}</pre>
          {/if}
        {:else if activeTab === "tools"}
          {#if !snapshot.toolsAvailable}
            <div class="context-state">
              <strong>Tool list unavailable</strong>
              <p>This Pi version does not expose <code>getAllTools()</code> to extensions.</p>
            </div>
          {:else if filteredTools.length === 0}
            <div class="context-empty">
              {query.trim() ? `No tools match "${query.trim()}".` : onlyActiveTools ? "No active tools in this session." : "No tools registered in this session."}
            </div>
          {:else}
            <div class="context-card-list">
              {#each filteredTools as tool (tool.name)}
                {@const key = `tool:${tool.name}`}
                {@const isExpanded = Boolean(expandedKeys[key])}
                {@const schemaText = formatToolSchema(tool)}
                <article class="context-card" class:inactive={!tool.active} class:expanded={isExpanded}>
                  <button
                    class="context-card-btn"
                    type="button"
                    aria-expanded={isExpanded}
                    onclick={() => toggleExpanded(key)}
                  >
                    <div class="context-card-head">
                      <span class="context-state-dot" class:active={tool.active} aria-hidden="true"></span>
                      <span class="context-card-name">{tool.name}</span>
                      <span class="context-card-meta">
                        <span class="context-meta-pill" class:on={tool.active}>{tool.active ? "active" : "inactive"}</span>
                        <span class="context-meta-pill" class:ext={tool.source === "extension"}>{tool.source}</span>
                      </span>
                    </div>
                    {#if tool.description}
                      <div class="context-card-desc">{tool.description}</div>
                    {/if}
                  </button>
                  {#if isExpanded}
                    <div class="context-card-detail">
                      <div class="context-detail-row">
                        <span>{tool.sourcePath ?? "Pi built-in tool"}</span>
                        {#if schemaText}
                          <button
                            class="context-soft-btn"
                            class:copied={copiedKey === key}
                            type="button"
                            onclick={() => copyContent(key, schemaText)}
                          >
                            <span class="codicon codicon-copy" aria-hidden="true"></span>
                            {copiedKey === key ? "Copied" : "Schema"}
                          </button>
                        {/if}
                      </div>
                      {#if schemaText}
                        <pre class="context-schema-pre">{schemaText}</pre>
                      {/if}
                    </div>
                  {/if}
                </article>
              {/each}
            </div>
          {/if}
        {:else}
          {#if filteredSkills.length === 0}
            <div class="context-empty">
              {query.trim() ? `No skills match "${query.trim()}".` : "No skills loaded for this session."}
            </div>
          {:else}
            <div class="context-card-list">
              {#each filteredSkills as skill (`${skill.name}:${skill.path ?? ""}`)}
                {@const key = `skill:${skill.name}:${skill.path ?? ""}`}
                {@const isExpanded = Boolean(expandedKeys[key])}
                <article class="context-card" class:expanded={isExpanded}>
                  <button
                    class="context-card-btn"
                    type="button"
                    aria-expanded={isExpanded}
                    onclick={() => toggleExpanded(key)}
                  >
                    <div class="context-card-head">
                      <span class="context-state-dot skill" aria-hidden="true"></span>
                      <span class="context-card-name">{skill.name}</span>
                      {#if skill.scope}
                        <span class="context-card-meta">
                          <span class="context-meta-pill">{skill.scope}</span>
                        </span>
                      {/if}
                    </div>
                    {#if skill.description}
                      <div class="context-card-desc">{skill.description}</div>
                    {/if}
                  </button>
                  {#if isExpanded}
                    <div class="context-card-detail">
                      <div class="context-detail-row">
                        <span>{skill.path ?? "Loaded skill"}</span>
                        {#if skill.path}
                          <button
                            class="context-soft-btn"
                            class:copied={copiedKey === key}
                            type="button"
                            onclick={() => copyContent(key, skill.path!)}
                          >
                            <span class="codicon codicon-copy" aria-hidden="true"></span>
                            {copiedKey === key ? "Copied" : "Path"}
                          </button>
                        {/if}
                      </div>
                    </div>
                  {/if}
                </article>
              {/each}
            </div>
          {/if}
        {/if}
      {/if}
    </div>

    <footer class="context-footer">
      <span>{footerText}</span>
      <span class="context-esc-hint">Esc to close</span>
    </footer>
  </section>
</div>

<style>
  .context-lightbox {
    position: fixed;
    z-index: 100;
    inset: 0;
    display: grid;
    place-items: center;
    padding: 16px;
    background: color-mix(in srgb, var(--frost-bg-alt) 68%, rgba(0, 0, 0, .55));
    backdrop-filter: blur(4px);
  }
  .context-dialog {
    width: min(740px, 100%);
    height: min(640px, 100%);
    min-width: 0;
    min-height: 0;
    display: grid;
    grid-template-rows: auto auto minmax(0, 1fr) auto;
    background: var(--frost-surface-raised);
    border: 1px solid var(--frost-border);
    border-radius: var(--radius-md);
    box-shadow: var(--frost-shadow);
    overflow: hidden;
  }
  .context-header {
    padding: 7px 8px 5px 12px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .context-title-group {
    min-width: 0;
    display: flex;
    align-items: baseline;
    gap: 7px;
  }
  .context-title {
    margin: 0;
    font-size: var(--font-size-compact);
    font-weight: 600;
    color: var(--frost-text);
    white-space: nowrap;
  }
  .context-subtitle {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: calc(var(--font-size-ui) - 2.5px);
    font-family: var(--font-mono);
    color: var(--frost-muted);
  }
  .context-head-actions {
    display: flex;
    align-items: center;
    gap: 2px;
    flex: none;
  }
  .context-icon-btn {
    width: 22px;
    height: 22px;
    padding: 0;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--frost-muted);
    display: inline-grid;
    place-items: center;
    cursor: pointer;
  }
  .context-icon-btn:hover:not(:disabled) { background: var(--frost-hover); color: var(--frost-text); }
  .context-icon-btn:disabled { opacity: .45; cursor: default; }
  .context-icon-btn :global(.codicon) { font-size: 13px; }

  .context-nav {
    padding: 0 10px 0 12px;
    min-height: 30px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px 10px;
    border-bottom: 1px solid var(--frost-border-soft);
  }
  .context-tabs {
    display: inline-flex;
    align-items: center;
    gap: 2px;
  }
  .context-tab {
    border: 0;
    border-bottom: 1.5px solid transparent;
    background: transparent;
    color: var(--frost-muted);
    padding: 5px 7px 6px;
    margin-bottom: -1px;
    font: inherit;
    font-size: var(--font-size-detail);
    font-weight: 500;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    white-space: nowrap;
  }
  .context-tab:hover { color: var(--frost-text); }
  .context-tab.active { color: var(--frost-text); border-bottom-color: var(--frost-link); }
  .context-tab-count {
    font-family: var(--font-mono);
    font-size: calc(var(--font-size-ui) - 3px);
    color: var(--frost-faint);
    font-variant-numeric: tabular-nums;
  }
  .context-tab.active .context-tab-count { color: var(--frost-link); }

  .context-toolbar {
    flex: 1 1 140px;
    min-width: 0;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
    padding: 3px 0 4px;
  }
  .context-search {
    flex: 1 1 100px;
    max-width: 210px;
    min-width: 0;
    height: 22px;
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 0 6px;
    border-radius: 4px;
    background: var(--frost-input-bg);
    border: 1px solid var(--frost-input-border);
    color: var(--frost-muted);
  }
  .context-search:focus-within { border-color: var(--frost-focus); }
  .context-search :global(.codicon) { font-size: 12px; flex: none; }
  .context-search input {
    width: 100%;
    min-width: 0;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--frost-text);
    font: inherit;
    font-size: var(--font-size-detail);
  }
  .context-search input::placeholder { color: var(--frost-faint); }
  .context-match-count {
    font-family: var(--font-mono);
    font-size: calc(var(--font-size-ui) - 3px);
    color: var(--frost-muted);
    white-space: nowrap;
  }
  .context-soft-btn {
    height: 22px;
    border: 0;
    background: transparent;
    color: var(--frost-muted);
    padding: 0 6px;
    border-radius: 4px;
    font: inherit;
    font-size: calc(var(--font-size-ui) - 2.5px);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 3px;
    white-space: nowrap;
  }
  .context-soft-btn :global(.codicon) { font-size: 12px; }
  .context-soft-btn:hover { background: var(--frost-hover); color: var(--frost-text); }
  .context-soft-btn.active { background: var(--frost-active); color: var(--frost-text); }
  .context-soft-btn.copied { color: var(--frost-success); }

  .context-body {
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
    background: var(--frost-bg);
    scrollbar-color: var(--frost-scrollbar) transparent;
  }
  .context-prompt-pre {
    margin: 0;
    padding: 14px 16px 24px;
    font-family: var(--font-mono);
    font-size: var(--font-size-compact);
    line-height: 1.65;
    color: var(--frost-text);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    user-select: text;
  }
  .context-prompt-pre.nowrap { white-space: pre; overflow-x: auto; }
  .context-prompt-pre mark {
    background: color-mix(in srgb, var(--frost-warning) 34%, transparent);
    color: inherit;
    border-radius: 2px;
  }
  .context-prompt-pre mark.current {
    background: color-mix(in srgb, var(--frost-link) 42%, transparent);
    outline: 1px solid var(--frost-link);
  }

  .context-card-list {
    padding: 10px 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 7px;
  }
  .context-card {
    border: 1px solid var(--frost-border-soft);
    border-radius: var(--radius-sm);
    background: var(--frost-surface);
    overflow: hidden;
    transition: border-color 120ms ease;
  }
  .context-card:hover { border-color: var(--frost-border); }
  .context-card.expanded { border-color: color-mix(in srgb, var(--frost-link) 42%, var(--frost-border)); }
  .context-card.inactive { opacity: .66; }

  .context-card-btn {
    width: 100%;
    border: 0;
    background: transparent;
    color: inherit;
    padding: 8px 11px;
    text-align: left;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 4px;
    font: inherit;
  }
  .context-card-head {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
  }
  .context-state-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--frost-faint);
    flex: none;
  }
  .context-state-dot.active { background: var(--frost-success); }
  .context-state-dot.skill { background: var(--frost-link); }
  .context-card-name {
    font-family: var(--font-mono);
    font-size: var(--font-size-compact);
    font-weight: 600;
    color: var(--frost-text);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .context-card-meta {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    flex: none;
  }
  .context-meta-pill {
    font-family: var(--font-mono);
    font-size: calc(var(--font-size-ui) - 3.5px);
    line-height: 1.35;
    padding: 1px 5px;
    border-radius: 3px;
    background: var(--frost-code-bg);
    color: var(--frost-muted);
    border: 1px solid var(--frost-border-soft);
  }
  .context-meta-pill.on { color: var(--frost-success); }
  .context-meta-pill.ext { color: var(--frost-link); }
  .context-card-desc {
    font-size: calc(var(--font-size-ui) - 1.5px);
    color: var(--frost-muted);
    line-height: 1.45;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .context-card.expanded .context-card-desc {
    -webkit-line-clamp: unset;
    line-clamp: unset;
    color: var(--frost-text);
  }
  .context-card-detail {
    padding: 8px 11px 10px;
    border-top: 1px solid var(--frost-border-soft);
    background: color-mix(in srgb, var(--frost-bg) 70%, var(--frost-surface));
  }
  .context-detail-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 6px;
    font-family: var(--font-mono);
    font-size: calc(var(--font-size-ui) - 2.5px);
    color: var(--frost-muted);
    overflow-wrap: anywhere;
  }
  .context-detail-row:last-child { margin-bottom: 0; }
  .context-schema-pre {
    margin: 0;
    padding: 8px 10px;
    border-radius: 5px;
    background: var(--frost-code-bg);
    border: 1px solid var(--frost-border-soft);
    font-family: var(--font-mono);
    font-size: calc(var(--font-size-ui) - 2.5px);
    line-height: 1.5;
    color: var(--frost-text);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    max-height: 190px;
    overflow-y: auto;
  }

  .context-state {
    height: 100%;
    padding: 28px 18px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    gap: 7px;
    color: var(--frost-muted);
  }
  .context-state :global(.codicon) { font-size: 18px; color: var(--frost-link); }
  .context-state strong { color: var(--frost-text); font-size: var(--font-size-compact); }
  .context-state p { margin: 0; max-width: 340px; font-size: var(--font-size-detail); line-height: 1.5; }
  .context-retry-btn {
    margin-top: 4px;
    padding: 4px 10px;
    border: 1px solid var(--frost-border);
    border-radius: 5px;
    background: var(--frost-secondary-bg);
    color: var(--frost-text);
    font: inherit;
    font-size: var(--font-size-detail);
    cursor: pointer;
  }
  .context-retry-btn:hover { background: var(--frost-secondary-hover); }
  .context-empty { padding: 28px 14px; text-align: center; color: var(--frost-muted); font-size: var(--font-size-compact); }

  .context-footer {
    padding: 6px 12px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    border-top: 1px solid var(--frost-border-soft);
    background: var(--frost-surface-raised);
    color: var(--frost-faint);
    font-size: calc(var(--font-size-ui) - 2.5px);
    font-family: var(--font-mono);
  }

  @media (max-width: 420px) {
    .context-lightbox { padding: 8px; }
    .context-toolbar { justify-content: flex-start; }
    .context-search { max-width: none; }
  }
  @media (max-width: 320px) {
    .context-lightbox { padding: 6px; }
    .context-subtitle { display: none; }
    .context-nav { padding: 0 8px; gap: 4px; }
    .context-tab { padding: 4px 5px 5px; font-size: calc(var(--font-size-ui) - 2.5px); gap: 3px; }
    .context-card-list { padding: 8px; }
    .context-prompt-pre { padding: 10px 11px; font-size: var(--font-size-detail); }
    .context-esc-hint { display: none; }
  }
</style>
