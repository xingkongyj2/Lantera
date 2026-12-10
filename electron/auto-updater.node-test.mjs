import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  assertAllowedUpdateUrl,
  compareSemver,
  createAutoUpdater,
  normalizeFeedUrl,
  parseUpdateManifest,
} from "./auto-updater.mjs";
import {
  buildMacSwapScript,
  buildWinInstallerScript,
  buildWinPowerShellInstallerScript,
  launchWinInstaller,
  prepareMacZipInstall,
  prepareWinInstall,
  resolveMacAppBundlePath,
  resolveWinInstallTarget,
} from "./auto-updater-install.mjs";

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function makeTempDir(prefix = "lantera-updater-test-") {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

async function startFixtureServer(routes) {
  const hits = [];
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, "http://127.0.0.1").pathname;
    hits.push(pathname);
    const handler = routes[pathname];
    if (!handler) {
      res.writeHead(404);
      res.end("not found");
      return;
    }
    handler(req, res);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    hits,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test("compareSemver orders core and prerelease versions accurately", () => {
  assert.equal(compareSemver("0.0.2", "0.0.1"), 1);
  assert.equal(compareSemver("0.1.10", "0.1.2"), 1);
  assert.equal(compareSemver("v1.2.3", "1.2.3"), 0);
  assert.equal(compareSemver("1.0.0-beta.1", "1.0.0"), -1);
  assert.equal(compareSemver("1.0.0-beta.2", "1.0.0-beta.10"), -1);
  assert.equal(compareSemver("1.0.0-rc.1", "1.0.0-beta.9"), 1);
});

test("normalizeFeedUrl strips latest.json, enforces HTTPS, and permits loopback HTTP", () => {
  assert.equal(
    normalizeFeedUrl("https://my-bucket.s3.bitiful.net/releases/latest.json"),
    "https://my-bucket.s3.bitiful.net/releases",
  );
  assert.equal(
    normalizeFeedUrl("https://dl.example.com/releases/"),
    "https://dl.example.com/releases",
  );
  assert.equal(normalizeFeedUrl("http://127.0.0.1:9000/releases/"), "http://127.0.0.1:9000/releases");
  assert.throws(() => normalizeFeedUrl("http://evil.example.com/releases"), /https:\/\//);
  assert.throws(() => assertAllowedUpdateUrl("file:///etc/passwd"), /https:\/\//);
});

test("parseUpdateManifest supports minimal version-only, flat platform keys, and optional sha256", () => {
  const hash = sha256(Buffer.from("PK-payload"));
  const minimal = parseUpdateManifest(
    { version: "0.2.0", notes: "Minimal update" },
    "https://mayjfiles.s3.bitiful.net/lantera/releases/latest.json",
  );
  assert.equal(minimal.version, "0.2.0");
  assert.equal(minimal.targets["darwin-arm64"].url, "https://mayjfiles.s3.bitiful.net/lantera/releases/Lantera-0.2.0-arm64.zip");
  assert.equal(minimal.targets["darwin-x64"].url, "https://mayjfiles.s3.bitiful.net/lantera/releases/Lantera-0.2.0-x64.zip");
  assert.equal(minimal.targets["win32-x64"].url, "https://mayjfiles.s3.bitiful.net/lantera/releases/Lantera-0.2.0-setup.exe");
  assert.equal(minimal.targets["darwin-arm64"].sha256, null);
  assert.equal(minimal.targets["darwin-arm64"].inferred, true);

  const flat = parseUpdateManifest(
    {
      version: "0.3.0",
      notes: "Flat keys",
      macArm64: "Lantera-0.3.0-arm64.zip",
      win: "https://cdn.example.com/Lantera-0.3.0-setup.exe",
    },
    "https://mayjfiles.s3.bitiful.net/lantera/releases/latest.json",
  );
  assert.equal(flat.targets["darwin-arm64"].url, "https://mayjfiles.s3.bitiful.net/lantera/releases/Lantera-0.3.0-arm64.zip");
  assert.equal(flat.targets["win32-x64"].url, "https://cdn.example.com/Lantera-0.3.0-setup.exe");
  assert.equal(flat.targets["darwin-x64"], undefined);

  const legacy = parseUpdateManifest(
    {
      schema: 1,
      version: "0.2.0",
      targets: {
        "darwin-arm64": { url: "Lantera-0.2.0-arm64.zip", sha256: hash.toUpperCase(), kind: "mac-zip" },
        "bad-http": { url: "http://insecure.example.com/file.zip", sha256: hash, kind: "mac-zip" },
        "bad-hash": { url: "Lantera-0.2.0-bad.zip", sha256: "not-a-hash", kind: "mac-zip" },
      },
    },
    "https://mayjfiles.s3.bitiful.net/lantera/releases/latest.json",
  );
  assert.equal(legacy.targets["darwin-arm64"].sha256, hash);
  assert.equal(legacy.targets["bad-http"], undefined);
  assert.equal(legacy.targets["bad-hash"], undefined);
});

test("resolveMacAppBundlePath validates bundle location and blocks App Translocation or mounted volumes", () => {
  assert.deepEqual(
    resolveMacAppBundlePath("/Applications/Lantera.app/Contents/MacOS/Lantera"),
    { ok: true, appPath: "/Applications/Lantera.app" },
  );
  const translocated = resolveMacAppBundlePath("/private/var/folders/xx/AppTranslocation/ABC/d/Lantera.app/Contents/MacOS/Lantera");
  assert.equal(translocated.ok, false);
  assert.equal(translocated.reason, "translocated");
  const dmg = resolveMacAppBundlePath("/Volumes/Lantera 0.1.0/Lantera.app/Contents/MacOS/Lantera");
  assert.equal(dmg.ok, false);
  assert.equal(dmg.reason, "read-only-volume");
});

test("Windows auto-update end-to-end: minimal manifest auto-downloads without sha256/size and waits for user confirmation", async () => {
  const tempDir = makeTempDir();
  const payload = Buffer.from("MZ-fake-nsis-installer-bytes-v0.2.0");
  const server = await startFixtureServer({
    "/releases/latest.json": (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({
        version: "0.2.0",
        notes: "Auto update test",
      }));
    },
    "/releases/Lantera-0.2.0-setup.exe": (_req, res) => {
      res.writeHead(200, { "content-length": String(payload.length) });
      res.end(payload);
    },
  });

  const events = [];
  let prepared = false;
  let quitCalled = false;
  let launchedArgs = null;

  try {
    const updater = createAutoUpdater({
      currentVersion: "0.1.0",
      packaged: true,
      userDataDir: tempDir,
      execPath: "C:\\Users\\demo\\AppData\\Local\\Programs\\Lantera\\Lantera.exe",
      platform: "win32",
      arch: "x64",
      defaultFeedUrl: `${server.baseUrl}/releases`,
      autoRestartDelayMs: 60,
      prepareForInstall: async () => { prepared = true; },
      launchWinInstallerFn: (args) => { launchedArgs = args; return { scriptPath: "helper.cmd", pid: 999 }; },
      quitApp: () => { quitCalled = true; },
      onState: (state) => events.push(state.status),
    });

    const stateAfterCheck = await updater.checkNow({ manual: false });
    assert.equal(stateAfterCheck.status, "ready");
    assert.equal(stateAfterCheck.latestVersion, "0.2.0");
    assert.equal(stateAfterCheck.autoRestart, false);
    assert.equal(stateAfterCheck.autoRestartAt, null);

    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.equal(quitCalled, false, "must wait for explicit user confirmation by default");

    const installed = await updater.installNow();
    assert.equal(installed.ok, true);
    assert.equal(prepared, true, "prepareForInstall must run before installer handoff");
    assert.equal(quitCalled, true, "quitApp must be invoked after launching installer helper");
    assert.ok(launchedArgs, "Windows installer launcher must be called");
    assert.equal(fs.existsSync(launchedArgs.installerPath), true);
    assert.ok(events.includes("downloading"));
    assert.ok(events.includes("ready"));
    assert.ok(events.includes("installing"));

    // Next launch on v0.2.0 consumes the just-updated marker once for the welcome-back celebration.
    const nextBoot = createAutoUpdater({
      currentVersion: "0.2.0",
      packaged: true,
      userDataDir: tempDir,
      platform: "win32",
      arch: "x64",
      defaultFeedUrl: `${server.baseUrl}/releases`,
    });
    assert.equal(nextBoot.state().justUpdatedFrom, "0.1.0");
    assert.equal(nextBoot.dismissJustUpdated().justUpdatedFrom, null);
    const thirdBoot = createAutoUpdater({
      currentVersion: "0.2.0",
      packaged: true,
      userDataDir: tempDir,
      platform: "win32",
      arch: "x64",
      defaultFeedUrl: `${server.baseUrl}/releases`,
    });
    assert.equal(thirdBoot.state().justUpdatedFrom, null);
  } finally {
    await server.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("rejects corrupted download when SHA-256 mismatches or package magic header is invalid", async () => {
  const tempDir = makeTempDir();
  const payload = Buffer.from("PK-corrupted-bytes");
  const server = await startFixtureServer({
    "/releases/latest.json": (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({
        version: "0.2.0",
        targets: {
          "darwin-arm64": {
            url: "Lantera-0.2.0-arm64.zip",
            sha256: "a".repeat(64),
            kind: "mac-zip",
          },
        },
      }));
    },
    "/releases/Lantera-0.2.0-arm64.zip": (_req, res) => {
      res.writeHead(200, { "content-length": String(payload.length) });
      res.end(payload);
    },
    "/html/latest.json": (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ version: "0.2.0" }));
    },
    "/html/Lantera-0.2.0-arm64.zip": (_req, res) => {
      const html = Buffer.from("<html>not a zip</html>");
      res.writeHead(200, { "content-length": String(html.length) });
      res.end(html);
    },
  });

  let quitCalled = false;
  try {
    const updater = createAutoUpdater({
      currentVersion: "0.1.0",
      packaged: true,
      userDataDir: tempDir,
      platform: "darwin",
      arch: "arm64",
      defaultFeedUrl: `${server.baseUrl}/releases`,
      autoRestartDelayMs: 20,
      quitApp: () => { quitCalled = true; },
    });

    const state = await updater.checkNow({ manual: true });
    assert.equal(state.status, "error");
    assert.match(state.error ?? "", /SHA-256/);
    assert.equal(quitCalled, false);
    const files = fs.existsSync(path.join(tempDir, "updates")) ? fs.readdirSync(path.join(tempDir, "updates")) : [];
    assert.equal(files.length, 0, "corrupted partial files must be removed");

    const updaterHtml = createAutoUpdater({
      currentVersion: "0.1.0",
      packaged: true,
      userDataDir: tempDir,
      platform: "darwin",
      arch: "arm64",
      defaultFeedUrl: `${server.baseUrl}/html`,
    });
    const htmlState = await updaterHtml.checkNow({ manual: true });
    assert.equal(htmlState.status, "error");
    assert.match(htmlState.error ?? "", /not a valid installer/);
  } finally {
    await server.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("cancelAutoRestart stops the automatic restart countdown and caches verified package for later", async () => {
  const tempDir = makeTempDir();
  const payload = Buffer.from("PK-verified-mac-zip");
  const server = await startFixtureServer({
    "/releases/latest.json": (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({
        version: "0.3.0",
        macArm64: "Lantera-0.3.0-arm64.zip",
      }));
    },
    "/releases/Lantera-0.3.0-arm64.zip": (_req, res) => {
      res.writeHead(200, { "content-length": String(payload.length) });
      res.end(payload);
    },
  });

  let quitCalled = false;
  try {
    const updater = createAutoUpdater({
      currentVersion: "0.2.0",
      packaged: true,
      userDataDir: tempDir,
      platform: "darwin",
      arch: "arm64",
      defaultFeedUrl: `${server.baseUrl}/releases`,
      autoRestartDelayMs: 120,
      quitApp: () => { quitCalled = true; },
    });
    updater.configure({ autoRestart: true });

    const state = await updater.checkNow({ manual: false });
    assert.equal(state.status, "ready");
    assert.ok(state.autoRestartAt !== null);
    const cancelled = updater.cancelAutoRestart();
    assert.equal(cancelled.autoRestartAt, null);
    assert.equal(cancelled.autoRestartCancelled, true);

    await new Promise((resolve) => setTimeout(resolve, 180));
    assert.equal(quitCalled, false);

    // Re-checking on a new updater instance reuses the cached verified file without downloading again.
    const updater2 = createAutoUpdater({
      currentVersion: "0.2.0",
      packaged: true,
      userDataDir: tempDir,
      platform: "darwin",
      arch: "arm64",
      defaultFeedUrl: `${server.baseUrl}/releases`,
      autoRestartDelayMs: 60_000,
    });
    const downloadsBefore = server.hits.filter((h) => h.endsWith(".zip")).length;
    const state2 = await updater2.checkNow({ manual: false });
    const downloadsAfter = server.hits.filter((h) => h.endsWith(".zip")).length;
    assert.equal(state2.status, "ready");
    assert.equal(downloadsAfter, downloadsBefore);
    updater2.stop();
  } finally {
    await server.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("macOS and Windows helper scripts avoid broken cmd/timeout patterns and verify updates", () => {
  const macScript = buildMacSwapScript();
  assert.match(macScript, /BACKUP_APP=/);
  assert.match(macScript, /open -n "\$TARGET_APP"/);
  assert.match(macScript, /rolling back/);

  const psScript = buildWinPowerShellInstallerScript();
  // Pure ASCII ensures Windows PowerShell 5.1 parses the .ps1 identically on Chinese/non-UTF-8 OEM codepages.
  assert.equal([...psScript].every((ch) => ch.codePointAt(0) <= 0x7f), true, "PowerShell helper script must stay pure ASCII");
  // Guard against PowerShell 5.1 parse errors that break script execution before line 1 runs.
  assert.doesNotMatch(psScript, /\bNew-Object\s+[A-Za-z0-9_.]+\s*\(/, "New-Object must use -TypeName / -ArgumentList");
  assert.doesNotMatch(psScript, /=\s*if\s*\(/, "avoid inline if-assignment expressions in PowerShell 5.1");
  assert.doesNotMatch(psScript, /\[[A-Za-z0-9_.]+\]\[[A-Za-z0-9_.]+\]::/, "parenthesize static calls before type casts");
  assert.match(psScript, /\[switch\]\$SelfTest/);
  assert.match(psScript, /Get-AppDirProcesses/);
  assert.match(psScript, /Stop-AppDirProcesses/);
  assert.match(psScript, /Test-UpdateApplied/);
  assert.match(psScript, /Write-FailureMarker/);
  assert.match(psScript, /-LiteralPath/);
  assert.match(psScript, /-WindowStyle Normal/);
  assert.match(psScript, /\/S --updated \/D=/);
  assert.doesNotMatch(psScript, /--force-run/);

  const winCmdScript = buildWinInstallerScript();
  assert.match(winCmdScript, /setlocal DisableDelayedExpansion/);
  assert.match(winCmdScript, /\/FO CSV \/NH/);
  assert.match(winCmdScript, /ping -n 2 127\.0\.0\.1/);
  assert.doesNotMatch(winCmdScript, /\btimeout\b/, "timeout.exe fails immediately when stdin is NUL");
  assert.match(winCmdScript, /\/S --updated \/D=%TARGET_DIR%/);
  assert.match(winCmdScript, /start "" "%APP_EXE%"/);
});

test("resolveWinInstallTarget detects dedicated Lantera dirs, protects generic dirs, and blocks read-only installs", () => {
  const tempDir = makeTempDir("lantera-win-target-");
  try {
    const nsisDir = path.join(tempDir, "Lantera");
    fs.mkdirSync(path.join(nsisDir, "resources"), { recursive: true });
    fs.writeFileSync(path.join(nsisDir, "Uninstall Lantera.exe"), "MZ");
    fs.writeFileSync(path.join(nsisDir, "resources", "app.asar"), "asar");
    const nsisResolved = resolveWinInstallTarget({ appExePath: path.join(nsisDir, "Lantera.exe") });
    assert.equal(nsisResolved.ok, true);
    assert.equal(nsisResolved.useCustomDir, true);

    const downloadsDir = path.join(tempDir, "Downloads");
    fs.mkdirSync(downloadsDir, { recursive: true });
    const genericResolved = resolveWinInstallTarget({ appExePath: path.join(downloadsDir, "Lantera.exe") });
    assert.equal(genericResolved.ok, true);
    assert.equal(genericResolved.useCustomDir, false, "must never target Downloads as NSIS /D=");
    assert.equal(genericResolved.targetDir, "");

    const readonlyFs = {
      existsSync: (p) => p === "C:\\Program Files\\Lantera" || p.endsWith("app.asar"),
      writeFileSync: () => { throw new Error("EACCES"); },
      rmSync: () => {},
    };
    const roResolved = resolveWinInstallTarget({
      appExePath: "C:\\Program Files\\Lantera\\Lantera.exe",
      fsMod: readonlyFs,
    });
    assert.equal(roResolved.ok, false);
    assert.equal(roResolved.reason, "not-writable");
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("prepareWinInstall selects PowerShell when probe passes and falls back to cmd when policy blocks scripts", async () => {
  const tempDir = makeTempDir("lantera-win-prep-");
  try {
    const updatesDir = path.join(tempDir, "updates");
    fs.mkdirSync(updatesDir, { recursive: true });
    const installerPath = path.join(updatesDir, "Lantera-0.0.4-win32-x64-setup.exe");
    fs.writeFileSync(installerPath, Buffer.from("MZ-valid-nsis-installer"));

    const logFile = path.join(tempDir, "logs", "updater.log");
    const psOk = await prepareWinInstall({
      installerPath,
      appExePath: "C:\\Users\\张 三\\AppData\\Local\\Programs\\Lantera\\Lantera.exe",
      updatesDir,
      logFile,
      execFileFn: (_file, args, _opts, cb) => {
        assert.ok(args.includes("-ExecutionPolicy"));
        assert.ok(args.includes("Bypass"));
        assert.ok(args.includes("-SelfTest"), "preflight must self-test the real PowerShell helper script");
        const scriptFile = args[args.indexOf("-File") + 1];
        assert.match(fs.readFileSync(scriptFile, "utf8"), /Test-UpdateApplied/);
        cb(null, "LANTERA_PS_OK\r\n", "");
      },
    });
    assert.equal(psOk.runner, "powershell");
    assert.equal(psOk.useCustomDir, true);
    assert.equal(psOk.targetDir, "C:\\Users\\张 三\\AppData\\Local\\Programs\\Lantera");
    assert.match(fs.readFileSync(logFile, "utf8"), /preflight complete: runner=powershell/);
    assert.equal(
      fs.readdirSync(updatesDir).filter((name) => name.startsWith("apply-update-probe-")).length,
      0,
      "probe script must be cleaned up",
    );

    const psBlocked = await prepareWinInstall({
      installerPath,
      appExePath: "C:\\Users\\alice\\AppData\\Local\\Programs\\Lantera\\Lantera.exe",
      updatesDir,
      logFile,
      execFileFn: (_file, _args, _opts, cb) => cb(new Error("AuthorizationManager check failed"), "", "blocked by GPO"),
    });
    assert.equal(psBlocked.runner, "cmd");
    assert.match(psBlocked.fallbackReason ?? "", /blocked by GPO/);
    assert.match(fs.readFileSync(logFile, "utf8"), /preflight complete: runner=cmd/);

    const badInstaller = path.join(updatesDir, "corrupt.exe");
    fs.writeFileSync(badInstaller, Buffer.from("NOT-PE"));
    await assert.rejects(
      () => prepareWinInstall({ installerPath: badInstaller, appExePath: "C:\\Lantera\\Lantera.exe", updatesDir }),
      /missing or invalid/,
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("launchWinInstaller writes UTF-8 JSON job for PowerShell and uses windowsVerbatimArguments for cmd fallback", () => {
  const tempDir = makeTempDir("lantera-win-launch-");
  try {
    const updatesDir = path.join(tempDir, "with space (1)", "updates");
    const logFile = path.join(tempDir, "with space (1)", "logs", "updater.log");
    const spacedInstaller = "C:\\Users\\张 三 (work)\\AppData\\Roaming\\Lantera\\updates\\Lantera-0.0.4-setup.exe";
    const spacedExe = "C:\\Users\\张 三 (work)\\AppData\\Local\\Programs\\Lantera\\Lantera.exe";

    const psCalls = [];
    const psLaunch = launchWinInstaller({
      pid: 4321,
      installerPath: spacedInstaller,
      appExePath: spacedExe,
      logFile,
      scriptDir: updatesDir,
      currentVersion: "0.0.3",
      targetVersion: "0.0.4",
      errorFile: "C:\\Users\\张 三 (work)\\AppData\\Roaming\\Lantera\\last-update-error.json",
      targetDir: "C:\\Users\\张 三 (work)\\AppData\\Local\\Programs\\Lantera",
      useCustomDir: true,
      runner: "powershell",
      spawnFn: (cmd, args, opts) => {
        psCalls.push({ cmd, args, opts });
        return { pid: 8888, unref() {} };
      },
    });
    assert.equal(psLaunch.runner, "powershell");
    assert.equal(psCalls.length, 1);
    assert.match(psCalls[0].cmd, /powershell\.exe$/i);
    assert.deepEqual(psCalls[0].args.slice(0, 8), [
      "-NoProfile",
      "-NonInteractive",
      "-WindowStyle",
      "Hidden",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      psLaunch.scriptPath,
    ]);
    assert.equal(psCalls[0].args[8], "-JobFile");
    assert.equal(psCalls[0].args[9], psLaunch.jobPath);
    assert.equal(psCalls[0].opts.detached, true);
    assert.equal(psCalls[0].opts.windowsHide, true);
    assert.equal(Array.isArray(psCalls[0].opts.stdio), true, "helper stdout/stderr must be captured to log file");
    assert.equal(psCalls[0].opts.stdio[0], "ignore");
    assert.equal(typeof psCalls[0].opts.stdio[1], "number");
    assert.match(fs.readFileSync(logFile, "utf8"), /spawning PowerShell helper/);
    assert.equal(fs.existsSync(path.join(path.dirname(logFile), "updater-helper-output.log")), true);
    const job = JSON.parse(fs.readFileSync(psLaunch.jobPath, "utf8"));
    assert.equal(job.installerPath, spacedInstaller);
    assert.equal(job.appExePath, spacedExe);
    assert.equal(job.targetVersion, "0.0.4");
    assert.equal(job.useCustomDir, true);

    const cmdCalls = [];
    const cmdLaunch = launchWinInstaller({
      pid: 4321,
      installerPath: spacedInstaller,
      appExePath: spacedExe,
      logFile,
      scriptDir: updatesDir,
      targetDir: "C:\\Users\\张 三 (work)\\AppData\\Local\\Programs\\Lantera",
      useCustomDir: true,
      runner: "cmd",
      comspec: "C:\\Windows\\system32\\cmd.exe",
      spawnFn: (cmd, args, opts) => {
        cmdCalls.push({ cmd, args, opts });
        return { pid: 7777, unref() {} };
      },
    });
    assert.equal(cmdLaunch.runner, "cmd");
    assert.equal(cmdCalls.length, 1);
    assert.equal(cmdCalls[0].opts.windowsVerbatimArguments, true);
    assert.deepEqual(cmdCalls[0].args.slice(0, 3), ["/d", "/s", "/c"]);
    assert.ok(cmdCalls[0].args[3].startsWith('""') && cmdCalls[0].args[3].endsWith('""'), "cmd /s /c must wrap quoted command in one outer quote pair");
    assert.ok(cmdCalls[0].args[3].includes(spacedInstaller));
    assert.match(fs.readFileSync(logFile, "utf8"), /spawning cmd fallback helper/);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("Windows PowerShell 5.1 parses and self-tests the real updater helper script (Windows)", { skip: process.platform !== "win32" }, async () => {
  const tempDir = makeTempDir("lantera-win-ps51-");
  try {
    const updatesDir = path.join(tempDir, "updates");
    const logFile = path.join(tempDir, "logs", "updater.log");
    const fakeInstallDir = path.join(tempDir, "Lantera");
    fs.mkdirSync(updatesDir, { recursive: true });
    fs.mkdirSync(path.join(fakeInstallDir, "resources"), { recursive: true });
    fs.writeFileSync(path.join(fakeInstallDir, "Uninstall Lantera.exe"), "MZ");
    fs.writeFileSync(path.join(fakeInstallDir, "resources", "app.asar"), "asar");
    const installerPath = path.join(updatesDir, "Lantera-0.0.5-win32-x64-setup.exe");
    fs.writeFileSync(installerPath, Buffer.from("MZ-fake-installer"));

    const scriptPath = path.join(updatesDir, "ast-check.ps1");
    fs.writeFileSync(scriptPath, buildWinPowerShellInstallerScript(), "utf8");
    const psExe = path.win32.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");

    const astOut = execFileSync(
      psExe,
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        `$tokens = $null; $errors = $null; [void][System.Management.Automation.Language.Parser]::ParseFile('${scriptPath.replace(/'/g, "''")}', [ref]$tokens, [ref]$errors); if ($errors.Count -gt 0) { $errors | ForEach-Object { Write-Error $_.ToString() }; exit 1 }; Write-Output 'AST_OK'`,
      ],
      { encoding: "utf8", windowsHide: true },
    );
    assert.match(astOut, /AST_OK/);

    const prepared = await prepareWinInstall({
      installerPath,
      appExePath: path.join(fakeInstallDir, "Lantera.exe"),
      updatesDir,
      logFile,
    });
    assert.equal(prepared.runner, "powershell", `expected real Windows PowerShell 5.1 self-test to pass, got fallback: ${prepared.fallbackReason}`);
    assert.equal(prepared.useCustomDir, true);
    assert.match(fs.readFileSync(logFile, "utf8"), /preflight complete: runner=powershell/);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("failed update persists diagnostic error on next boot and prevents auto-restart loop", () => {
  const tempDir = makeTempDir("lantera-win-failed-boot-");
  try {
    fs.writeFileSync(
      path.join(tempDir, "just-updated.json"),
      JSON.stringify({ from: "0.0.2", to: "0.0.3", at: Date.now() }),
    );
    fs.writeFileSync(
      path.join(tempDir, "last-update-error.json"),
      JSON.stringify({
        from: "0.0.2",
        to: "0.0.3",
        at: Date.now(),
        code: 2,
        message: "Windows installer exited with code 2 while updating to v0.0.3.",
      }),
    );

    const reopenedOld = createAutoUpdater({
      currentVersion: "0.0.2",
      packaged: true,
      userDataDir: tempDir,
      platform: "win32",
      arch: "x64",
      defaultFeedUrl: "https://mayjfiles.s3.bitiful.net/lantera/releases",
    });
    const state = reopenedOld.state();
    assert.equal(state.status, "error");
    assert.equal(state.justUpdatedFrom, null);
    assert.equal(state.latestVersion, "0.0.3");
    assert.match(state.error ?? "", /exited with code 2/);
    assert.equal(fs.existsSync(path.join(tempDir, "last-update-error.json")), false);
    assert.equal(fs.existsSync(path.join(tempDir, "just-updated.json")), false);

    // Fallback detection when helper never wrote last-update-error.json (e.g. killed externally)
    fs.writeFileSync(
      path.join(tempDir, "just-updated.json"),
      JSON.stringify({ from: "0.0.2", to: "0.0.3", at: Date.now() }),
    );
    const silentAbortBoot = createAutoUpdater({
      currentVersion: "0.0.2",
      packaged: true,
      userDataDir: tempDir,
      platform: "win32",
      arch: "x64",
      defaultFeedUrl: "https://mayjfiles.s3.bitiful.net/lantera/releases",
    });
    assert.equal(silentAbortBoot.state().status, "error");
    assert.match(silentAbortBoot.state().error ?? "", /v0\.0\.3 did not complete/);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("prepareMacZipInstall extracts and validates a real .app archive before quitting (macOS)", { skip: process.platform !== "darwin" }, async () => {
  const tempDir = makeTempDir("lantera-mac-zip-");
  try {
    const fakeAppsDir = path.join(tempDir, "Applications");
    const installedApp = path.join(fakeAppsDir, "Lantera.app");
    fs.mkdirSync(path.join(installedApp, "Contents", "MacOS"), { recursive: true });
    fs.writeFileSync(path.join(installedApp, "Contents", "MacOS", "Lantera"), "#!/bin/sh\n");

    const buildSrc = path.join(tempDir, "src");
    const newApp = path.join(buildSrc, "Lantera.app");
    fs.mkdirSync(path.join(newApp, "Contents", "MacOS"), { recursive: true });
    fs.writeFileSync(path.join(newApp, "Contents", "Info.plist"), "<plist/>");
    fs.writeFileSync(path.join(newApp, "Contents", "MacOS", "Lantera"), "#!/bin/sh\necho v2\n");

    const zipPath = path.join(tempDir, "Lantera-0.2.0-arm64.zip");
    execFileSync("/usr/bin/ditto", ["-c", "-k", "--keepParent", newApp, zipPath]);

    const updatesDir = path.join(tempDir, "updates");
    const prepared = await prepareMacZipInstall({
      zipPath,
      execPath: path.join(installedApp, "Contents", "MacOS", "Lantera"),
      updatesDir,
    });
    assert.equal(prepared.targetAppPath, installedApp);
    assert.equal(fs.existsSync(path.join(prepared.newAppPath, "Contents", "Info.plist")), true);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("preload exposes updater locally and keeps it out of REMOTE_SAFE", () => {
  const source = fs.readFileSync(new URL("./preload.cjs", import.meta.url), "utf8");
  const listed = /const REMOTE_SAFE = new Set\(\[([^\]]*)\]/.exec(source)?.[1] ?? "";
  assert.equal(listed.includes('"updater"'), false, "updater must stay out of REMOTE_SAFE");
});
