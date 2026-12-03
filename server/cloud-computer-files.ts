// File copy between the bot's local working folder and an E2B Desktop cloud sandbox.
// Security: reads/writes stay strictly inside the bot's working folder after resolving symlinks and never under its secret folder.
import { randomBytes } from "node:crypto";
import { constants, lstatSync, mkdirSync, realpathSync, renameSync, rmSync, statfsSync } from "node:fs";
import { open } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, posix, relative, win32 } from "node:path";
import { classifyE2bError, executeE2bShell, readE2bFileBytes, writeE2bFileBytes } from "./e2b-desktop.ts";
import { assertBoatNotDeleting, boatConnection } from "./boat.ts";
import type { AppConfig } from "./config.ts";
import { inSecretFolder, SECRET_FILE_REFUSAL } from "./secret-folder.ts";
import { isInside, resolveThroughLinks } from "./sentinel/paths.ts";

const MiB = 1024 * 1024;
const COPY_MAX_BYTES = 2 * 1024 * MiB;
const DISK_RESERVE_BYTES = 256 * MiB;
const noFollow = typeof constants.O_NOFOLLOW === "number" ? constants.O_NOFOLLOW : 0;

export type CopyOutcome = { path: string; bytes: number } | { error: string };
export interface CopyOptions {
  freeBytes?(dir: string): number;
}

const shellQuote = (value: string): string => `'${value.replace(/'/g, "'\\''")}'`;
const sized = (bytes: number) => bytes >= 1024 * MiB ? `${(bytes / 1024 / MiB).toFixed(1)} GiB` : `${(bytes / MiB).toFixed(1)} MiB`;
const diskFree = (dir: string) => { const disk = statfsSync(dir); return Number(disk.bavail) * Number(disk.bsize); };
const tooBig = (path: string, bytes: number, atLeast = false) =>
  `${path} is ${atLeast ? "over " : ""}${sized(bytes)}; a copy moves at most 2 GiB. Make it smaller on the cloud computer first (filter, compress or split it), then copy the parts.`;
const noSpace = (path: string, bytes: number, free: number, atLeast = false) =>
  `Not enough space for ${path}: it needs ${atLeast ? "more than " : ""}${sized(bytes)} with ${sized(DISK_RESERVE_BYTES)} kept free, and the working folder's disk has ${sized(free)} free.`;

type Placed = { root: string; file: string } | { error: string };

function placeInFolder(folder: string, wanted: string): Placed {
  if (isAbsolute(wanted) || win32.isAbsolute(wanted) || wanted.split(/[\\/]/).includes("..")) {
    return { error: `${wanted} must be a path relative to your working folder, without "..".` };
  }
  let root: string;
  try { root = realpathSync(folder); } catch { return { error: "Your working folder is not available right now." }; }
  const file = resolveThroughLinks(join(root, wanted));
  if (file === root) return { error: "Name a file inside your working folder, not the folder itself." };
  if (!isInside(file, root)) return { error: `${wanted} leads outside your working folder.` };
  if (inSecretFolder(file)) return { error: SECRET_FILE_REFUSAL };
  return { root, file };
}

function land(placed: { root: string; file: string }, wanted: string): { parent: string; target: string } | { error: string } {
  let parent: string;
  try {
    mkdirSync(dirname(placed.file), { recursive: true });
    parent = realpathSync(dirname(placed.file));
  } catch {
    return { error: `${wanted} cannot be made in your working folder.` };
  }
  if (!isInside(parent, placed.root)) return { error: `${wanted} leads outside your working folder.` };
  const target = join(parent, basename(placed.file));
  if (lstatSync(target, { throwIfNoEntry: false })?.isDirectory()) return { error: `${wanted} is a folder in your working folder; name a file instead.` };
  return { parent, target };
}

async function writeBufferAtomic(
  placed: { root: string; file: string },
  wanted: string,
  bytes: Uint8Array,
  signal: AbortSignal,
  options: CopyOptions,
): Promise<CopyOutcome> {
  const free = (options.freeBytes ?? diskFree)(placed.root);
  if (bytes.byteLength > COPY_MAX_BYTES) return { error: tooBig(wanted, bytes.byteLength) };
  if (bytes.byteLength + DISK_RESERVE_BYTES > free) return { error: noSpace(wanted, bytes.byteLength, free) };
  const landed = land(placed, wanted);
  if ("error" in landed) return landed;
  const { parent, target } = landed;
  const temporary = join(parent, `.${basename(target)}.${randomBytes(6).toString("hex")}.part`);
  const handle = await open(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | noFollow, 0o644);
  let written = false;
  try {
    await handle.write(bytes);
    await handle.close();
    signal.throwIfAborted();
    renameSync(temporary, target);
    written = true;
  } finally {
    await handle.close().catch(() => {});
    if (!written) rmSync(temporary, { force: true });
  }
  return { path: relative(placed.root, target), bytes: bytes.byteLength };
}

export async function copyFromComputer(
  cfg: AppConfig,
  boxId: string,
  folder: string,
  args: { path: string; to?: string },
  signal: AbortSignal,
  options: CopyOptions = {},
): Promise<CopyOutcome> {
  assertBoatNotDeleting(boxId);
  const conn = boatConnection(cfg);
  if (!conn) return { error: "未配置云端桌面 API 密钥" };
  const wanted = args.to ?? posix.basename(args.path);
  if (!wanted) return { error: "Name the file to copy, or say where it goes with to." };
  const placed = placeInFolder(folder, wanted);
  if ("error" in placed) return placed;
  signal.throwIfAborted();

  try {
    const bytes = await readE2bFileBytes(conn, boxId, args.path);
    signal.throwIfAborted();
    return writeBufferAtomic(placed, wanted, bytes, signal, options);
  } catch (error) {
    signal.throwIfAborted();
    const info = classifyE2bError(error);
    if (info.notFound) return { error: `${args.path} is not on the cloud computer.` };
    return { error: info.message || "The download from the cloud computer failed; nothing was saved. Try again." };
  }
}

export async function copyToComputer(
  cfg: AppConfig,
  boxId: string,
  folder: string,
  args: { from: string; path: string },
  signal: AbortSignal,
): Promise<CopyOutcome> {
  assertBoatNotDeleting(boxId);
  const conn = boatConnection(cfg);
  if (!conn) return { error: "未配置云端桌面 API 密钥" };
  const placed = placeInFolder(folder, args.from);
  if ("error" in placed) return placed;
  let handle;
  try {
    handle = await open(placed.file, constants.O_RDONLY | noFollow);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return { error: `${args.from} is not in your working folder.` };
    if (code === "ELOOP") return { error: `${args.from} leads outside your working folder.` };
    throw error;
  }
  try {
    const info = await handle.stat();
    if (!info.isFile()) return { error: `${args.from} is not a file.` };
    if (info.size > COPY_MAX_BYTES) return { error: tooBig(args.from, info.size) };
    const buffer = Buffer.alloc(info.size);
    if (info.size > 0) {
      let offset = 0;
      while (offset < info.size) {
        const read = await handle.read(buffer, offset, info.size - offset, offset);
        if (read.bytesRead <= 0) break;
        offset += read.bytesRead;
      }
    }
    signal.throwIfAborted();
    const parentDir = posix.dirname(args.path);
    if (parentDir && parentDir !== "." && parentDir !== "/") {
      await executeE2bShell(conn, boxId, `mkdir -p ${shellQuote(parentDir)}`, { timeoutMs: 15_000, signal }).catch(() => undefined);
    }
    await writeE2bFileBytes(conn, boxId, args.path, buffer);
    return { path: args.path, bytes: info.size };
  } catch (error) {
    signal.throwIfAborted();
    const info = classifyE2bError(error);
    return { error: info.message || `The upload of ${args.from} failed; try again.` };
  } finally {
    await handle.close().catch(() => {});
  }
}
