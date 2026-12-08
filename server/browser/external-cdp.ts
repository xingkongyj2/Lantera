import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { createConnection } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";

import { clearSingleton, staleSingletonLock } from "./chrome/processes.ts";
import { isValidCdpTarget, type ExternalBrowserProfileMode } from "./config.ts";

export type ExternalBrowserSource = "dedicated" | "cdp-url" | "port-9222" | "port-9229" | "devtools-active-port";

export type ExternalBrowserReasonCode = "configured_unreachable" | "remote_debugging_off" | "not_running" | "no_browser_found";

export interface ExternalProfileImportMeta {
  sourceBrowser: string;
  importedAt: string;
  profiles: string[];
  copiedFiles: number;
  copiedBytes: number;
}

export interface ExternalBrowserProbe {
  available: boolean;
  source?: ExternalBrowserSource;
  browser?: string;
  endpoint?: string;
  /** Internal CDP browser WebSocket URL for attaching; stripped before returning to API clients. */
  wsUrl?: string;
  /** True when Chrome's `chrome://inspect/#remote-debugging` approval prompt is shown on first attach. */
  needsApproval?: boolean;
  /** True when Lantera manages a dedicated zero-popup external Chrome profile (`--user-data-dir`). */
  dedicatedProfile?: boolean;
  /** Persistent user-data-dir path for dedicated external browser mode. */
  profileDir?: string;
  /** Metadata about the last full profile import from the user's default browser, if any. */
  importedFrom?: ExternalProfileImportMeta;
  /** True when a local browser's `Local State` already has remote debugging enabled (`devtools.remote_debugging.user-enabled`). */
  remoteDebuggingEnabled?: boolean;
  /** True when the browser is exited right now and Lantera can auto-launch it. */
  canAutoLaunch?: boolean;
  /** Executable label that will be launched automatically if the browser is closed. */
  launchableBrowser?: string;
  reasonCode?: ExternalBrowserReasonCode;
  installedBrowsers?: string[];
  checkedEndpoint?: string;
  detail?: string;
}

export type PublicExternalBrowserProbe = Omit<ExternalBrowserProbe, "wsUrl" | "profileDir">;

export interface HttpVersionProbeResult {
  kind: "json";
  browser: string;
  wsUrl: string;
}

/** Chrome 144–158 `chrome://inspect/#remote-debugging` runs a WebSocket-only server that returns HTTP 404 on `/json/version` and accepts `ws://<host>:<port>/devtools/browser`. */
export interface HttpWsOnlyProbeResult {
  kind: "ws-only-404";
}

export type HttpCdpProbeResult = HttpVersionProbeResult | HttpWsOnlyProbeResult | null;

export interface ExternalBrowserProbeOptions {
  attachCdpUrl?: string | null;
  /** "dedicated" launches a persistent Lantera-only external Chrome profile with zero approval prompts; "existing" attaches to the user's default browser. */
  externalProfile?: ExternalBrowserProfileMode;
  /** Persistent `--user-data-dir` for `"dedicated"` mode (e.g. `~/.lantera/external-browser`). */
  dedicatedUserDataDir?: string | null;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
  timeoutMs?: number;
  /** When true (default in `resolveExternalBrowserWsUrl`), auto-launches a closed browser when `canAutoLaunch` is true. */
  autoLaunch?: boolean;
  /** Maximum time to wait after auto-launching the external browser before failing. */
  launchWaitMs?: number;
  /** Injectable test hooks for deterministic unit tests without live sockets or spawning real browsers. */
  fetchJsonVersion?: (httpBaseUrl: string, timeoutMs: number) => Promise<HttpCdpProbeResult>;
  probeTcp?: (host: string, port: number, timeoutMs: number) => Promise<boolean>;
  readActivePortFile?: (path: string) => string | null;
  readLocalStateFile?: (path: string) => string | null;
  exists?: (path: string) => boolean;
  launchBrowser?: (candidate: LaunchableBrowserCandidate, platform: NodeJS.Platform) => Promise<boolean>;
  launchDedicatedBrowser?: (candidate: LaunchableBrowserCandidate, userDataDir: string, platform: NodeJS.Platform) => Promise<boolean>;
  prepareDedicatedDir?: (userDataDir: string) => void;
}

export interface LaunchableBrowserCandidate {
  label: string;
  appName?: string;
  executablePath: string;
  userDataDir: string;
  supportsDedicatedProfile: boolean;
}

interface BrowserProfileCandidate {
  label: string;
  appName?: string;
  userDataDir: string;
  executables: readonly string[];
  supportsDedicatedProfile?: boolean;
}

const DEFAULT_TIMEOUT_MS = 1_200;
const DEFAULT_LAUNCH_WAIT_MS = 15_000;
const AUTO_HTTP_PORTS = [
  { port: 9222, source: "port-9222" as const },
  { port: 9229, source: "port-9229" as const },
] as const;

const inFlightDedicatedLaunches = new Map<string, Promise<ExternalBrowserProbe>>();

export const IMPORT_META_FILENAME = ".lantera-import.json";
const SAFE_PROFILE_DIR = /^(Default|Profile [A-Za-z0-9 _.-]+)$/;

/** Persistent Chrome user-data directory for zero-popup dedicated external browser mode. */
export function dedicatedExternalBrowserDir(dataDir: string): string {
  return join(dataDir, "external-browser");
}

/** Reads `.lantera-import.json` written after a successful default-browser profile import. */
export function readExternalProfileImportMeta(dedicatedDir: string): ExternalProfileImportMeta | null {
  try {
    const parsed = JSON.parse(readFileSync(join(dedicatedDir, IMPORT_META_FILENAME), "utf8")) as Partial<ExternalProfileImportMeta>;
    if (typeof parsed.sourceBrowser !== "string" || typeof parsed.importedAt !== "string" || !Array.isArray(parsed.profiles)) {
      return null;
    }
    return {
      sourceBrowser: parsed.sourceBrowser,
      importedAt: parsed.importedAt,
      profiles: parsed.profiles.filter((item): item is string => typeof item === "string"),
      copiedFiles: typeof parsed.copiedFiles === "number" ? parsed.copiedFiles : 0,
      copiedBytes: typeof parsed.copiedBytes === "number" ? parsed.copiedBytes : 0,
    };
  } catch {
    return null;
  }
}

/**
 * Returns the last-used profile directory name from `<userDataDir>/Local State` (e.g. `"Default"` or `"Profile 23"`)
 * when it is a safe single-segment directory that exists on disk, so multi-profile imports bypass Chrome's profile picker.
 */
export function resolveLastUsedProfileDir(userDataDir: string): string | null {
  try {
    const parsed = JSON.parse(readFileSync(join(userDataDir, "Local State"), "utf8")) as {
      profile?: { last_used?: unknown };
    };
    const raw = typeof parsed?.profile?.last_used === "string" ? parsed.profile.last_used.trim() : "";
    if (!raw || !SAFE_PROFILE_DIR.test(raw) || raw.includes("..")) return null;
    return existsSync(join(userDataDir, raw)) ? raw : null;
  } catch {
    return null;
  }
}

export function toPublicExternalBrowserProbe(probe: ExternalBrowserProbe): PublicExternalBrowserProbe {
  const { wsUrl: _wsUrl, profileDir: _profileDir, ...rest } = probe;
  return rest;
}

export function browserCandidates(platform: NodeJS.Platform, env: NodeJS.ProcessEnv, homeDir: string): BrowserProfileCandidate[] {
  if (platform === "darwin") {
    const appSupport = join(homeDir, "Library", "Application Support");
    return [
      {
        label: "Google Chrome",
        appName: "Google Chrome",
        userDataDir: join(appSupport, "Google", "Chrome"),
        executables: [
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
          join(homeDir, "Applications", "Google Chrome.app", "Contents", "MacOS", "Google Chrome"),
        ],
      },
      {
        label: "Google Chrome Canary",
        appName: "Google Chrome Canary",
        userDataDir: join(appSupport, "Google", "Chrome Canary"),
        executables: [
          "/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary",
          join(homeDir, "Applications", "Google Chrome Canary.app", "Contents", "MacOS", "Google Chrome Canary"),
        ],
      },
      {
        label: "Google Chrome Beta",
        appName: "Google Chrome Beta",
        userDataDir: join(appSupport, "Google", "Chrome Beta"),
        executables: [
          "/Applications/Google Chrome Beta.app/Contents/MacOS/Google Chrome Beta",
          join(homeDir, "Applications", "Google Chrome Beta.app", "Contents", "MacOS", "Google Chrome Beta"),
        ],
      },
      {
        label: "Microsoft Edge",
        appName: "Microsoft Edge",
        userDataDir: join(appSupport, "Microsoft Edge"),
        executables: [
          "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
          join(homeDir, "Applications", "Microsoft Edge.app", "Contents", "MacOS", "Microsoft Edge"),
        ],
      },
      {
        label: "Brave",
        appName: "Brave Browser",
        userDataDir: join(appSupport, "BraveSoftware", "Brave-Browser"),
        executables: [
          "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
          join(homeDir, "Applications", "Brave Browser.app", "Contents", "MacOS", "Brave Browser"),
        ],
      },
      {
        label: "Arc",
        appName: "Arc",
        userDataDir: join(appSupport, "Arc", "User Data"),
        executables: [
          "/Applications/Arc.app/Contents/MacOS/Arc",
          join(homeDir, "Applications", "Arc.app", "Contents", "MacOS", "Arc"),
        ],
        supportsDedicatedProfile: false,
      },
      {
        label: "Chromium",
        appName: "Chromium",
        userDataDir: join(appSupport, "Chromium"),
        executables: [
          "/Applications/Chromium.app/Contents/MacOS/Chromium",
          join(homeDir, "Applications", "Chromium.app", "Contents", "MacOS", "Chromium"),
        ],
      },
    ];
  }
  if (platform === "win32") {
    const localAppData = env.LOCALAPPDATA || join(homeDir, "AppData", "Local");
    const pf = env.PROGRAMFILES || "C:\\Program Files";
    const pf86 = env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)";
    return [
      {
        label: "Google Chrome",
        userDataDir: join(localAppData, "Google", "Chrome", "User Data"),
        executables: [
          join(pf, "Google", "Chrome", "Application", "chrome.exe"),
          join(pf86, "Google", "Chrome", "Application", "chrome.exe"),
          join(localAppData, "Google", "Chrome", "Application", "chrome.exe"),
        ],
      },
      {
        label: "Microsoft Edge",
        userDataDir: join(localAppData, "Microsoft", "Edge", "User Data"),
        executables: [
          join(pf86, "Microsoft", "Edge", "Application", "msedge.exe"),
          join(pf, "Microsoft", "Edge", "Application", "msedge.exe"),
        ],
      },
      {
        label: "Brave",
        userDataDir: join(localAppData, "BraveSoftware", "Brave-Browser", "User Data"),
        executables: [
          join(pf, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
          join(localAppData, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
        ],
      },
      {
        label: "Chromium",
        userDataDir: join(localAppData, "Chromium", "User Data"),
        executables: [join(localAppData, "Chromium", "Application", "chrome.exe")],
      },
    ];
  }
  const configHome = env.XDG_CONFIG_HOME || join(homeDir, ".config");
  return [
    {
      label: "Google Chrome",
      userDataDir: join(configHome, "google-chrome"),
      executables: ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable"],
    },
    {
      label: "Chromium",
      userDataDir: join(configHome, "chromium"),
      executables: ["/usr/bin/chromium", "/usr/bin/chromium-browser"],
    },
    {
      label: "Microsoft Edge",
      userDataDir: join(configHome, "microsoft-edge"),
      executables: ["/usr/bin/microsoft-edge", "/usr/bin/microsoft-edge-stable"],
    },
    {
      label: "Brave",
      userDataDir: join(configHome, "BraveSoftware", "Brave-Browser"),
      executables: ["/usr/bin/brave-browser"],
    },
  ];
}

/** Checks Chrome/Edge/Brave `Local State` for `devtools.remote_debugging["user-enabled"] === true`. */
export function hasLocalStateRemoteDebuggingEnabled(rawJson: string | null): boolean {
  if (!rawJson) return false;
  try {
    const parsed = JSON.parse(rawJson) as {
      devtools?: { remote_debugging?: { "user-enabled"?: unknown } };
    };
    return parsed?.devtools?.remote_debugging?.["user-enabled"] === true;
  } catch {
    return false;
  }
}

/** Parses Chrome's two-line `DevToolsActivePort` (`<port>\n<ws-path>`). */
export function parseDevToolsActivePort(text: string): { port: number; wsPath: string } | null {
  const lines = text.split(/\r?\n/u).map((line) => line.trim()).filter(Boolean);
  if (lines.length < 2) return null;
  if (!/^\d{1,5}$/u.test(lines[0]!)) return null;
  const port = Number(lines[0]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  const wsPath = lines[1]!;
  if (!wsPath.startsWith("/")) return null;
  return { port, wsPath };
}

function formatBrowserProduct(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) return "Chromium";
  const text = raw.trim();
  if (/^Edg\//i.test(text)) return text.replace(/^Edg\//i, "Microsoft Edge ");
  if (/^Chrome\//i.test(text)) return text.replace(/^Chrome\//i, "Chrome ");
  if (/^HeadlessChrome\//i.test(text)) return text.replace(/^HeadlessChrome\//i, "Chrome ");
  return text;
}

function sanitizeDisplayEndpoint(url: URL): string {
  return url.host || url.origin;
}

function isLoopbackHost(host: string): boolean {
  const normalized = host.toLowerCase();
  return normalized === "127.0.0.1" || normalized === "localhost" || normalized === "[::1]" || normalized === "::1";
}

async function defaultFetchJsonVersion(httpBaseUrl: string, timeoutMs: number): Promise<HttpCdpProbeResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();
  try {
    const versionUrl = new URL("/json/version", httpBaseUrl).href;
    const response = await fetch(versionUrl, { signal: controller.signal, headers: { accept: "application/json" } });
    if (response.status === 404) {
      // Chrome 144-158 `chrome://inspect/#remote-debugging` returns 404 with empty text/html body on HTTP endpoints and accepts ws://<host>:<port>/devtools/browser.
      const body = await response.text().catch(() => "");
      if (body.length === 0) return { kind: "ws-only-404" };
      return null;
    }
    if (!response.ok) return null;
    const data = await response.json() as { Browser?: unknown; webSocketDebuggerUrl?: unknown };
    const wsUrl = typeof data.webSocketDebuggerUrl === "string" ? data.webSocketDebuggerUrl.trim() : "";
    if (!/^wss?:\/\//i.test(wsUrl)) return null;
    return { kind: "json", browser: formatBrowserProduct(data.Browser), wsUrl };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function defaultProbeTcp(host: string, port: number, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };
    const socket = createConnection({ host, port });
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

function defaultReadTextFile(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

async function defaultLaunchBrowser(candidate: LaunchableBrowserCandidate, platform: NodeJS.Platform): Promise<boolean> {
  try {
    if (platform === "darwin" && candidate.appName) {
      const child = spawn("open", ["-a", candidate.appName], { detached: true, stdio: "ignore" });
      child.unref();
      return true;
    }
    const child = spawn(candidate.executablePath, [], { detached: true, stdio: "ignore", windowsHide: false });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

function defaultPrepareDedicatedDir(userDataDir: string): void {
  mkdirSync(userDataDir, { recursive: true, mode: 0o700 });
  rmSync(join(userDataDir, "DevToolsActivePort"), { force: true });
  if (staleSingletonLock(userDataDir)) clearSingleton(userDataDir);
}

function cleanExternalBrowserEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(base)) {
    if (value === undefined) continue;
    if (/^(?:ELECTRON_|CHROME_|NODE_|npm_|PNPM_|GOOGLE_API_KEY$|GOOGLE_DEFAULT_CLIENT_)/i.test(key)) continue;
    env[key] = value;
  }
  return env;
}

/**
 * Spawns the installed Chromium executable directly with a dedicated `--user-data-dir` and `--remote-debugging-port=0`.
 * Using a non-default `--user-data-dir` bypasses Chrome 136+'s interactive remote-debugging confirmation modal permanently
 * while allowing the window to coexist side-by-side with the user's normal default browser.
 */
async function defaultLaunchDedicatedBrowser(candidate: LaunchableBrowserCandidate, userDataDir: string): Promise<boolean> {
  try {
    const lastUsedProfile = resolveLastUsedProfileDir(userDataDir);
    const args = [
      `--user-data-dir=${userDataDir}`,
      ...(lastUsedProfile ? [`--profile-directory=${lastUsedProfile}`] : []),
      "--remote-debugging-port=0",
      "--no-first-run",
      "--no-default-browser-check",
    ];
    const child = spawn(candidate.executablePath, args, {
      detached: true,
      stdio: "ignore",
      windowsHide: false,
      env: cleanExternalBrowserEnv(),
    });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

function inspectInstalledBrowsers(
  candidates: readonly BrowserProfileCandidate[],
  exists: (path: string) => boolean,
  readLocalState: (path: string) => string | null,
): { installed: LaunchableBrowserCandidate[]; dedicated: LaunchableBrowserCandidate[]; remoteDebuggingEnabled: LaunchableBrowserCandidate[] } {
  const installed: LaunchableBrowserCandidate[] = [];
  const dedicated: LaunchableBrowserCandidate[] = [];
  const remoteDebuggingEnabled: LaunchableBrowserCandidate[] = [];
  for (const candidate of candidates) {
    const exe = candidate.executables.find((path) => exists(path));
    if (!exe) continue;
    const supportsDedicatedProfile = candidate.supportsDedicatedProfile !== false;
    const entry: LaunchableBrowserCandidate = {
      label: candidate.label,
      ...(candidate.appName ? { appName: candidate.appName } : {}),
      executablePath: exe,
      userDataDir: candidate.userDataDir,
      supportsDedicatedProfile,
    };
    installed.push(entry);
    if (supportsDedicatedProfile) dedicated.push(entry);
    const localState = readLocalState(join(candidate.userDataDir, "Local State"));
    if (hasLocalStateRemoteDebuggingEnabled(localState)) {
      remoteDebuggingEnabled.push(entry);
    }
  }
  return { installed, dedicated, remoteDebuggingEnabled };
}

function usesDedicatedExternalProfile(options: ExternalBrowserProbeOptions): string | null {
  if (options.attachCdpUrl?.trim()) return null;
  const dir = options.dedicatedUserDataDir?.trim();
  if (!dir) return null;
  return (options.externalProfile ?? "dedicated") === "dedicated" ? dir : null;
}

function findActivePortForPort(
  candidates: readonly BrowserProfileCandidate[],
  port: number,
  readActivePortFile: (path: string) => string | null,
): { label: string; wsPath: string } | null {
  for (const candidate of candidates) {
    const raw = readActivePortFile(join(candidate.userDataDir, "DevToolsActivePort"));
    if (!raw) continue;
    const active = parseDevToolsActivePort(raw);
    if (active && active.port === port) {
      return { label: candidate.label, wsPath: active.wsPath };
    }
  }
  return null;
}

/**
 * Probes whether an external Chromium-based browser with CDP remote debugging is reachable right now.
 * Supports traditional `--remote-debugging-port` (`/json/version`), Chrome 144–158 `chrome://inspect/#remote-debugging`
 * (`DevToolsActivePort` with `/devtools/browser/<guid>`), and WebSocket-only fallback.
 * Also checks `Local State` so Lantera knows when remote debugging is already enabled on an exited browser that can be auto-launched.
 */
export async function probeExternalBrowser(options: ExternalBrowserProbeOptions = {}): Promise<ExternalBrowserProbe> {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const homeDir = options.homeDir ?? (platform === "win32" ? env.USERPROFILE || homedir() : env.HOME || homedir());
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchJsonVersion = options.fetchJsonVersion ?? defaultFetchJsonVersion;
  const probeTcp = options.probeTcp ?? defaultProbeTcp;
  const readActivePortFile = options.readActivePortFile ?? defaultReadTextFile;
  const readLocalStateFile = options.readLocalStateFile ?? defaultReadTextFile;
  const exists = options.exists ?? existsSync;

  const candidates = browserCandidates(platform, env, homeDir);
  const { installed, dedicated, remoteDebuggingEnabled } = inspectInstalledBrowsers(candidates, exists, readLocalStateFile);
  const preferredBrowserLabel = remoteDebuggingEnabled[0]?.label ?? installed[0]?.label ?? "Google Chrome";

  const dedicatedDir = usesDedicatedExternalProfile(options);
  if (dedicatedDir) {
    const importedFrom = readExternalProfileImportMeta(dedicatedDir) ?? undefined;
    const raw = readActivePortFile(join(dedicatedDir, "DevToolsActivePort"));
    const active = raw ? parseDevToolsActivePort(raw) : null;
    if (active) {
      const endpoint = `127.0.0.1:${active.port}`;
      const info = await fetchJsonVersion(`http://${endpoint}`, Math.min(timeoutMs, 800));
      if (info?.kind === "json" && info.wsUrl.endsWith(active.wsPath)) {
        return {
          available: true,
          source: "dedicated",
          browser: info.browser || dedicated[0]?.label || preferredBrowserLabel,
          endpoint,
          wsUrl: info.wsUrl,
          needsApproval: false,
          dedicatedProfile: true,
          profileDir: dedicatedDir,
          ...(importedFrom ? { importedFrom } : {}),
        };
      }
    }
    const dedicatedLabels = dedicated.map((item) => item.label);
    if (dedicated.length > 0) {
      return {
        available: false,
        reasonCode: "not_running",
        canAutoLaunch: true,
        dedicatedProfile: true,
        profileDir: dedicatedDir,
        ...(importedFrom ? { importedFrom } : {}),
        launchableBrowser: dedicated[0]!.label,
        installedBrowsers: dedicatedLabels,
      };
    }
    return {
      available: false,
      reasonCode: "no_browser_found",
      dedicatedProfile: true,
      profileDir: dedicatedDir,
      ...(importedFrom ? { importedFrom } : {}),
      installedBrowsers: [],
    };
  }

  const rawTarget = options.attachCdpUrl?.trim() ?? "";
  if (rawTarget) {
    if (!isValidCdpTarget(rawTarget)) {
      return {
        available: false,
        reasonCode: "configured_unreachable",
        checkedEndpoint: rawTarget,
        detail: "Invalid CDP port or URL.",
      };
    }
    if (/^\d{1,5}$/u.test(rawTarget)) {
      const port = Number(rawTarget);
      const endpoint = `127.0.0.1:${port}`;
      const info = await fetchJsonVersion(`http://${endpoint}`, timeoutMs);
      if (info?.kind === "json") {
        return { available: true, source: "cdp-url", browser: info.browser, endpoint, wsUrl: info.wsUrl, needsApproval: false };
      }
      if (info?.kind === "ws-only-404") {
        const matched = findActivePortForPort(candidates, port, readActivePortFile);
        return {
          available: true,
          source: matched ? "devtools-active-port" : "cdp-url",
          browser: matched?.label ?? preferredBrowserLabel,
          endpoint,
          wsUrl: `ws://${endpoint}${matched ? matched.wsPath : "/devtools/browser"}`,
          needsApproval: true,
          remoteDebuggingEnabled: true,
        };
      }
      const canLaunch = port === 9222 && remoteDebuggingEnabled.length > 0;
      return {
        available: false,
        reasonCode: canLaunch ? "not_running" : "configured_unreachable",
        ...(canLaunch ? { remoteDebuggingEnabled: true, canAutoLaunch: true, launchableBrowser: remoteDebuggingEnabled[0]!.label } : {}),
        installedBrowsers: installed.map((item) => item.label),
        checkedEndpoint: endpoint,
        detail: `No browser answered DevTools on ${endpoint}.`,
      };
    }
    let parsed: URL;
    try {
      parsed = new URL(rawTarget);
    } catch {
      return { available: false, reasonCode: "configured_unreachable", checkedEndpoint: rawTarget, detail: "Invalid CDP URL." };
    }
    const endpoint = sanitizeDisplayEndpoint(parsed);
    if (parsed.protocol === "ws:" || parsed.protocol === "wss:") {
      const port = parsed.port ? Number(parsed.port) : (parsed.protocol === "wss:" ? 443 : 80);
      const reachable = await probeTcp(parsed.hostname, port, timeoutMs);
      if (reachable) {
        return { available: true, source: "cdp-url", browser: preferredBrowserLabel, endpoint, wsUrl: parsed.href, needsApproval: false };
      }
      return {
        available: false,
        reasonCode: "configured_unreachable",
        checkedEndpoint: endpoint,
        detail: `Could not reach ${endpoint}.`,
      };
    }
    const info = await fetchJsonVersion(parsed.origin, timeoutMs);
    if (info?.kind === "json") {
      return { available: true, source: "cdp-url", browser: info.browser, endpoint, wsUrl: info.wsUrl, needsApproval: false };
    }
    if (info?.kind === "ws-only-404" && isLoopbackHost(parsed.hostname)) {
      const wsProto = parsed.protocol === "https:" ? "wss:" : "ws:";
      const portNum = parsed.port ? Number(parsed.port) : (parsed.protocol === "https:" ? 443 : 80);
      const matched = findActivePortForPort(candidates, portNum, readActivePortFile);
      return {
        available: true,
        source: matched ? "devtools-active-port" : "cdp-url",
        browser: matched?.label ?? preferredBrowserLabel,
        endpoint,
        wsUrl: `${wsProto}//${parsed.host}${matched ? matched.wsPath : "/devtools/browser"}`,
        needsApproval: true,
        remoteDebuggingEnabled: true,
      };
    }
    return {
      available: false,
      reasonCode: "configured_unreachable",
      checkedEndpoint: endpoint,
      detail: `No browser answered DevTools on ${endpoint}.`,
    };
  }

  let wsOnlyFallback: ExternalBrowserProbe | null = null;
  for (const { port, source } of AUTO_HTTP_PORTS) {
    const endpoint = `127.0.0.1:${port}`;
    const info = await fetchJsonVersion(`http://${endpoint}`, Math.min(timeoutMs, 800));
    if (info?.kind === "json") {
      return { available: true, source, browser: info.browser, endpoint, wsUrl: info.wsUrl, needsApproval: false };
    }
    if (info?.kind === "ws-only-404" && !wsOnlyFallback) {
      wsOnlyFallback = {
        available: true,
        source,
        browser: preferredBrowserLabel,
        endpoint,
        wsUrl: `ws://${endpoint}/devtools/browser`,
        needsApproval: true,
        remoteDebuggingEnabled: true,
      };
    }
  }

  // Prefer `DevToolsActivePort` over bare `/devtools/browser` so Chrome 144-158 gets its exact `/devtools/browser/<guid>` path.
  for (const candidate of candidates) {
    const raw = readActivePortFile(join(candidate.userDataDir, "DevToolsActivePort"));
    if (!raw) continue;
    const active = parseDevToolsActivePort(raw);
    if (!active) continue;
    const endpoint = `127.0.0.1:${active.port}`;
    const info = await fetchJsonVersion(`http://${endpoint}`, Math.min(timeoutMs, 600));
    if (info?.kind === "json") {
      return {
        available: true,
        source: "devtools-active-port",
        browser: info.browser || candidate.label,
        endpoint,
        wsUrl: info.wsUrl,
        needsApproval: false,
      };
    }
    if (info?.kind === "ws-only-404" || await probeTcp("127.0.0.1", active.port, Math.min(timeoutMs, 600))) {
      return {
        available: true,
        source: "devtools-active-port",
        browser: candidate.label,
        endpoint,
        wsUrl: `ws://${endpoint}${active.wsPath}`,
        needsApproval: true,
        remoteDebuggingEnabled: true,
      };
    }
  }

  if (wsOnlyFallback) return wsOnlyFallback;

  const installedBrowsers = installed.map((item) => item.label);
  if (remoteDebuggingEnabled.length > 0) {
    return {
      available: false,
      reasonCode: "not_running",
      remoteDebuggingEnabled: true,
      canAutoLaunch: true,
      launchableBrowser: remoteDebuggingEnabled[0]!.label,
      installedBrowsers,
    };
  }
  return {
    available: false,
    reasonCode: installedBrowsers.length > 0 ? "remote_debugging_off" : "no_browser_found",
    installedBrowsers,
  };
}

async function launchAndWaitDedicatedExternalBrowser(
  dedicatedDir: string,
  options: ExternalBrowserProbeOptions,
): Promise<ExternalBrowserProbe> {
  const existing = await probeExternalBrowser(options);
  if (existing.available) return existing;

  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const homeDir = options.homeDir ?? (platform === "win32" ? env.USERPROFILE || homedir() : env.HOME || homedir());
  const exists = options.exists ?? existsSync;
  const readLocalStateFile = options.readLocalStateFile ?? defaultReadTextFile;
  const launchDedicated = options.launchDedicatedBrowser ?? defaultLaunchDedicatedBrowser;
  const prepareDir = options.prepareDedicatedDir ?? defaultPrepareDedicatedDir;

  const candidates = browserCandidates(platform, env, homeDir);
  const { dedicated } = inspectInstalledBrowsers(candidates, exists, readLocalStateFile);
  const target = dedicated[0];
  if (!target) return existing;

  prepareDir(dedicatedDir);
  const launched = await launchDedicated(target, dedicatedDir, platform);
  if (!launched) return existing;

  const deadline = Date.now() + (options.launchWaitMs ?? DEFAULT_LAUNCH_WAIT_MS);
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    const next = await probeExternalBrowser(options);
    if (next.available) return next;
  }
  return probeExternalBrowser(options);
}

/**
 * Launches the external browser and polls until its CDP endpoint becomes reachable or the deadline expires.
 * In dedicated profile mode, launches a persistent zero-popup Chrome/Edge/Brave window and deduplicates concurrent launches.
 */
export async function launchAndWaitExternalBrowser(options: ExternalBrowserProbeOptions = {}): Promise<ExternalBrowserProbe> {
  const dedicatedDir = usesDedicatedExternalProfile(options);
  if (dedicatedDir) {
    const existingLaunch = inFlightDedicatedLaunches.get(dedicatedDir);
    if (existingLaunch) return existingLaunch;
    const task = launchAndWaitDedicatedExternalBrowser(dedicatedDir, options).finally(() => {
      if (inFlightDedicatedLaunches.get(dedicatedDir) === task) inFlightDedicatedLaunches.delete(dedicatedDir);
    });
    inFlightDedicatedLaunches.set(dedicatedDir, task);
    return task;
  }

  const existing = await probeExternalBrowser(options);
  if (existing.available) return existing;

  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const homeDir = options.homeDir ?? (platform === "win32" ? env.USERPROFILE || homedir() : env.HOME || homedir());
  const exists = options.exists ?? existsSync;
  const readLocalStateFile = options.readLocalStateFile ?? defaultReadTextFile;
  const launchBrowser = options.launchBrowser ?? defaultLaunchBrowser;

  const candidates = browserCandidates(platform, env, homeDir);
  const { installed, remoteDebuggingEnabled } = inspectInstalledBrowsers(candidates, exists, readLocalStateFile);
  const target = remoteDebuggingEnabled[0] ?? installed[0];
  if (!target) return existing;

  const launched = await launchBrowser(target, platform);
  if (!launched) return existing;

  const deadline = Date.now() + (options.launchWaitMs ?? DEFAULT_LAUNCH_WAIT_MS);
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 300));
    const next = await probeExternalBrowser(options);
    if (next.available) return next;
  }
  return probeExternalBrowser(options);
}

/** Formats a clear, non-retryable diagnostic message when external browser mode cannot reach a user browser. */
export function externalBrowserUnavailableMessage(probe: ExternalBrowserProbe): string {
  if (probe.dedicatedProfile) {
    if (probe.reasonCode === "no_browser_found") {
      return "External browser unavailable: no installed Chromium-based desktop browser (Google Chrome, Microsoft Edge, Brave, or Chromium) was found on this computer. Do NOT retry or call restart_browser, and do NOT tell the user to open the built-in Browser panel. Ask the user to install Chrome/Edge or switch Control Mode back to Built-in browser in Settings → Desktops & browser.";
    }
    const name = probe.launchableBrowser ?? "Chrome";
    return `External browser unavailable: Lantera tried to launch the dedicated ${name} window but its DevTools port did not come up in time. Do NOT retry or call restart_browser, and do NOT tell the user to open the built-in Browser panel. Ask the user to check if ${name} was blocked by the OS, click Launch External Browser in Settings → Desktops & browser (or the Browser panel), or switch back to Built-in browser.`;
  }
  if (probe.reasonCode === "configured_unreachable") {
    return `External browser unavailable: could not reach ${probe.checkedEndpoint ?? "configured CDP address"}. Do NOT retry or call restart_browser, and do NOT ask the user to open the built-in Browser panel. Tell the user that Lantera is in External Browser mode and their browser is not listening on that CDP port — ask them to check that browser or switch Control Mode back to Built-in browser in Settings → Desktops & browser.`;
  }
  if (probe.reasonCode === "not_running") {
    const name = probe.launchableBrowser ?? "Chrome";
    return `External browser unavailable: ${name} has remote debugging enabled but did not expose its CDP port after launching. Do NOT call restart_browser and do NOT tell the user to open the built-in Browser panel. Ask the user to check their ${name} window (ensure chrome://inspect/#remote-debugging is still checked) and try again.`;
  }
  const installed = probe.installedBrowsers?.length ? ` (detected installed: ${probe.installedBrowsers.join(", ")})` : "";
  return `External browser unavailable: no local browser with remote debugging enabled was found${installed}. Do NOT retry or call restart_browser, and do NOT ask the user to open the built-in Browser panel. Tell the user clearly that Lantera is currently in External Browser mode: ask them to open chrome://inspect/#remote-debugging in Chrome and turn on Remote Debugging (or launch Chrome/Edge with --remote-debugging-port=9222), OR switch Control Mode back to Built-in browser in Settings → Desktops & browser.`;
}

/**
 * Resolves a live external browser CDP WebSocket URL.
 * When the user already enabled remote debugging in their browser (`Local State`) and simply quit the browser process,
 * automatically launches it and waits for its CDP port to come up so execution works seamlessly.
 */
export async function resolveExternalBrowserWsUrl(options: ExternalBrowserProbeOptions = {}): Promise<string> {
  let probe = await probeExternalBrowser(options);
  if (probe.available && probe.wsUrl) return probe.wsUrl;
  if (options.autoLaunch !== false && probe.canAutoLaunch) {
    probe = await launchAndWaitExternalBrowser(options);
    if (probe.available && probe.wsUrl) return probe.wsUrl;
  }
  throw new Error(externalBrowserUnavailableMessage(probe));
}
