<script lang="ts">
  import { tick } from "svelte";
  import type { ResponseMetricsView } from "$shared/model/sessionViewModel";

  let { response }: { response: ResponseMetricsView } = $props();
  let open = $state(false);
  let trigger: HTMLButtonElement;
  let closeButton = $state<HTMLButtonElement>();
  let wrap: HTMLDivElement;
  let now = $state(Date.now());
  const liveStart = $derived(response.durationMs === undefined ? response.startedAt : undefined);
  const elapsed = $derived(response.durationMs ?? Math.max(0, now - response.startedAt));
  // Include the initial wait. A sub-second live sample is too short to show a stable average.
  const rate = $derived(response.outputTokens !== undefined && (response.durationMs !== undefined || elapsed >= 1000)
    ? response.outputTokens * 1000 / elapsed : undefined);
  const prefix = $derived(response.estimated ? "≈" : "");
  const heading = $derived(response.durationMs === undefined ? "Model request" : "Last model request");
  let badgeRate = $state<number>();
  const badge = $derived(badgeRate === undefined ? "---" : compactRate(badgeRate));
  const label = $derived(badgeRate === undefined ? heading + ": waiting for output speed" : heading + ": " + badge + " tokens per second");

  // Pair each new count with the instant it arrived, even between elapsed-time ticks.
  $effect.pre(() => {
    if (liveStart !== undefined && response.outputTokens !== undefined) now = Date.now();
  });

  $effect(() => {
    if (liveStart === undefined) return;
    now = Date.now();
    const timer = setInterval(() => { now = Date.now(); }, 250);
    return () => clearInterval(timer);
  });

  let sampledStart: number | undefined;
  let nextBadgeAt = 0;
  $effect(() => {
    if (liveStart !== sampledStart) {
      sampledStart = liveStart;
      nextBadgeAt = 0;
      badgeRate = undefined;
    }
    // Publish the first sample and final result immediately; limit only live footer changes.
    if (liveStart === undefined || now >= nextBadgeAt) {
      badgeRate = rate;
      if (rate !== undefined) nextBadgeAt = now + 1000;
    }
  });

  $effect(() => {
    if (!open) return;
    closeButton?.focus();
    function dismissOutside(event: Event): void {
      if (event.target instanceof Node && !wrap.contains(event.target)) open = false;
    }
    function escape(event: KeyboardEvent): void {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      void close();
    }
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("focusin", dismissOutside);
    window.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("focusin", dismissOutside);
      window.removeEventListener("keydown", escape);
    };
  });

  async function close(): Promise<void> {
    open = false;
    await tick();
    trigger?.focus();
  }

  function compactRate(value: number): string {
    if (value < 1000) return String(Math.trunc(value));
    if (value < 10_000) return (Math.trunc(value / 100) / 10).toFixed(1) + "K";
    return Math.trunc(value / 1000) + "K";
  }
</script>

<div bind:this={wrap} class="response-metrics">
  <button bind:this={trigger} class="metrics-trigger response-trigger" type="button" aria-label={label} title={label}
    aria-haspopup="dialog" aria-expanded={open} onclick={() => { open = !open; }}>
    <svg viewBox="2.80 4.44 18.40 14.30" fill="none" stroke="currentColor" stroke-width="2.44"
      stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
      <g transform="translate(12 12) scale(.82) translate(-12 -12)">
        <path d="M3.34 19a10 10 0 1 1 17.32 0" opacity=".4" />
        <path d="m12 14 4-4" />
      </g>
    </svg>
    <span>{badge}</span>
  </button>
  {#if open}
    <dialog open class="metrics-popover response-panel" aria-label={heading}>
      <header>
        <strong>{heading}</strong>
        <button bind:this={closeButton} class="metrics-trigger" type="button" aria-label="Close request metrics" onclick={close}>
          <span class="codicon codicon-close" aria-hidden="true"></span>
        </button>
      </header>
      <dl>
        <dt title="Average since the request started, including the wait for the first token.">Average speed</dt>
        <dd>{rate === undefined ? "—" : prefix + rate.toFixed(1) + " tok/s"}</dd>
        <dt>Output tokens</dt><dd>{response.outputTokens === undefined ? "—" : prefix + response.outputTokens.toLocaleString()}</dd>
        <dt>Elapsed</dt><dd>{(elapsed / 1000).toFixed(1)} s</dd>
      </dl>
    </dialog>
  {/if}
</div>

<style>
  /* No reserved slot and no centring: the row is right-aligned, so the digits keep
     their right edge and only grow leftwards, which holds the icon-to-number gap. */
  .response-trigger { gap: 4px; }
  /* Ink-height sizing on the cropped viewBox; the 0.04em drop is the same overshoot
     a round letter shape gets, so the arc's feet look like they sit on the baseline. */
  .response-trigger svg { width: .92em; height: .715em; flex-shrink: 0; transform: translateY(.04em); }
  .response-panel { z-index: 80; overflow: auto; overscroll-behavior: contain; }
  header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; }
  header strong { font-size: var(--font-size-compact); font-weight: 600; }
  header .codicon { font-size: var(--font-size-ui); }
  dl { display: grid; grid-template-columns: 1fr auto; align-items: baseline; gap: 5px 12px; }
  dt { color: var(--frost-muted); font-size: calc(var(--font-size-ui) - 2.5px); }
  dd { font: 600 calc(var(--font-size-ui) - 1.5px)/1.35 var(--font-mono); font-variant-numeric: tabular-nums; text-align: right; }
</style>
