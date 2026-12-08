import { existsSync, readdirSync, rmSync } from "node:fs";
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

export function wipeDataDirectoryContents(
  dataDir: string,
  options: { keepNames?: ReadonlyArray<string> } = {},
): { removed: number; remaining: string[] } {
  const root = assertWipeableDataDir(dataDir);
  if (!existsSync(root)) return { removed: 0, remaining: [] };
  const keep = new Set(options.keepNames ?? []);
  let removed = 0;
  for (const entry of readdirSync(root)) {
    if (keep.has(entry)) continue;
    rmSync(join(root, entry), { recursive: true, force: true });
    removed += 1;
  }
  const remaining = existsSync(root) ? readdirSync(root) : [];
  return { removed, remaining };
}
