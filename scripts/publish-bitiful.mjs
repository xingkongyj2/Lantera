#!/usr/bin/env node
// Generates release/latest.json for Bitiful S4 (S3-compatible) and optionally uploads
// packaged macOS (.zip/.dmg) and Windows (NSIS setup .exe) artifacts directly into <prefix>/.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createBitifulS3Client, DEFAULT_BITIFUL_ENDPOINT, DEFAULT_BITIFUL_REGION } from "./lib/bitiful-s3.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_BITIFUL_BUCKET = "mayjfiles";
export const DEFAULT_BITIFUL_PREFIX = "lantera/releases";
export const DEFAULT_BITIFUL_PUBLIC_URL = "https://mayjfiles.s3.bitiful.net";
const IMMUTABLE_CACHE = "public, max-age=31536000, immutable";
const MANIFEST_CACHE = "no-cache, no-store, max-age=0, must-revalidate";

export function parseEnvFile(text) {
  const result = {};
  for (const rawLine of String(text ?? "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (key) result[key] = value;
  }
  return result;
}

export function loadBitifulEnv(rootDir = ROOT, env = process.env) {
  const filePath = path.join(rootDir, ".env.bitiful");
  let fromFile = {};
  if (fs.existsSync(filePath)) {
    fromFile = parseEnvFile(fs.readFileSync(filePath, "utf8"));
  }
  return { ...fromFile, ...env };
}

export function hashFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = fs.createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

export function discoverReleaseArtifacts(releaseDir, version) {
  const targets = [];
  const installers = [];

  const targetSpecs = [
    { target: "darwin-arm64", kind: "mac-zip", file: `Lantera-${version}-arm64.zip`, contentType: "application/zip" },
    { target: "darwin-x64", kind: "mac-zip", file: `Lantera-${version}-x64.zip`, contentType: "application/zip" },
    { target: "win32-x64", kind: "win-nsis", file: `Lantera-${version}-setup.exe`, contentType: "application/vnd.microsoft.portable-executable" },
  ];
  for (const spec of targetSpecs) {
    const fullPath = path.join(releaseDir, spec.file);
    if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
      targets.push({ ...spec, filePath: fullPath, size: fs.statSync(fullPath).size });
    }
  }

  const installerSpecs = [
    { key: "darwin-arm64-dmg", file: `Lantera-${version}-arm64.dmg`, contentType: "application/x-apple-diskimage" },
    { key: "darwin-x64-dmg", file: `Lantera-${version}-x64.dmg`, contentType: "application/x-apple-diskimage" },
  ];
  for (const spec of installerSpecs) {
    const fullPath = path.join(releaseDir, spec.file);
    if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
      installers.push({ ...spec, filePath: fullPath, size: fs.statSync(fullPath).size });
    }
  }

  return { targets, installers };
}

export function mergeManifest({ existing, version, notes, newTargets, newInstallers, mergeSameVersion = true, releasedAt = new Date().toISOString() }) {
  const sameVersion = mergeSameVersion && existing && typeof existing === "object" && existing.version === version;
  const mergedTargets = {
    ...(sameVersion && existing.targets && typeof existing.targets === "object" ? existing.targets : {}),
    ...newTargets,
  };
  const mergedInstallers = {
    ...(sameVersion && existing.installers && typeof existing.installers === "object" ? existing.installers : {}),
    ...newInstallers,
  };
  return {
    schema: 1,
    version,
    releasedAt,
    notes: notes ?? (sameVersion && typeof existing.notes === "string" ? existing.notes : ""),
    targets: mergedTargets,
    ...(Object.keys(mergedInstallers).length > 0 ? { installers: mergedInstallers } : {}),
  };
}

function parseArgs(argv) {
  const opts = { dryRun: false, manifestOnly: false, merge: true, version: "", dir: "", notes: "", notesFile: "" };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--manifest-only") opts.manifestOnly = true;
    else if (arg === "--no-merge") opts.merge = false;
    else if (arg === "--version") opts.version = argv[++i] ?? "";
    else if (arg === "--dir") opts.dir = argv[++i] ?? "";
    else if (arg === "--notes") opts.notes = argv[++i] ?? "";
    else if (arg === "--notes-file") opts.notesFile = argv[++i] ?? "";
    else if (arg === "--help" || arg === "-h") {
      console.log([
        "Usage: node scripts/publish-bitiful.mjs [options]",
        "",
        "Options:",
        "  --manifest-only      Write release/latest.json locally without uploading (for manual Bitiful console upload)",
        "  --dry-run            Validate artifacts and print latest.json without uploading or writing",
        "  --version <x.y.z>    Override version from package.json",
        "  --dir <path>         Override release directory (default: release/)",
        "  --notes <text>       Release notes included in latest.json",
        "  --notes-file <path>  Read release notes from a file",
        "  --no-merge           Replace targets in latest.json instead of merging same version",
      ].join("\n"));
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

function formatMb(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function readExistingPublicManifest(publicManifestUrl, fetchFn = globalThis.fetch) {
  if (!publicManifestUrl || typeof fetchFn !== "function") return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  timer.unref?.();
  try {
    const response = await fetchFn(`${publicManifestUrl}?t=${Date.now()}`, {
      method: "GET",
      cache: "no-store",
      headers: { accept: "application/json", "cache-control": "no-cache" },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function publishRelease({
  rootDir = ROOT,
  env = process.env,
  dryRun = false,
  manifestOnly = false,
  merge = true,
  version: versionArg = "",
  releaseDir: dirArg = "",
  notes = "",
  s3Client = null,
  fetchFn = globalThis.fetch,
  log = console.log,
} = {}) {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));
  const version = (versionArg || pkg.version || "").trim().replace(/^v/, "");
  if (!version) throw new Error("Unable to determine release version from package.json.");

  const releaseDir = path.resolve(rootDir, dirArg || "release");
  if (!fs.existsSync(releaseDir)) {
    throw new Error(`Release directory not found: ${releaseDir}. Run pnpm package:mac or pnpm package:win first.`);
  }

  const { targets, installers } = discoverReleaseArtifacts(releaseDir, version);
  if (targets.length === 0) {
    throw new Error(
      `No update packages for v${version} found in ${releaseDir}. Expected Lantera-${version}-arm64.zip, Lantera-${version}-x64.zip, or Lantera-${version}-setup.exe.`,
    );
  }

  const cfg = loadBitifulEnv(rootDir, env);
  const endpoint = (cfg.BITIFUL_ENDPOINT || DEFAULT_BITIFUL_ENDPOINT).replace(/\/+$/, "");
  const region = cfg.BITIFUL_REGION || DEFAULT_BITIFUL_REGION;
  const bucket = (cfg.BITIFUL_BUCKET || DEFAULT_BITIFUL_BUCKET).trim();
  const accessKeyId = (cfg.BITIFUL_ACCESS_KEY_ID || "").trim();
  const secretAccessKey = (cfg.BITIFUL_SECRET_ACCESS_KEY || "").trim();
  const prefix = (cfg.BITIFUL_PREFIX || DEFAULT_BITIFUL_PREFIX).replace(/^\/+|\/+$/g, "");
  const publicBase = (cfg.BITIFUL_PUBLIC_URL || (bucket ? `https://${bucket}.s3.bitiful.net` : DEFAULT_BITIFUL_PUBLIC_URL)).replace(/\/+$/, "");
  const feedUrl = `${publicBase}${prefix ? `/${prefix}` : ""}`;

  const uploading = !dryRun && !manifestOnly;
  const client = uploading
    ? (s3Client ?? createBitifulS3Client({ endpoint, region, bucket, accessKeyId, secretAccessKey, fetchFn }))
    : null;

  const keyFor = (filename) => (prefix ? `${prefix}/${filename}` : filename);
  const manifestKey = keyFor("latest.json");

  const newTargets = {};
  for (const item of targets) {
    const sha256 = await hashFileSha256(item.filePath);
    const relativeUrl = item.file;
    const objectKey = keyFor(item.file);
    if (dryRun) {
      log(`[dry-run] would upload ${item.file} (${formatMb(item.size)}) -> s3://${bucket}/${objectKey}`);
    } else if (uploading) {
      log(`Uploading ${item.file} (${formatMb(item.size)}) -> ${objectKey}`);
      let lastBucket = -1;
      await client.uploadFile({
        key: objectKey,
        filePath: item.filePath,
        contentType: item.contentType,
        cacheControl: IMMUTABLE_CACHE,
        onProgress: ({ uploaded, total }) => {
          const pct = total > 0 ? Math.floor((uploaded / total) * 100) : 100;
          const step = Math.floor(pct / 10);
          if (step !== lastBucket) {
            lastBucket = step;
            log(`  ${item.file}: ${pct}% (${formatMb(uploaded)} / ${formatMb(total)})`);
          }
        },
      });
    }
    newTargets[item.target] = {
      url: relativeUrl,
      sha256,
      size: item.size,
      kind: item.kind,
    };
  }

  const newInstallers = {};
  for (const item of installers) {
    const sha256 = await hashFileSha256(item.filePath);
    const relativeUrl = item.file;
    const objectKey = keyFor(item.file);
    if (dryRun) {
      log(`[dry-run] would upload ${item.file} (${formatMb(item.size)}) -> s3://${bucket}/${objectKey}`);
    } else if (uploading) {
      log(`Uploading ${item.file} (${formatMb(item.size)}) -> ${objectKey}`);
      await client.uploadFile({
        key: objectKey,
        filePath: item.filePath,
        contentType: item.contentType,
        cacheControl: IMMUTABLE_CACHE,
      });
    }
    newInstallers[item.key] = {
      url: relativeUrl,
      sha256,
      size: item.size,
    };
  }

  let existing = null;
  if (merge && !dryRun) {
    if (uploading) {
      try {
        const text = await client.getObjectText(manifestKey);
        if (text) existing = JSON.parse(text);
      } catch (error) {
        log(`Note: could not read existing ${manifestKey} (${error?.message ?? error}); creating a fresh manifest.`);
      }
    } else if (manifestOnly) {
      const localManifestPath = path.join(releaseDir, "latest.json");
      if (fs.existsSync(localManifestPath)) {
        try { existing = JSON.parse(fs.readFileSync(localManifestPath, "utf8")); } catch {}
      }
      const remoteExisting = await readExistingPublicManifest(`${feedUrl}/latest.json`, fetchFn);
      if (remoteExisting && remoteExisting.version === version) {
        existing = mergeManifest({
          existing: remoteExisting,
          version,
          notes: existing?.notes ?? null,
          newTargets: existing?.version === version ? (existing.targets ?? {}) : {},
          newInstallers: existing?.version === version ? (existing.installers ?? {}) : {},
          mergeSameVersion: true,
        });
      }
    }
  }

  const manifest = mergeManifest({
    existing,
    version,
    notes: notes || null,
    newTargets,
    newInstallers,
    mergeSameVersion: merge,
  });

  const manifestJson = `${JSON.stringify(manifest, null, 2)}\n`;
  const localManifestPath = path.join(releaseDir, "latest.json");

  if (dryRun) {
    log(`[dry-run] would upload ${manifestKey}:\n${manifestJson}`);
  } else if (manifestOnly) {
    fs.writeFileSync(localManifestPath, manifestJson, "utf8");
    const filesToUpload = [...targets.map((t) => t.file), ...installers.map((i) => i.file), "latest.json"];
    log(`\nGenerated ${localManifestPath} for Lantera v${version}.`);
    log(`Upload these files to Bitiful bucket "${bucket}" -> "${prefix}/":`);
    for (const file of filesToUpload) log(`  - ${file}`);
    log(`Feed URL: ${feedUrl}`);
  } else {
    fs.writeFileSync(localManifestPath, manifestJson, "utf8");
    log(`Updating ${manifestKey}...`);
    await client.putObject({
      key: manifestKey,
      body: Buffer.from(manifestJson, "utf8"),
      contentType: "application/json; charset=utf-8",
      cacheControl: MANIFEST_CACHE,
    });
    log(`\nPublished Lantera v${version} to Bitiful!`);
    log(`Update feed URL: ${feedUrl}`);
    log(`Manifest URL:    ${feedUrl}/latest.json`);
  }

  return { manifest, manifestKey, localManifestPath };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const opts = parseArgs(process.argv.slice(2));
  const notes = opts.notesFile ? fs.readFileSync(path.resolve(opts.notesFile), "utf8").trim() : opts.notes;
  publishRelease({
    dryRun: opts.dryRun,
    manifestOnly: opts.manifestOnly,
    merge: opts.merge,
    version: opts.version,
    releaseDir: opts.dir,
    notes,
  }).catch((error) => {
    console.error(`Publish failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
