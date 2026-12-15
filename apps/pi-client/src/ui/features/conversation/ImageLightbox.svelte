<script lang="ts">
  import { onMount } from "svelte";

  let {
    src,
    alt,
    title,
    onclose,
    onrefresh,
    onopenoriginal,
    onimageerror,
    busy = false,
    error,
  }: {
    src: string | undefined;
    alt: string;
    title: string | undefined;
    onclose: () => void;
    onrefresh?: () => void;
    onopenoriginal?: () => void;
    onimageerror?: () => void;
    busy?: boolean;
    error?: string | undefined;
  } = $props();

  let closeButton: HTMLButtonElement;
  let stage: HTMLDivElement;
  let zoom = $state(1);
  let x = $state(0);
  let y = $state(0);
  let drag: { pointerId: number; startX: number; startY: number } | undefined;

  onMount(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButton.focus();
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onclose();
    };
    window.addEventListener("keydown", handleKeydown);
    const handleWheel = (event: WheelEvent) => {
      if (!src || event.deltaY === 0) return;
      event.preventDefault();
      changeZoom(event.deltaY < 0 ? 1 : -1);
    };
    stage.addEventListener("wheel", handleWheel, { passive: false });
    return () => {
      stage.removeEventListener("wheel", handleWheel);
      window.removeEventListener("keydown", handleKeydown);
      previouslyFocused?.focus();
    };
  });

  function resetView(): void {
    zoom = 1;
    x = 0;
    y = 0;
    drag = undefined;
  }

  function changeZoom(direction: 1 | -1): void {
    zoom = Math.min(8, Math.max(1, Math.round((zoom + direction * 0.25) * 100) / 100));
    if (zoom === 1) resetView();
  }

  function startDrag(event: PointerEvent): void {
    if (event.button !== 0 || zoom <= 1 || !src) return;
    drag = { pointerId: event.pointerId, startX: event.clientX - x, startY: event.clientY - y };
    stage.setPointerCapture?.(event.pointerId);
  }

  function moveDrag(event: PointerEvent): void {
    if (drag?.pointerId !== event.pointerId) return;
    x = event.clientX - drag.startX;
    y = event.clientY - drag.startY;
  }

  function stopDrag(event: PointerEvent): void {
    if (drag?.pointerId === event.pointerId) drag = undefined;
  }

  function closeFromBackdrop(event: MouseEvent): void {
    if (event.target === event.currentTarget) onclose();
  }
</script>

<div
  class="image-lightbox"
  role="dialog"
  aria-modal="true"
  aria-label={title || alt || "Image preview"}
  tabindex="-1"
  onclick={closeFromBackdrop}
  onkeydown={(event) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      onclose();
      return;
    }
    if (zoom <= 1) return;
    switch (event.key) {
      case "ArrowLeft": x -= 24; break;
      case "ArrowRight": x += 24; break;
      case "ArrowUp": y -= 24; break;
      case "ArrowDown": y += 24; break;
      default: return;
    }
    event.preventDefault();
  }}
>
  <section class="lightbox-panel" aria-label="Image preview">
    <div class="lightbox-toolbar">
      <span class="lightbox-title">{title || alt}</span>
      {#if src}
        <button type="button" aria-label="Zoom out" disabled={zoom <= 1} onclick={() => changeZoom(-1)}>−</button>
        <span class="zoom-readout">{Math.round(zoom * 100)}%</span>
        <button type="button" aria-label="Zoom in" disabled={zoom >= 8} onclick={() => changeZoom(1)}>+</button>
        <button type="button" onclick={resetView}>Fit</button>
      {/if}
      {#if onrefresh}<button type="button" disabled={busy} onclick={onrefresh}>Refresh</button>{/if}
      {#if onopenoriginal}<button type="button" onclick={onopenoriginal}>Open with default app</button>{/if}
      <button bind:this={closeButton} type="button" aria-label="Close image" onclick={onclose}>
        <span class="codicon codicon-close" aria-hidden="true"></span>
      </button>
    </div>
    <div
      bind:this={stage}
      class="lightbox-stage"
      role="group"
      aria-label="Image canvas"
      class:pannable={zoom > 1}
      onpointerdown={startDrag}
      onpointermove={moveDrag}
      onpointerup={stopDrag}
      onpointercancel={stopDrag}
      onlostpointercapture={stopDrag}
    >
      {#if src}
        <img {src} {alt} draggable="false" onerror={onimageerror} style:transform={`translate(${x}px, ${y}px) scale(${zoom})`} />
      {:else if error}
        <p role="alert">{error}</p>
      {:else if busy}
        <p role="status">Loading preview…</p>
      {/if}
    </div>
  </section>
</div>

<style>
  .image-lightbox {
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
    grid-template-rows: auto minmax(0, 1fr);
    border: 1px solid var(--frost-border);
    border-radius: 8px;
    background: var(--frost-surface);
    box-shadow: var(--frost-shadow);
  }
  .lightbox-toolbar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 6px; }
  .lightbox-title { flex: 1 1 10ch; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .zoom-readout { min-width: 4.5ch; text-align: center; font-variant-numeric: tabular-nums; }
  .lightbox-stage {
    display: grid;
    place-items: center;
    overflow: hidden;
    padding: 6px;
    min-width: 0;
    user-select: none;
    touch-action: none;
  }
  .lightbox-stage.pannable { cursor: grab; }
  .lightbox-stage.pannable:active { cursor: grabbing; }
  img {
    display: block;
    max-width: 100%;
    max-height: 100%;
    min-height: 0;
    object-fit: contain;
    pointer-events: none;
  }
  .lightbox-toolbar button {
    min-height: 30px;
    padding: 4px 8px;
    border: 1px solid var(--frost-border);
    border-radius: 5px;
    background: var(--frost-surface-raised);
    color: var(--frost-text);
    cursor: pointer;
  }
  .lightbox-toolbar button:disabled { opacity: .55; cursor: default; }
  .lightbox-toolbar button:focus-visible { outline: 2px solid var(--frost-focus); outline-offset: 2px; }
</style>
