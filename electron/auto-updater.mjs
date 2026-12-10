import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { launchMacSwap, launchWinInstaller, prepareMacZipInstall, prepareWinInstall } from "./auto-updater-install.mjs";

export const DEFAULT_UPDATE_FEED_URL = "https://mayjfiles.s3.bitiful.net/lantera/releases";
export const DEFAULT_CHECK_DELAY_MS = 12_000;
export const DEFAULT_CHECK_INTERVAL_MS = 30 * 60_000;
export const DEFAULT_AUTO_RESTART_DELAY_MS = 5_000;
export const UPDATER_CONFIG_FILE = "auto-updater.json";
const JUST_UPDATED_FILE = "just-updated.json";
const LAST_UPDATE_ERROR_FILE = "last-update-error.json";
const JUST_UPDATED_MAX_AGE_MS = 15 * 60_000;

const MANIFEST_TIMEOUT_MS = 20_000;
const DOWNLOAD_TIMEOUT_MS = 30 * 60_000;
const PROGRESS_EMIT_MS = 250;
const SHA256_RE = /^[a-f0-9]{64}$/i;
const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const SUPPORTED_TARGETS = new Set(["darwin-arm64", "darwin-x64", "win32-x64"]);
const VALID_KINDS = new Set(["mac-zip", "win-nsis"]);

export function currentTargetKey(platform = process.platform, arch = process.arch) {
  return `${platform}-${arch}`;
}

export function isSupportedTarget(target = currentTargetKey()) {
  return SUPPORTED_TARGETS.has(target);
}

export function parseSemver(raw) {
  if (typeof raw !== "string") return null;
  const match = SEMVER_RE.exec(raw.trim());
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split(".") : [],
  };
}

export function compareSemver(leftRaw, rightRaw) {
  const left = parseSemver(leftRaw);
  const right = parseSemver(rightRaw);
  if (!left || !right) throw new Error(`Invalid semantic version: "${leftRaw}" vs "${rightRaw}"`);
  for (const key of ["major", "minor", "patch"]) {
    if (left[key] !== right[key]) return left[key] > right[key] ? 1 : -1;
  }
  const lp = left.prerelease;
  const rp = right.prerelease;
  if (lp.length === 0 && rp.length === 0) return 0;
  if (lp.length === 0) return 1;
  if (rp.length === 0) return -1;
  const len = Math.max(lp.length, rp.length);
  for (let i = 0; i < len; i++) {
    if (i >= lp.length) return -1;
    if (i >= rp.length) return 1;
    const a = lp[i];
    const b = rp[i];
    if (a === b) continue;
    const aNum = /^\d+$/.test(a);
    const bNum = /^\d+$/.test(b);
    if (aNum && bNum) return Number(a) > Number(b) ? 1 : -1;
    if (aNum) return -1;
    if (bNum) return 1;
    return a > b ? 1 : -1;
  }
  return 0;
}

/**
 * Security: accepts only HTTPS update URLs, plus plain HTTP exclusively on loopback for local tests.
 */
export function assertAllowedUpdateUrl(raw, label = "Update URL") {
  let parsed;
  try {
    parsed = new URL(String(raw));
  } catch {
    throw new Error(`${label} must be a valid URL.`);
  }
  const isLoopbackHttp = parsed.protocol === "http:" && LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
  if (parsed.protocol !== "https:" && !isLoopbackHttp) {
    throw new Error(`${label} must use https://.`);
  }
  return parsed;
}

export function normalizeFeedUrl(raw) {
  if (raw === null || raw === undefined) return "";
  const trimmed = String(raw).trim();
  if (!trimmed) return "";
  const parsed = assertAllowedUpdateUrl(trimmed, "Update feed URL");
  parsed.search = "";
  parsed.hash = "";
  let pathname = parsed.pathname.replace(/\/+$/, "");
  if (pathname.endsWith("/latest.json")) pathname = pathname.slice(0, -"/latest.json".length);
  parsed.pathname = pathname || "/";
  return parsed.href.replace(/\/+$/, "");
}

export function manifestUrlFromFeed(feedUrl) {
  const normalized = normalizeFeedUrl(feedUrl);
  if (!normalized) return "";
  return `${normalized}/latest.json`;
}

const FLAT_TARGET_ALIASES = [
  { target: "darwin-arm64", kind: "mac-zip", keys: ["macArm64", "mac_arm64", "darwin-arm64", "mac"] },
  { target: "darwin-x64", kind: "mac-zip", keys: ["macX64", "mac_x64", "darwin-x64"] },
  { target: "win32-x64", kind: "win-nsis", keys: ["win", "win64", "winX64", "win32-x64"] },
];

export function defaultArtifactNameForTarget(version, target) {
  if (target === "darwin-arm64") return `Lantera-${version}-arm64.zip`;
  if (target === "darwin-x64") return `Lantera-${version}-x64.zip`;
  if (target === "win32-x64") return `Lantera-${version}-setup.exe`;
  return null;
}

function parseTargetEntry(entry, targetKey, manifestUrl, defaultKind) {
  let rawUrl = "";
  let sha256 = null;
  let size = 0;
  let kind = defaultKind;

  if (typeof entry === "string") {
    rawUrl = entry.trim();
  } else if (entry && typeof entry === "object" && !Array.isArray(entry)) {
    rawUrl = typeof entry.url === "string" ? entry.url.trim() : "";
    if (typeof entry.sha256 === "string" && entry.sha256.trim()) {
      const candidateHash = entry.sha256.trim().toLowerCase();
      if (!SHA256_RE.test(candidateHash)) return null;
      sha256 = candidateHash;
    }
    if (typeof entry.kind === "string" && entry.kind.trim()) {
      kind = entry.kind.trim();
    }
    if (Number.isFinite(Number(entry.size)) && Number(entry.size) > 0) {
      size = Math.floor(Number(entry.size));
    }
  } else {
    return null;
  }

  if (!rawUrl || !VALID_KINDS.has(kind)) return null;
  let resolvedUrl;
  try {
    const candidate = new URL(rawUrl, manifestUrl).href;
    resolvedUrl = assertAllowedUpdateUrl(candidate, `Target ${targetKey} URL`).href;
  } catch {
    return null;
  }
  return { url: resolvedUrl, sha256, size, kind, inferred: false };
}

export function parseUpdateManifest(raw, manifestUrl) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Update manifest must be a JSON object.");
  }
  const version = typeof raw.version === "string" ? raw.version.trim().replace(/^v/, "") : "";
  if (!parseSemver(version)) {
    throw new Error(`Invalid manifest version: ${String(raw.version ?? "")}`);
  }

  const targets = {};
  let hasExplicitTargets = false;

  if (raw.targets && typeof raw.targets === "object" && !Array.isArray(raw.targets)) {
    hasExplicitTargets = true;
    for (const [key, entry] of Object.entries(raw.targets)) {
      const fallbackKind = key.startsWith("darwin-") ? "mac-zip" : key.startsWith("win32-") ? "win-nsis" : "";
      const parsed = parseTargetEntry(entry, key, manifestUrl, fallbackKind);
      if (parsed) targets[key] = parsed;
    }
  }

  for (const spec of FLAT_TARGET_ALIASES) {
    if (targets[spec.target]) continue;
    for (const key of spec.keys) {
      if (!Object.hasOwn(raw, key) || raw[key] === null || raw[key] === undefined || raw[key] === "") continue;
      hasExplicitTargets = true;
      const parsed = parseTargetEntry(raw[key], spec.target, manifestUrl, spec.kind);
      if (parsed) {
        targets[spec.target] = parsed;
        break;
      }
    }
  }

  // Ultra-minimal manifest (`{"version":"0.0.2"}`): derive standard filenames from version.
  if (!hasExplicitTargets) {
    for (const targetKey of SUPPORTED_TARGETS) {
      const filename = defaultArtifactNameForTarget(version, targetKey);
      const kind = targetKey.startsWith("darwin-") ? "mac-zip" : "win-nsis";
      if (!filename) continue;
      const resolvedUrl = assertAllowedUpdateUrl(new URL(filename, manifestUrl).href, `Target ${targetKey} URL`).href;
      targets[targetKey] = { url: resolvedUrl, sha256: null, size: 0, kind, inferred: true };
    }
  }

  return {
    schema: Number(raw.schema) || 1,
    version,
    notes: typeof raw.notes === "string" && raw.notes.trim() ? raw.notes.trim() : null,
    releasedAt: typeof raw.releasedAt === "string" && raw.releasedAt.trim() ? raw.releasedAt.trim() : null,
    targets,
  };
}

function hasValidPackageMagic(filePath, kind, fsMod = fs) {
  let fd;
  try {
    fd = fsMod.openSync(filePath, "r");
    const header = Buffer.alloc(2);
    const read = fsMod.readSync(fd, header, 0, 2, 0);
    if (read < 2) return false;
    // macOS archives are ZIP ("PK"); Windows NSIS installers are PE executables ("MZ").
    if (kind === "mac-zip") return header[0] === 0x50 && header[1] === 0x4b;
    if (kind === "win-nsis") return header[0] === 0x4d && header[1] === 0x5a;
    return true;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) {
      try { fsMod.closeSync(fd); } catch {}
    }
  }
}

function hashFileSha256(filePath, fsMod = fs) {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = fsMod.createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

function readUpdaterConfig(file, fsMod = fs) {
  const defaults = { v: 1, enabled: true, autoDownload: true, autoRestart: false, feedUrl: null };
  try {
    const parsed = JSON.parse(fsMod.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return defaults;
    let feedUrl = null;
    if (typeof parsed.feedUrl === "string" && parsed.feedUrl.trim()) {
      try { feedUrl = normalizeFeedUrl(parsed.feedUrl); } catch { feedUrl = null; }
    }
    return {
      v: 1,
      enabled: parsed.enabled !== false,
      autoDownload: parsed.autoDownload !== false,
      autoRestart: parsed.autoRestart === true,
      feedUrl,
    };
  } catch {
    return defaults;
  }
}

function writeUpdaterConfig(file, value, fsMod = fs) {
  fsMod.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  try {
    fsMod.writeFileSync(temp, JSON.stringify(value, null, 2), { mode: 0o600 });
    fsMod.renameSync(temp, file);
  } catch (error) {
    try { fsMod.rmSync(temp, { force: true }); } catch {}
    throw error;
  }
}

function artifactFilename(version, targetKey, kind) {
  const safeVersion = version.replace(/[^0-9A-Za-z._-]/g, "_");
  if (kind === "mac-zip") return `Lantera-${safeVersion}-${targetKey}.zip`;
  return `Lantera-${safeVersion}-${targetKey}-setup.exe`;
}

function pruneOldArtifacts(updatesDir, keepName, fsMod = fs) {
  try {
    for (const entry of fsMod.readdirSync(updatesDir)) {
      if (entry === keepName || entry.endsWith(".log")) continue;
      if (entry.startsWith("Lantera-") || entry.startsWith("staging-") || entry.startsWith("apply-update-")) {
        try { fsMod.rmSync(path.join(updatesDir, entry), { recursive: true, force: true }); } catch {}
      }
    }
  } catch {}
}

function readAndRemoveJson(file, fsMod = fs) {
  if (!fsMod.existsSync(file)) return null;
  try {
    const parsed = JSON.parse(fsMod.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    try { fsMod.rmSync(file, { force: true }); } catch {}
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    try { fsMod.rmSync(file, { force: true }); } catch {}
    return null;
  }
}

function consumePreviousUpdateMarkers({ justUpdatedFile, lastUpdateErrorFile, currentVersion, fsMod = fs }) {
  const marker = readAndRemoveJson(justUpdatedFile, fsMod);
  const errorMarker = readAndRemoveJson(lastUpdateErrorFile, fsMod);

  if (marker) {
    const from = typeof marker.from === "string" ? marker.from.trim() : "";
    const to = typeof marker.to === "string" ? marker.to.trim() : "";
    const at = Number(marker.at) || 0;
    const recent = Date.now() - at <= JUST_UPDATED_MAX_AGE_MS;
    if (from && recent) {
      const advanced = parseSemver(currentVersion) && parseSemver(from) && compareSemver(currentVersion, from) > 0;
      if (advanced || (to && currentVersion === to)) {
        return { justUpdatedFrom: from, failure: null };
      }
    }
  }

  if (errorMarker) {
    const to = typeof errorMarker.to === "string" ? errorMarker.to.trim() : "";
    const message = typeof errorMarker.message === "string" ? errorMarker.message.trim() : "";
    const at = Number(errorMarker.at) || 0;
    const stillBehind = !to || !parseSemver(currentVersion) || !parseSemver(to) || compareSemver(to, currentVersion) > 0;
    if (message && stillBehind && Date.now() - at <= JUST_UPDATED_MAX_AGE_MS) {
      return { justUpdatedFrom: null, failure: { to: to || null, message } };
    }
  }

  if (marker) {
    const to = typeof marker.to === "string" ? marker.to.trim() : "";
    const at = Number(marker.at) || 0;
    const recent = Date.now() - at <= JUST_UPDATED_MAX_AGE_MS;
    const stillBehind = Boolean(to && parseSemver(currentVersion) && parseSemver(to) && compareSemver(to, currentVersion) > 0);
    if (recent && stillBehind) {
      return {
        justUpdatedFrom: null,
        failure: {
          to,
          message: `Update to v${to} did not complete. Check logs/updater.log and try again.`,
        },
      };
    }
  }

  return { justUpdatedFrom: null, failure: null };
}

function writeJustUpdatedMarker(file, { from, to }, fsMod = fs) {
  try {
    fsMod.mkdirSync(path.dirname(file), { recursive: true });
    fsMod.writeFileSync(file, JSON.stringify({ from, to, at: Date.now() }), { mode: 0o600 });
  } catch {}
}

/**
 * Self-hosted unified auto-updater for unsigned macOS and Windows builds hosted on S3/CDN (e.g. Bitiful).
 * Automatically checks `latest.json`, verifies SHA-256 while streaming downloads, and triggers a graceful
 * restart into the new version.
 */
export function createAutoUpdater({
  currentVersion,
  packaged,
  userDataDir,
  logsDir = path.join(userDataDir, "logs"),
  execPath = process.execPath,
  platform = process.platform,
  arch = process.arch,
  defaultFeedUrl = "",
  envFeedUrl = "",
  forceEnable = false,
  checkDelayMs = DEFAULT_CHECK_DELAY_MS,
  checkIntervalMs = DEFAULT_CHECK_INTERVAL_MS,
  autoRestartDelayMs = DEFAULT_AUTO_RESTART_DELAY_MS,
  fetchFn = globalThis.fetch,
  fsMod = fs,
  prepareForInstall = async () => {},
  quitApp = () => {},
  prepareMacInstallFn = prepareMacZipInstall,
  prepareWinInstallFn = prepareWinInstall,
  launchMacSwapFn = launchMacSwap,
  launchWinInstallerFn = launchWinInstaller,
  onState = () => {},
  log = () => {},
}) {
  const target = currentTargetKey(platform, arch);
  const supported = isSupportedTarget(target);
  const activeRuntime = Boolean(packaged || forceEnable);
  const configFile = path.join(userDataDir, UPDATER_CONFIG_FILE);
  const justUpdatedFile = path.join(userDataDir, JUST_UPDATED_FILE);
  const lastUpdateErrorFile = path.join(userDataDir, LAST_UPDATE_ERROR_FILE);
  const updatesDir = path.join(userDataDir, "updates");
  const logFile = path.join(logsDir, "updater.log");

  let normalizedDefaultFeed = "";
  try { normalizedDefaultFeed = normalizeFeedUrl(defaultFeedUrl); } catch { normalizedDefaultFeed = ""; }
  let normalizedEnvFeed = "";
  try { normalizedEnvFeed = normalizeFeedUrl(envFeedUrl); } catch { normalizedEnvFeed = ""; }

  let config = readUpdaterConfig(configFile, fsMod);
  let startTimer = null;
  let pollTimer = null;
  let restartTimer = null;
  let activeCheck = null;
  let readyUpdate = null;
  let cancelledRestartVersion = null;
  let installing = false;

  const effectiveFeedUrl = () => normalizedEnvFeed || config.feedUrl || normalizedDefaultFeed;

  const previousOutcome = consumePreviousUpdateMarkers({
    justUpdatedFile,
    lastUpdateErrorFile,
    currentVersion,
    fsMod,
  });
  let status = !supported || !activeRuntime || !config.enabled || !effectiveFeedUrl() ? "disabled" : "idle";
  let installStage = null;
  let justUpdatedFrom = previousOutcome.justUpdatedFrom;
  let latestVersion = null;
  let notes = null;
  let releasedAt = null;
  let percent = null;
  let transferred = 0;
  let total = 0;
  let autoRestartAt = null;
  let lastCheckedAt = null;
  let errorMessage = null;

  if (previousOutcome.failure && status !== "disabled") {
    status = "error";
    latestVersion = previousOutcome.failure.to;
    errorMessage = previousOutcome.failure.message;
    if (previousOutcome.failure.to) {
      cancelledRestartVersion = previousOutcome.failure.to;
    }
    log(`updater: previous update failed: ${errorMessage}`);
  }

  function snapshot() {
    const feedUrl = effectiveFeedUrl();
    return {
      supported,
      packaged: activeRuntime,
      currentVersion,
      target,
      enabled: config.enabled,
      autoDownload: config.autoDownload,
      autoRestart: config.autoRestart,
      feedUrl,
      defaultFeedUrl: normalizedDefaultFeed,
      feedUrlOverridden: Boolean(normalizedEnvFeed || config.feedUrl),
      status,
      installStage,
      justUpdatedFrom,
      latestVersion,
      notes,
      releasedAt,
      percent,
      transferred,
      total,
      autoRestartAt,
      autoRestartCancelled: Boolean(readyUpdate && cancelledRestartVersion === readyUpdate.version),
      lastCheckedAt,
      error: errorMessage,
    };
  }

  function emit() {
    try { onState(snapshot()); } catch {}
  }

  function clearRestartTimer() {
    if (restartTimer) {
      clearTimeout(restartTimer);
      restartTimer = null;
    }
    autoRestartAt = null;
  }

  function clearPollingTimers() {
    if (startTimer) { clearTimeout(startTimer); startTimer = null; }
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  }

  function armPolling({ skipInitial = false } = {}) {
    clearPollingTimers();
    if (!supported || !activeRuntime || !config.enabled || !effectiveFeedUrl()) return;
    if (!skipInitial) {
      startTimer = setTimeout(() => {
        startTimer = null;
        void checkNow({ manual: false });
      }, Math.max(0, checkDelayMs));
      startTimer.unref?.();
    }
    if (checkIntervalMs > 0) {
      pollTimer = setInterval(() => {
        void checkNow({ manual: false });
      }, checkIntervalMs);
      pollTimer.unref?.();
    }
  }

  function scheduleAutoRestartIfWanted() {
    clearRestartTimer();
    if (!readyUpdate || !config.autoRestart || cancelledRestartVersion === readyUpdate.version) return;
    const delay = Math.max(0, autoRestartDelayMs);
    autoRestartAt = Date.now() + delay;
    restartTimer = setTimeout(() => {
      restartTimer = null;
      autoRestartAt = null;
      void installNow();
    }, delay);
    restartTimer.unref?.();
  }

  async function downloadTarget(manifest, targetInfo, { manual = false } = {}) {
    fsMod.mkdirSync(updatesDir, { recursive: true });
    const fileName = artifactFilename(manifest.version, target, targetInfo.kind);
    const destPath = path.join(updatesDir, fileName);
    const partPath = `${destPath}.part`;

    if (fsMod.existsSync(destPath)) {
      try {
        const stat = fsMod.statSync(destPath);
        const magicOk = stat.size > 0 && hasValidPackageMagic(destPath, targetInfo.kind, fsMod);
        const hashOk = !targetInfo.sha256 || (await hashFileSha256(destPath, fsMod)) === targetInfo.sha256;
        if (magicOk && hashOk) {
          log(`updater: reusing verified package ${fileName}`);
          readyUpdate = { version: manifest.version, notes: manifest.notes, filePath: destPath, kind: targetInfo.kind, sha256: targetInfo.sha256 };
          status = "ready";
          percent = 100;
          transferred = stat.size;
          total = stat.size;
          errorMessage = null;
          scheduleAutoRestartIfWanted();
          emit();
          return;
        }
        fsMod.rmSync(destPath, { force: true });
      } catch {
        try { fsMod.rmSync(destPath, { force: true }); } catch {}
      }
    }

    status = "downloading";
    percent = 0;
    transferred = 0;
    total = targetInfo.size || 0;
    errorMessage = null;
    emit();

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new Error("Download timed out.")), DOWNLOAD_TIMEOUT_MS);
    timeout.unref?.();

    try {
      const response = await fetchFn(targetInfo.url, {
        method: "GET",
        cache: "no-store",
        signal: controller.signal,
      });
      if (response.status === 404 && targetInfo.inferred && !manual) {
        status = "up-to-date";
        percent = null;
        transferred = 0;
        total = 0;
        errorMessage = null;
        emit();
        return;
      }
      if (!response.ok || !response.body) {
        throw new Error(`Download failed (HTTP ${response.status}).`);
      }
      const headerLength = Number(response.headers?.get?.("content-length") || 0);
      if (headerLength > 0) total = headerLength;

      const hash = targetInfo.sha256 ? createHash("sha256") : null;
      let bytes = 0;
      let lastEmit = 0;
      let lastPercent = -1;

      const webStream = response.body;
      const nodeReadable = typeof webStream.getReader === "function" ? Readable.fromWeb(webStream) : webStream;
      const writer = fsMod.createWriteStream(partPath, { mode: 0o600 });

      nodeReadable.on("data", (chunk) => {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        hash?.update(buf);
        bytes += buf.length;
        transferred = bytes;
        const nextPercent = total > 0 ? Math.min(99, Math.floor((bytes / total) * 100)) : null;
        const now = Date.now();
        if (now - lastEmit >= PROGRESS_EMIT_MS || (nextPercent !== null && nextPercent !== lastPercent)) {
          lastEmit = now;
          lastPercent = nextPercent ?? -1;
          percent = nextPercent;
          emit();
        }
      });

      await pipeline(nodeReadable, writer);

      status = "verifying";
      percent = 100;
      emit();

      if (bytes <= 0) {
        throw new Error("Downloaded update file is empty.");
      }
      if (headerLength > 0 && bytes !== headerLength) {
        throw new Error(`Downloaded update was incomplete (${bytes} != ${headerLength}).`);
      }
      if (!hasValidPackageMagic(partPath, targetInfo.kind, fsMod)) {
        throw new Error("Downloaded file is not a valid installer package.");
      }
      if (hash && targetInfo.sha256) {
        const actualHash = hash.digest("hex").toLowerCase();
        if (actualHash !== targetInfo.sha256) {
          throw new Error("Downloaded update failed SHA-256 verification.");
        }
      }
      if (targetInfo.size > 0 && bytes !== targetInfo.size) {
        throw new Error(`Downloaded update size mismatch (${bytes} != ${targetInfo.size}).`);
      }

      fsMod.renameSync(partPath, destPath);
      pruneOldArtifacts(updatesDir, fileName, fsMod);

      readyUpdate = { version: manifest.version, notes: manifest.notes, filePath: destPath, kind: targetInfo.kind, sha256: targetInfo.sha256 };
      status = "ready";
      percent = 100;
      transferred = bytes;
      total = bytes;
      errorMessage = null;
      log(`updater: verified ${fileName} (${bytes} bytes)`);
      scheduleAutoRestartIfWanted();
      emit();
    } catch (error) {
      try { fsMod.rmSync(partPath, { force: true }); } catch {}
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  async function runCheck({ manual = false } = {}) {
    if (installing) return snapshot();
    if (!supported) {
      status = "disabled";
      errorMessage = manual ? `Auto-update is not supported on ${target}.` : null;
      emit();
      return snapshot();
    }
    if (!activeRuntime) {
      status = "disabled";
      errorMessage = manual ? "Auto-update is only active in packaged desktop builds." : null;
      emit();
      return snapshot();
    }
    const feed = effectiveFeedUrl();
    if (!feed) {
      status = "disabled";
      errorMessage = manual ? "Update feed URL is not configured." : null;
      emit();
      return snapshot();
    }
    if (!config.enabled && !manual) {
      status = "disabled";
      emit();
      return snapshot();
    }

    status = "checking";
    errorMessage = null;
    emit();

    const manifestBaseUrl = manifestUrlFromFeed(feed);
    const requestUrl = `${manifestBaseUrl}?t=${Date.now()}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new Error("Update check timed out.")), MANIFEST_TIMEOUT_MS);
    timeout.unref?.();

    try {
      const response = await fetchFn(requestUrl, {
        method: "GET",
        cache: "no-store",
        headers: { accept: "application/json", "cache-control": "no-cache" },
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`Manifest request failed (HTTP ${response.status}).`);
      const json = await response.json();
      const manifest = parseUpdateManifest(json, manifestBaseUrl);
      lastCheckedAt = Date.now();

      if (compareSemver(manifest.version, currentVersion) <= 0) {
        readyUpdate = null;
        clearRestartTimer();
        latestVersion = manifest.version;
        notes = null;
        releasedAt = manifest.releasedAt;
        percent = null;
        transferred = 0;
        total = 0;
        status = "up-to-date";
        errorMessage = null;
        emit();
        return snapshot();
      }

      const targetInfo = manifest.targets[target];
      if (!targetInfo) {
        latestVersion = manifest.version;
        notes = manifest.notes;
        releasedAt = manifest.releasedAt;
        if (manual) {
          status = "error";
          errorMessage = `Version ${manifest.version} has no package for ${target}.`;
        } else {
          status = "up-to-date";
          errorMessage = null;
        }
        emit();
        return snapshot();
      }

      latestVersion = manifest.version;
      notes = manifest.notes;
      releasedAt = manifest.releasedAt;

      if (readyUpdate && readyUpdate.version === manifest.version && readyUpdate.sha256 === targetInfo.sha256 && fsMod.existsSync(readyUpdate.filePath)) {
        status = "ready";
        if (manual) {
          cancelledRestartVersion = null;
          scheduleAutoRestartIfWanted();
        }
        emit();
        return snapshot();
      }

      if (config.autoDownload || manual) {
        await downloadTarget(manifest, targetInfo, { manual });
      } else {
        status = "available";
        emit();
      }
      return snapshot();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log(`updater: check/download failed: ${message}`);
      status = "error";
      errorMessage = message;
      emit();
      return snapshot();
    } finally {
      clearTimeout(timeout);
    }
  }

  function checkNow(options = {}) {
    if (activeCheck) return activeCheck;
    activeCheck = runCheck(options).finally(() => {
      activeCheck = null;
    });
    return activeCheck;
  }

  function cancelAutoRestart() {
    clearRestartTimer();
    if (readyUpdate) cancelledRestartVersion = readyUpdate.version;
    emit();
    return snapshot();
  }

  function dismissJustUpdated() {
    if (!justUpdatedFrom) return snapshot();
    justUpdatedFrom = null;
    emit();
    return snapshot();
  }

  async function installNow() {
    if (installing) return { ok: true, state: snapshot() };
    if (!readyUpdate || !fsMod.existsSync(readyUpdate.filePath)) {
      status = "error";
      installStage = null;
      errorMessage = "No verified update package is ready to install.";
      emit();
      return { ok: false, state: snapshot() };
    }

    clearRestartTimer();
    installing = true;
    status = "installing";
    installStage = "extracting";
    errorMessage = null;
    emit();

    let preparedMac = null;
    let preparedWin = null;
    try {
      if (readyUpdate.kind === "mac-zip") {
        preparedMac = await prepareMacInstallFn({
          zipPath: readyUpdate.filePath,
          execPath,
          updatesDir,
          pid: process.pid,
          fsMod,
        });
      } else if (readyUpdate.kind === "win-nsis") {
        preparedWin = await prepareWinInstallFn({
          installerPath: readyUpdate.filePath,
          appExePath: execPath,
          updatesDir,
          logFile,
          pid: process.pid,
          fsMod,
        });
        if (preparedWin?.runner === "cmd" && preparedWin.fallbackReason) {
          log(`updater: Windows PowerShell helper unavailable (${preparedWin.fallbackReason}); using cmd fallback`);
        }
      }
    } catch (error) {
      installing = false;
      installStage = null;
      status = "error";
      errorMessage = error instanceof Error ? error.message : String(error);
      log(`updater: install preparation failed: ${errorMessage}`);
      emit();
      return { ok: false, state: snapshot() };
    }

    try {
      installStage = "closing";
      emit();
      await prepareForInstall();
      try { fsMod.rmSync(lastUpdateErrorFile, { force: true }); } catch {}
      writeJustUpdatedMarker(justUpdatedFile, { from: currentVersion, to: readyUpdate.version }, fsMod);
      installStage = "relaunching";
      emit();
      await new Promise((resolve) => setTimeout(resolve, 260));
      if (readyUpdate.kind === "mac-zip") {
        launchMacSwapFn({
          pid: process.pid,
          targetAppPath: preparedMac.targetAppPath,
          newAppPath: preparedMac.newAppPath,
          stagingDir: preparedMac.stagingDir,
          logFile,
          scriptDir: updatesDir,
          fsMod,
        });
      } else if (readyUpdate.kind === "win-nsis") {
        launchWinInstallerFn({
          pid: process.pid,
          installerPath: readyUpdate.filePath,
          appExePath: execPath,
          logFile,
          scriptDir: updatesDir,
          currentVersion,
          targetVersion: readyUpdate.version,
          errorFile: lastUpdateErrorFile,
          appDir: preparedWin?.appDir,
          exeName: preparedWin?.exeName,
          targetDir: preparedWin?.targetDir,
          useCustomDir: preparedWin?.useCustomDir,
          runner: preparedWin?.runner,
          powershellPath: preparedWin?.powershellPath,
          fsMod,
        });
      } else {
        throw new Error(`Unsupported update kind: ${readyUpdate.kind}`);
      }
      log(`updater: launched ${readyUpdate.kind} helper for v${readyUpdate.version}; quitting app`);
      quitApp();
      return { ok: true, state: snapshot() };
    } catch (error) {
      installing = false;
      installStage = null;
      if (preparedMac?.stagingDir) {
        try { fsMod.rmSync(preparedMac.stagingDir, { recursive: true, force: true }); } catch {}
      }
      status = "error";
      errorMessage = error instanceof Error ? error.message : String(error);
      log(`updater: install launch failed: ${errorMessage}`);
      emit();
      return { ok: false, state: snapshot() };
    }
  }

  function configure(patch = {}) {
    if (!patch || typeof patch !== "object") return snapshot();
    const next = { ...config };
    if (typeof patch.enabled === "boolean") next.enabled = patch.enabled;
    if (typeof patch.autoDownload === "boolean") next.autoDownload = patch.autoDownload;
    if (typeof patch.autoRestart === "boolean") next.autoRestart = patch.autoRestart;
    if (Object.hasOwn(patch, "feedUrl")) {
      const normalized = normalizeFeedUrl(patch.feedUrl);
      next.feedUrl = normalized || null;
    }
    config = next;
    try { writeUpdaterConfig(configFile, config, fsMod); } catch (error) {
      log(`updater: failed to save config: ${error?.message ?? error}`);
    }

    if (!config.enabled || !effectiveFeedUrl() || !supported || !activeRuntime) {
      clearPollingTimers();
      clearRestartTimer();
      if (status !== "installing") status = "disabled";
    } else {
      if (status === "disabled") status = "idle";
      armPolling();
      if (readyUpdate && config.autoRestart) {
        cancelledRestartVersion = null;
        scheduleAutoRestartIfWanted();
      } else if (!config.autoRestart) {
        clearRestartTimer();
      }
    }
    emit();
    return snapshot();
  }

  return {
    state: snapshot,
    start() {
      armPolling({ skipInitial: Boolean(previousOutcome.failure && status === "error") });
    },
    stop() {
      clearPollingTimers();
      clearRestartTimer();
    },
    checkNow,
    installNow,
    cancelAutoRestart,
    dismissJustUpdated,
    configure,
    unattendedMode() {
      if (!supported || !activeRuntime || !config.enabled || !effectiveFeedUrl()) return "none";
      if (config.autoDownload && config.autoRestart) return "by-itself";
      if (config.autoDownload) return "restart";
      return "none";
    },
  };
}
