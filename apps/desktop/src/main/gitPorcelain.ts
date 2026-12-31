import type { ChangeGroup, GitChanges, WorktreeStatus } from "../shared/desktopGitStatus.js";

const FILES_PER_GROUP = 100;

export function branchLabel(branch: string | undefined, head: string | undefined): string {
  if (branch && branch !== "(detached)") return branch;
  return head ? "Detached · " + head.slice(0, 8) : "Detached HEAD";
}

/** -z leaves paths (including spaces and tabs) unquoted. Only split the fixed prefix. */
export function parseStatus(output: string): { head: string; status: WorktreeStatus } {
  const changes: Record<ChangeGroup, GitChanges> = {
    staged: { count: 0, files: [] }, unstaged: { count: 0, files: [] },
    untracked: { count: 0, files: [] }, conflicts: { count: 0, files: [] },
  };
  function add(group: ChangeGroup, code: string, path: string): void {
    const list = changes[group];
    list.count++;
    if (list.files.length < FILES_PER_GROUP) list.files.push({ code, path });
  }

  let head = "", branch = "", upstream = "", ahead = 0, behind = 0;
  const records = output.split("\0");
  for (let i = 0; i < records.length; i++) {
    const entry = records[i]!;
    if (!entry) continue;
    if (entry.startsWith("# ")) {
      const [, key, value, other] = entry.split(" ");
      if (key === "branch.oid") head = value!;
      if (key === "branch.head") branch = value!;
      if (key === "branch.upstream") upstream = value!;
      if (key === "branch.ab") { ahead = Number(value); behind = -Number(other); }
      continue;
    }
    if (entry.startsWith("? ")) {
      add("untracked", "?", entry.slice(2));
      continue;
    }
    // Ordinary, renamed/copied and unmerged records have 8, 9 and 10 fields before the path.
    const fields = entry[0] === "1" ? 8 : entry[0] === "2" ? 9 : entry[0] === "u" ? 10 : 0;
    if (!fields) throw new Error("Unexpected Git status record.");
    const path = entry.split(" ").slice(fields).join(" ");
    if (!path) throw new Error("Missing Git status path.");
    if (entry[0] === "u") {
      add("conflicts", entry.slice(2, 4), path);
      continue;
    }
    if (entry[0] === "2") i++; // The next NUL field is the original path, not another change.
    if (entry[2] !== ".") add("staged", entry[2]!, path);
    if (entry[3] !== ".") add("unstaged", entry[3]!, path);
  }
  if (!head || !branch || !Number.isFinite(ahead + behind)) throw new Error("Incomplete Git branch status.");
  const dirty = changes.staged.count + changes.unstaged.count + changes.untracked.count;
  return {
    head,
    status: {
      branch: branchLabel(branch, head), ...(upstream && { upstream }), ahead, behind,
      changes, state: changes.conflicts.count ? "conflict" : dirty ? "dirty" : "clean",
      hasSubmodules: false, lines: { added: 0, deleted: 0 },
    },
  };
}

/** --numstat -z emits two extra path fields for a rename and dashes for binaries. */
export function parseNumstat(output: string): { added: number; deleted: number } {
  let added = 0, deleted = 0;
  const records = output.split("\0");
  for (let i = 0; i < records.length; i++) {
    const entry = records[i]!;
    if (!entry) continue;
    const match = /^(\d+|-)\t(\d+|-)\t/.exec(entry);
    if (!match) throw new Error("Unexpected Git numstat record.");
    if (entry.length === match[0].length) i += 2;
    if (match[1] !== "-") added += Number(match[1]);
    if (match[2] !== "-") deleted += Number(match[2]);
  }
  return { added, deleted };
}
