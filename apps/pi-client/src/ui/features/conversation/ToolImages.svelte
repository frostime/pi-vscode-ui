<script lang="ts">
  import type { ToolImageReference } from "$shared/model/toolCallModel";
  import { onHostMessage, postToHost } from "../../bridge/hostBridge";
  import { createId } from "../../utils/createId";


  let { sessionId, toolCallId, images }: { sessionId: string; toolCallId: string; images: ToolImageReference[] } = $props();
  // A removed selection must stay clamped if later results add images again.
  let selectedIndex = $state(0);
  const index = $derived(Math.min(selectedIndex, Math.max(0, images.length - 1)));
  let retry = $state(0);
  let src = $state<string | null>(null);
  let error = $state("");
  let enlarged = $state(false);
  const selected = $derived(images[Math.min(index, images.length - 1)]);

  const currentSession = $derived(sessionId);
  const currentCall = $derived(toolCallId);
  $effect(() => {
    if (selectedIndex >= images.length) selectedIndex = Math.max(0, images.length - 1);
  });
  const imageId = $derived(selected?.id);
  const mimeType = $derived(selected?.mimeType);

  $effect(() => {
    const ref = imageId;
    const mime = mimeType;
    const session = currentSession;
    const call = currentCall;
    void retry;
    src = null;
    error = "";
    enlarged = false;
    if (!ref || !mime) return;
    if (!session || !call) {
      error = "This recorded tool image is not attached to a Session. Reopen it from its conversation.";
      return;
    }
    const requestId = createId("tool-image");
    let active = true;
    let url: string | null = null;
    let stop = () => {};
    stop = onHostMessage((message) => {
      if (!active || message.type !== "toolImageResult" || message.requestId !== requestId || message.sessionId !== session) return;
      stop();
      if (!message.result.ok) {
        error = message.result.error;
        return;
      }
      try {
        const comma = message.result.dataUrl.indexOf(",");
        if (comma < 0 || comma === message.result.dataUrl.length - 1) throw new Error("Empty image data");
        const binary = atob(message.result.dataUrl.slice(comma + 1));
        const bytes = new Uint8Array(binary.length);
        for (let offset = 0; offset < binary.length; offset++) bytes[offset] = binary.charCodeAt(offset);
        url = URL.createObjectURL(new Blob([bytes], { type: mime }));
        src = url;
      } catch {
        error = "This recorded tool image could not be decoded. Try loading it again.";
      }
    });
    postToHost({ type: "loadToolImage", requestId, sessionId: session, toolCallId: call, imageId: ref });
    return () => {
      active = false;
      stop();
      if (url) URL.revokeObjectURL(url);
    };
  });
</script>

{#if selected}
  <div class="tool-images">
    <div class="image-navigation">
      <span class="image-name" title={selected.name}>{selected.name}</span>
      <span class="image-position">{Math.min(index + 1, images.length)} / {images.length}</span>
      {#if images.length > 1}
        <button type="button" aria-label="Previous image" disabled={index <= 0} onclick={() => selectedIndex = index - 1}><span class="codicon codicon-chevron-left" aria-hidden="true"></span></button>
        <button type="button" aria-label="Next image" disabled={index >= images.length - 1} onclick={() => selectedIndex = index + 1}><span class="codicon codicon-chevron-right" aria-hidden="true"></span></button>
      {/if}
    </div>
    {#if error}
      <div role="alert">{error} <button type="button" onclick={() => retry++}>Retry</button></div>
    {:else if src}
      <button class="image-preview" type="button" aria-label={`Enlarge ${selected.name}`} onclick={() => enlarged = true}>
        <img {src} alt={selected.name} onerror={() => { enlarged = false; error = "This recorded tool image could not be displayed. Try loading it again."; }} />
      </button>
    {:else}
      <div class="image-loading" role="status"><span class="codicon codicon-loading codicon-modifier-spin" aria-hidden="true"></span> Loading recorded image…</div>
    {/if}
  </div>
  {#if enlarged && src && !error}
    {#await import("./ImageLightbox.svelte") then { default: ImageLightbox }}
      <ImageLightbox {src} alt={selected.name} title={selected.name} onclose={() => enlarged = false} />
    {/await}
  {/if}
{/if}

<style>
  .tool-images { min-width: 0; }
  .image-navigation { display: flex; align-items: center; gap: 6px; margin-bottom: 7px; color: var(--frost-muted); font-size: var(--font-size-detail); }
  .image-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .image-position { flex: none; font-variant-numeric: tabular-nums; }
  button { border: 1px solid var(--frost-border); border-radius: 4px; background: var(--frost-bg-alt); color: var(--frost-text); cursor: pointer; }
  button:hover:not(:disabled) { background: var(--frost-hover); }
  button:disabled { opacity: .45; cursor: default; }
  button:focus-visible { outline: 1px solid var(--frost-focus); outline-offset: 1px; }
  .image-navigation button { display: inline-flex; padding: 3px; }
  .image-preview { display: flex; width: 100%; max-height: 320px; padding: 0; overflow: hidden; justify-content: center; cursor: zoom-in; }
  .image-preview img { display: block; max-width: 100%; max-height: 318px; object-fit: contain; }
  .image-loading { display: flex; gap: 6px; align-items: center; padding: 20px 8px; color: var(--frost-muted); font-size: var(--font-size-detail); }
</style>
