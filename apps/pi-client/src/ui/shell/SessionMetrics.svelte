<script lang="ts">
  import { tick, untrack } from "svelte";
  import type { SessionViewModel } from "$shared/model/sessionViewModel";
  import ResponseMetrics from "./ResponseMetrics.svelte";
  import ContextUsagePopover from "../features/usage/ContextUsagePopover.svelte";
  import ProviderUsagePanel from "../features/provider-usage/ProviderUsagePanel.svelte";
  import { cacheProviderUsage, type ProviderUsageSource } from "../features/provider-usage/providerUsageSource";

  let { session, providerUsageSource }: {
    session: SessionViewModel;
    providerUsageSource?: ProviderUsageSource | undefined;
  } = $props();
  // [SPEC] Cache usage snapshots per metrics mount keyed by provider only (not Session/cwd),
  // with no disk/browser persistence; mounted UI owns refresh lifecycle (no background Host service).
  const usageSource = untrack(() => providerUsageSource ? cacheProviderUsage(providerUsageSource) : undefined);
  let usageOpen = $state(false);
  let usageStarted = $state(false);
  let usageTrigger = $state<HTMLButtonElement>();

  async function closeUsage(restoreFocus = true): Promise<void> {
    usageOpen = false;
    await tick();
    if (restoreFocus) usageTrigger?.focus();
  }
</script>

{#if session.stats || session.extensionStatuses.length || session.responseMetrics}
  <div class="session-metrics">
    <div class="extension-statuses">
      {#each session.extensionStatuses as status (status.key)}
        <span title={status.text}><span class="status-mini-dot"></span>{status.text}</span>
      {/each}
    </div>
    <div class="metrics-right">
      {#if session.responseMetrics}
        {#key session.id}<ResponseMetrics response={session.responseMetrics} />{/key}
      {/if}
      {#if session.stats}
        {#if usageSource}
          <button bind:this={usageTrigger} class="metrics-trigger usage-trigger" type="button" aria-label="Provider usage" aria-expanded={usageOpen} onclick={() => {
            usageStarted = true;
            if (usageOpen) void closeUsage();
            else usageOpen = true;
          }}>
            <svg viewBox="2.30 3.30 11.40 9.40" aria-hidden="true"><path d="M3 12V8m5 4V4m5 8V6" /></svg>
            <span>Usage</span>
          </button>
          {#if usageStarted}
            {#key session.model?.provider}
              <ProviderUsagePanel source={usageSource} open={usageOpen} currentProviderId={session.model?.provider} anchor={usageTrigger} onclose={(restoreFocus) => void closeUsage(restoreFocus)} />
            {/key}
          {/if}
        {/if}
        <ContextUsagePopover {session} />
      {/if}
    </div>
  </div>
{/if}

<style>
.session-metrics {
  width: 100%;
  max-width: var(--content-max-width);
  min-height: 17px;
  margin: 0 auto 4px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  color: var(--frost-faint);
  font-size: calc(var(--font-size-ui) - 3px);
}
.extension-statuses { display: flex; align-items: center; min-width: 0; gap: 8px; overflow: hidden; }
.extension-statuses > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.metrics-right { position: relative; display: flex; align-items: center; flex: none; gap: 4px; margin-left: auto; }
/* The bars path's ink fills this cropped viewBox, so height is the drawn ink height:
   its bottom lands on the text baseline and its weight tracks the row font size. */
.usage-trigger svg { width: .855em; height: .705em; fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linecap: round; }
.status-mini-dot {
  display: inline-block;
  width: 4px;
  height: 4px;
  margin-right: 4px;
  border-radius: 50%;
  background: var(--frost-link);
}
</style>
