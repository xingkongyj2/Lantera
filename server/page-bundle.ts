import { type FileHandle, lstat, open, readdir, readlink, realpath, stat } from "node:fs/promises";
import { basename, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { guestWorkspaceToHost } from "./bot-attachment.ts";
import { VM_WORKSPACE_GUEST } from "./container-computer.ts";
import { inSecretFolder, SECRET_FILE_REFUSAL } from "./secret-folder.ts";

export const PAGE_FILE_TYPES: Readonly<Record<string, string>> = {
  html: "text/html; charset=utf-8", htm: "text/html; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8", json: "application/json; charset=utf-8", txt: "text/plain; charset=utf-8", csv: "text/csv; charset=utf-8",
  tsv: "text/tab-separated-values; charset=utf-8", ndjson: "application/x-ndjson; charset=utf-8", md: "text/markdown; charset=utf-8",
  geojson: "application/geo+json", topojson: "application/json; charset=utf-8",
  parquet: "application/vnd.apache.parquet", arrow: "application/vnd.apache.arrow.file", svg: "image/svg+xml",
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", ico: "image/x-icon",
  woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf",
};
export const PAGE_FILE_EXTENSIONS: ReadonlySet<string> = new Set(Object.keys(PAGE_FILE_TYPES));
export const PAGE_MAX_BYTES = 5 * 1024 * 1024;
export const PAGE_MAX_FILES = 200;

export interface PageFile {
  path: string;
  data: Buffer;
}

export interface PageVideo {
  file: string;
  bytes: number;
  dev: string;
  ino: string;
  mtimeNs: string;
}

const SKIP_REASONS = ["type", "video", "name", "link", "deep", "packages", "hidden"] as const;

export interface SkippedFile {
  path: string;
  why: (typeof SKIP_REASONS)[number];
}

export interface PageBundle {
  source: string;
  files: PageFile[];
  bytes: number;
  skipped: SkippedFile[];
  videos?: Record<string, PageVideo>;
}

const SKIPPED_FOLDERS = new Set(["node_modules", "__pycache__"]);
const SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9._ ()+@-]{0,99}$/;

export class PageBundleError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export const containedBy = (root: string, candidate: string) => {
  const suffix = relative(root, candidate);
  return suffix === "" || (suffix !== ".." && !suffix.startsWith(`..${sep}`) && !isAbsolute(suffix));
};
const servable = (name: string) => PAGE_FILE_EXTENSIONS.has(extname(name).slice(1).toLowerCase());
const isHtml = (name: string) => /^\.html?$/i.test(extname(name));
const isVideo = (name: string) => /^\.(?:mp4|webm|mov)$/i.test(extname(name));
const pageName = (name: string) => SEGMENT.test(name) && !name.endsWith(".");
const carried = (name: string, videos?: boolean) => servable(name) || Boolean(videos && isVideo(name));

export async function canonicalRoots(roots: readonly string[]): Promise<string[]> {
  const found = await Promise.all(roots.map(async (root) => {
    try {
      const canonical = await realpath(root);
      return (await stat(canonical)).isDirectory() ? canonical : null;
    } catch {
      return null;
    }
  }));
  return found.filter((root): root is string => root !== null);
}

async function locate(requested: string, roots: readonly string[], exactRoots = false): Promise<{ target: string; root: string }> {
  const trimmed = requested.trim();
  if (!trimmed) throw new PageBundleError("path is required: the .html file or the folder to show.");
  const allowed = exactRoots ? [...roots] : await canonicalRoots(roots);
  const candidates = isAbsolute(trimmed) ? [resolve(trimmed)] : allowed.map((root) => resolve(root, trimmed));
  let outside = false;
  for (const candidate of candidates) {
    let target: string;
    try {
      target = await realpath(candidate);
    } catch {
      continue;
    }
    const root = allowed.find((each) => containedBy(each, target));
    if (root && inSecretFolder(target)) throw new PageBundleError(SECRET_FILE_REFUSAL, 403);
    if (root) return { target, root };
    outside = true;
  }
  if (outside) throw new PageBundleError("Only files in your working folder can be opened. Save the file there first.", 403);
  throw new PageBundleError(`Nothing was found at ${trimmed}. Save the file in your working folder and pass its exact path.`, 404);
}

export async function pageSource(requested: string, roots: readonly string[]): Promise<string> {
  return (await locate(requested, roots)).target;
}

export async function stillReadable(folder: string, roots: readonly string[] | null): Promise<boolean> {
  if (!roots?.length) return false;
  try {
    return (await pageSource(folder, roots)) === folder;
  } catch (error) {
    return error instanceof PageBundleError && error.status === 404;
  }
}

const openedPath = (handle: FileHandle) => readlink(`/proc/self/fd/${handle.fd}`).catch(() => null);

/** Reads `real` only while the opened file resolves inside `root` and outside secret folders. */
export async function readContained(real: string, root: string): Promise<Buffer | null> {
  const handle = await open(real, "r");
  try {
    const inside = (path: string | null): path is string => path !== null && containedBy(root, path) && !inSecretFolder(path);
    const kernel = await openedPath(handle);
    if (kernel !== null) return inside(kernel) ? await handle.readFile() : null;
    const [opened, now] = await Promise.all([handle.stat({ bigint: true }), realpath(real).catch(() => null)]);
    if (!inside(now)) return null;
    const there = await stat(now, { bigint: true });
    return there.dev === opened.dev && there.ino === opened.ino ? await handle.readFile() : null;
  } finally {
    await handle.close();
  }
}

export async function readPageBundle(requested: string, roots: readonly string[], limits = { bytes: PAGE_MAX_BYTES, files: PAGE_MAX_FILES }, options: { videos?: boolean; exactRoots?: boolean } = {}): Promise<PageBundle> {
  const { target, root } = await locate(requested, roots, options.exactRoots);
  const info = await stat(target);
  if (info.isFile()) {
    if (!isHtml(target)) throw new PageBundleError("A single file must be an .html page. For anything else, open a folder with an index.html.");
    if (info.size > limits.bytes) throw new PageBundleError(`The page is ${info.size} bytes; a page can be at most ${limits.bytes}.`, 413);
    const data = await readContained(target, root);
    if (!data) throw new PageBundleError("The page moved while it was being read. Try again.");
    return { source: target, files: [{ path: "index.html", data }], bytes: data.byteLength, skipped: [] };
  }
  if (!info.isDirectory()) throw new PageBundleError("Provide an .html file or a folder.");
  const files: PageFile[] = [], skipped: SkippedFile[] = [], videos: Record<string, PageVideo> = {};
  let bytes = 0;
  const walk = async (folder: string, depth: number): Promise<void> => {
    for (const name of (await readdir(folder)).sort()) {
      const full = join(folder, name);
      if (inSecretFolder(full)) continue;
      const own = await lstat(full), path = relative(target, full).split(sep).join("/");
      if (name.startsWith(".")) { skipped.push({ path: own.isDirectory() ? `${path}/` : path, why: "hidden" }); continue; }
      const real = await realpath(full).catch(() => null);
      if (!real || !containedBy(root, real) || inSecretFolder(real)) { skipped.push({ path, why: "link" }); continue; }
      const entry = own.isSymbolicLink() ? await stat(real) : own;
      if (entry.isDirectory()) {
        const why = SKIPPED_FOLDERS.has(name) ? "packages" : depth >= 9 ? "deep" : !pageName(name) ? "name" : null;
        if (why) { skipped.push({ path: `${path}/`, why }); continue; }
        await walk(full, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      if (!carried(name, options.videos)) { skipped.push({ path, why: isVideo(name) ? "video" : "type" }); continue; }
      if (!pageName(name)) { skipped.push({ path, why: "name" }); continue; }
      if (isVideo(name)) {
        if (files.length + Object.keys(videos).length >= limits.files) throw new PageBundleError(`The folder has more than ${limits.files} files a page can hold.`, 413);
        const identity = await stat(real, { bigint: true });
        videos[path] = { file: real, bytes: Number(identity.size), dev: String(identity.dev), ino: String(identity.ino), mtimeNs: String(identity.mtimeNs) };
        continue;
      }
      if (files.length >= limits.files) throw new PageBundleError(`The folder has more than ${limits.files} files a page can hold.`, 413);
      bytes += entry.size;
      if (bytes > limits.bytes) throw new PageBundleError(`The folder's files come to more than ${limits.bytes} bytes, a page's limit.`, 413);
      const data = await readContained(real, root);
      if (!data) { skipped.push({ path, why: "link" }); continue; }
      files.push({ path, data });
    }
  };
  await walk(target, 0);
  if (!files.some((file) => file.path === "index.html")) {
    throw new PageBundleError(`${basename(target)} has no index.html at its top. Name the main page index.html, then try again.`);
  }
  return { source: target, files, bytes, skipped, ...(options.videos ? { videos } : {}) };
}

const NOTE_GROUPS = 4, NOTE_PATHS = 3;

function reason(file: SkippedFile): string {
  switch (file.why) {
    case "type": {
      const extension = extname(file.path).slice(1).toLowerCase();
      return extension ? `pages can't carry .${extension} files` : "pages can't carry files without an extension";
    }
    case "video": return "pages can't carry video";
    case "name": return "names with characters a page can't hold";
    case "link": return "links a page can't follow";
    case "deep": return "nested too deep";
    case "packages": return "package and cache folders";
    case "hidden": return "hidden";
  }
}

const inWords = (parts: readonly string[]) => parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0] ?? "";

export function skippedNote(skipped: readonly SkippedFile[]): string {
  const groups = new Map<string, string[]>();
  for (const file of [...skipped].sort((a, b) => SKIP_REASONS.indexOf(a.why) - SKIP_REASONS.indexOf(b.why))) {
    const why = reason(file);
    groups.set(why, [...(groups.get(why) ?? []), file.path]);
  }
  const shown = [...groups].slice(0, NOTE_GROUPS);
  const parts = shown.map(([why, paths]) =>
    `${paths.slice(0, NOTE_PATHS).join(", ")}${paths.length > NOTE_PATHS ? ` and ${paths.length - NOTE_PATHS} more` : ""} (${why})`);
  const rest = skipped.length - shown.reduce((sum, [, paths]) => sum + paths.length, 0);
  if (rest) parts.push(`${rest} more`);
  return parts.length ? `Left out ${inWords(parts)}.` : "";
}

export type BotFolders = () => Promise<{ roots: readonly string[]; vmWorkspace: string | null }>;

export async function readBotPageBundle(requested: string, folders: BotFolders): Promise<PageBundle> {
  const { roots, vmWorkspace } = await folders();
  const path = vmWorkspace ? guestWorkspaceToHost(requested, VM_WORKSPACE_GUEST, vmWorkspace) ?? requested : requested;
  return readPageBundle(path, vmWorkspace ? [vmWorkspace, ...roots] : roots, undefined, { videos: true });
}

export async function botFileSource(requested: string, folders: BotFolders): Promise<string> {
  const { roots, vmWorkspace } = await folders();
  const path = vmWorkspace ? guestWorkspaceToHost(requested, VM_WORKSPACE_GUEST, vmWorkspace) ?? requested : requested;
  return pageSource(path, vmWorkspace ? [vmWorkspace, ...roots] : roots);
}

export async function pageSignature(source: string, options: { videos?: boolean } = {}, limit = PAGE_MAX_FILES * 4): Promise<string | null> {
  if (await realpath(source).catch(() => null) !== source) return null;
  const info = await stat(source).catch(() => null);
  if (!info) return null;
  if (info.isFile()) return `${info.size}:${info.mtimeMs}`;
  if (!info.isDirectory()) return null;
  const parts: string[] = [];
  const walk = async (folder: string, depth: number): Promise<void> => {
    for (const name of (await readdir(folder).catch(() => [] as string[])).sort()) {
      if (parts.length >= limit) return;
      const full = join(folder, name);
      if (name.startsWith(".") || !pageName(name) || inSecretFolder(full)) continue;
      const own = await lstat(full).catch(() => null);
      const real = own?.isSymbolicLink() ? await realpath(full).catch(() => null) : full;
      if (!own || !real || !containedBy(source, real) || inSecretFolder(real)) continue;
      const entry = own.isSymbolicLink() ? await stat(real).catch(() => null) : own;
      if (entry?.isDirectory()) {
        if (!SKIPPED_FOLDERS.has(name) && depth < 9) await walk(full, depth + 1);
      } else if (entry?.isFile() && carried(name, options.videos)) {
        parts.push(`${relative(source, full)}:${entry.size}:${entry.mtimeMs}`);
      }
    }
  };
  await walk(source, 0);
  return parts.join("\n");
}
