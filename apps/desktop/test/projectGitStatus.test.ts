import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { DesktopProjects } from "../src/main/desktopProjects.js";
import { ProjectGitStatus } from "../src/main/projectGitStatus.js";

const roots: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function repository() {
  const root = mkdtempSync(join(tmpdir(), "frostpi-git-"));
  roots.push(root);
  const main = join(root, "main");
  const linked = join(root, "linked checkout");
  mkdirSync(main);
  const git = (cwd: string, ...args: string[]) => execFileSync("git", [
    "-c", "user.name=Test", "-c", "user.email=test@example.invalid", ...args,
  ], {
    cwd, windowsHide: true, stdio: "pipe",
    env: {
      ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key))),
      GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(root, "empty-config"),
    },
  });
  git(main, "init", "--template=", "-b", "main");
  const write = (cwd: string, path: string, contents: string) => writeFileSync(join(cwd, path), contents);
  function firstCommit() {
    write(main, "before rename.txt", "original\n");
    write(main, "tracked.txt", "one\n");
    git(main, "add", ".");
    git(main, "commit", "-m", "first");
  }
  return { main, linked, root, git, write, firstCommit };
}

async function open(cwd: string) {
  const projects = new DesktopProjects();
  const project = await projects.addProject(cwd);
  const service = new ProjectGitStatus(projects);
  const listing = await service.worktrees(project.id);
  if ("error" in listing) throw new Error(listing.error);
  return { projects, service, project, trees: listing.worktrees };
}

it("uses the Project's enclosing checkout, preserves main-first order and reports net tracked lines without writing the index", async () => {
  const { main, linked, git, write, firstCommit } = repository();
  firstCommit();
  git(main, "worktree", "add", "-b", "feature", linked);
  git(linked, "branch", "--set-upstream-to=main");
  write(linked, "committed.txt", "linked\n");
  git(linked, "add", ".");
  git(linked, "commit", "-m", "ahead");
  write(main, "main.txt", "other\n");
  write(main, ".gitmodules", "");
  git(main, "add", ".");
  git(main, "commit", "-m", "behind");

  git(linked, "mv", "before rename.txt", "after rename.txt");
  write(linked, "tracked.txt", "two\n");
  git(linked, "add", "tracked.txt");
  write(linked, "tracked.txt", "three\nfour\n");
  mkdirSync(join(linked, "sub"));
  write(linked, "sub/未跟踪.txt", "not\ncounted\n");
  git(linked, "config", "core.fsmonitor", "echo invoked > invoked.txt");
  git(linked, "config", "filter.custom.clean", "echo invoked > invoked.txt");
  write(linked, ".gitattributes", "tracked.txt filter=custom\n");
  const index = git(linked, "rev-parse", "--path-format=absolute", "--git-path", "index").toString().trim();
  const before = statSync(index).mtimeMs;
  const { service, trees } = await open(join(linked, "sub"));
  expect(trees).toMatchObject([
    { current: false, mainCheckout: true, branch: "main" },
    { current: true, mainCheckout: false, branch: "feature" },
  ]);
  await expect(service.status(trees[0]!.id)).resolves.toMatchObject({ state: "clean", hasSubmodules: true });
  await expect(service.status(trees[1]!.id)).resolves.toMatchObject({
    hasSubmodules: false, branch: "feature", upstream: "main", ahead: 1, behind: 1, state: "dirty",
    lines: { added: 2, deleted: 1 },
    changes: {
      staged: { count: 2, files: [{ code: "R", path: "after rename.txt" }, { code: "M", path: "tracked.txt" }] },
      unstaged: { count: 1, files: [{ code: "M", path: "tracked.txt" }] },
      untracked: { count: 2, files: [{ path: ".gitattributes" }, { path: "sub/未跟踪.txt" }] },
    },
  });
  expect(existsSync(join(linked, "invoked.txt"))).toBe(false);
  expect(statSync(index).mtimeMs).toBe(before);
}, 20_000);

it("separates merge conflicts and reads the operation from the linked checkout, not the shared Git directory", async () => {
  const { main, linked, git, write, firstCommit } = repository();
  firstCommit();
  git(main, "worktree", "add", "--detach", linked);
  for (const cwd of [main, linked]) {
    write(cwd, "tracked.txt", cwd + "\n");
    git(cwd, "commit", "-am", "edit");
  }
  expect(() => git(linked, "merge", "main")).toThrow();
  const { service, trees } = await open(main);
  const conflict = await service.status(trees[1]!.id);
  if ("error" in conflict) throw new Error(conflict.error);
  expect(conflict.branch).toMatch(/^Detached · [a-f0-9]{8}$/);
  expect(conflict).toMatchObject({
    state: "conflict", operation: "Merge",
    changes: { staged: { count: 0 }, unstaged: { count: 0 }, conflicts: { count: 1, files: [{ code: "UU", path: "tracked.txt" }] } },
  });
  git(linked, "merge", "--abort");
  mkdirSync(join(main, ".git", "rebase-merge"));
  await expect(service.status(trees[0]!.id)).resolves.toMatchObject({ operation: "Rebase", state: "clean" });
}, 20_000);

it("counts beyond the preview cap and handles an unborn HEAD without adding untracked lines", async () => {
  const { main, git, write } = repository();
  write(main, "tracked.txt", "one\ntwo\n");
  git(main, "add", ".");
  for (let i = 0; i < 120; i++) write(main, String(i), "untracked\n");
  const { service, trees } = await open(main);
  const value = await service.status(trees[0]!.id);
  if ("error" in value) throw new Error(value.error);
  expect(value.lines).toEqual({ added: 2, deleted: 0 });
  expect(value.changes.untracked.count).toBe(120);
  expect(value.changes.untracked.files).toHaveLength(100);
}, 20_000);

it.runIf(process.platform === "win32")("does not report Clean when Git skips an unreadable ignore file with exit code zero", async () => {
  const { main } = repository();
  mkdirSync(join(main, ".gitignore"));
  const { service, trees } = await open(main);
  await expect(service.status(trees[0]!.id)).resolves.toEqual({ error: "unavailable" });
});

it("rejects paths, stale handles and other Projects, and does not follow a replacement repository", async () => {
  const { main, linked, root, git, firstCommit } = repository();
  firstCommit();
  git(main, "worktree", "add", "--detach", linked);
  const { service, projects, project, trees } = await open(main);
  await expect(service.worktrees("unknown")).rejects.toThrow();
  await expect(service.status(linked)).rejects.toThrow();
  await expect(service.status({ id: trees[0]!.id, command: "fetch" })).rejects.toThrow();
  renameSync(linked, join(root, "moved"));
  mkdirSync(linked);
  git(linked, "init", "--template=");
  await expect(service.status(trees[1]!.id)).resolves.toEqual({ error: "unavailable" });
  const fresh = await service.worktrees(project.id);
  if ("error" in fresh) throw new Error(fresh.error);
  await expect(service.status(trees[0]!.id)).rejects.toThrow();
  const other = await projects.addProject(root);
  projects.selectProject(other.id);
  await expect(service.status(fresh.worktrees[0]!.id)).rejects.toThrow();
  await expect(service.worktrees(project.id)).rejects.toThrow();
  await expect(service.worktrees(other.id)).resolves.toEqual({ error: "not-repository" });
  vi.stubEnv("PATH", "");
  await expect(service.worktrees(other.id)).resolves.toEqual({ error: "no-git" });
}, 20_000);
