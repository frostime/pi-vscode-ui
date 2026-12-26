<script lang="ts">
  import { onMount, type Snippet } from "svelte";

  let {
    title, children, controls, busy, onrefresh, onopenoriginal, onclose, onkeydown,
    originalLabel = "Open with Default App", readOnly = false,
  }: {
    title: string;
    children: Snippet;
    controls?: Snippet;
    busy: boolean;
    onrefresh?: (() => void) | undefined;
    onopenoriginal?: (() => void) | undefined;
    originalLabel?: string;
    readOnly?: boolean;
    onclose: () => void;
    onkeydown?: (event: KeyboardEvent) => void;
  } = $props();

  let panel: HTMLElement;
  let closeButton: HTMLButtonElement;
  const previousFocus = typeof document === "undefined" ? null : document.activeElement;
  onMount(() => {
    // A fast read may mount and focus the source viewer before its parent.
    if (!panel.contains(document.activeElement)) closeButton.focus();
    function escape(event: KeyboardEvent): void {
      if (event.key === "Escape" && !event.defaultPrevented) onclose();
    }
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("keydown", escape);
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  });
</script>

<div
  class="preview-overlay"
  role="dialog"
  aria-modal="true"
  aria-label={title}
  tabindex="-1"
  onclick={(event) => { if (event.target === event.currentTarget) onclose(); }}
  onkeydown={(event) => {
    if (event.key === "Escape" && !event.defaultPrevented) {
      event.stopPropagation();
      onclose();
    } else onkeydown?.(event);
  }}
>
  <section bind:this={panel} class="lightbox-panel" aria-label={readOnly ? "Source preview" : "Image preview"}>
    <div class="lightbox-toolbar">
      <span class="lightbox-title" {title}>{title}</span>
      {#if readOnly}<span class="read-only">Read-only</span>{/if}
      {@render controls?.()}
      {#if onrefresh}<button type="button" disabled={busy} onclick={onrefresh}>Refresh</button>{/if}
      {#if onopenoriginal}<button type="button" onclick={onopenoriginal}>{originalLabel}</button>{/if}
      <button bind:this={closeButton} type="button" aria-label={readOnly ? "Close preview" : "Close image"} onclick={onclose}>
        <span class="codicon codicon-close" aria-hidden="true"></span>
      </button>
    </div>
    {@render children()}
  </section>
</div>

<style>
  .preview-overlay {
    position: fixed;
    z-index: 100;
    inset: 0;
    display: grid;
    place-items: center;
    background: rgba(0,0,0,.72);
    backdrop-filter: blur(4px);
  }
  .lightbox-panel {
    width: min(1000px, 92vw);
    height: min(74vh, 760px);
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    overflow: hidden;
    grid-template-rows: auto minmax(0, 1fr);
    border: 1px solid var(--frost-border);
    border-radius: 8px;
    background: var(--frost-surface);
    box-shadow: var(--frost-shadow);
  }
  .lightbox-toolbar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 6px; }
  .lightbox-title { flex: 1 1 10ch; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .lightbox-toolbar :global(button) {
    min-height: 30px;
    padding: 4px 8px;
    border: 1px solid var(--frost-border);
    border-radius: 5px;
    background: var(--frost-surface-raised);
    color: var(--frost-text);
    cursor: pointer;
  }
  .lightbox-toolbar :global(button):disabled { opacity: .55; cursor: default; }
  .lightbox-toolbar :global(button):focus-visible { outline: 2px solid var(--frost-focus); outline-offset: 2px; }
  .read-only { color: var(--frost-muted); font-size: var(--font-size-detail); }
</style>
