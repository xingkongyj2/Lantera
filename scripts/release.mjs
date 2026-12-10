#!/usr/bin/env node
// Bump package.json patch version (+0.0.1), commit changes, tag v<version>,
// and push to origin to trigger the 3-platform GitHub Actions release build.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO_URL = "https://github.com/xingkongyj2/Lantera";
const BITIFUL_MANIFEST_URL = "https://mayjfiles.s3.bitiful.net/lantera/releases/latest.json";

export function bumpPatchVersion(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version ?? "").trim());
  if (!match) {
    throw new Error(`Invalid semver version "${version}" in package.json (expected x.y.z).`);
  }
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]) + 1;
  return `${major}.${minor}.${patch}`;
}

export function replacePackageVersion(packageJsonText, nextVersion) {
  if (!/^\d+\.\d+\.\d+$/.test(nextVersion)) {
    throw new Error(`Invalid target version "${nextVersion}" (expected x.y.z).`);
  }
  let replaced = false;
  const updated = packageJsonText.replace(
    /("version"\s*:\s*")(\d+\.\d+\.\d+)(")/,
    (_full, prefix, _old, suffix) => {
      replaced = true;
      return `${prefix}${nextVersion}${suffix}`;
    },
  );
  if (!replaced) {
    throw new Error('Could not find a "version": "x.y.z" field in package.json.');
  }
  return updated;
}

export function parseReleaseArgs(argv) {
  const opts = {
    dryRun: false,
    watch: false,
    skipCheck: false,
    version: "",
    notes: "",
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--watch" || arg === "-w") opts.watch = true;
    else if (arg === "--skip-check") opts.skipCheck = true;
    else if (arg === "--version" || arg === "-v") {
      opts.version = (argv[++i] ?? "").trim().replace(/^v/, "");
      if (!opts.version) throw new Error(`${arg} requires a version value (e.g. 0.0.4).`);
    } else if (arg === "--notes" || arg === "-m") {
      opts.notes = (argv[++i] ?? "").trim();
      if (!opts.notes) throw new Error(`${arg} requires a release notes string.`);
    } else if (arg === "--help" || arg === "-h") {
      console.log([
        "Usage: pnpm release [options]",
        "",
        "Automatically runs typecheck, bumps package.json version by +0.0.1, commits changes,",
        "creates tag v<version>, and pushes to origin to trigger 3-platform CI packaging.",
        "",
        "Options:",
        "  -m, --notes <text>     Release notes included in git tag, Bitiful latest.json, and GitHub Release",
        "  -v, --version <x.y.z>  Use an explicit version instead of auto +0.0.1",
        "  -w, --watch            Wait and stream GitHub Actions progress via gh CLI",
        "  --skip-check           Skip local pnpm typecheck before committing",
        "  --dry-run              Print planned version and git commands without modifying anything",
      ].join("\n"));
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

function runTypecheck(rootDir) {
  const suffix = process.platform === "win32" ? ".cmd" : "";
  const candidates = [
    [`pnpm${suffix}`, ["typecheck"]],
    [`corepack${suffix}`, ["pnpm", "typecheck"]],
  ];
  for (const [cmd, args] of candidates) {
    const check = spawnSync(cmd, args, { cwd: rootDir, stdio: "inherit" });
    if (check.error?.code === "ENOENT") continue;
    if (check.error) throw check.error;
    if (check.status !== 0) {
      throw new Error("Local pnpm typecheck failed. Fix the TypeScript errors above before releasing (or pass --skip-check).");
    }
    return;
  }
  throw new Error("Neither pnpm nor corepack was found on PATH. Install pnpm (or run `corepack enable pnpm`) before releasing, or pass --skip-check.");
}

function runGit(args, { cwd = ROOT, allowFailure = false, inherit = false } = {}) {
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: inherit ? "inherit" : "pipe",
  });
  if (result.error) throw result.error;
  if (result.status !== 0 && !allowFailure) {
    const detail = `${result.stderr ?? ""}\n${result.stdout ?? ""}`.trim();
    throw new Error(`git ${args.join(" ")} failed (exit ${result.status})${detail ? `:\n${detail}` : ""}`);
  }
  return {
    status: result.status ?? 1,
    stdout: (result.stdout ?? "").trim(),
    stderr: (result.stderr ?? "").trim(),
  };
}

function runGh(args, { cwd = ROOT, inherit = false } = {}) {
  const result = spawnSync("gh", args, {
    cwd,
    encoding: "utf8",
    stdio: inherit ? "inherit" : "pipe",
  });
  if (result.error) return { ok: false, stdout: "", stderr: result.error.message };
  return {
    ok: result.status === 0,
    stdout: (result.stdout ?? "").trim(),
    stderr: (result.stderr ?? "").trim(),
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function watchTriggeredRun(tag) {
  console.log(`\nWaiting for GitHub Actions workflow for ${tag}...`);
  let runId = "";
  for (let attempt = 0; attempt < 10; attempt += 1) {
    await sleep(3000);
    const list = runGh(["run", "list", "--workflow=release.yml", "--limit", "5", "--json", "databaseId,headBranch,status"]);
    if (!list.ok) {
      console.log("Skipping --watch: gh CLI is unavailable or not logged in.");
      return;
    }
    try {
      const runs = JSON.parse(list.stdout);
      const matched = runs.find((run) => run.headBranch === tag);
      if (matched?.databaseId) {
        runId = String(matched.databaseId);
        break;
      }
    } catch {
      // retry until JSON parses
    }
  }
  if (!runId) {
    console.log(`Could not locate workflow run yet. Check: ${REPO_URL}/actions`);
    return;
  }
  console.log(`Watching run ${REPO_URL}/actions/runs/${runId}\n`);
  const watch = runGh(["run", "watch", runId, "--exit-status", "--compact"], { inherit: true });
  if (!watch.ok) {
    throw new Error(`Release workflow run ${runId} failed.`);
  }
}

export async function runRelease(argv = process.argv.slice(2), { rootDir = ROOT } = {}) {
  const opts = parseReleaseArgs(argv);
  const pkgPath = path.join(rootDir, "package.json");
  const pkgRaw = fs.readFileSync(pkgPath, "utf8");
  const pkg = JSON.parse(pkgRaw);
  const currentVersion = String(pkg.version ?? "").trim();
  const nextVersion = opts.version || bumpPatchVersion(currentVersion);
  const tag = `v${nextVersion}`;

  const branch = runGit(["rev-parse", "--abbrev-ref", "HEAD"], { cwd: rootDir }).stdout;
  if (!branch || branch === "HEAD") {
    throw new Error("Detached HEAD is not supported. Switch to main (or a release branch) first.");
  }

  const localTag = runGit(["tag", "-l", tag], { cwd: rootDir }).stdout;
  if (localTag === tag) {
    throw new Error(`Local tag ${tag} already exists. Use --version <x.y.z> to pick a newer version.`);
  }

  const remoteTag = runGit(["ls-remote", "--tags", "origin", `refs/tags/${tag}`], { cwd: rootDir }).stdout;
  if (remoteTag) {
    throw new Error(`Remote tag ${tag} already exists on origin. Use --version <x.y.z> to pick a newer version.`);
  }

  const statusBefore = runGit(["status", "--short"], { cwd: rootDir }).stdout;
  const commitMessage = opts.notes ? `release: ${tag} - ${opts.notes}` : `release: ${tag}`;

  console.log(`Lantera release plan:`);
  console.log(`  Branch:  ${branch}`);
  console.log(`  Version: ${currentVersion} -> ${nextVersion} (${tag})`);
  console.log(`  Commit:  ${commitMessage}`);
  if (opts.notes) console.log(`  Notes:   ${opts.notes}`);
  if (statusBefore) {
    console.log(`  Pending changes included in this release:\n${statusBefore.split("\n").map((l) => `    ${l}`).join("\n")}`);
  } else {
    console.log(`  Pending changes: none (only package.json version bump)`);
  }

  if (opts.dryRun) {
    console.log("\n[dry-run] No files modified, nothing committed or pushed.");
    return { currentVersion, nextVersion, tag, dryRun: true };
  }

  if (!opts.skipCheck) {
    console.log("\nRunning local typecheck before release...");
    runTypecheck(rootDir);
  }

  const updatedPkgRaw = replacePackageVersion(pkgRaw, nextVersion);
  fs.writeFileSync(pkgPath, updatedPkgRaw, "utf8");

  runGit(["add", "-A"], { cwd: rootDir, inherit: true });
  runGit(["commit", "-m", commitMessage], { cwd: rootDir, inherit: true });

  if (opts.notes) {
    runGit(["tag", "-a", tag, "-m", opts.notes], { cwd: rootDir, inherit: true });
  } else {
    runGit(["tag", tag], { cwd: rootDir, inherit: true });
  }

  console.log(`\nPushing ${branch} and ${tag} to origin...`);
  runGit(["push", "origin", branch], { cwd: rootDir, inherit: true });
  runGit(["push", "origin", tag], { cwd: rootDir, inherit: true });

  console.log(`\nTriggered 3-platform release build for ${tag}!`);
  console.log(`  Actions:  ${REPO_URL}/actions`);
  console.log(`  Release:  ${REPO_URL}/releases/tag/${tag}`);
  console.log(`  Bitiful:  ${BITIFUL_MANIFEST_URL}`);

  if (opts.watch) {
    await watchTriggeredRun(tag);
  }

  return { currentVersion, nextVersion, tag, dryRun: false };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  runRelease().catch((error) => {
    console.error(`\nRelease failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
