import { dirname, isAbsolute, relative, sep } from "node:path";

import { canonicalPath, sameCanonicalPath } from "../core/_shared/canonicalPath.js";
import type { RuntimeLogger } from "../core/diagnostics/RuntimeLogger.js";
import type { ModelChoice, SessionRuntime } from "../core/sessions/SessionRuntime.js";
import type { PendingProcessForkView } from "../shared/model/sessionViewModel.js";
import { createForkSnapshot, type ForkSnapshot } from "./forkSnapshot.js";

/** An established Pi entry id, or the view id of a finalized live delivery. */
export type ForkTarget = string | { messageId: string };

interface ForkSource {
  runtime: SessionRuntime;
  sessionId: string;
  sessionFile: string;
  modelChoice: ModelChoice;
}

interface ForkHost {
  logger: RuntimeLogger;
  changed(): void;
  enqueue(queue: "start" | "history", work: () => Promise<void>): Promise<void>;
}

/** Owns the unlisted helper until it can be handed to the Registry as a distinct session. */
export class ParallelFork {
  readonly #abort = new AbortController();
  #phase: PendingProcessForkView["phase"] = "preparing";
  #stopping?: Promise<void>;
  #snapshot?: ForkSnapshot;
  #startupQuestion = false;

  constructor(
    readonly source: ForkSource,
    readonly runtime: SessionRuntime,
    readonly target: ForkTarget,
    readonly host: ForkHost,
  ) {}

  get view(): PendingProcessForkView {
    return {
      operationId: this.runtime.id,
      targetKey: typeof this.target === "string" ? this.target : this.target.messageId,
      phase: this.#phase,
      pendingExtensionUi: this.runtime.view.pendingExtensionUi,
    };
  }

  get snapshotFile(): string | undefined {
    return this.#snapshot?.file;
  }

  runtimeChanged(): void {
    if (this.#phase === "starting" && this.runtime.view.pendingExtensionUi.length) this.#startupQuestion = true;
    this.host.changed();
  }

  async cancel(shutdown = false): Promise<void> {
    if (!shutdown && this.#phase === "finishing") throw new Error("Pi has already created the Fork; it opens in a moment.");
    this.#abort.abort();
    this.#stopping ??= this.runtime.stop();
    await this.#stopping;
  }

  /** An absent result means Pi vetoed or the user cancelled before a confirmed commit. */
  async run(name: string): Promise<string | undefined> {
    const { signal } = this.#abort;
    const { runtime, source } = this;
    let ready = false;
    try {
      // Only the source knows which live bubble was delivered. A cancelled lookup must
      // never stop its RPC connection or let the late result launch a helper.
      const entryId = typeof this.target === "string" ? this.target : await this.#resolveLiveEntry(this.target.messageId);
      signal.throwIfAborted();
      const snapshot = await createForkSnapshot({
        sourceFile: source.sessionFile, sourceSessionId: source.sessionId, cwd: await canonicalPath(runtime.cwd), signal,
      });
      this.#snapshot = snapshot;
      await this.#queued("start", async () => {
        await snapshot.markChildLaunching();
        signal.throwIfAborted();
        this.#phase = "starting";
        await runtime.start(snapshot.file, undefined, (pid) => snapshot.recordChild(pid));
      });
      const opened = runtime.view;
      if (opened.status !== "ready" || opened.sessionId !== snapshot.sessionId || !opened.sessionFile || !sameCanonicalPath(opened.sessionFile, snapshot.file)) {
        throw new Error("Pi did not open the private Fork snapshot.");
      }
      this.#phase = "loading";
      runtime.markHistoryWaiting();
      await this.#queued("history", () => runtime.loadHistory(true));
      this.#phase = "forking";
      this.host.changed();
      const result = await runtime.executeFork(entryId);
      if (result.cancelled) return;

      // A confirmed switch wins over late cancellation. A first-prompt Fork can have a
      // valid path without a file yet; require independent identities, not existence.
      this.#phase = "finishing";
      this.host.changed();
      const target = await runtime.readForkTarget();
      const file = target.sessionFile;
      if (!file || !isAbsolute(file) || !target.sessionId || target.sessionId === source.sessionId || target.sessionId === snapshot.sessionId
        || sameCanonicalPath(file, source.sessionFile) || await insideSnapshot(file, snapshot.file)) {
        throw new Error("Pi did not switch to an independent Fork.");
      }
      await runtime.reconcileFork(name, { id: runtime.id, text: result.text, images: result.images }, source.modelChoice);
      if (runtime.view.sessionId !== target.sessionId || runtime.sessionFile !== file) throw new Error("The Fork target changed.");
      ready = true;
      return file;
    } catch (error) {
      if (this.#phase === "finishing") throw new Error("Pi created the Fork but FrostPi could not open it. Check session history.");
      if (signal.aborted) return;
      // Snapshot creation reports sanitized errors. Never forward raw helper stderr or paths.
      if (!this.#snapshot) throw error;
      if (this.#phase === "starting" && this.#startupQuestion) {
        throw new Error("Pi could not finish starting. An extension may be waiting for input before Pi can read replies.");
      }
      throw new Error(`Parallel Fork failed while ${this.#phase}. The original session is unaffected.`);
    } finally {
      if (!ready) {
        // Cancel may already be stopping the child, including a pending startup.
        await this.#stopping;
        await runtime.dispose();
      }
      await this.#snapshot?.dispose().catch(() => this.host.logger.error("Failed to remove a private Fork snapshot."));
    }
  }

  async #resolveLiveEntry(messageId: string): Promise<string> {
    const { signal } = this.#abort;
    signal.throwIfAborted();
    const lookup = this.source.runtime.resolveLiveForkEntry(messageId);
    // Avoid an unhandled rejection if cancellation settles the race before lookup rejects.
    void lookup.catch(() => undefined);
    let onAbort!: () => void;
    const cancelled = new Promise<never>((_, reject) => {
      onAbort = () => reject(new Error("Fork cancelled during lookup."));
      signal.addEventListener("abort", onAbort, { once: true });
    });
    try {
      return await Promise.race([lookup, cancelled]);
    } finally {
      signal.removeEventListener("abort", onAbort);
    }
  }

  async #queued(queue: "start" | "history", work: () => Promise<void>): Promise<void> {
    const { signal } = this.#abort;
    signal.throwIfAborted();
    // Free a cancelled snapshot immediately even if an unrelated job is still queued.
    let release!: () => void;
    const cancelled = new Promise<void>((resolve) => { release = resolve; });
    signal.addEventListener("abort", release, { once: true });
    const job = this.host.enqueue(queue, async () => {
      signal.removeEventListener("abort", release);
      if (!signal.aborted) await work();
    });
    void job.catch(() => undefined);
    try {
      await Promise.race([job, cancelled]);
    } finally {
      signal.removeEventListener("abort", release);
    }
    signal.throwIfAborted();
  }
}

async function insideSnapshot(file: string, snapshot: string): Promise<boolean> {
  const root = dirname(snapshot);
  const target = await canonicalPath(file);
  const path = relative(root, target);
  return !isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`);
}
