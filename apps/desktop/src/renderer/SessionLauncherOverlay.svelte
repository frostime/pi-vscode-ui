<script lang="ts">
  // [SPEC] Intentionally minimal Desktop launcher: pick a Project to start a regular or
  // temporary Session, or open that Project's Resume flow. Do not add CLI-argument launches,
  // extra menus, or Session settings here; those stay in shared SessionHeader so this picker
  // remains fast and uncluttered.
  import { tick, untrack } from "svelte";
  import type { DesktopProject, DesktopProjectActivity } from "../shared/desktopBridge.js";

  export type LauncherMode = "new" | "resume";

  let {
    mode,
    projects,
    activeProjectId,
    activity = {},
    oncreate,
    onresume,
    onclose,
  }: {
    mode: LauncherMode;
    projects: readonly DesktopProject[];
    activeProjectId: string | null;
    activity?: Record<string, DesktopProjectActivity> | undefined;
    oncreate(projectId: string, ephemeral: boolean): void;
    onresume(projectId: string): void;
    onclose(): void;
  } = $props();

  let currentMode = $state<LauncherMode>("new");
  let ephemeral = $state(false);
  let query = $state("");
  let focusIndex = $state(0);
  let search = $state<HTMLInputElement>();
  let listElement = $state<HTMLDivElement>();

  const filtered = $derived.by(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return projects;
    return projects.filter((project) =>
      project.name.toLowerCase().includes(needle) || project.cwd.toLowerCase().includes(needle));
  });

  const clampedFocus = $derived(filtered.length > 0 ? Math.min(focusIndex, filtered.length - 1) : -1);

  $effect(() => {
    const nextMode = mode;
    untrack(() => {
      currentMode = nextMode;
      query = "";
      const activeIndex = projects.findIndex((project) => project.id === activeProjectId);
      focusIndex = activeIndex >= 0 ? activeIndex : 0;
    });
    void tick().then(() => search?.focus({ preventScroll: true }));
  });

  function preserveFocus(_element: HTMLElement): { destroy(): void } {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    return {
      destroy: () => {
        if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
      },
    };
  }

  function switchMode(next: LauncherMode): void {
    currentMode = next;
    void tick().then(() => search?.focus({ preventScroll: true }));
  }

  function choose(projectId: string): void {
    if (currentMode === "new") oncreate(projectId, ephemeral);
    else onresume(projectId);
  }

  function scrollFocusedIntoView(): void {
    void tick().then(() => {
      listElement?.querySelector<HTMLElement>(".launcher-choice.focused")?.scrollIntoView({ block: "nearest" });
    });
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation();
      onclose();
      return;
    }
    if (!filtered.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const delta = event.key === "ArrowDown" ? 1 : -1;
      focusIndex = (Math.max(0, clampedFocus) + delta + filtered.length) % filtered.length;
      scrollFocusedIntoView();
    } else if (event.key === "Enter" && event.target === search) {
      const target = filtered[clampedFocus];
      if (!target) return;
      event.preventDefault();
      choose(target.id);
    }
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
<div class="launcher-overlay" use:preserveFocus onclick={onclose}>
  <div
    class="launcher-card"
    role="dialog"
    aria-modal="true"
    aria-label={currentMode === "new" ? "New session" : "Resume session"}
    tabindex="-1"
    onclick={(event) => event.stopPropagation()}
    onkeydown={onKeyDown}
  >
    <header class="launcher-top">
      <div class="mode-switch" role="tablist" aria-label="Session action">
        <button
          type="button"
          class="mode-tab"
          class:active={currentMode === "new"}
          role="tab"
          aria-selected={currentMode === "new"}
          onclick={() => switchMode("new")}
        >
          <span class="codicon codicon-add" aria-hidden="true"></span>
          <span>New session</span>
        </button>
        <button
          type="button"
          class="mode-tab"
          class:active={currentMode === "resume"}
          role="tab"
          aria-selected={currentMode === "resume"}
          onclick={() => switchMode("resume")}
        >
          <span class="codicon codicon-history" aria-hidden="true"></span>
          <span>Resume</span>
        </button>
      </div>
      <button type="button" class="icon-button" title="Close (Esc)" aria-label="Close" onclick={onclose}>
        <span class="codicon codicon-close" aria-hidden="true"></span>
      </button>
    </header>

    <div class="launcher-search">
      <span class="codicon codicon-search" aria-hidden="true"></span>
      <input
        bind:this={search}
        bind:value={query}
        oninput={() => (focusIndex = 0)}
        aria-label="Filter projects"
        placeholder={currentMode === "new" ? "Choose a project to start a new session…" : "Choose a project to browse saved sessions…"}
      />
    </div>

    <div class="launcher-choices" role="listbox" aria-label="Projects" bind:this={listElement}>
      {#each filtered as project, index (project.id)}
        {@const openCount = activity[project.id]?.total ?? 0}
        {@const isCurrent = project.id === activeProjectId}
        <button
          type="button"
          class="launcher-choice"
          class:focused={index === clampedFocus}
          role="option"
          aria-selected={index === clampedFocus}
          onmouseenter={() => (focusIndex = index)}
          onclick={() => choose(project.id)}
        >
          <span class="choice-icon" class:current={isCurrent} aria-hidden="true">
            <span class="codicon codicon-folder"></span>
          </span>
          <span class="choice-copy">
            <span class="choice-title">
              <span class="choice-name">{project.name}</span>
              {#if isCurrent}<span class="current-dot" title="Current project" aria-label="Current project"></span>{/if}
            </span>
            <span class="choice-path">{project.cwd}</span>
          </span>
          {#if openCount > 0}
            <span class="choice-count">{openCount} open</span>
          {/if}
        </button>
      {:else}
        <p class="empty">No matching projects.</p>
      {/each}
    </div>

    <footer class="launcher-footer">
      {#if currentMode === "new"}
        <button
          type="button"
          class="ephemeral-toggle"
          class:on={ephemeral}
          role="switch"
          aria-checked={ephemeral}
          onclick={() => (ephemeral = !ephemeral)}
        >
          <span class="toggle-track" aria-hidden="true"></span>
          <span class="codicon codicon-eye-closed" aria-hidden="true"></span>
          <span>Temporary · never saved</span>
        </button>
      {:else}
        <span class="footer-note">Cancelling Resume keeps your current session open</span>
      {/if}
      <span class="footer-keys">↑ ↓ · Enter · Esc</span>
    </footer>
  </div>
</div>

<style>
  .launcher-overlay {
    position: absolute; inset: 0; z-index: 20;
    display: flex; align-items: flex-start; justify-content: center;
    padding: min(10vh, 64px) 18px 18px;
    background: color-mix(in srgb, var(--frost-bg) 58%, transparent);
    backdrop-filter: blur(2px);
    font: var(--font-size-ui) var(--font-ui);
    color: var(--frost-text);
  }
  .launcher-card {
    width: 100%; max-width: 500px; max-height: 100%; min-height: 0;
    display: flex; flex-direction: column; overflow: hidden;
    border: 1px solid var(--frost-border); border-radius: 10px;
    background: var(--frost-surface-raised); box-shadow: var(--frost-shadow);
    animation: launcher-in 150ms ease-out;
  }
  .launcher-card:focus { outline: none; }
  .launcher-top {
    flex: none; display: flex; align-items: center; justify-content: space-between; gap: 10px;
    padding: 10px 12px; border-bottom: 1px solid var(--frost-border-soft);
  }
  .mode-switch {
    display: inline-flex; padding: 2px; border-radius: 7px;
    background: var(--frost-surface); border: 1px solid var(--frost-border-soft);
  }
  .mode-tab {
    display: inline-flex; align-items: center; gap: 5px;
    padding: 4px 10px; border: 0; border-radius: 5px;
    background: transparent; color: var(--frost-muted);
    font-size: var(--font-size-compact); font-weight: 500; cursor: pointer;
    transition: background 110ms ease, color 110ms ease;
  }
  .mode-tab .codicon { font-size: 13px; }
  .mode-tab:hover { color: var(--frost-text); }
  .mode-tab.active {
    background: var(--frost-surface-raised); color: var(--frost-text); font-weight: 600;
    box-shadow: 0 0 0 1px var(--frost-border-soft);
  }
  .launcher-search {
    flex: none; display: flex; align-items: center; gap: 7px;
    margin: 10px 12px 6px; padding: 7px 9px;
    border: 1px solid var(--frost-input-border); border-radius: 5px;
    background: var(--frost-input-bg); color: var(--frost-muted);
  }
  .launcher-search:focus-within { border-color: var(--frost-focus); }
  .launcher-search input {
    width: 100%; min-width: 0; padding: 0; border: 0; background: transparent;
    color: var(--frost-text); font: inherit; font-size: var(--font-size-compact); outline: none;
  }
  .launcher-choices {
    flex: 1 1 auto; min-height: 0; max-height: min(44vh, 320px); overflow-y: auto;
    padding: 2px 8px 8px; display: flex; flex-direction: column; gap: 2px;
  }
  .launcher-choice {
    width: 100%; display: flex; align-items: center; gap: 10px;
    padding: 8px 9px; border: 0; border-radius: 6px; background: transparent;
    color: var(--frost-text); text-align: left; cursor: pointer;
    transition: background 100ms ease;
  }
  .launcher-choice:hover { background: var(--frost-hover); }
  .launcher-choice.focused { background: var(--frost-active); }
  .launcher-choice:focus-visible { outline: 1px solid var(--frost-focus); outline-offset: -1px; }
  .choice-icon {
    flex: none; width: 26px; height: 26px; border-radius: 6px;
    display: grid; place-items: center;
    background: var(--frost-surface); border: 1px solid var(--frost-border-soft);
    color: var(--frost-muted);
  }
  .choice-icon.current { color: var(--frost-link); }
  .choice-icon .codicon { font-size: 14px; }
  .choice-copy { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .choice-title { display: flex; align-items: center; gap: 6px; min-width: 0; }
  .choice-name {
    min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: var(--font-size-compact); font-weight: 500;
  }
  .current-dot { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--frost-link); }
  .choice-path {
    min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-family: var(--font-mono); font-size: calc(var(--font-size-ui) - 3px); color: var(--frost-muted);
  }
  .choice-count { flex: none; font-size: calc(var(--font-size-ui) - 3px); color: var(--frost-muted); white-space: nowrap; }
  .empty { margin: 12px 0; text-align: center; color: var(--frost-muted); font-size: var(--font-size-compact); }
  .launcher-footer {
    flex: none; display: flex; align-items: center; justify-content: space-between; gap: 10px;
    padding: 8px 12px; background: var(--frost-surface); border-top: 1px solid var(--frost-border-soft);
    font-size: calc(var(--font-size-ui) - 2.5px); color: var(--frost-muted);
  }
  .ephemeral-toggle {
    display: inline-flex; align-items: center; gap: 6px; padding: 2px 0;
    border: 0; background: transparent; color: var(--frost-muted); cursor: pointer;
    font-size: calc(var(--font-size-ui) - 2px);
  }
  .ephemeral-toggle:hover, .ephemeral-toggle.on { color: var(--frost-text); }
  .ephemeral-toggle .codicon { font-size: 13px; }
  .toggle-track {
    position: relative; width: 26px; height: 15px; border-radius: 99px;
    background: var(--frost-border); transition: background 120ms ease; flex: none;
  }
  .toggle-track::after {
    content: ""; position: absolute; top: 2px; left: 2px; width: 11px; height: 11px;
    border-radius: 50%; background: var(--frost-surface-raised); transition: transform 120ms ease;
  }
  .ephemeral-toggle.on .toggle-track { background: var(--frost-accent); }
  .ephemeral-toggle.on .toggle-track::after { transform: translateX(11px); background: var(--frost-accent-text); }
  .footer-note { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .footer-keys { flex: none; color: var(--frost-muted); font-size: calc(var(--font-size-ui) - 3px); white-space: nowrap; }
  @keyframes launcher-in { from { opacity: 0; transform: translateY(-3px); } to { opacity: 1; transform: none; } }
  @media (max-width: 600px) {
    .launcher-overlay { padding: 12px; }
    .footer-keys { display: none; }
  }
  @media (prefers-reduced-motion: reduce) { .launcher-card { animation: none; } }
</style>
