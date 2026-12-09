import { vi } from "vitest";
import type * as vscode from "vscode";

/**
 * An in-memory `vscode.workspace.fs` holding the extension's workspace storage directory,
 * with failures and a rename gate a test turns on. A test file passes `vscodeStorageModule`
 * to `vi.mock("vscode")` and calls `resetDisk` before each test.
 */
export type StorageOperation = "createDirectory" | "readFile" | "writeFile" | "rename";

class FileSystemError extends Error {
  constructor(readonly code: string) { super(code); }
}

interface FakeUri { path: string; toString(): string }

export const disk = {
  files: new Map<string, Uint8Array>(),
  /** Targets of the renames that succeeded, in order. */
  renames: [] as string[],
  /** Operations that fail with `NoPermissions`, as on a full or read-only disk. */
  failing: new Set<StorageOperation>(),
  /** While set, a rename waits for it: its temporary file is written and the state file not yet replaced. */
  renameGate: undefined as Promise<void> | undefined,
};

function normalize(path: string): string {
  const parts: string[] = [];
  for (const part of path.split("/")) {
    if (part === "..") parts.pop();
    else if (part) parts.push(part);
  }
  return `/${parts.join("/")}`;
}

function uri(path: string): FakeUri {
  const normalized = normalize(path);
  return { path: normalized, toString: () => normalized };
}

function attempt(operation: StorageOperation): Promise<void> {
  return disk.failing.has(operation) ? Promise.reject(new FileSystemError("NoPermissions")) : Promise.resolve();
}

export const vscodeStorageModule = {
  FileSystemError,
  Uri: {
    file: (path: string) => uri(path),
    joinPath: (base: FakeUri, ...parts: string[]) => uri([base.path, ...parts].join("/")),
  },
  window: { showWarningMessage: vi.fn(() => Promise.resolve(undefined)) },
  workspace: {
    fs: {
      createDirectory: vi.fn(() => attempt("createDirectory")),
      readFile: vi.fn((file: FakeUri) => attempt("readFile").then(() => {
        const bytes = disk.files.get(file.path);
        if (!bytes) throw new FileSystemError("FileNotFound");
        return bytes;
      })),
      writeFile: vi.fn((file: FakeUri, bytes: Uint8Array) => attempt("writeFile").then(() => {
        disk.files.set(file.path, bytes);
      })),
      rename: vi.fn((from: FakeUri, to: FakeUri) => Promise.resolve(disk.renameGate).then(() => attempt("rename")).then(() => {
        const bytes = disk.files.get(from.path);
        if (!bytes) throw new FileSystemError("FileNotFound");
        disk.files.delete(from.path);
        disk.files.set(to.path, bytes);
        disk.renames.push(to.path);
      })),
      delete: vi.fn((file: FakeUri) => disk.files.delete(file.path)
        ? Promise.resolve()
        : Promise.reject(new FileSystemError("FileNotFound"))),
    },
  },
};

const STORAGE_DIRECTORY = "/remote/.vscode-server/data/User/workspaceStorage/abc/frostime.frostpi";
/** `context.storageUri` of a window on a remote folder. */
export const STORAGE = uri(STORAGE_DIRECTORY) as unknown as vscode.Uri;
export const STATE_FILE = `${STORAGE_DIRECTORY}/frostpi-state.json`;

export function resetDisk(): void {
  disk.files.clear();
  disk.renames.length = 0;
  disk.failing.clear();
  disk.renameGate = undefined;
  vi.clearAllMocks();
}

/** The state file's content. */
export function stored(): unknown {
  return JSON.parse(new TextDecoder().decode(disk.files.get(STATE_FILE)));
}

/** Everything in the storage directory except the state file. */
export function otherFiles(): string[] {
  return [...disk.files.keys()].filter((path) => path !== STATE_FILE);
}

/** A stand-in for `context.workspaceState`, VS Code's own copy on the client's computer. */
export function workspaceState(values: Record<string, unknown> = {}) {
  const update = vi.fn<(key: string, value: unknown) => Promise<void>>(() => Promise.resolve());
  return { get: <T>(key: string) => values[key] as T | undefined, update };
}
