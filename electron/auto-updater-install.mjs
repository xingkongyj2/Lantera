import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const MAC_DITTO_TIMEOUT_MS = 5 * 60_000;

/**
 * Resolves the enclosing `.app` bundle from Electron's `process.execPath`
 * (e.g. `/Applications/Lantera.app/Contents/MacOS/Lantera` -> `/Applications/Lantera.app`).
 */
export function resolveMacAppBundlePath(execPath) {
  if (typeof execPath !== "string" || !execPath.trim()) {
    return { ok: false, reason: "not-bundle", message: "Application path is unavailable." };
  }
  const normalized = path.resolve(execPath);
  if (normalized.includes("/AppTranslocation/")) {
    return {
      ok: false,
      reason: "translocated",
      message: "Lantera is running from a macOS App Translocation path. Move Lantera.app to /Applications first.",
    };
  }
  let cursor = normalized;
  while (cursor && cursor !== path.dirname(cursor)) {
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
    cursor = path.dirname(cursor);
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

export function buildWinInstallerScript() {
  // electron-builder 26 NSIS oneClick installers relaunch silently only when both /S and --force-run are passed.
  return [
    "@echo off",
    "setlocal",
    "chcp 65001 >NUL 2>&1",
    'set "OLD_PID=%~1"',
    'set "INSTALLER=%~2"',
    'set "APP_EXE=%~3"',
    'set "LOG_FILE=%~4"',
    'echo [updater] waiting for pid %OLD_PID% >> "%LOG_FILE%"',
    "for /L %%i in (1,1,60) do (",
    '  tasklist /FI "PID eq %OLD_PID%" /NH 2>NUL | findstr /R /C:" %OLD_PID% " >NUL',
    "  if errorlevel 1 goto :install",
    "  timeout /t 1 /nobreak >NUL",
    ")",
    ":install",
    'echo [updater] starting silent NSIS installer >> "%LOG_FILE%"',
    '"%INSTALLER%" /S --updated --force-run',
    "if errorlevel 1 (",
    '  echo [updater] installer failed with exit code %errorlevel% >> "%LOG_FILE%"',
    '  if exist "%APP_EXE%" start "" "%APP_EXE%"',
    "  exit /b 1",
    ")",
    'echo [updater] Windows update applied >> "%LOG_FILE%"',
    'del /f /q "%~f0" >NUL 2>&1',
    "",
  ].join("\r\n");
}

export function launchWinInstaller({
  pid = process.pid,
  installerPath,
  appExePath,
  logFile,
  scriptDir,
  fsMod = fs,
  spawnFn = spawn,
  comspec = process.env.ComSpec || "cmd.exe",
}) {
  fsMod.mkdirSync(scriptDir, { recursive: true });
  fsMod.mkdirSync(path.dirname(logFile), { recursive: true });
  const scriptPath = path.join(scriptDir, `apply-update-${pid}-${Date.now()}.cmd`);
  fsMod.writeFileSync(scriptPath, buildWinInstallerScript(), "utf8");
  const child = spawnFn(comspec, ["/d", "/c", scriptPath, String(pid), installerPath, appExePath, logFile], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.unref?.();
  return { scriptPath, pid: child.pid ?? null };
}
