import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it } from "vitest";

import { ALLOWED_CLI_COMMANDS, openBlankTerminal, openCliTerminal } from "./terminal-launch.mjs";

function launcher(outcomes) {
  const calls = [];
  const run = (executable, args, options) => {
    calls.push({ executable, args, options });
    const child = new EventEmitter();
    child.unref = () => {};
    const outcome = outcomes.shift() ?? "spawn";
    queueMicrotask(() => {
      if (outcome === "throw") child.emit("error", new Error("missing terminal"));
      else child.emit("spawn");
    });
    return child;
  };
  return { calls, run };
}

describe("blank terminal launcher", () => {
  it("opens Terminal on macOS without a command argument", async () => {
    const fake = launcher(["spawn"]);
    await expect(openBlankTerminal("darwin", fake.run)).resolves.toBe(true);
    expect(fake.calls).toEqual([
      {
        executable: "osascript",
        args: ["-e", 'tell application "Terminal" to activate'],
        options: undefined,
      },
    ]);
  });

  it("opens a blank PowerShell window on Windows", async () => {
    const fake = launcher(["spawn"]);
    await expect(openBlankTerminal("win32", fake.run)).resolves.toBe(true);
    // Not the launcher's own child: that child's stdio is piped to the app and never gets a window.
    expect(fake.calls).toEqual([
      {
        executable: "powershell.exe",
        args: ["-NoProfile", "-NonInteractive", "-Command", "Start-Process powershell.exe"],
        options: { windowsHide: true },
      },
    ]);
  });

  it("tries the next Linux terminal after an asynchronous launch error", async () => {
    const fake = launcher(["throw", "spawn"]);
    await expect(openBlankTerminal("linux", fake.run)).resolves.toBe(true);
    expect(fake.calls.map((call) => call.executable)).toEqual([
      "x-terminal-emulator",
      "gnome-terminal",
    ]);
    expect(fake.calls.every((call) => call.args.length === 0)).toBe(true);
  });

  it("returns false when no Linux terminal launches", async () => {
    const fake = launcher(["throw", "throw", "throw", "throw"]);
    await expect(openBlankTerminal("linux", fake.run)).resolves.toBe(false);
  });

  it("returns false when the launcher throws synchronously", async () => {
    const run = () => {
      throw new Error("launch failed");
    };
    await expect(openBlankTerminal("darwin", run)).resolves.toBe(false);
  });
});

describe("one-click CLI terminal launcher", () => {
  const dirs = [];
  afterEach(() => {
    while (dirs.length) rmSync(dirs.pop(), { recursive: true, force: true });
  });
  const scratchDir = () => {
    const dir = mkdtempSync(join(tmpdir(), "lantera-cli-launch-"));
    dirs.push(dir);
    return dir;
  };

  it("rejects anything outside the fixed CLI allowlist", async () => {
    const fake = launcher(["spawn"]);
    expect([...ALLOWED_CLI_COMMANDS].sort()).toEqual(["claude", "codex", "kimi", "qwen"]);
    await expect(openCliTerminal("claude; rm -rf /", { platform: "darwin", scriptDir: scratchDir(), run: fake.run })).resolves.toBe(false);
    await expect(openCliTerminal("bash", { platform: "darwin", scriptDir: scratchDir(), run: fake.run })).resolves.toBe(false);
    await expect(openCliTerminal("", { platform: "darwin", scriptDir: scratchDir(), run: fake.run })).resolves.toBe(false);
    expect(fake.calls).toEqual([]);
  });

  it("writes a private macOS .command launcher with Lantera's bin dir on PATH and opens Terminal", async () => {
    const scriptDir = scratchDir();
    const fake = launcher(["spawn"]);
    const ok = await openCliTerminal("qwen", {
      platform: "darwin",
      dataDir: "/Users/alice/.lantera",
      scriptDir,
      run: fake.run,
      pathExists: (candidate) => candidate.endsWith("/tools/npm/bin"),
    });
    expect(ok).toBe(true);
    const scriptPath = join(scriptDir, "qwen.command");
    expect(fake.calls).toEqual([{ executable: "open", args: ["-a", "Terminal", scriptPath], options: undefined }]);
    const script = readFileSync(scriptPath, "utf8");
    expect(script).toContain("/Users/alice/.lantera/tools/npm/bin");
    expect(script).toContain("'qwen'");
    if (process.platform !== "win32") expect(statSync(scriptPath).mode & 0o777).toBe(0o700);
  });

  it("writes a UTF-8 BOM PowerShell launcher on Windows and handles spaced/Chinese paths via EncodedCommand", async () => {
    const scriptDir = scratchDir();
    const fake = launcher(["spawn"]);
    const ok = await openCliTerminal("codex", {
      platform: "win32",
      dataDir: "C:\\Users\\张三 Name\\.lantera",
      scriptDir,
      run: fake.run,
      pathExists: () => true,
    });
    expect(ok).toBe(true);
    const scriptPath = join(scriptDir, "codex.ps1");
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0].executable).toBe("powershell.exe");
    expect(fake.calls[0].args.slice(0, 3)).toEqual(["-NoProfile", "-NonInteractive", "-EncodedCommand"]);
    const decoded = Buffer.from(fake.calls[0].args[3], "base64").toString("utf16le");
    expect(decoded).toContain(`'"${scriptPath}"'`);
    const script = readFileSync(scriptPath, "utf8");
    expect(script.startsWith("\uFEFF")).toBe(true);
    expect(script).toContain("张三 Name");
    expect(script).toContain("& 'codex'");
    expect(script).toContain("tools");
  });

  it("falls back across Linux terminals when launching a CLI script", async () => {
    const scriptDir = scratchDir();
    const fake = launcher(["throw", "spawn"]);
    const ok = await openCliTerminal("kimi", {
      platform: "linux",
      dataDir: "/home/alice/.lantera",
      scriptDir,
      run: fake.run,
      pathExists: () => false,
    });
    expect(ok).toBe(true);
    const scriptPath = join(scriptDir, "kimi.sh");
    expect(fake.calls).toEqual([
      { executable: "gnome-terminal", args: ["--", scriptPath], options: undefined },
      { executable: "konsole", args: ["-e", scriptPath], options: undefined },
    ]);
  });
});
