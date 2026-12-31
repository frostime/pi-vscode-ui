import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readdir, stat } from "node:fs/promises";
import { basename, isAbsolute, join, relative } from "node:path";
import { promisify } from "node:util";
import { sameCanonicalPath } from "@frostime/pi-client/core/_shared/canonicalPath";
import { parseGitWorktreeList } from "@frostime/pi-client/host/sessions/SessionWorkingDirectories";
import type { DesktopProject } from "../shared/desktopBridge.js";
import type { GitFailure, GitStatus, GitWorktrees, ProjectWorktree } from "../shared/desktopGitStatus.js";
import type { DesktopProjects } from "./desktopProjects.js";
import { branchLabel, parseNumstat, parseStatus } from "./gitPorcelain.js";

const execFileAsync = promisify(execFile);
const GIT_TIMEOUT_MS = 5_000;
const MAX_OUTPUT = 8 * 1024 * 1024;

function failure(error: unknown): GitFailure {
  const { code, killed, stderr, syscall } = error as NodeJS.ErrnoException & { killed?: boolean; stderr?: string };
  if (code === "ENOENT" && syscall?.startsWith("spawn")) return { error: "no-git" };
  if (killed) return { error: "timeout" };
  if (code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return { error: "too-large" };
  if (stderr?.includes("not a git repository") || stderr?.includes("must be run in a work tree")) {
    return { error: "not-repository" };
  }
  return { error: "unavailable" };
}

// Use -C, not the checkout as the process launch directory. In particular, a
// project's git.exe must not participate in Windows executable resolution.
async function git(cwd: string, ...args: string[]): Promise<string> {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
  const result = execFileAsync("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "-C", cwd, ...args], {
    windowsHide: true, timeout: GIT_TIMEOUT_MS, maxBuffer: MAX_OUTPUT, encoding: "utf8",
    env: { ...env, LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", GIT_NO_LAZY_FETCH: "1", GIT_ALLOW_PROTOCOL: "" },
  });
  result.child.stdin?.end(); // hash-object --stdin reads the empty tree for an unborn branch.
  const { stdout, stderr } = await result;
  // Git can exit 0 after skipping an unreadable directory or ignore file.
  // Do not turn partial traversal into "Clean". Other warnings (e.g. CRLF) are benign.
  if (/^(?:warning|error): (?:could not open directory|unable to (?:access|read)|cannot (?:open|read)|.*Permission denied)/im.test(stderr)) {
    throw new Error("Incomplete Git inspection.");
  }
  return stdout;
}

async function location(cwd: string) {
  const paths = await git(cwd, "rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir", "--absolute-git-dir");
  const [root, common, directory] = paths.trimEnd().split(/\r?\n/);
  if (!root || !common || !directory || ![root, common, directory].every(isAbsolute)) throw new Error("Invalid Git location.");
  return { root, common, directory };
}

// Even read-only status/diff can start repository-configured clean or long-running
// process filters. Override the configured drivers without reading their command text.
async function filterOverrides(cwd: string): Promise<string[]> {
  const names = await git(cwd, "config", "--name-only", "--null", "--list");
  const drivers = names.split("\0").filter((key) => /^filter\..+\.(clean|process)$/is.test(key));
  return [...new Set(drivers)].flatMap((key) => ["-c", key + "="]);
}

async function readStatus(path: string, common: string): Promise<GitStatus> {
  try {
    // A linked checkout may have been deleted or replaced since worktree list.
    // Never fall through to a containing checkout or inspect another repository.
    const actual = await location(path);
    if (!sameCanonicalPath(actual.root, path) || !sameCanonicalPath(actual.common, common)) return { error: "unavailable" };
    const filters = await filterOverrides(path);
    const output = await git(path, ...filters, "status", "--porcelain=v2", "--branch", "--ahead-behind",
      "--untracked-files=all", "--ignore-submodules=dirty", "-z");
    const { head, status } = parseStatus(output);
    // Do not recurse into submodules: their own filters would escape the
    // overrides above. Still report changes to the recorded gitlink itself.
    status.hasSubmodules = await stat(join(path, ".gitmodules")).then(() => true, (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return false;
      throw error;
    });
    const markers = await readdir(actual.directory);
    if (markers.includes("rebase-merge") || markers.includes("rebase-apply")) status.operation = "Rebase";
    else if (markers.includes("MERGE_HEAD")) status.operation = "Merge";
    else if (markers.includes("CHERRY_PICK_HEAD")) status.operation = "Cherry-pick";
    else if (markers.includes("REVERT_HEAD")) status.operation = "Revert";
    else if (markers.includes("BISECT_START")) status.operation = "Bisect";

    const { staged, unstaged, conflicts } = status.changes;
    if (staged.count || unstaged.count || conflicts.count) {
      try {
        // Compare once, not index + worktree: edits to the same line must not count twice.
        const base = head === "(initial)" ? (await git(path, "hash-object", "-t", "tree", "--stdin")).trim() : head;
        status.lines = parseNumstat(await git(path, ...filters, "diff", "--numstat", "-z", "--no-ext-diff",
          "--no-textconv", "--ignore-submodules=dirty", base, "--"));
      } catch {
        status.lines = null;
      }
    }
    return status;
  } catch (error) {
    return failure(error);
  }
}

interface Listing {
  project: DesktopProject;
  targets: Map<string, { path: string; common: string }>;
}

/** One top-bar menu, one short-lived set of ids. No renderer-provided paths
 * and no Git activity on startup, Project broadcasts, or the Pi session path. */
export class ProjectGitStatus {
  #listing?: Listing;
  constructor(private readonly projects: DesktopProjects) {}

  async worktrees(projectId: unknown): Promise<GitWorktrees> {
    const project = this.projects.selected;
    if (!project || project.id !== projectId) throw new Error("Invalid Git Project.");
    const listing: Listing = { project, targets: new Map() };
    this.#listing = listing;
    try {
      const { root, common } = await location(project.cwd);
      const entries = parseGitWorktreeList(await git(root, "worktree", "list", "--porcelain", "-z"));
      const worktrees: ProjectWorktree[] = [];
      for (const entry of entries) {
        if (entry.bare || entry.prunable) continue;
        const id = randomUUID();
        listing.targets.set(id, { path: entry.path, common });
        worktrees.push({
          id, path: entry.path, folder: basename(entry.path), mainCheckout: entry === entries[0],
          current: relative(entry.path, root) === "", branch: branchLabel(entry.branch, entry.head),
        });
      }
      if (!worktrees.some((tree) => tree.current)) return { error: "unavailable" };
      return { worktrees };
    } catch (error) {
      return failure(error);
    }
  }

  async status(id: unknown): Promise<GitStatus> {
    const listing = this.#listing;
    if (!listing || listing.project !== this.projects.selected || typeof id !== "string") throw new Error("Invalid Git worktree.");
    const target = listing.targets.get(id);
    if (!target) throw new Error("Invalid Git worktree.");
    listing.targets.delete(id);
    return readStatus(target.path, target.common);
  }
}
