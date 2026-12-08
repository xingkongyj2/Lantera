import nodeFs from "node:fs";
import os from "node:os";
import nodePath from "node:path";

const EXACT_USER_DATA_FILES = [
  "desktop-prefs.json",
  "environments.json",
  "computer-sharing.json",
  "open-at-login.json",
  "always-on-home.json",
  "companion-settings.json",
  "routine-wake.json",
  "window-state.json",
  "app-windows.json",
];

const USER_DATA_PREFIXES = ["credentials.bin", ...EXACT_USER_DATA_FILES.map((name) => `${name}.`)];
const USER_DATA_DIRS = ["open-html"];
const PARTITION_PREFIXES = ["omb-pane-", "lantera-desktop-workspace-"];

export function assertWipeableDirectory(dir, { path = nodePath, home = os.homedir() } = {}) {
  const trimmed = typeof dir === "string" ? dir.trim() : "";
  if (!trimmed) throw new Error("Missing directory path.");
  const resolved = path.resolve(trimmed);
  if (path.dirname(resolved) === resolved || (home && resolved === path.resolve(home))) {
    throw new Error("Refusing to remove the filesystem root or user home directory.");
  }
  return resolved;
}

function makeWritableTree(targetPath, { fs = nodeFs, path = nodePath } = {}) {
  let stat;
  try {
    stat = fs.lstatSync(targetPath);
  } catch {
    return;
  }
  if (stat.isSymbolicLink()) return;
  if (stat.isDirectory()) {
    try { fs.chmodSync(targetPath, 0o700); } catch {}
    let children = [];
    try { children = fs.readdirSync(targetPath); } catch {}
    for (const child of children) {
      makeWritableTree(path.join(targetPath, child), { fs, path });
    }
    return;
  }
  try { fs.chmodSync(targetPath, 0o600); } catch {}
}

export function forceRemovePath(targetPath, { fs = nodeFs, path = nodePath } = {}) {
  try {
    fs.rmSync(targetPath, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  } catch {
    makeWritableTree(targetPath, { fs, path });
    fs.rmSync(targetPath, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
}

export function clearDirectoryContents(dir, { fs = nodeFs, path = nodePath, home = os.homedir(), keepNames = [], log = () => {} } = {}) {
  const root = assertWipeableDirectory(dir, { path, home });
  if (!fs.existsSync(root)) return 0;
  try { fs.chmodSync(root, 0o700); } catch {}
  const keep = new Set(keepNames);
  let removed = 0;
  for (const entry of fs.readdirSync(root)) {
    if (keep.has(entry)) continue;
    try {
      forceRemovePath(path.join(root, entry), { fs, path });
      removed += 1;
    } catch (error) {
      log(`data reset: failed removing ${entry}: ${error?.message ?? error}`);
    }
  }
  return removed;
}

export function collectResetDataDirs({
  defaultDataDir,
  runningDataDir = null,
  environments = [],
  path = nodePath,
  cleanWorkspaceDir,
  profilesDir,
}) {
  const dirs = [];
  const seen = new Set();
  const add = (candidate) => {
    if (typeof candidate !== "string" || !candidate.trim()) return;
    const resolved = path.resolve(candidate);
    if (seen.has(resolved)) return;
    seen.add(resolved);
    dirs.push(resolved);
  };
  add(defaultDataDir);
  if (runningDataDir) add(runningDataDir);
  if (typeof cleanWorkspaceDir === "function") add(cleanWorkspaceDir(defaultDataDir));
  if (typeof profilesDir === "function") add(profilesDir(defaultDataDir));
  for (const entry of environments) {
    if (entry?.kind !== "local" || typeof entry.dataDir !== "string") continue;
    const resolved = path.resolve(entry.dataDir);
    if (path.basename(resolved).startsWith(".lantera")) add(resolved);
  }
  return dirs;
}

export function matchingPartitionNames(userDataDir, { fs = nodeFs, path = nodePath } = {}) {
  const partitionsDir = path.join(userDataDir, "Partitions");
  if (!fs.existsSync(partitionsDir)) return [];
  try {
    return fs.readdirSync(partitionsDir).filter((entry) => PARTITION_PREFIXES.some((prefix) => entry.startsWith(prefix)));
  } catch {
    return [];
  }
}

export async function clearDesktopSessions({ session, userDataDir, fs = nodeFs, path = nodePath, log = () => {} }) {
  if (!session) return;
  try {
    await session.defaultSession?.clearStorageData?.();
    await session.defaultSession?.clearCache?.();
  } catch (error) {
    log(`data reset: default session clear failed: ${error?.message ?? error}`);
  }
  if (typeof session.fromPartition !== "function") return;
  for (const name of matchingPartitionNames(userDataDir, { fs, path })) {
    try {
      const partitionSession = session.fromPartition(`persist:${name}`);
      await partitionSession?.clearStorageData?.();
      await partitionSession?.clearCache?.();
    } catch (error) {
      log(`data reset: partition clear failed for ${name}: ${error?.message ?? error}`);
    }
  }
}

export function removeUserDataResetArtifacts(userDataDir, { fs = nodeFs, path = nodePath, log = () => {} } = {}) {
  if (!userDataDir || !fs.existsSync(userDataDir)) return 0;
  let removed = 0;
  const exact = new Set(EXACT_USER_DATA_FILES);
  const dirs = new Set(USER_DATA_DIRS);
  for (const entry of fs.readdirSync(userDataDir)) {
    const matchesFile = exact.has(entry) || USER_DATA_PREFIXES.some((prefix) => entry.startsWith(prefix));
    if (!matchesFile && !dirs.has(entry)) continue;
    try {
      forceRemovePath(path.join(userDataDir, entry), { fs, path });
      removed += 1;
    } catch (error) {
      log(`data reset: failed removing userData entry ${entry}: ${error?.message ?? error}`);
    }
  }
  for (const partition of matchingPartitionNames(userDataDir, { fs, path })) {
    try {
      forceRemovePath(path.join(userDataDir, "Partitions", partition), { fs, path });
      removed += 1;
    } catch (error) {
      log(`data reset: failed removing partition ${partition}: ${error?.message ?? error}`);
    }
  }
  return removed;
}

export async function waitForResetServerReady({
  url,
  fetchImpl = fetch,
  timeoutMs = 30_000,
  intervalMs = 150,
  initialDelayMs = 150,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  if (initialDelayMs > 0) await sleep(initialDelayMs);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(2_000), cache: "no-store" });
      if (response.status === 200 || response.status === 401) return true;
    } catch {}
    await sleep(intervalMs);
  }
  return false;
}

export async function resetAllDesktopData(deps) {
  const {
    packaged,
    defaultDataDir,
    runningDataDir,
    userDataDir,
    environments,
    cleanWorkspaceDir,
    profilesDir,
    stopHelpers,
    pauseSupervisor,
    resumeSupervisor,
    stopChild,
    releaseLease,
    acquireLease,
    startChild,
    resetRemoteServer,
    waitForServer,
    clearSessions,
    resetInMemoryState,
    ensureDir,
    removeDir = (dir) => forceRemovePath(dir),
    wipeDirContents = (dir) => clearDirectoryContents(dir),
    removeUserData = () => removeUserDataResetArtifacts(userDataDir),
    reloadWindow,
  } = deps;

  await stopHelpers();

  const dataDirs = collectResetDataDirs({
    defaultDataDir,
    runningDataDir,
    environments,
    cleanWorkspaceDir,
    profilesDir,
  });

  if (packaged) {
    pauseSupervisor();
    try {
      await stopChild();
      await releaseLease();
      await clearSessions();
      removeUserData();
      const canonicalDefault = nodePath.resolve(defaultDataDir);
      for (const dir of dataDirs) {
        if (dir === canonicalDefault) wipeDirContents(dir);
        else removeDir(dir);
      }
      await resetInMemoryState();
      await ensureDir(defaultDataDir);
      await acquireLease(defaultDataDir);
      await startChild(defaultDataDir);
      await clearSessions();
      await reloadWindow();
    } finally {
      resumeSupervisor();
    }
    return { ok: true };
  }

  await resetRemoteServer();
  await clearSessions();
  removeUserData();
  for (const dir of dataDirs) {
    if (nodePath.resolve(dir) !== nodePath.resolve(defaultDataDir)) removeDir(dir);
  }
  await resetInMemoryState();
  await waitForServer();
  await clearSessions();
  await reloadWindow();
  return { ok: true };
}
