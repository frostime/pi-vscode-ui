<script lang="ts">
  let { id, text }: { id: string; text: string } = $props();

  const previewLines = 3.5;
  let viewport = $state<HTMLDivElement>();
  let content = $state<HTMLElement>();
  let expanded = $state(false);
  let hasOverflow = $state(false);

  $effect(() => {
    if (!viewport || !content) return;
    const textViewport = viewport;
    const textContent = content;
    const measure = () => {
      const lineHeight = Number.parseFloat(getComputedStyle(textViewport).lineHeight);
      hasOverflow = textContent.scrollHeight > lineHeight * previewLines + 1;
    };
    const observer = new ResizeObserver(measure);
    observer.observe(textViewport);
    observer.observe(textContent);
    measure();
    return () => observer.disconnect();
  });

  function toggleExpanded(): void {
    expanded = !expanded;
    if (!expanded && viewport) viewport.scrollTop = 0;
  }
</script>

<div class="extension-ui-prompt" class:expanded class:collapsible={hasOverflow} style:--preview-lines={previewLines}>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex (Expanded text is focusable for keyboard scrolling.) -->
  <div
    class="prompt-viewport"
    id={`${id}-text`}
    bind:this={viewport}
    role="region"
    aria-labelledby={id}
    tabindex={expanded && hasOverflow ? 0 : undefined}
  >
    <strong class="prompt-text" {id} bind:this={content}>{text}</strong>
  </div>
  {#if hasOverflow}
    <button
      class="prompt-toggle"
      type="button"
      aria-label={expanded ? "Collapse text" : "Expand text"}
      aria-expanded={expanded}
      aria-controls={`${id}-text`}
      onclick={toggleExpanded}
    >
      <span class={`codicon codicon-chevron-${expanded ? "up" : "down"}`} aria-hidden="true"></span>
    </button>
  {/if}
</div>

<style>
.extension-ui-prompt {
  position: relative;
  flex: 1;
  min-width: 0;
  font-size: var(--font-size-detail);
  line-height: 1.5;
}
.prompt-viewport {
  max-height: calc(var(--preview-lines) * 1lh);
  overflow: hidden;
  overscroll-behavior: contain;
}
.prompt-text { display: block; white-space: pre-wrap; overflow-wrap: anywhere; }
.collapsible:not(.expanded) .prompt-viewport {
  mask-image: linear-gradient(to bottom, #000 calc(100% - .75lh), #0007);
}
.expanded .prompt-viewport {
  /* Keep space for the controls within the card's existing 40vh height budget. */
  max-height: max(calc(var(--preview-lines) * 1lh), min(24vh, 240px));
  overflow-y: auto;
}
.prompt-toggle {
  position: absolute;
  z-index: 1;
  bottom: 0;
  left: 50%;
  transform: translateX(-50%);
  display: grid;
  place-items: center;
  width: 36px;
  height: 24px;
  border-radius: 999px;
  background: transparent;
  color: var(--frost-muted);
  cursor: pointer;
  opacity: 0;
  pointer-events: none;
  transition: opacity var(--motion-fast);
}
.prompt-toggle::before {
  content: "";
  position: absolute;
  inset: 2px 0;
  border: 1px solid color-mix(in srgb, var(--frost-muted) 20%, transparent);
  border-radius: inherit;
  background: color-mix(in srgb, var(--frost-text) 3%, var(--frost-surface));
}
.prompt-toggle :global(.codicon) { position: relative; }
.prompt-toggle:hover { color: var(--frost-text); }
.extension-ui-prompt:hover .prompt-toggle, .extension-ui-prompt:focus-within .prompt-toggle {
  opacity: 1;
  pointer-events: auto;
}
.prompt-viewport::-webkit-scrollbar { width: 3px; }
.prompt-viewport::-webkit-scrollbar-track { background: transparent; }
.prompt-viewport::-webkit-scrollbar-thumb { background: var(--frost-scrollbar); border-radius: 3px; }
.prompt-viewport:hover::-webkit-scrollbar-thumb { background: var(--frost-scrollbar-hover); }
@supports not selector(::-webkit-scrollbar) {
  .prompt-viewport { scrollbar-width: thin; scrollbar-color: var(--frost-scrollbar) transparent; }
}
@media (hover: none) { .prompt-toggle { opacity: 1; pointer-events: auto; } }
@media (prefers-reduced-motion: reduce) { .prompt-toggle { transition: none; } }
</style>
