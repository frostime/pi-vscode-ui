/** Apply deferred appearance changes without replacing an active selection. */
export function upgradeWhenUnselected(
  root: HTMLElement,
  nodes: readonly HTMLElement[],
  ready: Promise<boolean>,
  apply: (node: HTMLElement) => void,
): () => void {
  const abort = new AbortController();
  const document = root.ownerDocument;
  const pending = new Set(nodes);
  function upgrade(): void {
    if (abort.signal.aborted || !root.isConnected) return;
    const selection = document.getSelection();
    for (const node of pending) {
      if (!root.contains(node)) {
        pending.delete(node);
        continue;
      }
      if (selection && !selection.isCollapsed && selection.getRangeAt(0).intersectsNode(node)) continue;
      pending.delete(node);
      apply(node);
    }
    if (pending.size) document.addEventListener("selectionchange", upgrade, { signal: abort.signal });
    else document.removeEventListener("selectionchange", upgrade);
  }
  void ready.then((loaded) => { if (loaded) upgrade(); });
  return () => abort.abort();
}
