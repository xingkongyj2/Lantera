import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const MAC_DITTO_TIMEOUT_MS = 5 * 60_000;
const WIN_INSTALLER_SPAWN_TIMEOUT_MS = 10_000;
const WIN_PE_MAGIC_M = 0x4d;
const WIN_PE_MAGIC_Z = 0x5a;

/**
 * Resolves the enclosing `.app` bundle from Electron's `process.execPath`
 * (e.g. `/Applications/Lantera.app/Contents/MacOS/Lantera` -> `/Applications/Lantera.app`).
 */
export function resolveMacAppBundlePath(execPath) {
  if (typeof execPath !== "string" || !execPath.trim()) {
    return { ok: false, reason: "not-bundle", message: "Application path is unavailable." };
  }
  const normalized = path.posix.resolve(execPath);
  if (normalized.includes("/AppTranslocation/")) {
    return {
      ok: false,
      reason: "translocated",
      message: "Lantera is running from a macOS App Translocation path. Move Lantera.app to /Applications first.",
    };
  }
  let cursor = normalized;
  while (cursor && cursor !== path.posix.dirname(cursor)) {
    if (cursor.endsWith(".app")) {
      if (cursor.startsWith("/Volumes/")) {
        return {
          ok: false,
          reason: "read-only-volume",
          message: "Lantera is running from a mounted disk image. Move Lantera.app to /Applications first.",
        };
      }
      return { ok: true, appPath: cursor };
    }
    cursor = path.posix.dirname(cursor);
  }
  return {
    ok: false,
    reason: "not-bundle",
    message: "Current executable is not inside a macOS .app bundle.",
  };
}

function execFilePromise(file, args, options, execFileFn = execFile) {
  return new Promise((resolve, reject) => {
    execFileFn(file, args, options, (error, stdout, stderr) => {
      if (error) {
        const detail = String(stderr || stdout || error.message || error).trim();
        reject(new Error(detail || `Command failed: ${file}`));
        return;
      }
      resolve({ stdout: String(stdout ?? ""), stderr: String(stderr ?? "") });
    });
  });
}

function findExtractedAppBundle(rootDir, fsMod = fs) {
  const entries = fsMod.readdirSync(rootDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory() && entry.name.endsWith(".app")) {
      return path.join(rootDir, entry.name);
    }
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name === "__MACOSX") continue;
    const nested = path.join(rootDir, entry.name);
    for (const child of fsMod.readdirSync(nested, { withFileTypes: true })) {
      if (child.isDirectory() && child.name.endsWith(".app")) {
        return path.join(nested, child.name);
      }
    }
  }
  return null;
}

/**
 * Extracts and validates a downloaded macOS `.zip` update before quitting the running app,
 * so corrupt archives or read-only install locations fail safely without closing the app.
 */
export async function prepareMacZipInstall({
  zipPath,
  execPath,
  updatesDir,
  pid = process.pid,
  fsMod = fs,
  execFileFn = execFile,
}) {
  const resolved = resolveMacAppBundlePath(execPath);
  if (!resolved.ok) throw new Error(resolved.message);

  const targetAppPath = resolved.appPath;
  const parentDir = path.dirname(targetAppPath);
  try {
    fsMod.accessSync(parentDir, fs.constants.W_OK);
  } catch {
    throw new Error(`No write permission to ${parentDir}. Move Lantera.app to a writable Applications folder.`);
  }

  const stagingDir = path.join(updatesDir, `staging-${pid}-${Date.now()}`);
  fsMod.rmSync(stagingDir, { recursive: true, force: true });
  fsMod.mkdirSync(stagingDir, { recursive: true });

  try {
    // ditto preserves macOS symlinks, resource forks, and executable permissions better than unzip.
    await execFilePromise("/usr/bin/ditto", ["-x", "-k", zipPath, stagingDir], { timeout: MAC_DITTO_TIMEOUT_MS }, execFileFn);
    const newAppPath = findExtractedAppBundle(stagingDir, fsMod);
    if (!newAppPath) throw new Error("Update archive did not contain a .app bundle.");
    const infoPlist = path.join(newAppPath, "Contents", "Info.plist");
    const macOsDir = path.join(newAppPath, "Contents", "MacOS");
    if (!fsMod.existsSync(infoPlist) || !fsMod.existsSync(macOsDir)) {
      throw new Error("Extracted .app bundle is incomplete.");
    }
    try {
      await execFilePromise("/usr/bin/xattr", ["-dr", "com.apple.quarantine", newAppPath], { timeout: 15_000 }, execFileFn);
    } catch {
      // Quarantine attribute may be absent; safe to ignore.
    }
    return { targetAppPath, newAppPath, stagingDir };
  } catch (error) {
    try { fsMod.rmSync(stagingDir, { recursive: true, force: true }); } catch {}
    throw error;
  }
}

export function buildMacSwapScript() {
  return [
    "#!/bin/sh",
    "set -eu",
    'OLD_PID="$1"',
    'TARGET_APP="$2"',
    'NEW_APP="$3"',
    'STAGING_DIR="$4"',
    'LOG_FILE="$5"',
    'BACKUP_APP="${TARGET_APP}.lantera-backup-${OLD_PID}"',
    "",
    'mkdir -p "$(dirname "$LOG_FILE")" 2>/dev/null || true',
    'exec >>"$LOG_FILE" 2>&1',
    'echo "[updater] $(date) waiting for pid $OLD_PID to exit"',
    "",
    "i=0",
    'while kill -0 "$OLD_PID" 2>/dev/null; do',
    "  i=$((i + 1))",
    '  if [ "$i" -ge 150 ]; then',
    '    echo "[updater] pid $OLD_PID still alive after 30s; aborting"',
    "    exit 1",
    "  fi",
    "  sleep 0.2",
    "done",
    "sleep 0.3",
    "",
    'rm -rf "$BACKUP_APP"',
    'mv "$TARGET_APP" "$BACKUP_APP"',
    'if ! mv "$NEW_APP" "$TARGET_APP"; then',
    '  echo "[updater] replacing app failed; rolling back"',
    '  rm -rf "$TARGET_APP" 2>/dev/null || true',
    '  mv "$BACKUP_APP" "$TARGET_APP" || true',
    "  exit 1",
    "fi",
    "",
    'xattr -dr com.apple.quarantine "$TARGET_APP" 2>/dev/null || true',
    'touch "$TARGET_APP" 2>/dev/null || true',
    'open -n "$TARGET_APP"',
    'rm -rf "$BACKUP_APP" "$STAGING_DIR" "$0" 2>/dev/null || true',
    'echo "[updater] $(date) macOS update applied and relaunched"',
    "",
  ].join("\n");
}

export function launchMacSwap({
  pid = process.pid,
  targetAppPath,
  newAppPath,
  stagingDir,
  logFile,
  scriptDir,
  fsMod = fs,
  spawnFn = spawn,
}) {
  fsMod.mkdirSync(scriptDir, { recursive: true });
  const scriptPath = path.join(scriptDir, `apply-update-${pid}-${Date.now()}.sh`);
  fsMod.writeFileSync(scriptPath, buildMacSwapScript(), { mode: 0o700 });
  const child = spawnFn("/bin/sh", [scriptPath, String(pid), targetAppPath, newAppPath, stagingDir, logFile], {
    detached: true,
    stdio: "ignore",
  });
  child.unref?.();
  return { scriptPath, pid: child.pid ?? null };
}

function hasWinPeHeader(filePath, fsMod = fs) {
  let fd;
  try {
    fd = fsMod.openSync(filePath, "r");
    const header = Buffer.alloc(2);
    return fsMod.readSync(fd, header, 0, 2, 0) === 2 && header[0] === WIN_PE_MAGIC_M && header[1] === WIN_PE_MAGIC_Z;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) {
      try { fsMod.closeSync(fd); } catch {}
    }
  }
}

function testDirWritable(dirPath, pid, fsMod = fs) {
  const probeFile = path.join(dirPath, `.lantera-update-write-${pid}-${Date.now()}.tmp`);
  try {
    fsMod.writeFileSync(probeFile, "ok");
    try { fsMod.rmSync(probeFile, { force: true }); } catch {}
    return true;
  } catch {
    try { fsMod.rmSync(probeFile, { force: true }); } catch {}
    return false;
  }
}

/** Resolves the Windows install directory from `process.execPath`, rejecting read-only or foreign folders. */
export function resolveWinInstallTarget({ appExePath, fsMod = fs, pid = process.pid }) {
  if (typeof appExePath !== "string" || !appExePath.trim()) {
    return { ok: false, reason: "invalid-path", message: "Application executable path is unavailable." };
  }
  const normalized = appExePath.trim().replace(/\//g, "\\");
  const rawDir = path.win32.dirname(normalized);
  const appDir = /^[A-Za-z]:\\?$/.test(rawDir) ? `${rawDir.slice(0, 2)}\\` : rawDir.replace(/\\+$/, "");
  const exeName = path.win32.basename(normalized) || "Lantera.exe";
  const isDriveRoot = /^[A-Za-z]:\\?$/.test(appDir);
  const dirName = isDriveRoot ? "" : path.win32.basename(appDir);
  const looksLikeLanteraDir = !isDriveRoot && /lantera/i.test(dirName);

  const dirExists = fsMod.existsSync(appDir);
  if (!dirExists) {
    return {
      ok: true,
      appDir,
      exeName,
      useCustomDir: looksLikeLanteraDir,
      targetDir: looksLikeLanteraDir ? appDir : "",
    };
  }

  const hasUninstaller = !isDriveRoot && fsMod.existsSync(path.join(appDir, "Uninstall Lantera.exe"));
  const hasAppAsar = !isDriveRoot && fsMod.existsSync(path.join(appDir, "resources", "app.asar"));
  const isDedicatedDir = hasUninstaller || (looksLikeLanteraDir && hasAppAsar);

  // Per-user NSIS installers run non-elevated; verify NTFS write permission with a real probe file
  // because fs.accessSync(W_OK) ignores Windows ACLs on directories such as Program Files.
  if (isDedicatedDir && !testDirWritable(appDir, pid, fsMod)) {
    return {
      ok: false,
      reason: "not-writable",
      appDir,
      message: `No write permission to ${appDir}. Reinstall Lantera for your user account or run the downloaded installer manually.`,
    };
  }

  return {
    ok: true,
    appDir,
    exeName,
    useCustomDir: isDedicatedDir,
    targetDir: isDedicatedDir ? appDir : "",
  };
}

function appendUpdaterLog(logFile, message, fsMod = fs) {
  if (!logFile) return;
  try {
    fsMod.mkdirSync(path.dirname(logFile), { recursive: true });
    fsMod.appendFileSync(logFile, `[updater] ${new Date().toISOString()} ${message}\r\n`, "utf8");
  } catch {}
}

/** Validates the downloaded NSIS installer and install target before the app quits. */
export function prepareWinInstall({
  installerPath,
  appExePath,
  logFile = "",
  pid = process.pid,
  fsMod = fs,
}) {
  if (!installerPath || !fsMod.existsSync(installerPath) || !hasWinPeHeader(installerPath, fsMod)) {
    throw new Error("Windows installer package is missing or invalid.");
  }
  const resolved = resolveWinInstallTarget({ appExePath, fsMod, pid });
  if (!resolved.ok) throw new Error(resolved.message);
  appendUpdaterLog(logFile, `Windows install preflight ok: appDir=${resolved.appDir}`, fsMod);
  return resolved;
}

/** Runs the NSIS installer directly with electron-updater's silent `--force-run` handoff, so NSIS itself waits, updates, and relaunches. */
export function launchWinInstaller({ installerPath, logFile, fsMod = fs, spawnFn = spawn }) {
  appendUpdaterLog(logFile, `starting silent NSIS installer: ${installerPath} --updated /S --force-run`, fsMod);
  const child = spawnFn(installerPath, ["--updated", "/S", "--force-run"], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.unref?.();
  child.on?.("error", () => {});
  const pid = child.pid ?? null;
  if (typeof child.once !== "function") return Promise.resolve({ pid });
  // Only quit once Windows confirms the installer process exists; a blocked spawn must leave the app open.
  return new Promise((resolve, reject) => {
    const finish = (settle, value) => {
      clearTimeout(timer);
      child.removeListener("spawn", onSpawn);
      child.removeListener("error", onError);
      settle(value);
    };
    const onSpawn = () => finish(resolve, { pid });
    const onError = (error) => {
      const message = error?.message ?? String(error);
      appendUpdaterLog(logFile, `installer spawn failed: ${message}`, fsMod);
      finish(reject, new Error(`Windows installer failed to start: ${message}`));
    };
    const timer = setTimeout(
      () => finish(reject, new Error("Windows installer did not start.")),
      WIN_INSTALLER_SPAWN_TIMEOUT_MS,
    );
    child.once("spawn", onSpawn);
    child.once("error", onError);
  });
}