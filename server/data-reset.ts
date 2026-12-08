import { chmodSync, existsSync, lstatSync, readdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

export const DATA_RESET_CONFIRMATION = "CLEAR" as const;

export function assertWipeableDataDir(dataDir: string): string {
  const trimmed = dataDir.trim();
  if (!trimmed) throw new Error("Missing data directory.");
  const resolved = resolve(trimmed);
  if (dirname(resolved) === resolved || resolved === resolve(homedir())) {
    throw new Error("Refusing to clear the filesystem root or user home directory.");
  }
  return resolved;
}

function makeWritableTree(targetPath: string): void {
  let stat;
  try {
    stat = lstatSync(targetPath);
  } catch {
    return;
  }
  if (stat.isSymbolicLink()) return;
  if (stat.isDirectory()) {
    try {
      chmodSync(targetPath, 0o700);
    } catch {}
    let children: string[] = [];
    try {
      children = readdirSync(targetPath);
    } catch {}
    for (const child of children) {
      makeWritableTree(join(targetPath, child));
    }
    return;
  }
  try {
    chmodSync(targetPath, 0o600);
  } catch {}
}

export function forceRemovePath(targetPath: string): void {
  try {
    rmSync(targetPath, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  } catch {
    // Downloaded tool versions (e.g. antigravity-acp) lock directories to 0555/0444, causing EACCES on POSIX unlink.
    makeWritableTree(targetPath);
    rmSync(targetPath, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
}

export function wipeDataDirectoryContents(
  dataDir: string,
  options: { keepNames?: ReadonlyArray<string> } = {},
): { removed: number; remaining: string[]; failures: Array<{ entry: string; error: string }> } {
  const root = assertWipeableDataDir(dataDir);
  if (!existsSync(root)) return { removed: 0, remaining: [], failures: [] };
  try {
    chmodSync(root, 0o700);
  } catch {}
  const keep = new Set(options.keepNames ?? []);
  let removed = 0;
  const failures: Array<{ entry: string; error: string }> = [];
  for (const entry of readdirSync(root)) {
    if (keep.has(entry)) continue;
    try {
      forceRemovePath(join(root, entry));
      removed += 1;
    } catch (error) {
      failures.push({ entry, error: error instanceof Error ? error.message : String(error) });
    }
  }
  const remaining = existsSync(root) ? readdirSync(root) : [];
  return { removed, remaining, failures };
}
