// No sudo, no shell, no terminal: the package name comes from the driver's own install descriptor, never a request, and
// npm runs with a fixed argument list as this process's user into an app-owned prefix.
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import type { EngineInstall, StandaloneRelease } from "./contracts.ts";
import type { EngineInstallProgressReporter } from "../shared/engine-install-progress.ts";
import { DATA_DIR, PROVIDER_CREDENTIAL_ENV, stripWorkspaceCredentialEnv } from "./config.ts";
import { npmEnginesPrefix } from "./engine-roots.ts";
import { registerStandaloneBinDirs, standaloneAssetFor, standaloneRunEnv } from "./engine-standalone.ts";
import { STANDALONE_RELEASES } from "./standalone-releases.ts";
import { augmentedPath, findCliCandidates, registerFallbackPathDir, registerPathDir, resetPathCache, sameDir } from "./env-path.ts";
import { botBox } from "./bot-box/box.ts";
import { orderImageEngines } from "./image-engines.ts";
import { execCli, killCliTree, spawnCli } from "./procs.ts";

const MAX_OUTPUT = 64 * 1024;
export const NPM_INSTALL_TIMEOUT_MS = 10 * 60_000;
export const PROBE_TIMEOUT_MS = 30_000;
/** The people running this app are in mainland China, where npm's default registry is slow or unreachable. */
export const NPM_REGISTRY = "https://registry.npmmirror.com";

export function enginesPrefix(baseDir = DATA_DIR): string {
  return npmEnginesPrefix(baseDir);
}

/** Where that prefix puts executables: `bin/` on POSIX, the prefix itself on Windows. */
export function enginesBinDir(baseDir = DATA_DIR, platform: NodeJS.Platform = process.platform): string {
  return platform === "win32" ? enginesPrefix(baseDir) : join(enginesPrefix(baseDir), "bin");
}

/** Where `npm install -g --prefix` puts packages: `lib/node_modules` on POSIX, `node_modules` on Windows. */
export function npmModulesIn(prefix: string, platform: NodeJS.Platform = process.platform): string {
  return platform === "win32" ? join(prefix, "node_modules") : join(prefix, "lib", "node_modules");
}

export function npmBinIn(prefix: string, platform: NodeJS.Platform = process.platform): string {
  return platform === "win32" ? prefix : join(prefix, "bin");
}

/** The version of `pkg` npm installed into the app's prefix, null when it has none there. */
export function npmCopyVersion(pkg: string, baseDir = DATA_DIR): string | null {
  try {
    const manifest = JSON.parse(readFileSync(join(npmModulesIn(enginesPrefix(baseDir)), ...pkg.split("/"), "package.json"), "utf8")) as { version?: unknown };
    return typeof manifest.version === "string" && manifest.version ? manifest.version : null;
  } catch {
    return null;
  }
}

/** Called once at boot: engines npm installed here win over any other copy on PATH, except a Cloud image's own copies
 * with OMB_IMAGE_ENGINES=1 (image-engines.ts). A standalone build the app installed goes last instead, so a copy the
 * person installs themselves takes over. */
export function registerEnginesBinDir(baseDir = DATA_DIR, releases: readonly StandaloneRelease[] = STANDALONE_RELEASES): void {
  registerPathDir(enginesBinDir(baseDir));
  const nodeShim = ensureNodeShim(baseDir);
  if (nodeShim) registerFallbackPathDir(nodeShim);
  orderImageEngines(baseDir);
  registerStandaloneBinDirs(baseDir, releases);
}

/** For an engine the app can install as its own build: the copy npm put in the app's folder (before that build existed)
 * ranks last, behind the person's PATH and the app's own build. */
export function standaloneEnginePath(path: string, baseDir = DATA_DIR): string {
  const npm = enginesBinDir(baseDir);
  const parts = path.split(delimiter);
  return parts.includes(npm) ? [...parts.filter((part) => part !== npm), npm].join(delimiter) : path;
}

/** The PATH such an engine's CLI is looked up on when it is spawned. Windows picks a spawn's program from the app's PATH
 * whatever the child's PATH says, so there it stays the app's. */
export function standaloneLookupPath(baseDir = DATA_DIR, path: string = augmentedPath()): string {
  return process.platform === "win32" ? path : standaloneEnginePath(path, baseDir);
}

/** A spawn environment for an engine with a standalone release: the npm folder last on its PATH, and the release's run
 * settings when its CLI is the app's own copy. */
export function applyStandaloneSpawnEnv(release: StandaloneRelease, env: Record<string, string | undefined>, cli: string, baseDir = DATA_DIR): void {
  const path = env.PATH ?? augmentedPath();
  env.PATH = standaloneEnginePath(path, baseDir);
  Object.assign(env, standaloneRunEnv(release, cli, baseDir, standaloneLookupPath(baseDir, path)));
}

export function npmPackageOf(install: EngineInstall | undefined): string | null {
  if (install?.npmPackage) return install.npmPackage;
  const line = install?.command?.linux ?? install?.command?.darwin ?? install?.command?.win32;
  const match = line ? /^npm install -g ((?:@[\w.-]+\/)?[\w.-]+)$/.exec(line.trim()) : null;
  return match ? match[1]! : null;
}

/** The npm CLI shipped in the app's resources (`resources/npm`): machines that never had Node.js can still install an
 * engine. Null in development and the npm package, where the person's own npm is the only one. The app's own paths are
 * read from this process even when a caller hands over an env with them stripped. */
export function bundledNpmCli(env: NodeJS.ProcessEnv = process.env): string | null {
  const resources = env.OMB_RESOURCES_PATH ?? process.env.OMB_RESOURCES_PATH;
  if (!resources) return null;
  const npmDir = join(resources, "npm");
  const cli = join(npmDir, "bin", "npm-cli.js");
  return existsSync(cli) && existsSync(join(npmDir, "node_modules")) ? cli : null;
}

/** The Electron executable, which runs as Plain Node under ELECTRON_RUN_AS_NODE. */
function appNode(env: NodeJS.ProcessEnv = process.env): string | null {
  const executable = env.OMB_ELECTRON_PATH ?? process.env.OMB_ELECTRON_PATH;
  return executable && existsSync(executable) ? executable : null;
}

export function nodeShimDir(baseDir = DATA_DIR): string {
  return join(baseDir, "tools", "node-bin");
}

/** Writes `node` (POSIX) or `node.cmd` (Windows) that starts the app's Electron as Node: npm's lifecycle scripts and
 * the installed CLIs' `#!/usr/bin/env node` ask for it by name. Null without a bundled npm. */
export function ensureNodeShim(baseDir = DATA_DIR, env: NodeJS.ProcessEnv = process.env): string | null {
  const executable = appNode(env);
  if (!bundledNpmCli(env) || !executable) return null;
  const dir = nodeShimDir(baseDir);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (process.platform === "win32") {
    const file = join(dir, "node.cmd");
    const body = `@setlocal\r\n@set "ELECTRON_RUN_AS_NODE=1"\r\n@"${executable}" %*\r\n`;
    if (!existsSync(file) || readFileSync(file, "utf8") !== body) writeFileSync(file, body);
  } else {
    const file = join(dir, "node");
    const body = `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec "${executable}" "$@"\n`;
    if (!existsSync(file) || readFileSync(file, "utf8") !== body) writeFileSync(file, body, { mode: 0o755 });
    chmodSync(file, 0o755);
  }
  return dir;
}

export function npmAvailable(): boolean {
  return findCliCandidates("npm").length > 0 || bundledNpmCli() !== null;
}

export type ServerInstall = NonNullable<EngineInstall["server"]>;

/** The vendor's own build when it has one for this platform (no Node.js needed), otherwise npm when npm is here. With a
 * standalone build, `package` says npm is here too, so the client can still offer the npm command for a terminal. */
export function serverInstallFor(install: EngineInstall | undefined, npmPresent: boolean = npmAvailable()): ServerInstall | null {
  if (!install || install.managed) return null;
  const asset = standaloneAssetFor(install.standalone);
  const pkg = npmPresent ? npmPackageOf(install) : null;
  if (install.standalone && asset) {
    return { standalone: { version: install.standalone.version, downloadBytes: asset.approxBytes }, ...(pkg ? { package: pkg } : {}) };
  }
  return pkg ? { package: pkg } : null;
}

interface InstallOptions {
  baseDir?: string;
  /** An exact version; npm's `latest` tag when omitted. */
  version?: string;
  cli?: string;
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
  path?: string;
  onProgress?: EngineInstallProgressReporter;
}

const running = new Map<string, Promise<void>>();

/** Install or update one npm engine. Concurrent clicks share one npm run. */
export function installNpmEngine(pkg: string, options: InstallOptions = {}): Promise<void> {
  options.onProgress?.({ phase: "queued", percent: 5 });
  return oneNpmRunPer(pkg, options.baseDir, () => installOnce(pkg, options));
}

/** Uninstall one npm engine from Lantera's managed prefix. Serialized on the same prefix queue as installs. */
export function uninstallNpmEngine(pkg: string, options: Pick<InstallOptions, "baseDir" | "cli" | "timeoutMs" | "env" | "path" | "onProgress"> = {}): Promise<void> {
  options.onProgress?.({ phase: "uninstalling", percent: 15 });
  return oneNpmRunPer(pkg, options.baseDir, () => uninstallOnce(pkg, options));
}

const prefixRuns = new Map<string, Promise<void>>();

/** One npm prefix at a time: npm reify prunes what a concurrent run in the same prefix just added, then skips the bin
 * shims whose target it pruned. */
export function queueNpmRun(baseDir: string, start: () => Promise<void>): Promise<void> {
  const prev = prefixRuns.get(baseDir) ?? Promise.resolve();
  const run = prev.then(start, start);
  const tail = run.then(() => {}, () => {});
  prefixRuns.set(baseDir, tail);
  void tail.then(() => {
    if (prefixRuns.get(baseDir) === tail) prefixRuns.delete(baseDir);
  });
  return run;
}

/** Installs and updates of one package in one prefix never overlap: a second caller joins the run in flight. */
export function oneNpmRunPer(pkg: string, baseDir: string | undefined, start: () => Promise<void>): Promise<void> {
  const key = `${baseDir ?? DATA_DIR} ${pkg}`;
  const existing = running.get(key);
  if (existing) return existing;
  const run = queueNpmRun(baseDir ?? DATA_DIR, start).finally(() => running.delete(key));
  running.set(key, run);
  return run;
}

export function npmRunning(pkg: string, baseDir = DATA_DIR): boolean {
  return running.has(`${baseDir} ${pkg}`);
}

/** npm's own HOME, config files and cache in the data folder, which no boxed bot can write. */
export function npmServerHome(baseDir = DATA_DIR): { home: string; userconfig: string; globalconfig: string; cache: string } {
  const home = join(baseDir, "tools", "npm-home");
  return { home, userconfig: join(home, ".npmrc"), globalconfig: join(home, "npmrc-global"), cache: join(home, "cache") };
}

/** Security: while the bot box is on (`boxed`), a boxed bot can write the server's HOME, so npm, the install scripts it
 * runs and the CLI checked after it never read a config, a cache or anything else from there: `script-shell`, a
 * registry or a cached package a bot left would otherwise run, or be installed, outside the box. */
export function npmEnvironment(base: NodeJS.ProcessEnv = process.env, path: string = augmentedPath(), boxed = botBox.enabled(), baseDir = DATA_DIR): NodeJS.ProcessEnv {
  const nodeShim = ensureNodeShim(baseDir, base);
  const env: NodeJS.ProcessEnv = { ...base };
  for (const name of Object.keys(env)) {
    if (
      (process.platform === "win32" && /^path$/i.test(name))
      || /^npm_config_(?:registry|update_notifier|fund|audit|bin_links|omit|ignore_scripts|prefix)$/i.test(name)
    ) {
      delete env[name];
    }
  }
  Object.assign(env, {
    PATH: nodeShim ? `${nodeShim}${delimiter}${path}` : path,
    NO_COLOR: "1",
    npm_config_registry: NPM_REGISTRY,
    npm_config_update_notifier: "false",
    npm_config_fund: "false",
    npm_config_audit: "false",
    npm_config_bin_links: "true",
  });
  // Workspace and provider credentials are not npm's to see: an install script runs vendor code.
  const record = env as Record<string, string | undefined>;
  stripWorkspaceCredentialEnv(record);
  for (const key of PROVIDER_CREDENTIAL_ENV) delete record[key];
  if (boxed) {
    const own = npmServerHome(baseDir);
    mkdirSync(own.cache, { recursive: true, mode: 0o700 });
    for (const name of Object.keys(env)) if (/^npm_config_(?:userconfig|globalconfig|cache|script_shell)$/i.test(name)) delete env[name];
    Object.assign(env, { HOME: own.home, npm_config_userconfig: own.userconfig, npm_config_globalconfig: own.globalconfig, npm_config_cache: own.cache });
  }
  return env;
}

/** npm 11 skips a dependency's install script unless the package is named here (Claude Code needs one), and Codex ships
 * its native binary as a platform optional dependency, which a user-level `omit=optional` must not drop. */
export function npmInstallArgs(prefix: string, pkg: string, version = "latest"): string[] {
  return ["install", "-g", "--prefix", prefix, "--loglevel=error", "--include=optional", `--allow-scripts=${pkg}`, `${pkg}@${version}`];
}

/** The version npm's `latest` tag names for `pkg` now. */
export async function npmLatestVersion(pkg: string, baseDir = DATA_DIR): Promise<string> {
  const prefix = enginesPrefix(baseDir);
  mkdirSync(prefix, { recursive: true });
  const result = await runNpm(["view", `${pkg}@latest`, "version", "--loglevel=error"], npmEnvironment(process.env, augmentedPath(), botBox.enabled(), baseDir), prefix, PROBE_TIMEOUT_MS * 2);
  const version = stripVTControlCharacters(result.output).split(/\r?\n/).map((line) => line.trim()).filter(Boolean).at(-1);
  if (result.code !== 0 || !version || !/^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(version)) {
    throw new Error(`npm could not look up the newest ${pkg}.${tail(result.output)}`);
  }
  return version;
}

async function installOnce(pkg: string, options: InstallOptions): Promise<void> {
  const prefix = enginesPrefix(options.baseDir);
  mkdirSync(prefix, { recursive: true });
  const env = npmEnvironment(options.env, options.path, botBox.enabled(), options.baseDir);
  const args = npmInstallArgs(prefix, pkg, options.version);
  const timeoutMs = options.timeoutMs ?? NPM_INSTALL_TIMEOUT_MS;
  const pkgDir = join(npmModulesIn(prefix), ...pkg.split("/"));
  const existedBefore = existsSync(pkgDir);
  options.onProgress?.({ phase: "downloading", percent: 12 });
  const stopTicker = startNpmProgressTicker(pkgDir, existedBefore, options.onProgress);
  try {
    await runInstall(pkg, args, env, prefix, timeoutMs);
  } finally {
    stopTicker();
  }
  options.onProgress?.({ phase: "verifying", percent: 86 });
  const binDir = enginesBinDir(options.baseDir);
  registerPathDir(binDir);
  // The CLI's `#!/usr/bin/env node` finds the app's Node even before the next boot registers the shim.
  const nodeShim = ensureNodeShim(options.baseDir, options.env);
  if (nodeShim) registerFallbackPathDir(nodeShim);
  orderImageEngines(options.baseDir ?? DATA_DIR);
  resetPathCache();
  if (!options.cli) {
    options.onProgress?.({ phase: "verifying", percent: 98 });
    return;
  }
  const inBinDir = (candidate: string) => sameDir(dirname(candidate), binDir);
  let installed = findCliCandidates(options.cli).find(inBinDir);
  if (!installed) {
    // npm calls a half-extracted tree up to date and skips shims whose target is missing; only a fresh extraction relinks them.
    options.onProgress?.({ phase: "extracting", percent: 88 });
    rmSync(pkgDir, { recursive: true, force: true });
    await runInstall(pkg, args, env, prefix, timeoutMs);
    resetPathCache();
    installed = findCliCandidates(options.cli).find(inBinDir);
  }
  if (!installed) {
    throw new Error(`${pkg} installed, but it did not provide a \`${options.cli}\` command. Check the package name in this engine's install descriptor.`);
  }
  // npm exits 0 even after dropping an optional dependency it failed to download, so prove the CLI starts; a second run fetches it.
  options.onProgress?.({ phase: "verifying", percent: 92 });
  let failure = await probeCli(installed, env);
  if (failure === null) {
    options.onProgress?.({ phase: "verifying", percent: 98 });
    return;
  }
  await runInstall(pkg, args, env, prefix, timeoutMs);
  failure = await probeCli(installed, env);
  if (failure === null) {
    options.onProgress?.({ phase: "verifying", percent: 98 });
    return;
  }
  throw new Error(`npm installed ${pkg}, but \`${options.cli}\` does not start: ${failure}\nnpm can leave out a platform package when its download fails, even after a retry. Check this server's network connection, then install again from Settings.`);
}

async function uninstallOnce(
  pkg: string,
  options: Pick<InstallOptions, "baseDir" | "cli" | "timeoutMs" | "env" | "path" | "onProgress">,
): Promise<void> {
  const prefix = enginesPrefix(options.baseDir);
  const pkgDir = join(npmModulesIn(prefix), ...pkg.split("/"));
  options.onProgress?.({ phase: "uninstalling", percent: 30 });
  if (existsSync(prefix)) {
    const env = npmEnvironment(options.env, options.path, botBox.enabled(), options.baseDir);
    const timeoutMs = options.timeoutMs ?? NPM_INSTALL_TIMEOUT_MS;
    const args = ["uninstall", "-g", "--prefix", prefix, "--loglevel=error", pkg];
    const result = await runNpm(args, env, prefix, timeoutMs);
    if (result.code !== 0 && existsSync(pkgDir)) {
      throw new Error(`npm could not uninstall ${pkg} on this server.${tail(result.output)}`);
    }
  }
  options.onProgress?.({ phase: "uninstalling", percent: 80 });
  if (existsSync(pkgDir)) rmSync(pkgDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 });
  if (options.cli && /^[a-z0-9][a-z0-9._-]{0,63}$/iu.test(options.cli)) {
    const binDir = enginesBinDir(options.baseDir);
    const shims = process.platform === "win32"
      ? [options.cli, `${options.cli}.cmd`, `${options.cli}.ps1`]
      : [options.cli];
    for (const shim of shims) {
      const target = join(binDir, shim);
      if (existsSync(target)) rmSync(target, { force: true, maxRetries: 4, retryDelay: 250 });
    }
  }
  resetPathCache();
  options.onProgress?.({ phase: "uninstalling", percent: 98 });
}

function startNpmProgressTicker(
  pkgDir: string,
  existedBefore: boolean,
  onProgress?: EngineInstallProgressReporter,
): () => void {
  if (!onProgress) return () => {};
  const startedAt = Date.now();
  const timer = setInterval(() => {
    const elapsed = Date.now() - startedAt;
    const extracted = !existedBefore && existsSync(pkgDir);
    if (extracted) {
      const percent = Math.min(84, Math.round(66 + 18 * (1 - Math.exp(-elapsed / 12_000))));
      onProgress({ phase: "extracting", percent });
    } else {
      const percent = Math.min(80, Math.round(12 + 68 * (1 - Math.exp(-elapsed / 18_000))));
      onProgress({ phase: percent >= 64 ? "extracting" : "downloading", percent });
    }
  }, 400);
  timer.unref?.();
  return () => clearInterval(timer);
}

async function runInstall(pkg: string, args: string[], env: NodeJS.ProcessEnv, prefix: string, timeoutMs: number): Promise<void> {
  const result = await runNpm(args, env, prefix, timeoutMs);
  if (result.code !== 0) {
    throw new Error(`npm could not install ${pkg} on this server.${tail(result.output)}`);
  }
}

/** A throwing Node launcher prints its source line first, so its `Error:` line is the one worth showing. */
function probeCli(cli: string, env: NodeJS.ProcessEnv): Promise<string | null> {
  const probeEnv: NodeJS.ProcessEnv = { ...env };
  if (process.platform === "win32") {
    for (const key of Object.keys(probeEnv)) if (/^path$/i.test(key)) delete probeEnv[key];
  }
  probeEnv.PATH = augmentedPath();
  return new Promise((resolveProbe) => {
    execCli(cli, ["--version"], { env: probeEnv, timeout: PROBE_TIMEOUT_MS, killSignal: "SIGKILL", maxBuffer: MAX_OUTPUT }, (error, stdout, stderr) => {
      if (!error) return resolveProbe(null);
      const lines = stripVTControlCharacters(`${stderr ?? ""}\n${stdout}`).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      const said = lines.find((line) => /^\w*Error: /.test(line)) ?? lines[0] ?? error.message;
      resolveProbe(said.slice(0, 400));
    });
  });
}

export function tail(output: string): string {
  const clean = stripVTControlCharacters(output).trim();
  if (!clean) return "";
  const lines = clean.split(/\r?\n/).filter((line) => line.trim()).slice(-6);
  return `\n${lines.join("\n").slice(-600)}`;
}

/** The npm to run: the app's own CLI on the app's Node, so an install needs no Node.js on the machine, else the
 * person's npm. */
export function npmProcess(args: string[], env: NodeJS.ProcessEnv = process.env): { command: string; argv: string[] } {
  const bundled = bundledNpmCli(env);
  const node = appNode(env);
  return bundled && node ? { command: node, argv: [bundled, ...args] } : { command: "npm", argv: args };
}

export function runNpm(args: string[], env: NodeJS.ProcessEnv, cwd: string, timeoutMs: number): Promise<{ code: number | null; output: string }> {
  return new Promise((resolveRun, rejectRun) => {
    const { command, argv } = npmProcess(args, env);
    const ownNpm = command !== "npm";
    // The embedded server runs inside utilityProcess without ELECTRON_RUN_AS_NODE, so spawning Electron
    // directly would hit the single-instance lock and exit 0 without running npm.
    const spawnEnv = ownNpm ? { ...env, ELECTRON_RUN_AS_NODE: "1" } : env;
    let child: ReturnType<typeof spawnCli>;
    try {
      child = spawnCli(command, argv, { env: spawnEnv, cwd, stdio: ["pipe", "pipe", "pipe"] });
    } catch {
      rejectRun(new Error(ownNpm
        ? "The app's own npm could not start. Reinstall Lantera, then try again."
        : "npm could not start on this server. Install Node.js with npm for the user running Lantera, then try again."));
      return;
    }
    child.stdin.end();
    let output = "";
    const receive = (chunk: Buffer) => {
      if (output.length < MAX_OUTPUT) output += chunk.toString("utf8").slice(0, MAX_OUTPUT - output.length);
    };
    child.stdout.on("data", receive);
    child.stderr.on("data", receive);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      void killCliTree(child).then((stopped) => {
        rejectRun(new Error(stopped
          ? "The install took too long and was stopped. Check the server's network connection and try again."
          : "The install took too long, but npm could not be confirmed stopped. Ask the server administrator to stop the install process before trying again."));
      });
    }, timeoutMs);
    timer.unref();
    child.once("error", (error: NodeJS.ErrnoException) => {
      if (timedOut) return;
      clearTimeout(timer);
      rejectRun(new Error(ownNpm
        ? "The app's own npm could not start. Reinstall Lantera, then try again."
        : error.code === "ENOENT"
          ? "npm is not installed on this server. Install Node.js with npm for the user running Lantera, then try again."
          : "npm could not start on this server. Check that Node.js is installed for the user running Lantera."));
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      if (timedOut) return;
      resolveRun({ code, output });
    });
  });
}
