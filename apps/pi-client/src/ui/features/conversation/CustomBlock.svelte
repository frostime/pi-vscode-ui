<script lang="ts">
  import type { CustomMessageView } from "$shared/model/conversationModel";

  import ImageGallery from "./ImageGallery.svelte";
  import MarkdownContent from "./MarkdownContent.svelte";

  let { message }: { message: CustomMessageView } = $props();
  let expanded = $state(false);
</script>

<section class="custom-message-block">
  <button
    class="custom-message-trigger"
    type="button"
    aria-expanded={expanded}
    aria-label={`${expanded ? "Collapse" : "Expand"} custom message from ${message.customType}`}
    onclick={() => expanded = !expanded}
  >
    <span class="codicon codicon-extensions" aria-hidden="true"></span>
    <span class="custom-message-type">{message.customType}</span>
    <span class="custom-message-label">Custom message</span>
    <span class={`codicon codicon-chevron-${expanded ? "down" : "right"}`} aria-hidden="true"></span>
  </button>
  {#if expanded}
    <div class="custom-message-content">
      {#each message.blocks as block, index (index)}
        {#if block.type === "text"}<MarkdownContent content={block.text} />{/if}
        {#if block.type === "images"}<ImageGallery images={block.images} />{/if}
        {#if block.type === "error"}<div class="inline-error">{block.text}</div>{/if}
      {/each}
    </div>
  {/if}
</section>
