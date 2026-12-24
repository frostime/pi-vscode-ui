import type { ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";

import { vi } from "vitest";

import type { FdExecutable } from "../../src/host/file-search/fdExecutable.js";

export const modernFd: FdExecutable = { command: "fd", version: "10.4.2", supportsDirectoryMarkers: true };

/** A stand-in for one fd run: the test decides what it prints and when it exits. */
export class FakeFdProcess extends EventEmitter {
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  /** Like a real process, it is gone a moment after the signal, not inside `kill`. */
  readonly kill = vi.fn(() => {
    queueMicrotask(() => this.exit(null));
    return true;
  });
  #exited = false;

  constructor(readonly args: readonly string[]) {
    super();
  }

  /** A listing of the whole workspace has no result cap; a query's own run has one. */
  get isListing(): boolean {
    return !this.args.includes("--max-results");
  }

  /** The directory fd was asked to search. */
  get cwd(): string | undefined {
    return this.args[this.args.indexOf("--base-directory") + 1];
  }

  print(bytes: Buffer): void {
    this.stdout.emit("data", bytes);
  }

  exit(code: number | null): void {
    if (this.#exited) return;
    this.#exited = true;
    this.emit("close", code);
  }

  /** Prints every path, then exits. */
  finish(code: number, paths: readonly string[] = []): void {
    if (paths.length) this.print(Buffer.from(paths.map((path) => `${path}\0`).join("")));
    this.exit(code);
  }
}

/** A `spawnFd` that records the fd runs it starts, in order. */
export function fakeFdSpawner() {
  const processes: FakeFdProcess[] = [];
  return {
    processes,
    spawnFd: (_command: string, args: readonly string[]): ChildProcess => {
      const process = new FakeFdProcess([...args]);
      processes.push(process);
      return process as unknown as ChildProcess;
    },
    listings: (): FakeFdProcess[] => processes.filter((process) => process.isListing),
    queries: (): FakeFdProcess[] => processes.filter((process) => !process.isListing),
  };
}
