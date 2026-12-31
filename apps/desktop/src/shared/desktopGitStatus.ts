/** Each opaque id admits one status read from the active Project listing. */
export interface ProjectWorktree {
  id: string;
  branch: string;
  folder: string;
  path: string;
  mainCheckout: boolean;
  current: boolean;
}

export type GitFailure = { error: "not-repository" | "no-git" | "timeout" | "too-large" | "unavailable" };
export type GitWorktrees = GitFailure | { worktrees: ProjectWorktree[] };

export const changeGroups = ["staged", "unstaged", "untracked", "conflicts"] as const;
export type ChangeGroup = typeof changeGroups[number];
export interface GitChanges {
  count: number;
  files: { code: string; path: string }[];
}

export interface WorktreeStatus {
  branch: string;
  upstream?: string;
  ahead: number;
  behind: number;
  operation?: string;
  hasSubmodules: boolean;
  changes: Record<ChangeGroup, GitChanges>;
  state: "clean" | "dirty" | "conflict";
  /** Net tracked text lines vs HEAD. Null when only the diff probe failed. */
  lines: { added: number; deleted: number } | null;
}

export type GitStatus = GitFailure | WorktreeStatus;
