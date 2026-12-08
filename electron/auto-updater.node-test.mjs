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
  prepareMacZipInstall,
  resolveMacAppBundlePath,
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

test("macOS and Windows helper scripts include rollback and silent NSIS flags", () => {
  const macScript = buildMacSwapScript();
  assert.match(macScript, /BACKUP_APP=/);
  assert.match(macScript, /open -n "\$TARGET_APP"/);
  assert.match(macScript, /rolling back/);

  const winScript = buildWinInstallerScript();
  assert.match(winScript, /chcp 65001/);
  assert.match(winScript, /\/S --updated --force-run/);
  assert.match(winScript, /tasklist/);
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
