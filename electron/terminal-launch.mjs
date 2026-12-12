import { execFile } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Only known interactive CLI names may be executed directly when launching a terminal. */
export const ALLOWED_CLI_COMMANDS = new Set(["claude", "codex", "kimi", "qwen"]);

function launch(executable, args, options, run = execFile) {
  return new Promise((resolve) => {
    let child;
    try {
      child = run(executable, args, options);
    } catch {
      resolve(false);
      return;
    }

    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      if (ok) child.unref?.();
      resolve(ok);
    };
    child.once("spawn", () => finish(true));
    child.once("error", () => finish(false));
  });
}

function shSingleQuote(value) {
  return value.replace(/'/g, "'\\''");
}

function psSingleQuote(value) {
  return value.replace(/'/g, "''");
}

function resolveAppCliPathDirs(dataDir, platform, pathExists = existsSync) {
  if (!dataDir) return { npmBinDir: "", nodeShimDir: "" };
  const npmBinCandidate = platform === "win32"
    ? join(dataDir, "tools", "npm")
    : join(dataDir, "tools", "npm", "bin");
  const nodeShimCandidate = join(dataDir, "tools", "node-bin");
  return {
    npmBinDir: pathExists(npmBinCandidate) ? npmBinCandidate : "",
    nodeShimDir: pathExists(nodeShimCandidate) ? nodeShimCandidate : "",
  };
}

function writePosixLauncher(scriptPath, cli, npmBinDir, nodeShimDir) {
  const body = [
    "#!/bin/sh",
    'USER_SHELL="${SHELL:-/bin/zsh}"',
    'if [ ! -x "$USER_SHELL" ]; then USER_SHELL="/bin/sh"; fi',
    `exec "$USER_SHELL" -ilc '[ -n "$1" ] && export PATH="$1:$PATH"; [ -n "$2" ] && export PATH="$PATH:$2"; clear; "$3"; exec "$4" -l' _ '${shSingleQuote(npmBinDir)}' '${shSingleQuote(nodeShimDir)}' '${cli}' "$USER_SHELL"`,
    "",
  ].join("\n");
  writeFileSync(scriptPath, body, { mode: 0o700 });
  chmodSync(scriptPath, 0o700);
}

function writeWindowsLauncher(scriptPath, cli, npmBinDir, nodeShimDir) {
  const lines = [
    "$ErrorActionPreference = 'Continue'",
    ...(npmBinDir ? [`$env:PATH = '${psSingleQuote(npmBinDir)};' + $env:PATH`] : []),
    ...(nodeShimDir ? [`$env:PATH = $env:PATH + ';${psSingleQuote(nodeShimDir)}'`] : []),
    "Clear-Host",
    `& '${cli}'`,
    "",
  ];
  // UTF-8 BOM lets Windows PowerShell 5.1 read non-ASCII (e.g. Chinese) user profile paths cleanly.
  writeFileSync(scriptPath, `\uFEFF${lines.join("\r\n")}`, { mode: 0o600 });
}

/** Opens the host terminal and enters one allowlisted CLI command with Lantera's managed bin dir on PATH. */
export async function openCliTerminal(
  cli,
  {
    platform = process.platform,
    dataDir = "",
    scriptDir = join(tmpdir(), "lantera-terminal-launch"),
    run = execFile,
    pathExists = existsSync,
  } = {},
) {
  if (typeof cli !== "string" || !ALLOWED_CLI_COMMANDS.has(cli)) return false;
  const { npmBinDir, nodeShimDir } = resolveAppCliPathDirs(dataDir, platform, pathExists);
  try {
    mkdirSync(scriptDir, { recursive: true, mode: 0o700 });
  } catch {
    return false;
  }

  if (platform === "darwin") {
    const scriptPath = join(scriptDir, `${cli}.command`);
    try {
      writePosixLauncher(scriptPath, cli, npmBinDir, nodeShimDir);
    } catch {
      return false;
    }
    // `open -a Terminal <script.command>` requires no AppleEvents Automation permission on macOS.
    return launch("open", ["-a", "Terminal", scriptPath], undefined, run);
  }

  if (platform === "win32") {
    const scriptPath = join(scriptDir, `${cli}.ps1`);
    try {
      writeWindowsLauncher(scriptPath, cli, npmBinDir, nodeShimDir);
    } catch {
      return false;
    }
    // Quote the script path inside ArgumentList (PowerShell 5.1 joins array items with spaces without quoting)
    // and pass the launcher via UTF-16LE -EncodedCommand so Chinese/spaced user profile paths never get mangled.
    const quotedPath = `"${scriptPath.replace(/"/g, "")}"`;
    const command = `Start-Process powershell.exe -ArgumentList @('-NoExit','-ExecutionPolicy','Bypass','-File','${psSingleQuote(quotedPath)}')`;
    const encoded = Buffer.from(command, "utf16le").toString("base64");
    return launch(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
      { windowsHide: true },
      run,
    );
  }

  if (platform === "linux") {
    const scriptPath = join(scriptDir, `${cli}.sh`);
    try {
      writePosixLauncher(scriptPath, cli, npmBinDir, nodeShimDir);
    } catch {
      return false;
    }
    const candidates = [
      ["gnome-terminal", ["--", scriptPath]],
      ["konsole", ["-e", scriptPath]],
      ["x-terminal-emulator", ["-e", scriptPath]],
      ["xterm", ["-e", scriptPath]],
    ];
    for (const [terminal, args] of candidates) {
      if (await launch(terminal, args, undefined, run)) return true;
    }
  }
  return false;
}

/** Installer text is deliberately not accepted, so renderer-controlled input never becomes a process argument. */
export async function openBlankTerminal(platform = process.platform, run = execFile) {
  if (platform === "darwin") {
    return launch(
      "osascript",
      ["-e", 'tell application "Terminal" to activate'],
      undefined,
      run,
    );
  }
  if (platform === "win32") {
    // Launched directly from the windowless app, PowerShell gets piped stdio and no visible window;
    // a hidden PowerShell hands the real one to Start-Process, which gets its own console.
    return launch(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", "Start-Process powershell.exe"],
      { windowsHide: true },
      run,
    );
  }
  if (platform === "linux") {
    for (const terminal of ["x-terminal-emulator", "gnome-terminal", "konsole", "xterm"]) {
      if (await launch(terminal, [], undefined, run)) return true;
    }
  }
  return false;
}
