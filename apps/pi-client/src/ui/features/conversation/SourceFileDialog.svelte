<script lang="ts">
  import { usesDefaultApp } from "$shared/files/filePreview";
  import { postToHost } from "../../bridge/hostBridge";
  import type { SourcePreviewTarget } from "./filePreviewTarget";
  import PreviewDialog from "./PreviewDialog.svelte";
  import SourcePreview from "./SourcePreview.svelte";

  let { target, onclose }: { target: SourcePreviewTarget; onclose: () => void } = $props();
  const reference = $derived(target.reference);
  const title = $derived(reference.path.split(/[\\/]/).at(-1)!);

  function open(artifactMode: "preview" | "original"): void {
    postToHost({ type: "openFile", ...reference, sessionId: target.sessionId, artifactMode });
  }
</script>

<PreviewDialog
  {title}
  readOnly
  busy={!target.result}
  {onclose}
  onrefresh={() => open("preview")}
  originalLabel={usesDefaultApp(reference.path, reference.line) ? "Open with Default App" : "Open in VS Code"}
  onopenoriginal={() => open("original")}
>
  {#key target.requestId}
    {#if !target.result}
      <p role="status">Loading preview…</p>
    {:else if target.result.ok}
      <SourcePreview {...reference} text={target.result.text} />
    {:else}
      <p role="alert">{target.result.error}</p>
    {/if}
  {/key}
</PreviewDialog>

<style>
  p { margin: auto; padding: 12px; }
</style>
