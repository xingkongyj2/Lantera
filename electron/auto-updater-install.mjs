import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const MAC_DITTO_TIMEOUT_MS = 5 * 60_000;
const WIN_PS_PROBE_TIMEOUT_MS = 8_000;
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

function defaultWindowsPowerShellPath(env = process.env) {
  const root = env?.SystemRoot || env?.WINDIR || "C:\\Windows";
  return path.win32.join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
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

/**
 * Resolves the Windows installation directory from `process.execPath` and decides whether NSIS
 * should receive `/D=<dir>` to update that directory in place.
 */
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

function openHelperStdio(logFile, fsMod = fs) {
  if (!logFile || typeof fsMod.openSync !== "function") return { stdio: "ignore", fd: null };
  try {
    const outFile = path.join(path.dirname(logFile), "updater-helper-output.log");
    fsMod.mkdirSync(path.dirname(outFile), { recursive: true });
    const fd = fsMod.openSync(outFile, "a");
    return { stdio: ["ignore", fd, fd], fd };
  } catch {
    return { stdio: "ignore", fd: null };
  }
}

/**
 * Validates the downloaded Windows NSIS installer and install target before quitting the app,
 * and self-tests the real PowerShell updater script so syntax or policy failures fall back safely.
 */
export async function prepareWinInstall({
  installerPath,
  appExePath,
  updatesDir,
  logFile = "",
  pid = process.pid,
  fsMod = fs,
  execFileFn = execFile,
  powershellPath,
  env = process.env,
}) {
  if (!installerPath || !fsMod.existsSync(installerPath) || !hasWinPeHeader(installerPath, fsMod)) {
    throw new Error("Windows installer package is missing or invalid.");
  }

  const resolved = resolveWinInstallTarget({ appExePath, fsMod, pid });
  if (!resolved.ok) throw new Error(resolved.message);

  const psExe = powershellPath || defaultWindowsPowerShellPath(env);
  fsMod.mkdirSync(updatesDir, { recursive: true });
  const probePath = path.join(updatesDir, `apply-update-probe-${pid}-${Date.now()}.ps1`);
  let runner = "cmd";
  let fallbackReason = null;

  try {
    fsMod.writeFileSync(probePath, buildWinPowerShellInstallerScript(), "utf8");
    const { stdout } = await execFilePromise(
      psExe,
      [
        "-NoProfile",
        "-NonInteractive",
        "-WindowStyle",
        "Hidden",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        probePath,
        "-SelfTest",
      ],
      { timeout: WIN_PS_PROBE_TIMEOUT_MS, windowsHide: true },
      execFileFn,
    );
    if (stdout.includes("LANTERA_PS_OK")) {
      runner = "powershell";
    } else {
      fallbackReason = `PowerShell self-test returned unexpected output: ${stdout.trim() || "(empty)"}`;
    }
  } catch (error) {
    fallbackReason = error instanceof Error ? error.message : String(error);
  } finally {
    try { fsMod.rmSync(probePath, { force: true }); } catch {}
  }

  appendUpdaterLog(
    logFile,
    `preflight complete: runner=${runner} customDir=${resolved.useCustomDir} targetDir=${resolved.targetDir || "(default)"}${fallbackReason ? ` fallback=${fallbackReason}` : ""}`,
    fsMod,
  );

  return {
    runner,
    powershellPath: psExe,
    appDir: resolved.appDir,
    exeName: resolved.exeName,
    targetDir: resolved.targetDir,
    useCustomDir: resolved.useCustomDir,
    fallbackReason,
  };
}

/**
 * Windows PowerShell 5.1+ update helper (pure ASCII; all Unicode paths arrive via UTF-8 JSON).
 * Avoids cmd.exe /c quote stripping, OEM codepage mangling, and redirected-stdin timeout.exe bugs,
 * stops lingering processes inside the install folder, verifies that the new version actually landed
 * (NSIS silent Quit can return exit code 0 on abort), and always relaunches Lantera visibly.
 */
export function buildWinPowerShellInstallerScript() {
  return [
    "param(",
    "  [string]$JobFile = '',",
    "  [switch]$SelfTest",
    ")",
    "",
    "$ErrorActionPreference = 'Continue'",
    "$utf8NoBom = New-Object -TypeName System.Text.UTF8Encoding -ArgumentList $false",
    "$logFile = $null",
    "$job = $null",
    "",
    "function Write-Log([string]$message) {",
    "  if ([string]::IsNullOrWhiteSpace($logFile)) { return }",
    "  try {",
    "    $parent = [System.IO.Path]::GetDirectoryName($logFile)",
    "    if ($parent -and -not [System.IO.Directory]::Exists($parent)) {",
    "      [System.IO.Directory]::CreateDirectory($parent) | Out-Null",
    "    }",
    "    $stamp = [DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ss.fffZ')",
    "    [System.IO.File]::AppendAllText($logFile, \"[updater] $stamp $message`r`n\", $utf8NoBom)",
    "  } catch {}",
    "}",
    "",
    "function Normalize-Version([string]$raw) {",
    "  if ([string]::IsNullOrWhiteSpace($raw)) { return '' }",
    "  $s = $raw.Trim() -replace '^[vV]+', ''",
    "  if ($s -match '^(\\d+\\.\\d+\\.\\d+)\\.0$') { return $Matches[1] }",
    "  return $s",
    "}",
    "",
    "function Get-ExeVersions([string]$exePath) {",
    "  $result = @()",
    "  if ([string]::IsNullOrWhiteSpace($exePath) -or -not (Test-Path -LiteralPath $exePath)) { return @($result) }",
    "  try {",
    "    $vi = [System.Diagnostics.FileVersionInfo]::GetVersionInfo($exePath)",
    "    if ($vi.ProductVersion) { $result += (Normalize-Version $vi.ProductVersion) }",
    "    if ($vi.FileVersion) { $result += (Normalize-Version $vi.FileVersion) }",
    "  } catch {}",
    "  return @($result | Where-Object { $_ } | Select-Object -Unique)",
    "}",
    "",
    "function Get-RegistryInstallInfo([string]$expectedExeName) {",
    "  $roots = @(",
    "    'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',",
    "    'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'",
    "  )",
    "  foreach ($root in $roots) {",
    "    try {",
    "      $items = @(Get-ItemProperty -Path $root -ErrorAction SilentlyContinue)",
    "      foreach ($item in $items) {",
    "        $name = [string]$item.DisplayName",
    "        $loc = [string]$item.InstallLocation",
    "        $uninst = [string]$item.UninstallString",
    "        $matched = ($name -match '^Lantera(\\b|\\s|$)') -or ($uninst -match 'Uninstall Lantera\\.exe')",
    "        if (-not $matched) { continue }",
    "        $dir = ''",
    "        if ($loc) {",
    "          $dir = ($loc.Trim().Trim([char]'\"')) -replace '\\\\+$', ''",
    "        } elseif ($uninst -and $uninst -match '^\"([^\"]+)\"') {",
    "          $dir = [System.IO.Path]::GetDirectoryName($Matches[1])",
    "        }",
    "        $exe = ''",
    "        if ($dir) { $exe = [System.IO.Path]::Combine($dir, $expectedExeName) }",
    "        return @{",
    "          InstallDir = $dir",
    "          ExePath = $exe",
    "          DisplayVersion = (Normalize-Version ([string]$item.DisplayVersion))",
    "        }",
    "      }",
    "    } catch {}",
    "  }",
    "  return $null",
    "}",
    "",
    "function Get-FileSignature([string]$filePath) {",
    "  if ([string]::IsNullOrWhiteSpace($filePath) -or -not (Test-Path -LiteralPath $filePath)) { return '' }",
    "  try {",
    "    $fi = New-Object -TypeName System.IO.FileInfo -ArgumentList $filePath",
    "    return \"$($fi.Length):$($fi.LastWriteTimeUtc.Ticks)\"",
    "  } catch {",
    "    return ''",
    "  }",
    "}",
    "",
    "function Get-AppDirProcesses([string]$dir) {",
    "  if ([string]::IsNullOrWhiteSpace($dir)) { return @() }",
    "  $prefix = ($dir -replace '\\\\+$', '') + '\\'",
    "  $found = @()",
    "  try {",
    "    $procs = @(Get-CimInstance -ClassName Win32_Process -ErrorAction Stop)",
    "    foreach ($p in $procs) {",
    "      if ([int]$p.ProcessId -eq $PID) { continue }",
    "      $ep = [string]$p.ExecutablePath",
    "      if ($ep -and $ep.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase)) {",
    "        $found += [PSCustomObject]@{ ProcessId = [int]$p.ProcessId; Name = [string]$p.Name; Path = $ep }",
    "      }",
    "    }",
    "    return @($found)",
    "  } catch {",
    "    try {",
    "      foreach ($gp in @(Get-Process -ErrorAction SilentlyContinue)) {",
    "        if ($gp.Id -eq $PID) { continue }",
    "        $pPath = $null",
    "        try { $pPath = $gp.Path } catch {}",
    "        if ($pPath -and $pPath.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase)) {",
    "          $found += [PSCustomObject]@{ ProcessId = [int]$gp.Id; Name = [string]$gp.ProcessName; Path = [string]$pPath }",
    "        }",
    "      }",
    "    } catch {}",
    "    return @($found)",
    "  }",
    "}",
    "",
    "function Stop-AppDirProcesses([string]$dir, [int]$graceSeconds, [int]$maxWaitSeconds) {",
    "  if ([string]::IsNullOrWhiteSpace($dir)) { return }",
    "  $deadline = [DateTime]::UtcNow.AddSeconds($maxWaitSeconds)",
    "  $forceAt = [DateTime]::UtcNow.AddSeconds($graceSeconds)",
    "  $forced = $false",
    "  while ([DateTime]::UtcNow -lt $deadline) {",
    "    $remaining = @(Get-AppDirProcesses $dir)",
    "    if ($remaining.Count -eq 0) { return }",
    "    if (-not $forced -and [DateTime]::UtcNow -ge $forceAt) {",
    "      $forced = $true",
    "      foreach ($proc in $remaining) {",
    "        Write-Log \"stopping lingering process pid=$($proc.ProcessId) name=$($proc.Name) path=$($proc.Path)\"",
    "        try { Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue } catch {}",
    "      }",
    "    }",
    "    Start-Sleep -Milliseconds 300",
    "  }",
    "  foreach ($proc in @(Get-AppDirProcesses $dir)) {",
    "    Write-Log \"process remained after grace window: pid=$($proc.ProcessId) name=$($proc.Name)\"",
    "    try { Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue } catch {}",
    "  }",
    "}",
    "",
    "function Invoke-Installer([string]$exePath, [string]$argString) {",
    "  $psi = New-Object -TypeName System.Diagnostics.ProcessStartInfo",
    "  $psi.FileName = $exePath",
    "  $psi.Arguments = $argString",
    "  $psi.UseShellExecute = $false",
    "  $psi.WorkingDirectory = [System.IO.Path]::GetDirectoryName($exePath)",
    "  try {",
    "    $proc = [System.Diagnostics.Process]::Start($psi)",
    "    if (-not $proc) { return @{ Started = $false; ExitCode = -1; Error = 'Process.Start returned null.' } }",
    "    $proc.WaitForExit()",
    "    return @{ Started = $true; ExitCode = [int]$proc.ExitCode; Error = '' }",
    "  } catch {",
    "    $msg = $_.Exception.Message",
    "    if ($_.Exception.InnerException -and $_.Exception.InnerException.Message) {",
    "      $msg = $_.Exception.InnerException.Message",
    "    }",
    "    if ($msg -match 'elevation|740') {",
    "      Write-Log 'direct start requested elevation; retrying via ShellExecute'",
    "      try {",
    "        $psi2 = New-Object -TypeName System.Diagnostics.ProcessStartInfo",
    "        $psi2.FileName = $exePath",
    "        $psi2.Arguments = $argString",
    "        $psi2.UseShellExecute = $true",
    "        $psi2.WorkingDirectory = [System.IO.Path]::GetDirectoryName($exePath)",
    "        $proc2 = [System.Diagnostics.Process]::Start($psi2)",
    "        if (-not $proc2) { return @{ Started = $false; ExitCode = -1; Error = 'ShellExecute returned null.' } }",
    "        $proc2.WaitForExit()",
    "        return @{ Started = $true; ExitCode = [int]$proc2.ExitCode; Error = '' }",
    "      } catch {",
    "        return @{ Started = $false; ExitCode = -1; Error = $_.Exception.Message }",
    "      }",
    "    }",
    "    return @{ Started = $false; ExitCode = -1; Error = $msg }",
    "  }",
    "}",
    "",
    "function Test-UpdateApplied([string]$exePath, [string]$expectedVersion, [string]$previousVersion, [string]$beforeAsarSig, [string]$exeName, [bool]$strictTarget) {",
    "  $expectedNorm = Normalize-Version $expectedVersion",
    "  $prevNorm = Normalize-Version $previousVersion",
    "  $expectedCore = $expectedNorm -replace '-.*$', ''",
    "  $versions = @(Get-ExeVersions $exePath)",
    "  $regInfo = Get-RegistryInstallInfo $exeName",
    "",
    "  $effectiveExe = $exePath",
    "  if ((-not $strictTarget -or -not (Test-Path -LiteralPath $effectiveExe)) -and $regInfo -and $regInfo.ExePath -and (Test-Path -LiteralPath $regInfo.ExePath)) {",
    "    if (-not (Test-Path -LiteralPath $effectiveExe) -or -not ($versions -contains $expectedNorm)) {",
    "      $regVersions = @(Get-ExeVersions $regInfo.ExePath)",
    "      if ($regVersions -contains $expectedNorm) {",
    "        $effectiveExe = $regInfo.ExePath",
    "        $versions = $regVersions",
    "      }",
    "    }",
    "  }",
    "",
    "  $effectiveDir = ''",
    "  if ($effectiveExe) {",
    "    $effectiveDir = ([System.IO.Path]::GetDirectoryName($effectiveExe)) -replace '\\\\+$', ''",
    "  }",
    "  $regDir = ''",
    "  if ($regInfo -and $regInfo.InstallDir) {",
    "    $regDir = ($regInfo.InstallDir) -replace '\\\\+$', ''",
    "  }",
    "  $regMatchesDir = [bool]($regDir -and $effectiveDir -and [string]::Equals($regDir, $effectiveDir, [System.StringComparison]::OrdinalIgnoreCase))",
    "  $stillOld = [bool]($prevNorm -and ($versions -contains $prevNorm) -and ($prevNorm -ne $expectedNorm))",
    "",
    "  $matched = $false",
    "  if ($expectedNorm) {",
    "    if ($versions -contains $expectedNorm) {",
    "      $matched = $true",
    "    } elseif (-not $stillOld -and $regMatchesDir -and $regInfo.DisplayVersion -eq $expectedNorm -and (Test-Path -LiteralPath $effectiveExe)) {",
    "      $matched = $true",
    "    } elseif ($expectedCore -and ($versions -contains $expectedCore) -and ($expectedCore -ne ($prevNorm -replace '-.*$', ''))) {",
    "      $matched = $true",
    "    }",
    "  }",
    "",
    "  if (-not $matched -and (Test-Path -LiteralPath $effectiveExe)) {",
    "    $asarPath = [System.IO.Path]::Combine([System.IO.Path]::GetDirectoryName($effectiveExe), 'resources\\app.asar')",
    "    $afterAsarSig = Get-FileSignature $asarPath",
    "    if (-not $stillOld -and $afterAsarSig -and $afterAsarSig -ne $beforeAsarSig) {",
    "      $matched = $true",
    "    }",
    "  }",
    "",
    "  $regVer = ''",
    "  if ($regInfo -and $regInfo.DisplayVersion) { $regVer = [string]$regInfo.DisplayVersion }",
    "  return @{",
    "    Applied = $matched",
    "    LaunchExe = $effectiveExe",
    "    ObservedVersions = ($versions -join ',')",
    "    RegistryVersion = $regVer",
    "  }",
    "}",
    "",
    "function Write-FailureMarker([string]$errorFile, [string]$fromVer, [string]$toVer, [int]$exitCode, [string]$message) {",
    "  if ([string]::IsNullOrWhiteSpace($errorFile)) { return }",
    "  try {",
    "    $parent = [System.IO.Path]::GetDirectoryName($errorFile)",
    "    if ($parent -and -not [System.IO.Directory]::Exists($parent)) {",
    "      [System.IO.Directory]::CreateDirectory($parent) | Out-Null",
    "    }",
    "    $epoch = ([DateTime]'1970-01-01T00:00:00Z').ToUniversalTime()",
    "    $unixMs = [long]([Math]::Floor(([DateTime]::UtcNow - $epoch).TotalMilliseconds))",
    "    $payload = @{",
    "      from = $fromVer",
    "      to = $toVer",
    "      at = $unixMs",
    "      code = $exitCode",
    "      message = $message",
    "    } | ConvertTo-Json -Compress",
    "    [System.IO.File]::WriteAllText($errorFile, $payload, $utf8NoBom)",
    "  } catch {}",
    "}",
    "",
    "function Start-Lantera([string[]]$candidates, [bool]$updated) {",
    "  foreach ($exePath in $candidates) {",
    "    if ([string]::IsNullOrWhiteSpace($exePath) -or -not (Test-Path -LiteralPath $exePath)) { continue }",
    "    $workDir = [System.IO.Path]::GetDirectoryName($exePath)",
    "    try {",
    "      if ($updated) {",
    "        Start-Process -FilePath $exePath -ArgumentList '--updated' -WorkingDirectory $workDir -WindowStyle Normal",
    "      } else {",
    "        Start-Process -FilePath $exePath -WorkingDirectory $workDir -WindowStyle Normal",
    "      }",
    "      Write-Log \"relaunched $exePath (updated=$updated)\"",
    "      return $true",
    "    } catch {",
    "      Write-Log \"Start-Process failed for ${exePath}: $($_.Exception.Message)\"",
    "    }",
    "  }",
    "  Write-Log 'relaunch failed: no executable candidate could be started'",
    "  return $false",
    "}",
    "",
    "if ($SelfTest) {",
    "  $null = Normalize-Version 'v0.0.1.0'",
    "  $epochCheck = ([DateTime]'1970-01-01T00:00:00Z').ToUniversalTime()",
    "  $null = [long]([Math]::Floor(([DateTime]::UtcNow - $epochCheck).TotalMilliseconds))",
    "  Write-Output 'LANTERA_PS_OK'",
    "  exit 0",
    "}",
    "",
    "try {",
    "  if ([string]::IsNullOrWhiteSpace($JobFile)) {",
    "    throw 'Missing required -JobFile parameter.'",
    "  }",
    "  $rawJob = [System.IO.File]::ReadAllText($JobFile, [System.Text.Encoding]::UTF8)",
    "  $job = $rawJob | ConvertFrom-Json",
    "  $logFile = [string]$job.logFile",
    "  $oldPid = [int]$job.pid",
    "  $installer = [string]$job.installerPath",
    "  $appExe = [string]$job.appExePath",
    "  $appDir = [System.IO.Path]::GetDirectoryName($appExe)",
    "  if ($job.appDir) { $appDir = [string]$job.appDir }",
    "  $exeName = [System.IO.Path]::GetFileName($appExe)",
    "  if ($job.exeName) { $exeName = [string]$job.exeName }",
    "  $targetDir = [string]$job.targetDir",
    "  $useCustomDir = [bool]$job.useCustomDir",
    "  $currentVersion = [string]$job.currentVersion",
    "  $targetVersion = [string]$job.targetVersion",
    "  $errorFile = [string]$job.errorFile",
    "",
    "  Write-Log \"starting Windows update helper: pid=$oldPid from=$currentVersion to=$targetVersion installer=$installer appExe=$appExe customDir=$useCustomDir targetDir=$targetDir\"",
    "",
    "  $waitDeadline = [DateTime]::UtcNow.AddSeconds(45)",
    "  $forcePidAt = [DateTime]::UtcNow.AddSeconds(15)",
    "  $forcedOldPid = $false",
    "  while ([DateTime]::UtcNow -lt $waitDeadline) {",
    "    $p = Get-Process -Id $oldPid -ErrorAction SilentlyContinue",
    "    if (-not $p) { break }",
    "    if (-not $forcedOldPid -and [DateTime]::UtcNow -ge $forcePidAt) {",
    "      $forcedOldPid = $true",
    "      Write-Log \"main pid $oldPid still running after 15s; terminating\"",
    "      try { Stop-Process -Id $oldPid -Force -ErrorAction SilentlyContinue } catch {}",
    "    }",
    "    Start-Sleep -Milliseconds 250",
    "  }",
    "",
    "  Stop-AppDirProcesses $appDir 5 15",
    "  if ($useCustomDir -and $targetDir -and ($targetDir -ne $appDir)) {",
    "    Stop-AppDirProcesses $targetDir 2 8",
    "  }",
    "  Start-Sleep -Milliseconds 800",
    "",
    "  if (-not (Test-Path -LiteralPath $installer)) {",
    "    $msg = \"Windows installer not found at $installer\"",
    "    Write-Log $msg",
    "    Write-FailureMarker $errorFile $currentVersion $targetVersion -1 $msg",
    "    Start-Lantera @($appExe) $false | Out-Null",
    "    exit 1",
    "  }",
    "",
    "  $expectedExe = $appExe",
    "  if ($useCustomDir -and $targetDir) {",
    "    $expectedExe = [System.IO.Path]::Combine($targetDir, $exeName)",
    "  }",
    "  $beforeAsarSig = Get-FileSignature ([System.IO.Path]::Combine([System.IO.Path]::GetDirectoryName($expectedExe), 'resources\\app.asar'))",
    "  $cleanTargetDir = ''",
    "  if ($targetDir) { $cleanTargetDir = $targetDir -replace '\\\\+$', '' }",
    "  # NSIS /D= must be the final parameter and must remain unquoted even when the path contains spaces.",
    "  $argString = '/S --updated'",
    "  if ($useCustomDir -and $cleanTargetDir) { $argString = \"/S --updated /D=$cleanTargetDir\" }",
    "",
    "  $applied = $false",
    "  $launchExe = $expectedExe",
    "  $lastExitCode = -1",
    "  $lastReason = ''",
    "",
    "  for ($attempt = 1; $attempt -le 2; $attempt++) {",
    "    Write-Log \"running silent NSIS installer (attempt $attempt): $argString\"",
    "    $run = Invoke-Installer $installer $argString",
    "    $lastExitCode = [int]$run.ExitCode",
    "    if (-not $run.Started) {",
    "      $lastReason = \"Failed to start installer: $($run.Error)\"",
    "      Write-Log \"attempt $attempt start error: $($run.Error)\"",
    "    } else {",
    "      Write-Log \"attempt $attempt exited with code $lastExitCode\"",
    "      Start-Sleep -Milliseconds 300",
    "      $check = Test-UpdateApplied $expectedExe $targetVersion $currentVersion $beforeAsarSig $exeName $useCustomDir",
    "      $launchExe = $check.LaunchExe",
    "      Write-Log \"attempt $attempt verification: applied=$($check.Applied) observed=[$($check.ObservedVersions)] registry=[$($check.RegistryVersion)] launchExe=$launchExe\"",
    "      if ($lastExitCode -eq 0 -and $check.Applied) {",
    "        $applied = $true",
    "        break",
    "      }",
    "      if ($lastExitCode -ne 0) {",
    "        $lastReason = \"Windows installer exited with code $lastExitCode while updating to v$targetVersion.\"",
    "      } else {",
    "        $lastReason = \"Windows installer finished without updating Lantera to v$targetVersion (found $($check.ObservedVersions)).\"",
    "      }",
    "    }",
    "    if ($attempt -lt 2) {",
    "      Stop-AppDirProcesses $appDir 1 5",
    "      if ($useCustomDir -and $targetDir -and ($targetDir -ne $appDir)) {",
    "        Stop-AppDirProcesses $targetDir 1 5",
    "      }",
    "      Start-Sleep -Seconds 2",
    "    }",
    "  }",
    "",
    "  $defaultInstalledExe = ''",
    "  if ($env:LOCALAPPDATA) {",
    "    $defaultInstalledExe = [System.IO.Path]::Combine($env:LOCALAPPDATA, 'Programs', 'Lantera', $exeName)",
    "  }",
    "  if ($applied) {",
    "    if ($errorFile -and (Test-Path -LiteralPath $errorFile)) {",
    "      try { Remove-Item -LiteralPath $errorFile -Force -ErrorAction SilentlyContinue } catch {}",
    "    }",
    "    Write-Log \"Windows update v$targetVersion applied successfully\"",
    "    Start-Lantera @($launchExe, $expectedExe, $appExe, $defaultInstalledExe) $true | Out-Null",
    "    exit 0",
    "  }",
    "",
    "  Write-Log \"Windows update failed: $lastReason\"",
    "  Write-FailureMarker $errorFile $currentVersion $targetVersion $lastExitCode $lastReason",
    "  Start-Lantera @($appExe, $launchExe, $defaultInstalledExe) $false | Out-Null",
    "  exit 1",
    "} catch {",
    "  $fatal = $_.Exception.Message",
    "  Write-Log \"unexpected updater helper error: $fatal\"",
    "  if ($job) {",
    "    Write-FailureMarker ([string]$job.errorFile) ([string]$job.currentVersion) ([string]$job.targetVersion) -1 \"Windows updater helper failed: $fatal\"",
    "    Start-Lantera @([string]$job.appExePath) $false | Out-Null",
    "  }",
    "  exit 1",
    "} finally {",
    "  if ($JobFile -and (Test-Path -LiteralPath $JobFile)) {",
    "    try { Remove-Item -LiteralPath $JobFile -Force -ErrorAction SilentlyContinue } catch {}",
    "  }",
    "  if ($PSCommandPath -and (Test-Path -LiteralPath $PSCommandPath)) {",
    "    try { Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue } catch {}",
    "  }",
    "}",
    "",
  ].join("\r\n");
}

export function buildWinInstallerScript() {
  // Fallback cmd.exe helper when PowerShell script execution is blocked by policy.
  // Uses ping instead of timeout.exe (which aborts when stdin is NUL under stdio: "ignore"),
  // CSV tasklist matching for locale independence, and goto branching so ")" in paths cannot break blocks.
  return [
    "@echo off",
    "setlocal DisableDelayedExpansion",
    'set "OLD_PID=%~1"',
    'set "INSTALLER=%~2"',
    'set "APP_EXE=%~3"',
    'set "LOG_FILE=%~4"',
    'set "TARGET_DIR=%~5"',
    'echo [updater] waiting for pid %OLD_PID% >> "%LOG_FILE%"',
    "for /L %%i in (1,1,60) do (",
    '  tasklist /FI "PID eq %OLD_PID%" /FO CSV /NH 2>NUL | findstr /C:",\\"%OLD_PID%\\"," >NUL',
    "  if errorlevel 1 goto :settle",
    "  ping -n 2 127.0.0.1 >NUL",
    ")",
    ":settle",
    "ping -n 3 127.0.0.1 >NUL",
    'echo [updater] starting silent NSIS installer >> "%LOG_FILE%"',
    'if "%TARGET_DIR%"=="" goto :install_default',
    '"%INSTALLER%" /S --updated /D=%TARGET_DIR%',
    "goto :after_install",
    ":install_default",
    '"%INSTALLER%" /S --updated',
    ":after_install",
    'set "EXIT_CODE=%ERRORLEVEL%"',
    'if not "%EXIT_CODE%"=="0" goto :install_failed',
    'echo [updater] Windows installer exited with code 0 >> "%LOG_FILE%"',
    "ping -n 2 127.0.0.1 >NUL",
    'if exist "%APP_EXE%" goto :relaunch_updated',
    'if exist "%LOCALAPPDATA%\\Programs\\Lantera\\Lantera.exe" start "" "%LOCALAPPDATA%\\Programs\\Lantera\\Lantera.exe" --updated',
    "goto :cleanup",
    ":relaunch_updated",
    'start "" "%APP_EXE%" --updated',
    "goto :cleanup",
    ":install_failed",
    'echo [updater] installer failed with exit code %EXIT_CODE% >> "%LOG_FILE%"',
    'if exist "%APP_EXE%" start "" "%APP_EXE%"',
    ":cleanup",
    'del /f /q "%~f0" >NUL 2>&1',
    'exit /b %EXIT_CODE%',
    "",
  ].join("\r\n");
}

export function launchWinInstaller({
  pid = process.pid,
  installerPath,
  appExePath,
  logFile,
  scriptDir,
  currentVersion = "",
  targetVersion = "",
  errorFile = "",
  appDir = "",
  exeName = "",
  targetDir = "",
  useCustomDir = false,
  runner = "powershell",
  powershellPath,
  fsMod = fs,
  spawnFn = spawn,
  comspec = process.env.ComSpec || "cmd.exe",
  env = process.env,
}) {
  fsMod.mkdirSync(scriptDir, { recursive: true });
  fsMod.mkdirSync(path.dirname(logFile), { recursive: true });
  const stamp = `${pid}-${Date.now()}`;
  const helperIo = openHelperStdio(logFile, fsMod);

  try {
    if (runner === "powershell") {
      const scriptPath = path.join(scriptDir, `apply-update-${stamp}.ps1`);
      const jobPath = path.join(scriptDir, `apply-update-${stamp}.json`);
      const psExe = powershellPath || defaultWindowsPowerShellPath(env);
      const job = {
        pid: Number(pid),
        installerPath,
        appExePath,
        appDir: appDir || path.win32.dirname(String(appExePath || "").replace(/\//g, "\\")),
        exeName: exeName || path.win32.basename(String(appExePath || "").replace(/\//g, "\\")) || "Lantera.exe",
        targetDir: useCustomDir ? targetDir : "",
        useCustomDir: Boolean(useCustomDir && targetDir),
        currentVersion,
        targetVersion,
        logFile,
        errorFile,
      };
      fsMod.writeFileSync(scriptPath, buildWinPowerShellInstallerScript(), "utf8");
      fsMod.writeFileSync(jobPath, JSON.stringify(job, null, 2), "utf8");
      appendUpdaterLog(
        logFile,
        `spawning PowerShell helper: ps=${psExe} script=${scriptPath} job=${jobPath} from=${currentVersion} to=${targetVersion}`,
        fsMod,
      );
      const child = spawnFn(
        psExe,
        [
          "-NoProfile",
          "-NonInteractive",
          "-WindowStyle",
          "Hidden",
          "-ExecutionPolicy",
          "Bypass",
          "-File",
          scriptPath,
          "-JobFile",
          jobPath,
        ],
        {
          detached: true,
          stdio: helperIo.stdio,
          windowsHide: true,
        },
      );
      child.unref?.();
      return { runner: "powershell", scriptPath, jobPath, pid: child.pid ?? null };
    }

    const scriptPath = path.join(scriptDir, `apply-update-${stamp}.cmd`);
    fsMod.writeFileSync(scriptPath, buildWinInstallerScript(), "utf8");
    const cleanTargetDir = useCustomDir && targetDir ? targetDir.replace(/\\+$/, "") : "";
    const rawArgs = [scriptPath, String(pid), installerPath, appExePath, logFile, cleanTargetDir];
    // cmd.exe /s /c strips exactly one outer quote pair; windowsVerbatimArguments prevents libuv from re-quoting.
    const quotedInner = rawArgs.map((arg) => `"${String(arg).replace(/"/g, "")}"`).join(" ");
    appendUpdaterLog(
      logFile,
      `spawning cmd fallback helper: comspec=${comspec} script=${scriptPath} from=${currentVersion} to=${targetVersion}`,
      fsMod,
    );
    const child = spawnFn(comspec, ["/d", "/s", "/c", `"${quotedInner}"`], {
      detached: true,
      stdio: helperIo.stdio,
      windowsHide: true,
      windowsVerbatimArguments: true,
    });
    child.unref?.();
    return { runner: "cmd", scriptPath, pid: child.pid ?? null };
  } finally {
    if (helperIo.fd !== null && typeof fsMod.closeSync === "function") {
      try { fsMod.closeSync(helperIo.fd); } catch {}
    }
  }
}
