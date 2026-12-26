<script lang="ts">
  import { onMount } from "svelte";

  import type { MarkdownImageFailureReason } from "$shared/bridge/hostToWebview";
  import { postToHost } from "../../bridge/hostBridge";
  import ImageLightbox from "./ImageLightbox.svelte";
  import { loadArtifactImage } from "./markdown/markdownImageClient";
  import { decodeImageBase64, markdownImageBlob } from "./markdown/markdownImageBlob";

  let { path, onclose }: { path: string; onclose: () => void } = $props();
  let url = $state<string | undefined>(undefined);
  let error = $state<string | undefined>(undefined);
  let busy = $state(true);
  let disposed = false;
  const title = $derived(path.split(/[\\/]/).at(-1) ?? path);

  const errors: Record<MarkdownImageFailureReason, string> = {
    invalidSource: "This path is not supported for preview.",
    notFound: "The image file was not found.",
    notAFile: "The image source is not a file.",
    tooLarge: "The image exceeds the configured image size limit.",
    unsupportedType: "This image format is not supported for preview.",
    readFailed: "Could not read the image file.",
  };

  onMount(() => {
    void refresh();
    return () => {
      disposed = true;
      if (url) URL.revokeObjectURL(url);
    };
  });

  function clearImage(): void {
    if (url) URL.revokeObjectURL(url);
    url = undefined;
  }

  function fail(message: string): void {
    clearImage();
    error = message;
  }

  async function refresh(): Promise<void> {
    busy = true;
    error = undefined;
    try {
      const result = await loadArtifactImage(path);
      if (disposed) return;
      if (!result.ok) return fail(errors[result.reason]);
      const image = markdownImageBlob(result.mimeType, decodeImageBase64(result.data));
      if (!image.ok) return fail(image.error);
      clearImage();
      url = URL.createObjectURL(image.blob);
    } catch {
      if (!disposed) fail(errors.readFailed);
    } finally {
      if (!disposed) busy = false;
    }
  }
</script>

<ImageLightbox
  src={url}
  alt={title}
  {title}
  {busy}
  {error}
  {onclose}
  onrefresh={refresh}
  onimageerror={() => fail("Could not display the image file.")}
  onopenoriginal={() => postToHost({ type: "openFile", path, artifactMode: "original" })}
/>
