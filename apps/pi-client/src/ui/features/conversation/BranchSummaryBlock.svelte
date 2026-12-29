<script lang="ts">
  import type { BranchSummaryView } from "$shared/model/conversationModel";

  import MarkdownContent from "./MarkdownContent.svelte";

  let { summary }: { summary: BranchSummaryView } = $props();
  let expanded = $state(false);
</script>

<section class="branch-summary-block">
  <button
    class="branch-summary-trigger"
    type="button"
    aria-expanded={expanded}
    aria-label={`${expanded ? "Collapse" : "Expand"} branch summary`}
    onclick={() => expanded = !expanded}
  >
    <span class="codicon codicon-list-tree" aria-hidden="true"></span>
    <span class="branch-summary-label">Branch summary</span>
    <span class="branch-summary-context">Context preserved from another path</span>
    <span class={`codicon codicon-chevron-${expanded ? "down" : "right"}`} aria-hidden="true"></span>
  </button>
  {#if expanded}
    <div class="branch-summary-content"><MarkdownContent content={summary.summary} /></div>
  {/if}
</section>
