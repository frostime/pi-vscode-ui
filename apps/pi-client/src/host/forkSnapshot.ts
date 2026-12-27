import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { constants, type BigIntStats } from "node:fs";
import { lstat, mkdir, open, readdir, readlink, realpath, rename, rmdir, unlink, writeFile, type FileHandle } from "node:fs/promises";
import { hostname, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, parse } from "node:path";
import { promisify } from "node:util";

const BLOCK_SIZE = 64 * 1024;
const OWNER_FILE = "owner.json";
const NEXT_OWNER_FILE = "owner.next";
// Pi opens explicit absolute paths regardless of suffix. Neither Pi nor FrostPi's
// recursive Resume scan should ever discover this file, even under a custom session root.
const SNAPSHOT_FILE = "session.frostpi-snapshot";

export function isForkSnapshotPath(file: string): boolean {
  return basename(file).toLowerCase() === SNAPSHOT_FILE;
}

const OPERATION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const WINDOWS = process.platform === "win32";
const READ_REGULAR = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
const execFileAsync = promisify(execFile);

export interface ForkSnapshot {
  readonly file: string;
  readonly sessionId: string;
  /** Await immediately before spawning. A crash before PID registration leaves ownership uncertain. */
  markChildLaunching(): Promise<void>;
  recordChild(pid: number): Promise<void>;
  /** The caller must first stop the helper or confirm it has switched to the target file. */
  dispose(): Promise<void>;
}

type Ownership = {
  operationId: string;
  hostScope: string;
  hostPid: number;
  // null is an uncertain launch; absence proves no launch was attempted.
  childPid?: number | null | undefined;
};

type PrivateDirectory = { path: string; stats: BigIntStats };

class SnapshotError extends Error {}

export async function createForkSnapshot(
  { sourceFile, sourceSessionId, cwd, signal }: { sourceFile: string; sourceSessionId: string; cwd: string; signal: AbortSignal },
  testRoot?: string,
): Promise<ForkSnapshot> {
  checkCancellation(signal);
  if (!isFullyQualified(sourceFile) || !sourceSessionId || !isFullyQualified(cwd)) {
    throw new SnapshotError("The Fork source must have a known session identity and absolute file and working directory paths.");
  }

  let directory: PrivateDirectory | undefined;
  let failure = "Unable to create a private Fork snapshot.";
  try {
    const root = await snapshotRoot(true, testRoot, signal);
    if (!root) throw new Error();
    const operationId = randomUUID();
    const ownership: Ownership = { operationId, hostPid: process.pid, hostScope: await hostScope() };
    checkCancellation(signal);
    const path = join(root, operationId);
    await mkdir(path, { mode: 0o700 }); // exclusive: never take ownership of a pre-existing path
    directory = await privateDirectory(path);
    await writeFile(join(path, OWNER_FILE), JSON.stringify(ownership), { flag: "wx", mode: 0o600 });

    const file = join(path, SNAPSHOT_FILE);
    const sessionId = randomUUID();
    failure = "Unable to read the source session for Fork or write its private snapshot.";
    await copySnapshot(sourceFile, sourceSessionId, cwd, signal, file, sessionId);
    checkCancellation(signal);
    return ownedSnapshot(directory, file, sessionId, ownership);
  } catch (error) {
    if (directory) {
      try {
        await removeSnapshot(directory);
      } catch {
        // Keep the ownership record for a later sweep. Do not replace the original error.
      }
    }
    checkCancellation(signal);
    throw error instanceof SnapshotError ? error : new SnapshotError(failure);
  }
}

export async function sweepForkSnapshots(testRoot?: string): Promise<void> {
  let failed = false;
  try {
    const root = await snapshotRoot(false, testRoot);
    if (!root) return;
    const scope = await hostScope();
    for (const name of await readdir(root)) {
      if (!OPERATION_ID.test(name)) continue;
      let directory: PrivateDirectory;
      let owner: Ownership | undefined;
      try {
        directory = await privateDirectory(join(root, name));
        owner = await readOwnership(directory, name, scope);
      } catch {
        continue; // Unreadable or unverified is not evidence of ownership.
      }
      if (!owner || !hasExited(owner.hostPid) || owner.childPid === null ||
        (owner.childPid !== undefined && !hasExited(owner.childPid))) continue;
      try {
        await removeSnapshot(directory);
      } catch {
        failed = true;
      }
    }
  } catch {
    throw new SnapshotError("Unable to inspect private Fork snapshots for cleanup.");
  }
  if (failed) throw new SnapshotError("Unable to clean up an abandoned private Fork snapshot.");
}

function ownedSnapshot(directory: PrivateDirectory, file: string, sessionId: string, owner: Ownership): ForkSnapshot {
  let childPid = owner.childPid;
  async function updateChild(pid: number | null): Promise<void> {
    try {
      const next = join(directory.path, NEXT_OWNER_FILE);
      await writeFile(next, JSON.stringify({ ...owner, childPid: pid }), { flag: "wx", mode: 0o600 });
      // Sweepers see either the old complete record or the new complete record.
      await rename(next, join(directory.path, OWNER_FILE));
      childPid = pid;
    } catch {
      throw new SnapshotError("Unable to record private Fork process ownership.");
    }
  }
  return {
    file,
    sessionId,
    async markChildLaunching() {
      if (childPid !== undefined) throw new SnapshotError("Fork helper launch was already recorded.");
      await updateChild(null);
    },
    async recordChild(pid) {
      if (childPid !== null || !isPid(pid)) throw new SnapshotError("Invalid Fork helper process ownership.");
      await updateChild(pid);
    },
    async dispose() {
      try {
        await removeSnapshot(directory);
      } catch {
        throw new SnapshotError("Unable to remove the private Fork snapshot.");
      }
    },
  };
}

async function copySnapshot(sourceFile: string, sourceId: string, cwd: string, signal: AbortSignal, file: string, sessionId: string): Promise<void> {
  checkCancellation(signal);
  const before = await lstat(sourceFile, { bigint: true });
  if (!before.isFile()) throw new SnapshotError("The Fork source is not a regular session file.");
  // Refuse a substituted symlink or FIFO on POSIX. Windows is checked by file identity.
  const source = await open(sourceFile, READ_REGULAR);
  try {
    const initial = await source.stat({ bigint: true });
    if (!initial.isFile() || !sameFile(initial, before)) throw sourceChanged();
    const size = Number(initial.size);
    if (!Number.isSafeInteger(size)) throw new SnapshotError("The Fork source is too large to copy safely.");

    const buffer = Buffer.allocUnsafe(BLOCK_SIZE);
    const prefix = buffer.subarray(0, Math.min(size, buffer.length));
    await readExactly(source, prefix, 0, signal);
    const headerEnd = prefix.indexOf(0x0a) + 1;
    if (!headerEnd) throw unsupportedHeader();
    const header = rewriteHeader(prefix.subarray(0, headerEnd - 1), sourceId, sessionId, cwd);

    // Fix the byte bound at open. Scan back to the final complete line, then copy
    // opaque entry bytes forward (never decode entries or write the incomplete tail).
    let end = size;
    while (end > headerEnd) {
      const start = Math.max(headerEnd, end - buffer.length);
      const block = buffer.subarray(0, end - start);
      await readExactly(source, block, start, signal);
      const lineEnd = block.lastIndexOf(0x0a);
      if (lineEnd >= 0) {
        end = start + lineEnd + 1;
        break;
      }
      end = start;
    }

    checkCancellation(signal);
    const target = await open(file, "wx", 0o600);
    try {
      await writeAll(target, header, signal);
      for (let position = headerEnd; position < end;) {
        const block = buffer.subarray(0, Math.min(end - position, buffer.length));
        await readExactly(source, block, position, signal);
        await writeAll(target, block, signal);
        position += block.length;
      }
    } finally {
      await target.close();
    }
    const after = await lstat(sourceFile, { bigint: true });
    if (!after.isFile() || !sameFile(initial, after) || after.size < initial.size ||
      (after.size === initial.size && (initial.mtimeNs !== after.mtimeNs || initial.ctimeNs !== after.ctimeNs))) {
      throw sourceChanged();
    }
  } finally {
    await source.close();
  }
}

function rewriteHeader(bytes: Uint8Array, sourceId: string, sessionId: string, cwd: string): Buffer {
  let header: unknown;
  try {
    header = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw unsupportedHeader();
  }
  if (!isRecord(header) || header.type !== "session" || header.version !== 3) throw unsupportedHeader();
  if (header.id !== sourceId) throw new SnapshotError("The Fork source session identity does not match the running session.");
  return Buffer.from(`${JSON.stringify({ ...header, id: sessionId, cwd })}\n`);
}

async function readExactly(handle: FileHandle, buffer: Buffer, position: number, signal?: AbortSignal): Promise<void> {
  for (let offset = 0; offset < buffer.length;) {
    if (signal) checkCancellation(signal);
    const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, position + offset);
    if (bytesRead === 0) throw sourceChanged();
    offset += bytesRead;
  }
}

async function writeAll(handle: FileHandle, buffer: Buffer, signal: AbortSignal): Promise<void> {
  for (let offset = 0; offset < buffer.length;) {
    checkCancellation(signal);
    const { bytesWritten } = await handle.write(buffer, offset, buffer.length - offset, null);
    if (bytesWritten === 0) throw new SnapshotError("Unable to write the private Fork snapshot.");
    offset += bytesWritten;
  }
}

async function snapshotRoot(create: boolean, testRoot?: string, signal?: AbortSignal): Promise<string | undefined> {
  if (testRoot !== undefined && (!isFullyQualified(testRoot) || ["", ".", ".."].includes(basename(testRoot)))) throw new Error();
  if (WINDOWS) {
    const systemRoot = process.env.SystemRoot;
    if (!systemRoot || !isFullyQualified(systemRoot)) throw new Error();
    const { stdout } = await execFileAsync(join(systemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), [
      "-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(WINDOWS_SNAPSHOT_ROOT, "utf16le").toString("base64"),
    ], { windowsHide: true, timeout: 10_000, maxBuffer: 64 * 1024, signal, env: {
      SystemRoot: systemRoot, FROSTPI_SNAPSHOT_CREATE: create ? "1" : "0", FROSTPI_SNAPSHOT_TEST_ROOT: testRoot ?? "",
    } });
    if (!stdout.trim()) return undefined;
    const root = Buffer.from(stdout.trim(), "base64").toString("utf8");
    return (await privateDirectory(root)).path;
  }

  const parent = await realpath(testRoot ? dirname(testRoot) : tmpdir());
  const uid = currentUid();
  // Prove other local users cannot substitute a parent. A trusted sticky dir
  // (e.g. /tmp) also protects names owned by this user or root.
  for (let path = parent;; path = dirname(path)) {
    const stats = await lstat(path, { bigint: true });
    if (!stats.isDirectory() || (stats.uid !== uid && stats.uid !== 0n) ||
      ((stats.mode & 0o022n) !== 0n && (stats.mode & 0o1000n) === 0n)) throw new Error();
    if (dirname(path) === path) break;
  }
  const root = join(parent, testRoot ? basename(testRoot) : `frostpi-fork-snapshots-${uid}`);
  if (create) {
    try {
      await mkdir(root, { mode: 0o700 });
    } catch (error) {
      if (!hasCode(error, "EEXIST")) throw error;
    }
  }
  try {
    return (await privateDirectory(root)).path;
  } catch (error) {
    if (!create && hasCode(error, "ENOENT")) return undefined;
    throw error;
  }
}

// Windows Node modes do not describe DACLs. Use the real current account's
// LocalAppData known folder, verify its boundary, and require a protected DACL
// on the application root. Exclusively created operation directories inherit it.
const WINDOWS_SNAPSHOT_ROOT = String.raw`
$ErrorActionPreference = 'Stop'
try {
  $sidType = [Security.Principal.SecurityIdentifier]
  $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
  $system = [Security.Principal.SecurityIdentifier]::new('S-1-5-18')
  $admins = [Security.Principal.SecurityIdentifier]::new('S-1-5-32-544')
  $parent = [IO.DirectoryInfo]::new([Environment]::GetFolderPath('LocalApplicationData'))
  for ($dir = $parent; $null -ne $dir; $dir = $dir.Parent) {
    if (!$dir.Exists -or ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'directory' }
  }
  $parentAcl = $parent.GetAccessControl()
  if (!$sid.Equals($parentAcl.GetOwner($sidType))) { throw 'owner' }
  $replaceRights = [Security.AccessControl.FileSystemRights]'Delete,DeleteSubdirectoriesAndFiles,ChangePermissions,TakeOwnership'
  foreach ($rule in $parentAcl.GetAccessRules($true, $true, $sidType)) {
    $id = $rule.IdentityReference
    if (!$id.Equals($sid) -and !$id.Equals($system) -and !$id.Equals($admins) -and
        $rule.AccessControlType -eq 'Allow' -and ($rule.FileSystemRights -band $replaceRights)) { throw 'parent acl' }
  }
  $root = [IO.Path]::Combine($parent.FullName, 'FrostPi-ForkSnapshots')
  if ($env:FROSTPI_SNAPSHOT_TEST_ROOT) {
    $root = [IO.Path]::GetFullPath($env:FROSTPI_SNAPSHOT_TEST_ROOT)
    if (![String]::Equals([IO.Path]::GetDirectoryName($root), $parent.FullName, 'OrdinalIgnoreCase')) { throw 'test root' }
  }
  if ($env:FROSTPI_SNAPSHOT_CREATE -eq '1') {
    $acl = [Security.AccessControl.DirectorySecurity]::new()
    $acl.SetOwner($sid)
    $acl.SetAccessRuleProtection($true, $false)
    foreach ($id in @($sid, $system)) {
      $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($id, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow'))
    }
    [void][IO.Directory]::CreateDirectory($root, $acl)
  }
  $dir = [IO.DirectoryInfo]::new($root)
  if (!$dir.Exists) { exit 0 }
  if ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'reparse point' }
  $acl = $dir.GetAccessControl()
  if (!$acl.AreAccessRulesProtected -or !$sid.Equals($acl.GetOwner($sidType))) { throw 'root owner' }
  $userInherits = $false
  foreach ($rule in $acl.GetAccessRules($true, $true, $sidType)) {
    if ($rule.AccessControlType -ne 'Allow' -or (!$rule.IdentityReference.Equals($sid) -and !$rule.IdentityReference.Equals($system))) { throw 'root acl' }
    if ($rule.IdentityReference.Equals($sid) -and $rule.FileSystemRights -eq 'FullControl' -and
        $rule.InheritanceFlags -eq 'ContainerInherit,ObjectInherit' -and $rule.PropagationFlags -eq 'None') { $userInherits = $true }
  }
  if (!$userInherits) { throw 'inheritance' }
  [Console]::Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($root)))
} catch { exit 1 }
`;

async function privateDirectory(path: string): Promise<PrivateDirectory> {
  const stats = await lstat(path, { bigint: true });
  if (!stats.isDirectory() || (!WINDOWS && (stats.uid !== currentUid() || (stats.mode & 0o7777n) !== 0o700n))) throw new Error();
  return { path, stats };
}

async function readOwnership(directory: PrivateDirectory, operationId: string, scope: string): Promise<Ownership | undefined> {
  const path = join(directory.path, OWNER_FILE);
  const before = await lstat(path, { bigint: true });
  if (!before.isFile() || before.nlink !== 1n || (!WINDOWS && (before.uid !== currentUid() || (before.mode & 0o077n) !== 0n))) return;
  const file = await open(path, READ_REGULAR);
  try {
    const stats = await file.stat({ bigint: true });
    if (!sameFile(before, stats) || stats.size > 1024n) return;
    const bytes = Buffer.alloc(Number(stats.size));
    await readExactly(file, bytes, 0);
    const owner: unknown = JSON.parse(bytes.toString("utf8"));
    if (!isRecord(owner) || owner.operationId !== operationId || owner.hostScope !== scope || !isPid(owner.hostPid) ||
      (owner.childPid !== undefined && owner.childPid !== null && !isPid(owner.childPid))) return;
    return { operationId, hostScope: scope, hostPid: owner.hostPid, childPid: owner.childPid };
  } finally {
    await file.close();
  }
}

async function removeSnapshot(directory: PrivateDirectory): Promise<void> {
  try {
    const current = await privateDirectory(directory.path);
    if (!sameFile(directory.stats, current.stats)) throw new Error();
    const entries = await readdir(directory.path);
    if (entries.some((entry) => entry !== SNAPSHOT_FILE && entry !== OWNER_FILE && entry !== NEXT_OWNER_FILE)) throw new Error();
    // Unlink only the known leaves; never recursively delete a directory tree.
    await unlink(join(directory.path, SNAPSHOT_FILE)).catch(ignoreMissing);
    await unlink(join(directory.path, NEXT_OWNER_FILE)).catch(ignoreMissing);
    await unlink(join(directory.path, OWNER_FILE)).catch(ignoreMissing);
    await rmdir(directory.path);
  } catch (error) {
    ignoreMissing(error);
  }
}

async function hostScope(): Promise<string> {
  if (process.platform !== "linux") return hostname();
  // A temp mount can be visible from a container where the same PID is not visible.
  const namespace = await readlink("/proc/self/ns/pid");
  // The host's initial namespace survives as the same identifier across reboots.
  // Including the boot id would strand every crash remnant on persistent local temp storage.
  return `${hostname()}:${namespace}`;
}

function hasExited(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return hasCode(error, "ESRCH");
  }
}

function sameFile(a: BigIntStats, b: BigIntStats): boolean {
  return a.ino !== 0n && a.dev === b.dev && a.ino === b.ino;
}

function isFullyQualified(path: string): boolean {
  // Windows considers '\\file' absolute, but still resolves it on the current drive.
  return isAbsolute(path) && (!WINDOWS || parse(path).root.length > 1);
}

function isPid(pid: unknown): pid is number {
  return typeof pid === "number" && Number.isInteger(pid) && pid > 0 && pid <= 0x7fffffff;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function currentUid(): bigint {
  return BigInt(process.getuid!());
}

function hasCode(error: unknown, code: string): boolean {
  return isRecord(error) && error.code === code;
}

function ignoreMissing(error: unknown): void {
  if (!hasCode(error, "ENOENT")) throw error;
}

function checkCancellation(signal: AbortSignal): void {
  if (!signal.aborted) return;
  const error = new SnapshotError("Fork snapshot creation was cancelled.");
  error.name = "AbortError";
  throw error;
}

function sourceChanged(): SnapshotError {
  return new SnapshotError("The source session changed while preparing the Fork snapshot.");
}

function unsupportedHeader(): SnapshotError {
  return new SnapshotError("The Fork source does not have a supported Pi session header.");
}
