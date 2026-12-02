<script lang="ts">
  import { tick, untrack } from "svelte";
  import type { SessionViewModel } from "$shared/model/sessionViewModel";
  import ContextUsagePopover from "../features/usage/ContextUsagePopover.svelte";
  import ProviderUsagePanel from "../features/provider-usage/ProviderUsagePanel.svelte";
  import { cacheProviderUsage, type ProviderUsageSource } from "../features/provider-usage/providerUsageSource";

  let { session, providerUsageSource }: {
    session: SessionViewModel;
    providerUsageSource?: ProviderUsageSource | undefined;
  } = $props();
  // The shell supplies a stable source; snapshots belong to this metrics mount, not the displayed session/model.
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

{#if session.stats || session.extensionStatuses.length}
  <div class="session-metrics">
    <div class="extension-statuses">
      {#each session.extensionStatuses as status (status.key)}
        <span><span class="status-mini-dot"></span>{status.text}</span>
      {/each}
    </div>
    {#if session.stats}
      <div class="metrics-right">
        {#if usageSource}
          <button bind:this={usageTrigger} class="usage-trigger" type="button" aria-label="Provider usage" aria-expanded={usageOpen} onclick={() => {
            usageStarted = true;
            if (usageOpen) void closeUsage();
            else usageOpen = true;
          }}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 12V8m5 4V4m5 8V6" /></svg>
            <span>Usage</span>
          </button>
          {#if usageStarted}
            {#key session.model?.provider}
              <ProviderUsagePanel source={usageSource} open={usageOpen} currentProviderId={session.model?.provider} anchor={usageTrigger} onclose={(restoreFocus) => void closeUsage(restoreFocus)} />
            {/key}
          {/if}
        {/if}
        <ContextUsagePopover {session} />
      </div>
    {/if}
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
  color: var(--frost-faint);
  font-size: calc(var(--font-size-ui) - 4px);
}
.extension-statuses { display: flex; align-items: center; gap: 8px; }
.metrics-right { position: relative; display: flex; align-items: center; gap: 4px; }
.usage-trigger {
  display: inline-flex; align-items: center; gap: 4px; height: 20px; padding: 0 4px;
  border: 0; border-radius: 4px; background: transparent; color: var(--frost-muted);
  cursor: pointer; font: inherit; white-space: nowrap;
}
.usage-trigger svg { width: 1.4em; height: 1.4em; fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linecap: round; }
.usage-trigger:hover, .usage-trigger:focus-visible { color: var(--frost-text); background: var(--frost-hover); }
.extension-statuses { overflow: hidden; }
.extension-statuses :global(span) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.status-mini-dot {
  display: inline-block;
  width: 4px;
  height: 4px;
  margin-right: 4px;
  border-radius: 50%;
  background: var(--frost-link);
}

@media (max-width: 430px) {
  .session-metrics { min-width: 0; }
  .extension-statuses { flex: 1; }
  .metrics-right { flex: none; }
}
</style>
