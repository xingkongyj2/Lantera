import { createHash } from "node:crypto";
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StandaloneRelease } from "./contracts.ts";
import { bundledNpmCli, enginesBinDir, enginesPrefix, ensureNodeShim, installNpmEngine, nodeShimDir, npmCopyVersion, npmEnvironment, npmModulesIn, npmPackageOf, npmProcess, registerEnginesBinDir, serverInstallFor, standaloneEnginePath, uninstallNpmEngine } from "./engine-install.ts";
import { standaloneEngineDir, standalonePlatformKey } from "./engine-standalone.ts";
import { sweepNpmLeftovers } from "./engine-npm-update.ts";
import { augmentedPath, findCliCandidates, registerPathDir, resetPathCacheForTests } from "./env-path.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import * as procs from "./procs.ts";

// A stand-in npm: records its arguments, honours --prefix, and behaves per
// FAKE_NPM_MODE. Nothing reaches a registry or the network.
// CommonJS on purpose: an extensionless shebang script parses as CJS, which
// skips the ESM-detection reparse and lets the stubborn-mode trap below arm
// itself before anything slower (requires, log writes) can delay boot.
const FAKE_NPM = `#!/usr/bin/env node
if (process.env.FAKE_NPM_MODE === 'stubborn') process.on('SIGTERM', () => {});
const { appendFileSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const args = process.argv.slice(2);
const mode = process.env.FAKE_NPM_MODE || 'ok';
appendFileSync(process.env.FAKE_NPM_LOG, JSON.stringify({ args, cwd: process.cwd(), secret: process.env.XAI_API_KEY ?? null, provider: process.env.ANTHROPIC_API_KEY ?? null, registry: process.env.npm_config_registry ?? null }) + '\\n');
const trace = (phase) => { if (process.env.FAKE_NPM_TRACE) appendFileSync(process.env.FAKE_NPM_TRACE, JSON.stringify({ phase, pkg: args[args.length - 1] }) + '\\n'); };
trace('start');
if (mode === 'fail') { console.error('npm ERR! code E404\\nnpm ERR! 404 Not Found - registry-token-fixture'); process.exit(1); }
if (mode === 'hang' || mode === 'stubborn') { setInterval(() => {}, 1000); }
else {
  const prefix = args[args.indexOf('--prefix') + 1];
  // Like a broken npm install: exit 0 having dropped the platform package, so the
  // launcher is there but cannot start. 'broken-once' does it on run one only.
  const runs = readFileSync(process.env.FAKE_NPM_LOG, 'utf8').trim().split('\\n').length;
  const broken = mode === 'broken' || (mode === 'broken-once' && runs === 1);
  const noBin = mode === 'no-bin' || (mode === 'no-bin-once' && runs === 1);
  if (!noBin && process.platform === 'win32') {
    writeFileSync(join(prefix, 'fakebin.js'), broken ? "throw new Error('Missing optional dependency fake-engine-platform.');\\n" : "console.log('fixture');\\n");
    writeFileSync(join(prefix, 'fakebin.cmd'), '@echo off\\r\\nnode "%~dp0\\\\fakebin.js" %*\\r\\n');
  } else if (!noBin) {
    mkdirSync(join(prefix, 'bin'), { recursive: true });
    writeFileSync(join(prefix, 'bin', 'fakebin'), broken
      ? '#!/bin/sh\\necho "fakebin.js:1" >&2\\necho "Error: Missing optional dependency fake-engine-platform." >&2\\nexit 1\\n'
      : '#!/bin/sh\\necho fixture\\n', { mode: 0o755 });
  }
  if (mode === 'slow') setTimeout(() => { trace('end'); process.exit(0); }, 300); else { trace('end'); process.exit(0); }
}
`;

/** Put the stand-in npm in `dir`: a shebang script, or on Windows the
 * `.cmd` shim npm itself would write, which spawnCli resolves to Node. */
function writeFakeNpm(dir: string): void {
  if (process.platform === "win32") {
    writeFileSync(join(dir, "npm.js"), FAKE_NPM);
    writeFileSync(join(dir, "npm.cmd"), '@echo off\r\nnode "%~dp0\\npm.js" %*\r\n');
    return;
  }
  writeFileSync(join(dir, "npm"), FAKE_NPM, { mode: 0o755 });
  chmodSync(join(dir, "npm"), 0o755);
}

/** A scratch data dir and a PATH holding only the stand-in npm. */
function useFakeNpm() {
  const ctx = { scratch: "", binDir: "", base: "" };
  let originalPath: string | undefined;
  beforeEach(() => {
    ctx.scratch = mkdtempSync(join(tmpdir(), "omb-engine-install-"));
    ctx.binDir = join(ctx.scratch, "fake-path");
    ctx.base = join(ctx.scratch, "data");
    mkdirSync(ctx.binDir);
    if (process.platform !== "win32") symlinkSync(process.execPath, join(ctx.binDir, "node"));
    writeFakeNpm(ctx.binDir);
    originalPath = process.env.PATH;
    process.env.PATH = ctx.binDir;
    process.env.FAKE_NPM_LOG = join(ctx.scratch, "calls.jsonl");
    delete process.env.FAKE_NPM_MODE;
    resetPathCacheForTests();
  });
  afterEach(async () => {
    process.env.PATH = originalPath;
    delete process.env.FAKE_NPM_LOG;
    delete process.env.FAKE_NPM_MODE;
    resetPathCacheForTests();
    await removeTempDir(ctx.scratch);
  });
  const calls = () => readFileSync(join(ctx.scratch, "calls.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line) as { args: string[]; cwd: string; secret: string | null; provider: string | null; registry: string | null });
  return { ctx, calls };
}

describe("npm package detection", () => {
  it("reads only a plain npm one-liner", () => {
    expect(npmPackageOf({ command: { linux: "npm install -g @anthropic-ai/claude-code" } })).toBe("@anthropic-ai/claude-code");
    expect(npmPackageOf({ command: { darwin: "npm install -g mmx-cli" } })).toBe("mmx-cli");
    expect(npmPackageOf({ command: { linux: "curl -fsSL https://x.ai/cli/install.sh | bash" } })).toBeNull();
    expect(npmPackageOf({ command: { linux: "npm install -g codex; rm -rf /" } })).toBeNull();
    expect(npmPackageOf({ command: { linux: "npm install -g ../evil" } })).toBeNull();
    expect(npmPackageOf(undefined)).toBeNull();
  });

  it("lays the prefix out per platform", () => {
    expect(enginesBinDir("/data", "linux")).toBe(join("/data", "tools", "npm", "bin"));
    expect(enginesBinDir("/data", "win32")).toBe(enginesPrefix("/data"));
  });
});

describe("checking the installed command starts", () => {
  const { ctx, calls } = useFakeNpm();

  it("installs again when npm left a command that does not start", async () => {
    process.env.FAKE_NPM_MODE = "broken-once";
    await installNpmEngine("fake-engine", { baseDir: ctx.base, cli: "fakebin" });
    expect(calls()).toHaveLength(2);
    for (const call of calls()) expect(call.args).toContain("--include=optional");
  });

  it("re-extracts a package whose bin shims a pruned install left missing", async () => {
    process.env.FAKE_NPM_MODE = "no-bin-once";
    await installNpmEngine("fake-engine", { baseDir: ctx.base, cli: "fakebin" });
    expect(calls()).toHaveLength(2);
  });

  it("reports a command that still does not start, in its own words", async () => {
    process.env.FAKE_NPM_MODE = "broken";
    const failure = await installNpmEngine("fake-engine", { baseDir: ctx.base, cli: "fakebin" }).catch((error: Error) => error.message);
    expect(failure).toContain("`fakebin` does not start: Error: Missing optional dependency fake-engine-platform.");
    expect(failure).toContain("install again from Settings");
    expect(calls()).toHaveLength(2);
  });
});

describe("installing two engines at once", () => {
  const { ctx, calls } = useFakeNpm();

  it("queues different packages in one prefix so one npm run never reifies over another", async () => {
    const traceFile = join(ctx.scratch, "trace.jsonl");
    process.env.FAKE_NPM_MODE = "slow";
    process.env.FAKE_NPM_TRACE = traceFile;
    try {
      await Promise.all([
        installNpmEngine("fake-a", { baseDir: ctx.base }),
        installNpmEngine("fake-b", { baseDir: ctx.base }),
      ]);
    } finally {
      delete process.env.FAKE_NPM_TRACE;
    }
    const phases = readFileSync(traceFile, "utf8").trim().split("\n").map((line) => (JSON.parse(line) as { phase: string }).phase);
    expect(phases).toEqual(["start", "end", "start", "end"]);
    expect(calls()).toHaveLength(2);
  });

  it("holds a leftover sweep until an install in the same prefix finishes", async () => {
    const leftover = join(ctx.base, "tools", ".npm-staging-leftover");
    mkdirSync(leftover, { recursive: true });
    process.env.FAKE_NPM_MODE = "slow";
    const install = installNpmEngine("fake-engine", { baseDir: ctx.base });
    const sweep = sweepNpmLeftovers(ctx.base);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(existsSync(leftover)).toBe(true);
    await Promise.all([install, sweep]);
    expect(existsSync(leftover)).toBe(false);
  });
});

describe.skipIf(process.platform === "win32")("installing with npm", () => {
  const { ctx, calls } = useFakeNpm();

  it("installs into the app's prefix with a fixed argument list and no workspace credentials", async () => {
    expect(serverInstallFor({ command: { linux: "npm install -g fake-engine" } })).toEqual({ package: "fake-engine" });
    registerPathDir(enginesBinDir(ctx.base));
    await installNpmEngine("fake-engine", { baseDir: ctx.base, cli: "fakebin", env: { ...process.env, XAI_API_KEY: "workspace-secret", ANTHROPIC_API_KEY: "provider-secret", npm_config_registry: "https://registry.npmjs.org" } });
    expect(calls()).toHaveLength(1);
    expect(calls()[0]!.args).toEqual(["install", "-g", "--prefix", enginesPrefix(ctx.base), "--loglevel=error", "--include=optional", "--allow-scripts=fake-engine", "fake-engine@latest"]);
    // The mirror wins over whatever registry the person's environment or .npmrc names.
    expect(calls()[0]!.registry).toBe("https://registry.npmmirror.com");
    // The child reports its cwd resolved; macOS puts the temp dir under /private.
    expect(realpathSync(calls()[0]!.cwd)).toBe(realpathSync(enginesPrefix(ctx.base)));
    expect(calls()[0]!.secret).toBeNull();
    expect(calls()[0]!.provider).toBeNull();
    expect(realpathSync(findCliCandidates("fakebin")[0]!)).toBe(realpathSync(join(enginesBinDir(ctx.base), "fakebin")));
    expect(augmentedPath().split(delimiter)[0]).toBe(enginesBinDir(ctx.base));
  });

  it("installs with the app's own npm when the machine has none", async () => {
    const resources = join(ctx.scratch, "resources");
    const cli = join(resources, "npm", "bin", "npm-cli.js");
    mkdirSync(dirname(cli), { recursive: true });
    mkdirSync(join(resources, "npm", "node_modules"), { recursive: true });
    writeFileSync(cli, FAKE_NPM);
    const ran = join(ctx.scratch, "app-node-ran");
    const electron = join(ctx.scratch, "electron-node");
    // Mirrors Electron's single-instance lock: without ELECTRON_RUN_AS_NODE=1, spawning the app binary exits 0 without running npm.
    writeFileSync(electron, `#!/bin/sh\nif [ "$ELECTRON_RUN_AS_NODE" != "1" ]; then exit 0; fi\necho ran > "${ran}"\nexec "${process.execPath}" "$@"\n`, { mode: 0o755 });
    process.env.OMB_RESOURCES_PATH = resources;
    process.env.OMB_ELECTRON_PATH = electron;
    try {
      await installNpmEngine("fake-engine", { baseDir: ctx.base, cli: "fakebin" });
    } finally {
      delete process.env.OMB_RESOURCES_PATH;
      delete process.env.OMB_ELECTRON_PATH;
    }
    expect(existsSync(ran)).toBe(true);
    expect(calls()).toHaveLength(1);
    expect(existsSync(join(nodeShimDir(ctx.base), "node"))).toBe(true);
  });

  it("coalesces concurrent clicks into one npm run", async () => {
    process.env.FAKE_NPM_MODE = "slow";
    await Promise.all([installNpmEngine("fake-engine", { baseDir: ctx.base }), installNpmEngine("fake-engine", { baseDir: ctx.base })]);
    expect(calls()).toHaveLength(1);
  });

  it("reports a failed install with npm's last lines, and a package that provides no command", async () => {
    process.env.FAKE_NPM_MODE = "fail";
    const failure = await installNpmEngine("fake-engine", { baseDir: ctx.base }).catch((error: Error) => error.message);
    expect(failure).toContain("could not install fake-engine");
    expect(failure).toContain("404 Not Found");
    process.env.FAKE_NPM_MODE = "no-bin";
    await expect(installNpmEngine("fake-engine", { baseDir: ctx.base, cli: "fakebin" })).rejects.toThrow("did not provide a `fakebin` command");
  });

  it("stops an install that hangs", async () => {
    process.env.FAKE_NPM_MODE = "hang";
    await expect(installNpmEngine("fake-engine", { baseDir: ctx.base, timeoutMs: 300 })).rejects.toThrow("took too long");
  });

  it("force-stops an install that ignores TERM", async () => {
    process.env.FAKE_NPM_MODE = "stubborn";
    const stopped = vi.spyOn(procs, "killCliTree");
    try {
      // Enough headroom for the fixture's Node boot under load, so TERM
      // arrives after the trap above is armed and only KILL can finish it.
      await expect(installNpmEngine("fake-engine", { baseDir: ctx.base, timeoutMs: 5000 })).rejects.toThrow("took too long and was stopped");
      expect(stopped.mock.calls[0]![0].signalCode).toBe("SIGKILL");
    } finally {
      stopped.mockRestore();
    }
  }, 20_000);

  it("reports an uncertain stop without waiting forever for npm close", async () => {
    process.env.FAKE_NPM_MODE = "hang";
    const kill = procs.killCliTree;
    const stopped = vi.spyOn(procs, "killCliTree").mockResolvedValue(false);
    try {
      await expect(installNpmEngine("fake-engine", { baseDir: ctx.base, timeoutMs: 300 })).rejects.toThrow("could not be confirmed stopped");
      expect(stopped.mock.calls[0]![0].exitCode).toBeNull();
      expect(stopped.mock.calls[0]![0].signalCode).toBeNull();
    } finally {
      const children = stopped.mock.calls.map(([child]) => child);
      stopped.mockRestore();
      await Promise.all(children.map((child) => kill(child, 0)));
    }
  });

  it("says plainly when npm is missing", async () => {
    // The PATH scan also looks in standard install locations, which a test
    // cannot empty, so absence is injected at both call sites.
    expect(serverInstallFor({ command: { linux: "npm install -g fake-engine" } }, false)).toBeNull();
    mkdirSync(join(ctx.scratch, "empty"));
    await expect(installNpmEngine("fake-engine", { baseDir: ctx.base, path: join(ctx.scratch, "empty") })).rejects.toThrow("npm is not installed");
  });
});

describe("which installer Settings offers", () => {
  const npm = { linux: "npm install -g fake-engine", darwin: "npm install -g fake-engine", win32: "npm install -g fake-engine" };
  const release = (platform: string): StandaloneRelease => ({
    name: "Fake Engine",
    engine: "fake-engine",
    version: "2.0.0",
    hosts: ["downloads.example.test"],
    assets: { [platform]: { url: "https://downloads.example.test/fake", sha256: "a".repeat(64), executableSha256: "b".repeat(64), archive: "raw", executable: "fake-engine", approxBytes: 70_000_000 } },
  });

  it("offers the vendor's own build first, and names the npm package only when npm is here", () => {
    const here = release(standalonePlatformKey());
    expect(serverInstallFor({ command: npm, needsNode: true, standalone: here }, false)).toEqual({ standalone: { version: "2.0.0", downloadBytes: 70_000_000 } });
    expect(serverInstallFor({ command: npm, needsNode: true, standalone: here }, true)).toEqual({ standalone: { version: "2.0.0", downloadBytes: 70_000_000 }, package: "fake-engine" });
  });

  it("falls back to npm only when the vendor has no build for this platform", () => {
    const elsewhere = release("plan9-x64");
    expect(serverInstallFor({ command: npm, standalone: elsewhere }, true)).toEqual({ package: "fake-engine" });
    expect(serverInstallFor({ command: npm, standalone: elsewhere }, false)).toBeNull();
  });

  it("leaves a managed engine to its own installer", () => {
    expect(serverInstallFor({ standalone: release(standalonePlatformKey()), managed: { label: "Install", downloadBytes: 1 } }, true)).toBeNull();
  });
});

describe.skipIf(process.platform === "win32")("app-installed engines on PATH at start-up", () => {
  let scratch = "";
  afterEach(async () => {
    resetPathCacheForTests();
    await removeTempDir(scratch);
  });

  it("puts the app's npm folder first and a checked standalone build last, behind the person's own PATH", () => {
    scratch = mkdtempSync(join(tmpdir(), "omb-engine-boot-"));
    const base = join(scratch, "data");
    const engine = standaloneEngineDir("fake-engine", base);
    const program = "#!/bin/sh\necho 2.0.0\n";
    const programSha = createHash("sha256").update(program).digest("hex");
    mkdirSync(join(engine, "2.0.0"), { recursive: true });
    mkdirSync(join(engine, "bin"));
    writeFileSync(join(engine, "2.0.0", "fake-engine"), program, { mode: 0o755 });
    linkSync(join(engine, "2.0.0", "fake-engine"), join(engine, "bin", "fake-engine"));
    writeFileSync(join(engine, "2.0.0", ".standalone-install.json"), JSON.stringify({ engine: "fake-engine", version: "2.0.0", sha256: "a".repeat(64), executable: "fake-engine", executableSha256: programSha, installedAt: 1 }));
    writeFileSync(join(engine, "current.json"), JSON.stringify({ version: "2.0.0", executable: "fake-engine", sha256: "a".repeat(64), executableSha256: programSha }));
    mkdirSync(enginesBinDir(base), { recursive: true });
    resetPathCacheForTests();
    const release: StandaloneRelease = {
      name: "Fake Engine", engine: "fake-engine", version: "2.0.0", hosts: [],
      assets: { [standalonePlatformKey()]: { url: "https://downloads.example.test/fake", sha256: "a".repeat(64), executableSha256: programSha, archive: "raw", executable: "fake-engine", approxBytes: 1 } },
    };
    registerEnginesBinDir(base, [release]);
    const path = augmentedPath().split(delimiter);
    expect(path[0]).toBe(enginesBinDir(base));
    expect(path.at(-1)).toBe(join(engine, "bin"));
  });
});

describe("the npm the app ships", () => {
  let scratch = "";
  beforeEach(() => { scratch = mkdtempSync(join(tmpdir(), "omb-bundled-npm-")); });
  afterEach(async () => {
    delete process.env.OMB_RESOURCES_PATH;
    delete process.env.OMB_ELECTRON_PATH;
    resetPathCacheForTests();
    await removeTempDir(scratch);
  });
  const resources = () => join(scratch, "resources");
  const stage = (withModules = true) => {
    const cli = join(resources(), "npm", "bin", "npm-cli.js");
    mkdirSync(dirname(cli), { recursive: true });
    if (withModules) mkdirSync(join(resources(), "npm", "node_modules"), { recursive: true });
    writeFileSync(cli, "");
    const electron = join(scratch, "electron");
    writeFileSync(electron, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    return { cli, electron };
  };

  it("finds it in the app's resources, and only when its bundled node_modules are intact", () => {
    expect(bundledNpmCli({})).toBeNull();
    expect(bundledNpmCli({ OMB_RESOURCES_PATH: resources() })).toBeNull();
    stage(false);
    expect(bundledNpmCli({ OMB_RESOURCES_PATH: resources() })).toBeNull();
    const { cli } = stage(true);
    expect(bundledNpmCli({ OMB_RESOURCES_PATH: resources() })).toBe(cli);
  });

  it("still finds the app's npm when a caller hands over an env with its own paths stripped", () => {
    const { cli } = stage();
    process.env.OMB_RESOURCES_PATH = resources();
    try {
      expect(bundledNpmCli({ PATH: "/usr/bin" })).toBe(cli);
    } finally {
      delete process.env.OMB_RESOURCES_PATH;
    }
  });

  it("runs that npm on the app's Electron as Node", () => {
    expect(npmProcess(["install"], {})).toEqual({ command: "npm", argv: ["install"] });
    const { cli, electron } = stage();
    expect(npmProcess(["install"], { OMB_RESOURCES_PATH: resources(), OMB_ELECTRON_PATH: electron }))
      .toEqual({ command: electron, argv: [cli, "install"] });
  });

  it("writes the node its lifecycle scripts and the installed CLIs call", () => {
    const base = join(scratch, "data");
    const { electron } = stage();
    expect(ensureNodeShim(base, { OMB_RESOURCES_PATH: resources() })).toBeNull();
    const dir = ensureNodeShim(base, { OMB_RESOURCES_PATH: resources(), OMB_ELECTRON_PATH: electron });
    expect(dir).toBe(nodeShimDir(base));
    const body = readFileSync(join(dir!, process.platform === "win32" ? "node.cmd" : "node"), "utf8");
    expect(body).toContain("ELECTRON_RUN_AS_NODE=1");
    expect(body).toContain(electron);
  });

  it("clears Windows Path and NPM_CONFIG_* case-colliding overrides in npmEnvironment", () => {
    const realPlatform = process.platform;
    const base = join(scratch, "data");
    const { electron } = stage();
    try {
      Object.defineProperty(process, "platform", { value: "win32", configurable: true });
      const env = npmEnvironment(
        {
          Path: "C:\\old-node",
          NPM_CONFIG_REGISTRY: "https://registry.npmjs.org",
          NPM_CONFIG_BIN_LINKS: "false",
          NPM_CONFIG_OMIT: "optional",
          NPM_CONFIG_PREFIX: "C:\\wrong-prefix",
          OMB_RESOURCES_PATH: resources(),
          OMB_ELECTRON_PATH: electron,
        },
        "C:\\Windows\\System32",
        false,
        base,
      );
      expect(env).not.toHaveProperty("Path");
      expect(env).not.toHaveProperty("NPM_CONFIG_REGISTRY");
      expect(env).not.toHaveProperty("NPM_CONFIG_BIN_LINKS");
      expect(env).not.toHaveProperty("NPM_CONFIG_OMIT");
      expect(env).not.toHaveProperty("NPM_CONFIG_PREFIX");
      expect(env.PATH?.startsWith(`${nodeShimDir(base)}${delimiter}`)).toBe(true);
      expect(env.npm_config_registry).toBe("https://registry.npmmirror.com");
      expect(env.npm_config_bin_links).toBe("true");
      const cmdBody = readFileSync(join(nodeShimDir(base), "node.cmd"), "utf8");
      expect(cmdBody).toContain("@setlocal");
      expect(cmdBody).toContain('ELECTRON_RUN_AS_NODE=1');
    } finally {
      Object.defineProperty(process, "platform", { value: realPlatform, configurable: true });
    }
  });
});

describe("PATH for an engine the app can install itself", () => {
  it("ranks the app's npm folder last, behind the person's PATH and the app's standalone copy", () => {
    const npm = enginesBinDir("/data");
    const path = [npm, "/home/ada/.local/bin", "/usr/bin", "/data/tools/standalone/opencode/bin"].join(delimiter);
    expect(standaloneEnginePath(path, "/data").split(delimiter)).toEqual(["/home/ada/.local/bin", "/usr/bin", "/data/tools/standalone/opencode/bin", npm]);
    expect(standaloneEnginePath(["/usr/bin", "/bin"].join(delimiter), "/data")).toBe(["/usr/bin", "/bin"].join(delimiter));
  });
});

describe.skipIf(process.platform === "win32")("progress reporting and uninstalling an app-installed npm CLI", () => {
  const { ctx, calls } = useFakeNpm();

  it("emits ordered progress phases during install and removes the package on uninstall", async () => {
    const phases: Array<{ phase: string; percent: number }> = [];
    await installNpmEngine("fake-engine", {
      baseDir: ctx.base,
      cli: "fakebin",
      onProgress: (progress) => phases.push(progress),
    });
    expect(phases.map((item) => item.phase)).toContain("queued");
    expect(phases.map((item) => item.phase)).toContain("downloading");
    expect(phases.map((item) => item.phase)).toContain("verifying");

    const pkgDir = join(npmModulesIn(enginesPrefix(ctx.base)), "fake-engine");
    mkdirSync(pkgDir, { recursive: true });
    writeFileSync(join(pkgDir, "package.json"), JSON.stringify({ name: "fake-engine", version: "1.2.3" }));
    expect(npmCopyVersion("fake-engine", ctx.base)).toBe("1.2.3");

    const uninstallPhases: Array<{ phase: string; percent: number }> = [];
    await uninstallNpmEngine("fake-engine", {
      baseDir: ctx.base,
      onProgress: (progress) => uninstallPhases.push(progress),
    });
    expect(calls().at(-1)!.args).toEqual(["uninstall", "-g", "--prefix", enginesPrefix(ctx.base), "--loglevel=error", "fake-engine"]);
    expect(existsSync(pkgDir)).toBe(false);
    expect(npmCopyVersion("fake-engine", ctx.base)).toBeNull();
    expect(uninstallPhases.some((item) => item.phase === "uninstalling")).toBe(true);
  });
});
