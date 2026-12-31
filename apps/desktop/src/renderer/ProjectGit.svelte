<script lang="ts">
  import { onMount } from "svelte";
  import { changeGroups, type GitFailure, type GitStatus, type ProjectWorktree, type WorktreeStatus } from "../shared/desktopGitStatus.js";

  let { projectId, projectName, detail, onopen, onclose }: {
    projectId: string;
    projectName: string;
    detail: boolean;
    onopen: () => void;
    onclose: () => void;
  } = $props();

  const messages = {
    "not-repository": "Not a Git working tree",
    "no-git": "Git is not installed or not on PATH",
    timeout: "Git status timed out",
    "too-large": "Git status is too large to display",
    unavailable: "Git status unavailable",
  };
  const lineHint = "Net tracked lines vs HEAD · excludes untracked files";
  const submoduleHint = "Submodule commits are included, changes inside submodules are not";
  let trees = $state.raw<ProjectWorktree[]>([]);
  let statuses = $state<Record<string, GitStatus>>({});
  let failure = $state<GitFailure>();
  let selected = $state<ProjectWorktree>();
  const result = $derived(selected ? statuses[selected.id] : failure);
  const status = $derived(result && !("error" in result) ? result : undefined);
  const conflictCount = $derived(status?.changes.conflicts.count ?? 0);
  const overview = $derived.by(() => {
    let pending = 0, failed = 0, dirty = 0, conflicts = 0;
    for (const tree of trees) {
      const value = statuses[tree.id];
      if (!value) pending++;
      else if ("error" in value) failed++;
      else if (value.state !== "clean") {
        dirty++;
        if (value.state === "conflict") conflicts++;
      }
    }
    return [`${dirty} dirty`, conflicts && `${conflicts} conflicted`, failed && `${failed} unavailable`, pending && `${pending} pending`]
      .filter(Boolean).join(" · ");
  });

  // The keyed menu owns one snapshot. Closing it stops scheduling reads; even
  // an outstanding response can only update this instance, never another Project.
  onMount(() => {
    let closed = false;
    async function load(): Promise<void> {
      const listing = await window.frostpiDesktop.projectGitWorktrees(projectId);
      if (closed) return;
      if ("error" in listing) { failure = listing; return; }
      trees = listing.worktrees;
      selected = trees.find((tree) => tree.current);
      const pending = new Set(trees.map((tree) => tree.id));
      async function worker(): Promise<void> {
        while (!closed && pending.size) {
          // Prioritize the Project checkout and then whichever preview the user picks.
          const id = selected && pending.has(selected.id) ? selected.id : pending.values().next().value!;
          pending.delete(id);
          try {
            statuses[id] = await window.frostpiDesktop.projectGitStatus(id);
          } catch {
            statuses[id] = { error: "unavailable" };
          }
        }
      }
      await Promise.all([worker(), worker()]);
    }
    void load().catch(() => failure = { error: "unavailable" });
    return () => { closed = true; };
  });

  function label(tree: ProjectWorktree): string {
    const value = statuses[tree.id];
    return value && !("error" in value) ? value.branch : tree.branch;
  }

  function treeState(tree: ProjectWorktree): string {
    const value = statuses[tree.id];
    return !value ? "pending" : "error" in value ? "unavailable" : value.state;
  }
</script>

{#snippet sync(value: WorktreeStatus)}
  {#if value.ahead || value.behind}
    <span class="sync" title={value.upstream}>{value.ahead ? `↑${value.ahead}` : ""} {value.behind ? `↓${value.behind}` : ""}</span>
  {/if}
{/snippet}

{#snippet lines(value: WorktreeStatus)}
  {#if value.state === "clean"}
    <span class="clean" title={value.hasSubmodules ? submoduleHint : undefined}><span class="codicon codicon-check"></span> {value.hasSubmodules ? "Parent clean" : "Clean"}</span>
  {:else if value.lines}
    <span class="lines" title={lineHint}><span class="added">+{value.lines.added}</span> <span class="deleted">−{value.lines.deleted}</span></span>
  {:else}
    <span class="muted">Diff unavailable</span>
  {/if}
{/snippet}

{#snippet counts(value: WorktreeStatus)}
  {#each changeGroups as group (group)}
    {@const count = value.changes[group].count}
    {#if count && group !== "conflicts"}
      <span class="stat" data-kind={group} title={`${count} ${group}`}><i></i>{count} <span class="stat-label">{group}</span></span>
    {/if}
  {/each}
{/snippet}

{#snippet branch(tree: ProjectWorktree)}
  <span class="row branch">
    <span class="codicon codicon-git-branch muted"></span>
    <strong class="clip" title={label(tree)}>{label(tree)}</strong>
    <span class="tag">{tree.mainCheckout ? "main checkout" : "linked"}</span>
    {#if !detail}
      {#if status}{@render sync(status)}{/if}
      <span class="codicon codicon-chevron-right muted end"></span>
    {/if}
  </span>
{/snippet}

{#snippet warning(value: WorktreeStatus)}
  {#if value.operation || conflictCount}
    <span class="warning clip" class:conflict={conflictCount > 0}>
      <span class="codicon codicon-warning"></span>
      {value.operation ?? ""}{value.operation && conflictCount ? " · " : ""}{conflictCount ? `${conflictCount} conflict${conflictCount === 1 ? "" : "s"}` : ""}
    </span>
  {/if}
{/snippet}

{#snippet unavailable()}
  <span class="muted">{result && "error" in result ? messages[result.error] : "Checking Git status…"}</span>
{/snippet}

{#if !detail}
  {#if selected && result}
    <button class="git-summary" type="button" role="menuitem" aria-haspopup="dialog" onclick={onopen} title="Open Git details">
      {@render branch(selected)}
      <span class="row metrics">
        {#if status}
          {@render lines(status)}
          {@render warning(status)}
          {#if status.state !== "clean"}
            <span class="row counts">{@render counts(status)}</span>
          {:else if status.hasSubmodules}
            <span class="muted clip" title={submoduleHint}>Excludes submodule contents</span>
          {:else if status.upstream}
            <span class="muted clip" title={status.upstream}>{status.upstream}</span>
          {/if}
        {:else}
          {@render unavailable()}
        {/if}
      </span>
      <span class="row overview muted">
        <span>{trees.length} worktree{trees.length === 1 ? "" : "s"}</span>
        <span class="dots">
          {#each trees as tree (tree.id)}
            <i data-kind={treeState(tree)} class:current={tree.current} title={`${label(tree)} · ${treeState(tree)}`}></i>
          {/each}
        </span>
        <span class="clip end" title={overview}>{overview}</span>
      </span>
    </button>
  {:else}
    <div class="git-summary placeholder"><span class="codicon codicon-git-branch muted"></span>{@render unavailable()}</div>
  {/if}
{:else if selected}
  <header class="row">
    <div class="clip"><div class="eyebrow">Git status</div><strong>{projectName}</strong></div>
    <button type="button" class="icon-button end" aria-label="Close Git details" onclick={onclose}><span class="codicon codicon-close"></span></button>
  </header>
  <section class="hero">
    {@render branch(selected)}
    <div class="row path muted"><span>{selected.folder}</span><span class="clip" title={selected.path}>{selected.path}</span></div>
    {#if status}
      <div class="row metrics">
        {@render lines(status)}
        {@render sync(status)}
        <span class="muted clip end" title={status.upstream}>{status.upstream ?? "No upstream"}</span>
      </div>
      {#if status.lines && (status.lines.added || status.lines.deleted)}
        <div class="bar" title={lineHint}><span style:flex={status.lines.added}></span><span style:flex={status.lines.deleted}></span></div>
      {/if}
      <div class="row counts">{@render warning(status)} {@render counts(status)}</div>
      {#if status.hasSubmodules}<div class="muted">{submoduleHint}</div>{/if}
    {:else}
      {@render unavailable()}
    {/if}
  </section>
  <div class="columns">
    <section class="changes">
      <h3>Changes</h3>
      {#if !status}
        {@render unavailable()}
      {:else if status.state === "clean"}
        <span class="muted">No local changes</span>
      {:else}
        {#each changeGroups as group (group)}
          {@const list = status.changes[group]}
          {#if list.count}
            <div class="group" data-kind={group}>
              <div class="row"><span class="stat"><i></i>{group}</span><span class="end muted">{list.count}</span></div>
              {#each list.files as file (file)}
                <div class="row file"><b>{file.code}</b><span class="clip" title={file.path}>{file.path}</span></div>
              {/each}
              {#if list.count > list.files.length}<span class="muted">Showing {list.files.length} of {list.count}</span>{/if}
            </div>
          {/if}
        {/each}
      {/if}
    </section>
    <section class="worktrees">
      <h3>Worktrees <span class="muted">{trees.length}</span></h3>
      {#each trees as tree (tree.id)}
        {@const value = statuses[tree.id]}
        <button type="button" class="worktree row" aria-pressed={tree.id === selected.id} title={tree.path} onclick={() => selected = tree}>
          <i data-kind={treeState(tree)} title={treeState(tree)}></i>
          <span class="tree-info">
            <span class="row">
              <strong class="clip">{label(tree)}</strong>
              <span class="end">
                {#if !value}…
                {:else if "error" in value}<span class="muted">Unavailable</span>
                {:else if value.state === "conflict"}<span class="conflict">{value.changes.conflicts.count} conflict{value.changes.conflicts.count === 1 ? "" : "s"}</span>
                {:else}{@render lines(value)}{/if}
              </span>
            </span>
            <span class="row muted">
              <span class="clip">{tree.folder}{tree.mainCheckout ? " · main checkout" : ""}</span>
              {#if value && !("error" in value)}{@render sync(value)}{/if}
            </span>
          </span>
        </button>
        {#if tree.mainCheckout && trees.length > 1}<div class="separator"></div>{/if}
      {/each}
    </section>
  </div>
{/if}

<style>
  .row, .stat, .dots, .clean, .warning { display: flex; align-items: center; gap: 7px; min-width: 0; }
  .clip { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .muted { color: var(--frost-muted); }
  .end { margin-left: auto; }
  .codicon { font-size: 14px; }
  .tag { flex: none; color: var(--frost-muted); font-size: var(--font-size-detail); font-weight: 400; border: 1px solid var(--frost-border); border-radius: 4px; padding: 1px 5px; }
  .git-summary, .worktree {
    width: 100%; flex: none; border: 0; border-radius: 5px; padding: 8px; background: transparent;
    font: inherit; color: var(--frost-text); text-align: left; cursor: pointer;
  }
  .git-summary {
    display: flex; flex-direction: column; justify-content: space-between; overflow: hidden;
    height: calc(4.5 * var(--font-size-ui) + 16px); border-radius: 0;
  }
  .git-summary .tag { border: 0; padding: 0; }
  .git-summary .sync { font-size: var(--font-size-detail); }
  /* Align both secondary rows with the menu labels after the 14px icon and 7px gap. */
  .git-summary .metrics, .overview { padding-left: 21px; }
  .git-summary .metrics { gap: 12px; }
  .git-summary .counts { flex: 1; container-type: inline-size; }
  .git-summary .stat { flex: none; }
  /* Keep the dots and numbers when large diffs or conflict warnings take up the row. */
  @container (width < 20em) {
    .counts:has(.stat:nth-child(3)) .stat-label { display: none; }
  }
  @container (width < 14em) {
    .counts:has(.stat:nth-child(2)) .stat-label { display: none; }
  }
  @container (width < 7em) {
    .counts .stat-label { display: none; }
  }
  .placeholder { flex-direction: row; gap: 7px; align-items: center; justify-content: flex-start; cursor: default; }
  button:hover, button.git-summary:focus-visible { background: var(--frost-hover); }
  button:focus-visible { outline: 1px solid var(--frost-focus); outline-offset: -1px; }
  .branch { font-size: var(--font-size-ui); }
  .metrics, .counts, .overview, .worktree { white-space: nowrap; font-variant-numeric: tabular-nums; }
  .counts, .overview, .worktree .muted { font-size: var(--font-size-detail); }
  .counts { gap: 10px; overflow: hidden; }
  .dots { overflow: hidden; padding: 3px; gap: 5px; flex-shrink: 2; }
  .dots i.current { outline: 1px solid var(--frost-link); outline-offset: 1px; }
  .lines, .sync { font-family: var(--font-mono); }
  .lines, .clean, .warning { font-weight: 600; }
  .sync { color: var(--frost-link); }
  .stat, .clean, .warning { gap: 4px; }
  .warning { color: var(--frost-warning); }
  .clean, .added { color: var(--frost-success); }
  .deleted, .conflict { color: var(--frost-error); }
  [data-kind="staged"], [data-kind="clean"] { --kind: var(--frost-success); }
  [data-kind="unstaged"], [data-kind="dirty"] { --kind: var(--frost-warning); }
  [data-kind="untracked"] { --kind: var(--frost-link); }
  [data-kind="conflicts"], [data-kind="conflict"] { --kind: var(--frost-error); }
  i { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--kind, var(--frost-faint)); }
  i[data-kind="pending"] { background: transparent; border: 1px solid var(--frost-faint); }
  header, .hero, section { flex: none; min-width: 0; padding: 14px 18px; }
  header, .hero { border-bottom: 1px solid var(--frost-border); }
  header strong { font-size: calc(var(--font-size-ui) + 2px); }
  .eyebrow, h3 { margin: 0 0 5px; text-transform: uppercase; letter-spacing: .08em; font-size: var(--font-size-detail); color: var(--frost-muted); }
  .hero .branch { font-size: calc(var(--font-size-ui) + 4px); }
  .path { margin: 4px 0 10px; font-size: var(--font-size-detail); overflow: hidden; }
  .path span:first-child { max-width: 45%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: none; }
  .path .clip, .file { font-family: var(--font-mono); }
  .hero .lines { font-size: calc(var(--font-size-ui) + 7px); }
  .hero .counts { flex-wrap: wrap; margin-top: 8px; }
  .hero .counts:empty { display: none; }
  .bar { display: flex; height: 5px; margin-top: 9px; border-radius: 3px; overflow: hidden; }
  .bar span:first-child { background: var(--frost-success); }
  .bar span:last-child { background: var(--frost-error); }
  .columns { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); min-height: 9em; }
  .columns section { max-height: 46dvh; overflow-y: auto; }
  .changes { border-right: 1px solid var(--frost-border); }
  h3 { margin-bottom: 10px; }
  .group + .group { margin-top: 12px; }
  .group .stat { text-transform: capitalize; font-weight: 600; }
  .file { margin-top: 4px; font-size: var(--font-size-detail); }
  .file b { text-align: center; width: 1.5em; flex: none; color: var(--kind); }
  .worktree[aria-pressed="true"] { background: color-mix(in srgb, var(--frost-link) 13%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--frost-link) 40%, transparent); }
  .tree-info { flex: 1; min-width: 0; }
  .tree-info .muted { margin-top: 2px; }
  .separator { height: 1px; background: var(--frost-border); margin: 5px 0; }
  @media (max-width: 620px) {
    .columns { grid-template-columns: minmax(0, 1fr); flex: none; }
    .changes { border: 0; border-bottom: 1px solid var(--frost-border); }
    header, .hero, section { padding: 10px 12px; }
  }
</style>
