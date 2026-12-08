import { randomBytes } from "node:crypto";
import { closeSync, existsSync, lstatSync, openSync, readlinkSync } from "node:fs";
import { copyFile, lstat, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir, hostname } from "node:os";
import { join } from "node:path";

import { processAlive } from "./chrome/processes.ts";
import {
  browserCandidates,
  IMPORT_META_FILENAME,
  probeExternalBrowser,
  readExternalProfileImportMeta,
  resolveLastUsedProfileDir,
  type ExternalBrowserProbeOptions,
  type ExternalProfileImportMeta,
  type LaunchableBrowserCandidate,
} from "./external-cdp.ts";

export { IMPORT_META_FILENAME, readExternalProfileImportMeta, resolveLastUsedProfileDir, type ExternalProfileImportMeta };

export type ExternalProfileImportErrorCode =
  | "source_not_found"
  | "source_running"
  | "target_running"
  | "copy_failed";

export interface ExternalProfileImportResult {
  ok: boolean;
  browser?: string;
  profiles: string[];
  copiedFiles: number;
  copiedBytes: number;
  skippedEntries: number;
  importedAt?: string;
  errorCode?: ExternalProfileImportErrorCode;
  error?: string;
}

export interface ExternalProfileImportOptions {
  targetDir: string;
  /** Optional explicit source browser user-data-dir (tests or custom installs). */
  sourceDir?: string;
  sourceBrowser?: string;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
  /** Injectable test hooks for deterministic unit tests. */
  isSourceRunning?: (dir: string) => boolean;
  isTargetRunning?: (dir: string) => Promise<boolean>;
  probeOptions?: ExternalBrowserProbeOptions;
}

const ROOT_PERSISTENT_FILES = new Set(["Local State", "First Run", "Last Version"]);
const ROOT_EXTRA_DIRS = new Set(["Avatars", "Dictionaries", "External Extensions", "NativeMessagingHosts"]);

const SKIP_FILE_NAMES = new Set([
  "SingletonLock",
  "SingletonSocket",
  "SingletonCookie",
  "RunningChromeVersion",
  "DevToolsActivePort",
  "DevToolsActivePort.tmp",
  "App Shim Socket",
  "lockfile",
  "LOCK",
  "LOG",
  "LOG.old",
  IMPORT_META_FILENAME,
]);

const SKIP_DIR_NAMES = new Set([
  "Cache",
  "Code Cache",
  "GPUCache",
  "DawnCache",
  "DawnGraphiteCache",
  "DawnWebGPUCache",
  "GrShaderCache",
  "GraphiteDawnCache",
  "GPUPersistentCache",
  "ShaderCache",
  "Media Cache",
  "Application Cache",
  "CacheStorage",
  "ScriptCache",
  "blob_storage",
  "Crashpad",
  "BrowserMetrics",
  "DeferredBrowserMetrics",
  "AutofillAiModelCache",
  "File System",
  "VideoDecodeStats",
  "WebrtcVideoStats",
  "optimization_guide_hint_cache_store",
  "optimization_guide_model_metadata_store",
  "optimization_guide_model_store",
  "OptGuidePredictionModels",
  "OptGuideOnDeviceModel",
  "OnDeviceHeadSuggestModel",
  "Shared Dictionary",
  "Site Characteristics Database",
  "Feature Engagement Tracker",
  "Safe Browsing",
  "WidevineCdm",
  "ZxcvbnData",
  "component_crx_cache",
  "extensions_crx_cache",
]);

const COPY_CONCURRENCY = 16;

const inFlightImports = new Map<string, Promise<ExternalProfileImportResult>>();

/**
 * Checks whether a live Chromium process currently holds the profile lock on `dir`.
 * POSIX Chrome creates `SingletonLock -> "<hostname>-<pid>"`; Windows holds an exclusive lock on `lockfile`.
 */
export function isChromeDirLockedByRunningProcess(
  dir: string,
  options: { platform?: NodeJS.Platform; host?: string; alive?: (pid: number) => boolean } = {},
): boolean {
  const platform = options.platform ?? process.platform;
  if (platform === "win32") {
    const lockPath = join(dir, "lockfile");
    if (!existsSync(lockPath)) return false;
    try {
      const fd = openSync(lockPath, "r+");
      closeSync(fd);
      return false;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      return code === "EBUSY" || code === "EACCES" || code === "EPERM";
    }
  }
  const lockPath = join(dir, "SingletonLock");
  let target: string;
  try {
    if (!lstatSync(lockPath).isSymbolicLink()) return false;
    target = readlinkSync(lockPath);
  } catch {
    return false;
  }
  const match = /^(.*)-(\d+)$/.exec(target);
  if (!match) return false;
  const host = options.host ?? hostname();
  const alive = options.alive ?? processAlive;
  return match[1] === host && alive(Number(match[2]));
}

function isProfileDirectoryName(name: string): boolean {
  return name === "Default" || /^Profile \d+$/.test(name) || /^Profile [A-Za-z0-9 _.-]+$/.test(name);
}

function findDefaultSourceBrowser(
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
  homeDir: string,
): LaunchableBrowserCandidate | null {
  const candidates = browserCandidates(platform, env, homeDir);
  for (const candidate of candidates) {
    if (candidate.supportsDedicatedProfile === false) continue;
    if (!existsSync(candidate.userDataDir)) continue;
    const hasProfile = existsSync(join(candidate.userDataDir, "Local State")) || existsSync(join(candidate.userDataDir, "Default"));
    if (!hasProfile) continue;
    const exe = candidate.executables.find((path) => existsSync(path)) ?? candidate.executables[0] ?? "";
    return {
      label: candidate.label,
      ...(candidate.appName ? { appName: candidate.appName } : {}),
      executablePath: exe,
      userDataDir: candidate.userDataDir,
      supportsDedicatedProfile: true,
    };
  }
  return null;
}

/** Strips `devtools.remote_debugging` from the copied Local State so dedicated Chrome relies exclusively on `--remote-debugging-port=0` with zero approval prompts. */
export async function sanitizeCopiedLocalState(localStatePath: string): Promise<void> {
  let raw: string;
  try {
    raw = await readFile(localStatePath, "utf8");
  } catch {
    return;
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const devtools = parsed.devtools;
    if (devtools && typeof devtools === "object" && !Array.isArray(devtools)) {
      const nextDevtools = { ...(devtools as Record<string, unknown>) };
      delete nextDevtools.remote_debugging;
      if (Object.keys(nextDevtools).length === 0) delete parsed.devtools;
      else parsed.devtools = nextDevtools;
      await writeFile(localStatePath, JSON.stringify(parsed), { mode: 0o600 });
    }
  } catch {
    // Keep the copied file as-is if Local State has unexpected JSON formatting.
  }
}

interface CopyStats {
  copiedFiles: number;
  copiedBytes: number;
  skippedEntries: number;
}

interface CopyJob {
  src: string;
  dst: string;
  size: number;
}

async function collectCopyJobs(srcDir: string, dstDir: string, jobs: CopyJob[], dirs: string[], stats: CopyStats): Promise<void> {
  dirs.push(dstDir);
  let entries;
  try {
    entries = await readdir(srcDir, { withFileTypes: true });
  } catch {
    stats.skippedEntries++;
    return;
  }
  for (const entry of entries) {
    const name = entry.name;
    const srcPath = join(srcDir, name);
    const dstPath = join(dstDir, name);
    let info;
    try {
      info = await lstat(srcPath);
    } catch {
      stats.skippedEntries++;
      continue;
    }
    if (info.isSymbolicLink() || info.isSocket() || info.isFIFO() || info.isBlockDevice() || info.isCharacterDevice()) {
      stats.skippedEntries++;
      continue;
    }
    if (info.isDirectory()) {
      if (SKIP_DIR_NAMES.has(name)) {
        stats.skippedEntries++;
        continue;
      }
      await collectCopyJobs(srcPath, dstPath, jobs, dirs, stats);
      continue;
    }
    if (info.isFile()) {
      if (SKIP_FILE_NAMES.has(name) || name.startsWith(".com.google.Chrome.")) {
        stats.skippedEntries++;
        continue;
      }
      jobs.push({ src: srcPath, dst: dstPath, size: info.size });
    }
  }
}

async function runCopyJobs(jobs: readonly CopyJob[], stats: CopyStats): Promise<void> {
  let cursor = 0;
  const workerCount = Math.min(COPY_CONCURRENCY, Math.max(1, jobs.length));
  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < jobs.length) {
      const job = jobs[cursor++]!;
      try {
        await copyFile(job.src, job.dst);
        stats.copiedFiles++;
        stats.copiedBytes += job.size;
      } catch {
        stats.skippedEntries++;
      }
    }
  });
  await Promise.all(workers);
}

async function runImport(options: ExternalProfileImportOptions): Promise<ExternalProfileImportResult> {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const homeDir = options.homeDir ?? (platform === "win32" ? env.USERPROFILE || homedir() : env.HOME || homedir());

  const resolvedSource = options.sourceDir
    ? (existsSync(options.sourceDir)
        ? { label: options.sourceBrowser ?? "Google Chrome", userDataDir: options.sourceDir }
        : null)
    : findDefaultSourceBrowser(platform, env, homeDir);

  if (!resolvedSource) {
    return {
      ok: false,
      profiles: [],
      copiedFiles: 0,
      copiedBytes: 0,
      skippedEntries: 0,
      errorCode: "source_not_found",
      error: "No local Chrome, Edge, Brave, or Chromium default profile directory was found.",
    };
  }

  const sourceRunning = options.isSourceRunning
    ? options.isSourceRunning(resolvedSource.userDataDir)
    : isChromeDirLockedByRunningProcess(resolvedSource.userDataDir, { platform });

  if (sourceRunning) {
    return {
      ok: false,
      browser: resolvedSource.label,
      profiles: [],
      copiedFiles: 0,
      copiedBytes: 0,
      skippedEntries: 0,
      errorCode: "source_running",
      error: `${resolvedSource.label} is currently running. Quit ${resolvedSource.label} completely before importing so cookies and login databases stay intact.`,
    };
  }

  const targetRunning = options.isTargetRunning
    ? await options.isTargetRunning(options.targetDir)
    : (
        isChromeDirLockedByRunningProcess(options.targetDir, { platform })
        || (await probeExternalBrowser({
          ...options.probeOptions,
          externalProfile: "dedicated",
          dedicatedUserDataDir: options.targetDir,
          platform,
          env,
          homeDir,
        })).available
      );

  if (targetRunning) {
    return {
      ok: false,
      browser: resolvedSource.label,
      profiles: [],
      copiedFiles: 0,
      copiedBytes: 0,
      skippedEntries: 0,
      errorCode: "target_running",
      error: "The dedicated external browser window is currently open. Close it first and retry importing.",
    };
  }

  const suffix = randomBytes(4).toString("hex");
  const stagingDir = `${options.targetDir}.importing-${suffix}`;
  const backupDir = `${options.targetDir}.backup-${suffix}`;
  const stats: CopyStats = { copiedFiles: 0, copiedBytes: 0, skippedEntries: 0 };
  const profiles: string[] = [];

  try {
    await mkdir(stagingDir, { recursive: true, mode: 0o700 });
    const rootEntries = await readdir(resolvedSource.userDataDir, { withFileTypes: true });
    const dirsToCreate: string[] = [];
    const jobs: CopyJob[] = [];

    for (const entry of rootEntries) {
      const name = entry.name;
      const srcPath = join(resolvedSource.userDataDir, name);
      const dstPath = join(stagingDir, name);
      let info;
      try {
        info = await lstat(srcPath);
      } catch {
        stats.skippedEntries++;
        continue;
      }
      if (info.isSymbolicLink() || info.isSocket() || info.isFIFO()) {
        stats.skippedEntries++;
        continue;
      }
      if (info.isFile()) {
        if (ROOT_PERSISTENT_FILES.has(name)) {
          jobs.push({ src: srcPath, dst: dstPath, size: info.size });
        } else {
          stats.skippedEntries++;
        }
        continue;
      }
      if (info.isDirectory()) {
        if (isProfileDirectoryName(name)) {
          profiles.push(name);
          await collectCopyJobs(srcPath, dstPath, jobs, dirsToCreate, stats);
        } else if (ROOT_EXTRA_DIRS.has(name)) {
          await collectCopyJobs(srcPath, dstPath, jobs, dirsToCreate, stats);
        } else {
          stats.skippedEntries++;
        }
      }
    }

    profiles.sort((a, b) => (a === "Default" ? -1 : b === "Default" ? 1 : a.localeCompare(b, undefined, { numeric: true })));

    for (const dir of dirsToCreate) {
      await mkdir(dir, { recursive: true, mode: 0o700 });
    }
    await runCopyJobs(jobs, stats);
    await sanitizeCopiedLocalState(join(stagingDir, "Local State"));

    const importedAt = new Date().toISOString();
    const meta: ExternalProfileImportMeta = {
      sourceBrowser: resolvedSource.label,
      importedAt,
      profiles,
      copiedFiles: stats.copiedFiles,
      copiedBytes: stats.copiedBytes,
    };
    await writeFile(join(stagingDir, IMPORT_META_FILENAME), `${JSON.stringify(meta, null, 2)}\n`, { mode: 0o600 });

    const hadTarget = existsSync(options.targetDir);
    if (hadTarget) await rename(options.targetDir, backupDir);
    try {
      await rename(stagingDir, options.targetDir);
    } catch (swapError) {
      if (hadTarget && existsSync(backupDir) && !existsSync(options.targetDir)) {
        await rename(backupDir, options.targetDir).catch(() => undefined);
      }
      throw swapError;
    }
    if (hadTarget) await rm(backupDir, { recursive: true, force: true }).catch(() => undefined);

    return {
      ok: true,
      browser: resolvedSource.label,
      profiles,
      copiedFiles: stats.copiedFiles,
      copiedBytes: stats.copiedBytes,
      skippedEntries: stats.skippedEntries,
      importedAt,
    };
  } catch (error) {
    await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
    return {
      ok: false,
      browser: resolvedSource.label,
      profiles,
      copiedFiles: stats.copiedFiles,
      copiedBytes: stats.copiedBytes,
      skippedEntries: stats.skippedEntries,
      errorCode: "copy_failed",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Copies the user's complete default browser profile data (cookies, saved logins, bookmarks, extensions, history,
 * storage, and all profiles) into Lantera's dedicated external browser directory, skipping caches, locks, and sockets.
 * Source directory is strictly read-only; concurrent imports on the same target are coalesced.
 */
export function importDefaultBrowserProfile(options: ExternalProfileImportOptions): Promise<ExternalProfileImportResult> {
  const existing = inFlightImports.get(options.targetDir);
  if (existing) return existing;
  const task = runImport(options).finally(() => {
    if (inFlightImports.get(options.targetDir) === task) inFlightImports.delete(options.targetDir);
  });
  inFlightImports.set(options.targetDir, task);
  return task;
}
