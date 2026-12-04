// Inspects 节点小宝 (JDXB / iepose) installation, running state, and virtual network interfaces without launching or
// mutating the app. Also validates a user-supplied virtual IP or 节点小宝 HTTPS tunnel origin.
import { execFile } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

import { allLocalPrivateAddresses, jdxbInterfaceAddresses, parseJdxbAddress } from "./private-network.mjs";

const JDXB_ADMIN_PORT = 9118;
const JDXB_PROCESS_PATTERN = /节点小宝|owjdxb|jdxb|iepose|nodesmall/i;

export const JDXB_CLI_PATHS = Object.freeze([
  "/opt/homebrew/bin/owjdxb",
  "/usr/local/bin/owjdxb",
  "/usr/bin/owjdxb",
  "/usr/sbin/owjdxb",
  "/opt/owjdxb/owjdxb",
  "/usr/local/jdxb/owjdxb",
  "/usr/local/bin/jdxb",
  "/usr/bin/jdxb",
  "owjdxb",
  "jdxb",
]);

function macAppPaths(home) {
  const names = [
    "节点小宝.app",
    "节点小宝-远程助手.app",
    "JDXB.app",
    "NodeSmall.app",
    "iepose.app",
  ];
  return [
    ...names.map((name) => path.join("/Applications", name)),
    ...names.map((name) => path.join(home, "Applications", name)),
  ];
}

function windowsAppPaths(env, home) {
  const localAppData = env.LOCALAPPDATA || path.join(home, "AppData", "Local");
  const programFiles = env.ProgramFiles || "C:\\Program Files";
  const programFilesX86 = env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  return [
    path.join(localAppData, "Programs", "节点小宝"),
    path.join(localAppData, "Programs", "jdxb"),
    path.join(localAppData, "节点小宝"),
    path.join(programFiles, "节点小宝"),
    path.join(programFilesX86, "节点小宝"),
    path.join(programFiles, "jdxb"),
    path.join(programFiles, "owjdxb", "owjdxb.exe"),
  ];
}

const onPath = (name, env) =>
  (env.PATH ?? "").split(path.delimiter).filter(Boolean).some((dir) => fs.existsSync(path.join(dir, name)));

/** File-only check: nothing is executed or opened. */
export function jdxbInstall({ exists = fs.existsSync, env = process.env, home = os.homedir(), platform = process.platform } = {}) {
  const cliNames = platform === "win32" ? ["owjdxb.exe", "jdxb.exe"] : ["owjdxb", "jdxb"];
  if (JDXB_CLI_PATHS.some((candidate) => (candidate === "owjdxb" || candidate === "jdxb" ? cliNames.some((bin) => onPath(bin, env)) : exists(candidate)))) {
    return "cli";
  }
  if (platform === "darwin" && macAppPaths(home).some((appPath) => exists(appPath))) return "app";
  if (platform === "win32" && windowsAppPaths(env, home).some((appPath) => exists(appPath))) return "app";
  return "none";
}

function defaultProcessRunning(platform = process.platform) {
  return new Promise((resolve) => {
    const [file, args] = platform === "win32"
      ? ["tasklist", ["/NH", "/FO", "CSV"]]
      : ["ps", ["-ax", "-o", "comm="]];
    execFile(file, args, { timeout: 2_500, killSignal: "SIGKILL", maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (error, stdout) => {
      if (error) return resolve(false);
      resolve(JDXB_PROCESS_PATTERN.test(String(stdout ?? "")));
    });
  });
}

function defaultAdminPortOpen(port = JDXB_ADMIN_PORT) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: "127.0.0.1", port });
    const done = (open) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(250);
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
  });
}

/**
 * Checks 节点小宝 availability and resolves this computer's reachable private-network address:
 * - `ready`: an explicit/unique virtual IP or validated user-configured IP / HTTPS tunnel address is ready.
 * - `not-installed`: 节点小宝 is not found on this machine and no manual address is saved.
 * - `not-running`: 节点小宝 is installed, not running, and no active virtual IP or manual tunnel is present.
 * - `needs-address`: 节点小宝 is running, or a saved IP is no longer on this computer's interfaces — pick from
 *   detected candidates or enter the 节点小宝 virtual IP / HTTPS tunnel URL manually.
 */
export async function checkJdxb({
  savedAddress = null,
  install = () => jdxbInstall(),
  isRunning = () => defaultProcessRunning(),
  isAdminPortOpen = () => defaultAdminPortOpen(),
  interfaces = () => os.networkInterfaces(),
} = {}) {
  const ifaces = interfaces();
  const { explicit, tunnel, lan } = jdxbInterfaceAddresses(ifaces);
  const candidates = [...explicit, ...tunnel.filter((address) => !explicit.includes(address))];
  const localAll = allLocalPrivateAddresses(ifaces);
  const parsed = savedAddress ? parseJdxbAddress(savedAddress) : null;

  if (parsed?.kind === "https") {
    return {
      state: "ready",
      address: parsed.origin,
      https: true,
      addresses: [],
      candidates,
      lanCandidates: lan,
      manual: true,
    };
  }

  if (parsed?.kind === "ip") {
    if (localAll.includes(parsed.host)) {
      return {
        state: "ready",
        address: parsed.host,
        https: false,
        addresses: [parsed.host],
        candidates,
        lanCandidates: lan,
        manual: true,
      };
    }
    const foundInstall = install();
    const adminOpen = explicit.length === 0 ? await isAdminPortOpen() : false;
    const running = explicit.length > 0 || adminOpen || await isRunning();
    const installed = foundInstall !== "none" || running;
    return {
      state: !installed ? "not-installed" : !running ? "not-running" : "needs-address",
      address: parsed.host,
      https: false,
      addresses: [],
      candidates,
      lanCandidates: lan,
      manual: true,
    };
  }

  if (explicit.length > 0) {
    return {
      state: "ready",
      address: explicit[0],
      https: false,
      addresses: explicit,
      candidates,
      lanCandidates: lan,
      manual: false,
    };
  }

  const foundInstall = install();
  const adminOpen = await isAdminPortOpen();
  const running = adminOpen || await isRunning();
  const installed = foundInstall !== "none" || running;

  if (!installed) {
    return {
      state: "not-installed",
      address: null,
      https: false,
      addresses: [],
      candidates,
      lanCandidates: lan,
      manual: false,
    };
  }
  if (!running) {
    return {
      state: "not-running",
      address: null,
      https: false,
      addresses: [],
      candidates,
      lanCandidates: lan,
      manual: false,
    };
  }
  if (tunnel.length === 1) {
    return {
      state: "ready",
      address: tunnel[0],
      https: false,
      addresses: tunnel,
      candidates,
      lanCandidates: lan,
      manual: false,
    };
  }
  return {
    state: "needs-address",
    address: null,
    https: false,
    addresses: [],
    candidates,
    lanCandidates: lan,
    manual: false,
  };
}
