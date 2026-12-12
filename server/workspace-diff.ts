import { realpathSync } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";

export interface FolderEntryStat {
  size: number;
  mtimeMs: number;
}

export type FolderSnapshot = Map<string, FolderEntryStat>;

export interface FolderDiff {
  changed: string[];
  added: string[];
  deleted: string[];
}

const MAX_ENTRIES = 2_000;
const MAX_DEPTH = 8;

const SKIP_DIRS = new Set([
  ".git",
  ".svn",
  ".hg",
  ".lantera-secrets",
  ".claude",
  ".agents",
  ".grok",
  "node_modules",
  "bower_components",
  ".pnpm-store",
  ".venv",
  "venv",
  ".direnv",
  "__pycache__",
  ".pytest_cache",
  ".mypy_cache",
  ".ruff_cache",
  ".tox",
  ".gradle",
  "Pods",
  ".cache",
  ".parcel-cache",
  ".turbo",
  ".vite",
  ".next",
  ".nuxt",
  ".output",
  ".svelte-kit",
  ".terraform",
  "coverage",
  "logs",
]);

const SKIP_FILES = new Set([".DS_Store", "Thumbs.db"]);
const SKIP_SUFFIXES = [".tmp", ".swp", ".log"];

function skippedFile(name: string): boolean {
  if (SKIP_FILES.has(name)) return true;
  const lower = name.toLowerCase();
  return SKIP_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}

export async function snapshotFolder(root: string, signal?: AbortSignal): Promise<FolderSnapshot | null> {
  if (signal?.aborted) return null;
  const snapshot: FolderSnapshot = new Map();
  const walk = async (dir: string, relPrefix: string, depth: number): Promise<boolean> => {
    if (signal?.aborted) return false;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return depth > 0;
    }
    for (const entry of entries) {
      if (signal?.aborted) return false;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name) || depth >= MAX_DEPTH) continue;
        const nextPrefix = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
        if (!(await walk(join(dir, entry.name), nextPrefix, depth + 1))) return false;
        continue;
      }
      if (!entry.isFile() || skippedFile(entry.name)) continue;
      if (snapshot.size >= MAX_ENTRIES) return false;
      const fullPath = join(dir, entry.name);
      try {
        const info = await lstat(fullPath);
        if (!info.isFile()) continue;
        const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
        snapshot.set(rel, { size: info.size, mtimeMs: info.mtimeMs });
      } catch {
      }
    }
    return true;
  };
  return (await walk(root, "", 0)) ? snapshot : null;
}

export async function diffFolderSnapshot(
  root: string,
  before: FolderSnapshot,
  signal?: AbortSignal,
): Promise<FolderDiff | null> {
  const after = await snapshotFolder(root, signal);
  if (!after) return null;
  const added: string[] = [];
  const changed: string[] = [];
  const deleted: string[] = [];
  for (const [path, stat] of after) {
    const prev = before.get(path);
    if (!prev) added.push(path);
    else if (prev.size !== stat.size || prev.mtimeMs !== stat.mtimeMs) changed.push(path);
  }
  for (const path of before.keys()) {
    if (!after.has(path)) deleted.push(path);
  }
  if (added.length === 0 && changed.length === 0 && deleted.length === 0) return null;
  added.sort();
  changed.sort();
  deleted.sort();
  return { added, changed, deleted };
}

function canonicalPath(path: string): string {
  const abs = resolve(path);
  try {
    return realpathSync(abs);
  } catch {
    const parent = resolve(abs, "..");
    if (parent === abs) return abs;
    const base = abs.slice(parent.length).replace(/^[\\/]+/, "");
    return join(canonicalPath(parent), base);
  }
}

export function mergeTurnFiles(
  base: FolderDiff | null,
  exported: ReadonlySet<string> | undefined,
  baseCwd?: string,
): FolderDiff | null {
  if (!exported || exported.size === 0) return base;
  const added = [...(base?.added ?? [])];
  const changed = [...(base?.changed ?? [])];
  const deleted = [...(base?.deleted ?? [])];
  const existing = new Set<string>([...added, ...changed]);
  const root = baseCwd ? canonicalPath(baseCwd) : undefined;
  for (const rawPath of exported) {
    let normalized = rawPath;
    if (root) {
      const rel = relative(root, canonicalPath(rawPath));
      if (rel && !rel.startsWith("..") && !isAbsolute(rel)) {
        normalized = rel.replace(/\\/g, "/");
      }
    }
    if (existing.has(normalized)) continue;
    existing.add(normalized);
    added.push(normalized);
  }
  if (base === null && added.length === 0 && changed.length === 0 && deleted.length === 0) return null;
  return { added, changed, deleted };
}
