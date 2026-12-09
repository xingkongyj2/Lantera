import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { browserEngineStatus, clearBrowserSessionState, closeBrowserSession, runningBrowserSessionNames } from "../browser-engine.ts";
import { CHROME_BROWSER_SYSTEM_PROMPT, UNIFIED_BROWSER_SYSTEM_PROMPT } from "../browser/prompt.ts";
import { LocalBackend } from "../browser/backends.ts";
import { FakeBackend } from "../browser/testing/fake-chrome.ts";
import { TOOL_LIST } from "../browser/tools.ts";
import { browserEgress } from "../browser/egress/registry.ts";
import { DATA_DIR, type AppConfig } from "../config.ts";
import type { Store } from "../store.ts";
import { TurnResources, type TurnOwner } from "../turn-resources.ts";
import { BrowserRuntime } from "../browser-runtime.ts";
import { chromeLauncher } from "../browser/chrome/launcher.ts";
import type { CdpSession, Params } from "../browser/cdp/connection.ts";
import { FileChoosers } from "../browser/cdp/files.ts";
import { uploadableFiles } from "../browser-upload.ts";
import { createBrowserHost, type BrowserHostDeps } from "./browser.ts";

vi.mock("../browser-engine.ts", async (original) => {
  const actual = await original<typeof import("../browser-engine.ts")>();
  return {
    ...actual,
    browserEngineStatus: vi.fn(actual.browserEngineStatus),
    clearBrowserSessionState: vi.fn(async () => true),
    closeBrowserSession: vi.fn(async () => true),
    runningBrowserSessionNames: vi.fn(async () => []),
  };
});
vi.mock("../browser-processes.ts", async (original) => ({
  ...await original<typeof import("../browser-processes.ts")>(),
  orphanedBrowsers: vi.fn(async () => []),
}));

type Host = ReturnType<typeof createBrowserHost>;
const hosts: Host[] = [];
afterEach(async () => { await Promise.all(hosts.splice(0).map((host) => host.browserRuntime.closeAll())); });

const turn = { threadId: "thread-1", generation: "gen-1" };

function setup(engine: "chrome" | "agent-browser" | undefined, { cloudHome = false, server = false, localDev = false, hosted = false, device, holder, audienceOf, bots: botIds = ["scout"], browserBox, turnResources, browsersAtOnce }: {
  cloudHome?: boolean; server?: boolean; localDev?: boolean; hosted?: boolean; device?: BrowserHostDeps["device"]; holder?: (resource: string) => TurnOwner | undefined;
  audienceOf?: BrowserHostDeps["audienceOf"]; bots?: string[]; browserBox?: BrowserHostDeps["browserBox"];
  turnResources?: BrowserHostDeps["turnResources"]; browsersAtOnce?: BrowserHostDeps["browsersAtOnce"];
} = {}) {
  const cfg = {
    features: { browser: true },
    ...(engine ? { browserEngine: { engine } } : {}),
    browserProfiles: [
      { id: "work", name: "Work", partitionId: "p-work" },
      { id: "mine", name: "Mine", browser: "chrome", partitionId: "p-mine" },
    ],
  } as unknown as AppConfig;
  const bots = botIds.map((id) => ({ id, name: id, browser: true }));
  const minted: unknown[] = [];
  const host = createBrowserHost({
    cfg,
    store: () => ({ bots, bot: (id: string) => bots.find((bot) => bot.id === id), botByThread: () => bots[0] }) as unknown as Pick<Store, "bots" | "bot" | "botByThread">,
    turnResources: turnResources ?? { free: () => true, holder: holder ?? (() => undefined), onClaim: () => () => {} },
    activeInternalGenerationByThread: new Map([[turn.threadId, turn.generation]]),
    mintInternalCapability: (capability) => { minted.push(capability); return "capability-token"; },
    DESKTOP_MANAGED: !cloudHome && !server,
    LOCAL_DEV: localDev,
    CLOUD_HOME: cloudHome ? { machineId: "m-1" } : null,
    HOSTED_WORKSPACE: hosted,
    PORT: 4100,
    device,
    audienceOf,
    browserBox,
    browsersAtOnce,
  });
  hosts.push(host);
  return { cfg, host, minted, bots };
}

describe("the bots' browser host and the engine memory guard", () => {
  it("hands the guard the browsers each thread's turn starts or holds", () => {
    const told: unknown[] = [];
    const host = createBrowserHost({
      cfg: { features: { browser: true } } as unknown as AppConfig,
      store: () => ({ bots: [], bot: () => undefined, botByThread: () => undefined }) as unknown as Pick<Store, "bots" | "bot" | "botByThread">,
      turnResources: { free: () => true, holder: () => undefined, onClaim: () => () => {} },
      activeInternalGenerationByThread: new Map(),
      mintInternalCapability: () => "capability-token",
      DESKTOP_MANAGED: false,
      CLOUD_HOME: { machineId: "m-1" },
      PORT: 4100,
      engineMemory: { useBrowsers: (browsers) => { told.push(browsers); } },
    });
    hosts.push(host);
    expect(told).toEqual([host.engineBrowsers]);
  });
});

describe("the bots' browser host with browserEngine.engine set to chrome", () => {
  it("keeps Chrome open between browser calls until the host's whole-turn claim is released", async () => {
    const backend = new FakeBackend();
    const open = vi.spyOn(LocalBackend.prototype, "open").mockImplementation((request) => backend.open(request));
    try {
      const resources = new TurnResources();
      const { host } = setup("chrome", { turnResources: resources });
      const browser = (await host.browserIntegration("scout", undefined, turn))!;
      const result = await host.browserRuntime.agentRpc(browser.session, browser.spec, "tools/call", { name: "agent_browser_status", arguments: {} }, () => {
        expect(resources.claim(`browser:${browser.session}`, turn)).toBe(true);
      });
      expect(result).not.toHaveProperty("isError", true);
      expect(await host.browserRuntime.closeUnused(browser.session, browser.spec)).toBe(false);
      resources.release(turn);
      expect(await host.browserRuntime.closeUnused(browser.session, browser.spec)).toBe(true);
    } finally {
      open.mockRestore();
    }
  });

  it("gives a bot's turn the browser MCP server over its own profile on the new engine", async () => {
    const { host, minted } = setup("chrome");
    const browser = await host.browserIntegration("scout", undefined, turn);
    expect(browser?.spec).toEqual({ command: "omb-cdp", args: ["bot:scout"], env: {} });
    expect(browser?.integration).toMatchObject({ command: process.execPath, env: { OMB_HARNESS_URL: "http://127.0.0.1:4100" } });
    expect(minted).toEqual([expect.objectContaining({ botId: "scout", browserSession: browser?.session, kind: "browser", ...turn })]);
    expect(host.usedBrowserSessions.get(browser!.session)).toEqual(browser?.spec);
  });

  it("puts a shared profile's bots on one profile and a temporary browser on its own", async () => {
    const { host } = setup("chrome");
    expect((await host.browserIntegration("scout", "work"))?.spec.args).toEqual(["shared:p-work"]);
    const guest = await host.browserIntegration("scout", "guest");
    expect(guest?.spec.args).toEqual([`temp:${guest?.session}`]);
  });

  it("lists the new browser's tools without starting Chrome", async () => {
    const { host } = setup("chrome");
    const browser = await host.browserIntegration("scout", undefined, turn);
    const listed = await host.browserRuntime.agentRpc(browser!.session, browser!.spec as never, "tools/list", {}) as { tools: Array<{ name: string }> };
    expect(listed.tools.map((tool) => tool.name)).toEqual(TOOL_LIST.map((tool) => tool.name));
  });

  it("uses one unified browser framework prompt across chrome, agent-browser, and My Chrome profiles", () => {
    const { host } = setup("chrome");
    expect(host.browserSystemPrompt(undefined)).toBe(UNIFIED_BROWSER_SYSTEM_PROMPT);
    expect(host.browserSystemPrompt("work")).toBe(CHROME_BROWSER_SYSTEM_PROMPT);
    expect(host.browserSystemPrompt("mine")).toBe(UNIFIED_BROWSER_SYSTEM_PROMPT);
    expect(host.signedInSitesRefusal("mine")).toContain("your own Chrome");
    expect(host.signedInSitesRefusal("work")).toBeNull();
  });

  it("lists, exports CK from, and signs out of signed-in sites in ChromeEngine pane cookie vaults without needing agent-browser", async () => {
    const { cfg, host } = setup("chrome");
    const target = await host.signedInSitesTarget({ bot: "scout" }, "team");
    expect("error" in target).toBe(false);
    if ("error" in target) throw new Error(target.error);
    expect(target.kind).toBe("chrome");
    expect(await host.listBrowserSites(target)).toEqual({ running: false, sites: [] });
    const exported = await host.exportBrowserCookies(target, "qq.com");
    expect(exported).toMatchObject({ site: "qq.com", count: 0, header: "" });
    expect(await host.signOutBrowserSites(target, null)).toEqual({ running: false, sites: [] });
    // Shared my-chrome alias stays refused.
    cfg.browserProfiles = [{ id: "mine", name: "Mine", browser: "chrome", partitionId: "p-mine" }];
    expect(await host.signedInSitesTarget({ profile: "mine" }, "team")).toMatchObject({ status: 409 });
  });

  it("reports saved and active proxy status for both built-in browser engines", () => {
    const { cfg, host } = setup("chrome");
    cfg.browserEngine = { engine: "chrome", egress: { proxy: "socks5://127.0.0.1:1080" } };
    expect(host.engineSummary({ kind: "unavailable", reason: "agent-browser is not installed", myChrome: true })).toMatchObject({
      engine: "chrome", myChrome: true, proxySaved: true, proxyConfigured: true,
    });
    cfg.browserEngine = { engine: "agent-browser", egress: { proxy: "socks5://127.0.0.1:1080" } };
    expect(host.engineSummary({ kind: "unavailable", reason: "agent-browser is not installed", myChrome: true })).toMatchObject({
      kind: "unavailable", engine: "agent-browser", proxySaved: true, proxyConfigured: true,
    });
    cfg.browserEngine = { engine: "chrome", egress: { proxy: "invalid" } };
    expect(host.engineSummary({ kind: "unavailable", reason: "agent-browser is not installed", myChrome: true })).toMatchObject({
      engine: "chrome", proxySaved: true,
    });
    expect(host.engineSummary({ kind: "unavailable", reason: "agent-browser is not installed", myChrome: true }).proxyConfigured).toBeUndefined();
    cfg.features!.browser = false;
    cfg.browserEngine = { engine: "chrome", egress: { proxy: "socks5://127.0.0.1:1080" } };
    expect(host.engineSummary({ kind: "unavailable", reason: "agent-browser is not installed", myChrome: true })).toMatchObject({ proxySaved: true });
    expect(host.engineSummary({ kind: "unavailable", reason: "agent-browser is not installed", myChrome: true }).proxyConfigured).toBeUndefined();
  });

  it("offers the owner's local-sites switch on a self-hosted server, but never on a shared company workspace", () => {
    const unavailable = { kind: "unavailable" as const, reason: "agent-browser is not installed", myChrome: false };
    for (const hosted of [false, true]) {
      const { cfg, host } = setup("agent-browser", { server: true, hosted });
      cfg.browserEngine = { engine: "agent-browser", egress: { localNetwork: true, allow: ["10.0.0.5"] } };
      expect(host.engineSummary(unavailable).serverSites).toBe(hosted ? undefined : true);
      expect(browserEgress.rules().localNetwork).toBe(!hosted);
      expect(browserEgress.rules().allowed("10.0.0.5", 80)).toBe(!hosted);
    }
    const desktop = setup("agent-browser");
    desktop.cfg.browserEngine = { engine: "agent-browser", egress: { allow: ["10.0.0.5"] } };
    expect(desktop.host.engineSummary(unavailable).serverSites).toBeUndefined();
    // The desktop's own default stays: its browsers reach the local network unless egress.localNetwork is false.
    expect(browserEgress.rules().localNetwork).toBe(true);
    setup("agent-browser", { server: true, localDev: true });
    expect(browserEgress.rules().host).toBe("desktop");
    expect(browserEgress.rules().localNetwork).toBe(true);
  });

  it("forgets the new engine's sessions when the engine is switched back while keeping the unified prompt", async () => {
    const { cfg, host } = setup("chrome");
    const browser = await host.browserIntegration("scout", undefined, turn);
    cfg.browserEngine = { engine: "agent-browser" };
    host.browserEngineSwitched();
    expect(host.usedBrowserSessions.has(browser!.session)).toBe(false);
    expect(host.browserSystemPrompt(undefined)).toBe(UNIFIED_BROWSER_SYSTEM_PROMPT);
  });
});

describe("what the memory guard sees of a bot's browser", () => {
  it("counts a browser a bot's turn may start, but not one it can't use or the person's own Chrome", () => {
    const { host, bots } = setup(undefined, { cloudHome: true });
    const bot = bots[0] as { browser: boolean; browserProfile?: string };
    expect(host.engineBrowsers.starts("thread-1")).toBe(true);
    bot.browser = false;
    expect(host.engineBrowsers.starts("thread-1")).toBe(false);
    const desktop = setup(undefined);
    (desktop.bots[0] as { browserProfile?: string }).browserProfile = "mine";
    expect(desktop.host.engineBrowsers.starts("thread-1")).toBe(false);
  });

  it("counts a temporary browser before its first call without making its session", () => {
    const { host, bots } = setup(undefined, { cloudHome: true });
    (bots[0] as { browserProfile?: string }).browserProfile = "guest";
    expect(host.engineBrowsers.starts("thread-1")).toBe(true);
    expect(host.temporaryBrowserSessions.size).toBe(0);
  });

  it("closes nothing for a stopped turn whose bot's browser is not running", async () => {
    const { host } = setup(undefined, { cloudHome: true });
    await host.browserIntegration("scout", undefined, turn);
    vi.mocked(closeBrowserSession).mockClear();
    host.engineBrowsers.stopped("thread-1");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(closeBrowserSession).not.toHaveBeenCalled();
  });
});

describe("how long an unused browser stays open", () => {
  it("hibernates after ten minutes on desktop and server by default, three minutes on a Cloud home, and respects explicit idleTimeoutMinutes", () => {
    const cloud = setup(undefined, { cloudHome: true });
    expect(cloud.host.browserIdleMs()).toBe(3 * 60_000);
    cloud.cfg.browserEngine = { idleTimeoutMinutes: 20 };
    expect(cloud.host.browserIdleMs()).toBe(20 * 60_000);
    const desktop = setup(undefined);
    expect(desktop.host.browserIdleMs()).toBe(10 * 60_000);
    desktop.cfg.browserEngine = { idleTimeoutMinutes: 15 };
    expect(desktop.host.browserIdleMs()).toBe(15 * 60_000);
    expect(setup(undefined, { server: true }).host.browserIdleMs()).toBe(10 * 60_000);
  });
});

describe("the bots' browser host by default", () => {
  it("uses the unified framework prompt and reports the active engine status", () => {
    const { host } = setup(undefined);
    expect(host.browserSystemPrompt(undefined)).toBe(UNIFIED_BROWSER_SYSTEM_PROMPT);
    expect(host.signedInSitesRefusal("work")).toBeNull();
    expect(host.engineSummary({ kind: "engine", version: "0.37.0", myChrome: true })).toEqual({ kind: "engine", version: "0.37.0", myChrome: true, engine: "agent-browser" });
  });

  it("says when agent-browser runs its headless shell because Google Chrome is not installed", () => {
    const shell = vi.spyOn(chromeLauncher, "runsShellForWantOfChrome").mockReturnValue(true);
    try {
      const { cfg, host } = setup(undefined);
      expect(host.engineSummary({ kind: "engine", version: "0.37.0", myChrome: true })).toMatchObject({ kind: "engine", engine: "agent-browser", noChrome: true });
      expect(host.engineSummary({ kind: "unavailable", reason: "agent-browser is not installed", myChrome: true }).noChrome, "nothing runs yet").toBeUndefined();
      cfg.browserEngine = { engine: "chrome" };
      expect(host.engineSummary({ kind: "engine", version: "0.37.0", myChrome: true }).noChrome, "the new browser needs Chrome and never runs the shell").toBeUndefined();
      shell.mockReturnValue(false);
      cfg.browserEngine = { engine: "agent-browser" };
      expect(host.engineSummary({ kind: "engine", version: "0.37.0", myChrome: true }).noChrome).toBeUndefined();
    } finally {
      shell.mockRestore();
    }
  });
});

describe("a deleted bot's browser", () => {
  const PATH_ENGINE = "/usr/local/bin/agent-browser";
  const MANAGED_ENGINE = "/data/.lantera/tools/agent-browser";
  const folders: string[] = [];
  afterEach(() => {
    vi.unstubAllEnvs();
    for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
  });
  /** agent-browser on PATH, as the Cloud image installs it; with `managed`, also the one Lantera installed. */
  function engines({ managed = false }: { managed?: boolean } = {}) {
    vi.mocked(browserEngineStatus).mockImplementation((options) => (options?.managedOnly && !managed
      ? { kind: "unavailable", reason: "not installed", installable: true }
      : { kind: "ready", binaryPath: options?.managedOnly ? MANAGED_ENGINE : PATH_ENGINE, version: "0.37.0", managed: options?.managedOnly === true }));
    vi.mocked(clearBrowserSessionState).mockClear().mockResolvedValue(true);
    vi.mocked(closeBrowserSession).mockClear().mockResolvedValue(true);
  }
  function daemons(sessions: string[]) {
    const folder = mkdtempSync(join(tmpdir(), "omb-host-sweep-"));
    folders.push(folder);
    mkdirSync(join(folder, "agent-browser"));
    for (const session of sessions) writeFileSync(join(folder, "agent-browser", `${session}.pid`), "0");
    vi.stubEnv("XDG_RUNTIME_DIR", folder);
    vi.mocked(runningBrowserSessionNames).mockResolvedValue(sessions);
  }
  const deleted = { type: "lantera:browser-bot-deleted" as const, requestId: "00000000-0000-4000-8000-000000000000", botId: "gone" };
  const closed = () => vi.mocked(closeBrowserSession).mock.calls.map(([binary, env]) => `${binary} ${env.AGENT_BROWSER_SESSION}`);

  it("on a Cloud home, is closed and its sign-ins erased with the image's agent-browser", async () => {
    engines();
    const { host } = setup(undefined, { cloudHome: true });
    expect(await host.eraseDeletedBrowser(deleted)).toBe(true);
    expect(vi.mocked(clearBrowserSessionState).mock.calls.map(([binary, session]) => `${binary} ${session}`)).toEqual([`${PATH_ENGINE} bot-gone`]);
    vi.mocked(clearBrowserSessionState).mockResolvedValue(false);
    expect(await host.eraseDeletedBrowser(deleted)).toBe(false);
  });

  it("elsewhere, is erased only with the agent-browser Lantera installed, and otherwise just closed", async () => {
    engines();
    const { host } = setup(undefined);
    expect(await host.eraseDeletedBrowser(deleted)).toBe(true);
    expect(clearBrowserSessionState).not.toHaveBeenCalled();
    expect(closed()).toEqual([`${PATH_ENGINE} bot-gone`]);
    engines({ managed: true });
    expect(await host.eraseDeletedBrowser(deleted)).toBe(true);
    expect(vi.mocked(clearBrowserSessionState).mock.calls.map(([binary, session]) => `${binary} ${session}`)).toEqual([`${MANAGED_ENGINE} bot-gone`]);
  });

  it("on a Cloud home, is closed by the minute's sweep even after this run used it, and nobody else's browser is", async () => {
    engines();
    daemons(["bot-gone", "default", "work-own"]);
    const { host } = setup(undefined, { cloudHome: true });
    host.usedBrowserSessions.set("bot-gone", { command: PATH_ENGINE, env: {} });
    host.browserSweep.start();
    await vi.waitFor(() => expect(closed()).toContain(`${PATH_ENGINE} bot-gone`));
    expect(closed()).toEqual([`${PATH_ENGINE} bot-gone`]);
    await host.browserSweep.closeAll();
  });

  it("off a Cloud home, is left to the deletion, as anything else under the same HOME", async () => {
    engines();
    daemons(["bot-gone", "default"]);
    const { host } = setup(undefined);
    host.browserSweep.start();
    await vi.waitFor(() => expect(runningBrowserSessionNames).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(closed()).toEqual([]);
    await host.browserSweep.closeAll();
  });
});

describe("a running turn's agent-browser browser", () => {
  const ENGINE = "/usr/local/bin/agent-browser";
  const HOUR = 3_600_000;
  const folders: string[] = [];
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.mocked(Date.now).mockRestore?.();
    for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
  });
  function ready() {
    vi.mocked(browserEngineStatus).mockImplementation(() => ({ kind: "ready", binaryPath: ENGINE, version: "0.37.0", managed: false }));
    vi.mocked(closeBrowserSession).mockClear().mockResolvedValue(true);
    vi.mocked(runningBrowserSessionNames).mockClear();
  }
  function daemons(sessions: string[]) {
    const folder = mkdtempSync(join(tmpdir(), "omb-host-room-"));
    folders.push(folder);
    mkdirSync(join(folder, "agent-browser"));
    for (const session of sessions) writeFileSync(join(folder, "agent-browser", `${session}.pid`), "0");
    vi.stubEnv("XDG_RUNTIME_DIR", folder);
    vi.mocked(runningBrowserSessionNames).mockResolvedValue(sessions);
  }
  /** Every browser's clock an hour on: each one has sat unused past a Cloud home's 3 minutes. */
  function anHourLater() {
    const real = Date.now.bind(Date);
    vi.spyOn(Date, "now").mockImplementation(() => real() + HOUR);
  }
  const holding = (sessions: string[]): BrowserHostDeps["turnResources"] => ({
    free: (resource) => !sessions.some((session) => resource === `browser:${session}`), holder: () => undefined, onClaim: () => () => {},
  });
  const closedSessions = () => vi.mocked(closeBrowserSession).mock.calls.map(([, env]) => env.AGENT_BROWSER_SESSION);
  const keepsSignIns = { command: ENGINE, env: { AGENT_BROWSER_RESTORE_SAVE: "auto" } };
  const temporary = { command: ENGINE, env: { AGENT_BROWSER_RESTORE_SAVE: "never" } };

  it("is never closed by the idle sweep, however long it sat unused, while one no turn holds is", async () => {
    for (const held of [true, false]) {
      ready();
      daemons(["bot-scout"]);
      const { host } = setup(undefined, { cloudHome: true, turnResources: holding(held ? ["bot-scout"] : []) });
      host.usedBrowserSessions.set("bot-scout", keepsSignIns);
      expect(await host.browserRuntime.closeIfIdle("bot-scout", HOUR * 1_000, keepsSignIns)).toBe(false);
      anHourLater();
      host.browserSweep.start();
      if (held) {
        await vi.waitFor(() => expect(runningBrowserSessionNames).toHaveBeenCalled());
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(closedSessions()).toEqual([]);
      } else {
        await vi.waitFor(() => expect(closedSessions()).toEqual(["bot-scout"]));
      }
      vi.mocked(Date.now).mockRestore();
      vi.mocked(closeBrowserSession).mockClear();
      await host.browserSweep.closeAll();
    }
  });

  it("is closed for a bot waiting on a full limit only once it sat unused for the idle time and keeps its sign-ins", async () => {
    ready();
    const { host } = setup(undefined, { cloudHome: true, turnResources: holding(["bot-a", "bot-t"]), browsersAtOnce: () => 2 });
    for (const [session, spec] of [["bot-a", keepsSignIns], ["bot-t", temporary]] as const) {
      expect(await host.browserRoom.enter(session, Date.now() + 1_000)).toBeNull();
      expect(await host.browserRuntime.closeIfIdle(session, HOUR * 1_000, spec)).toBe(false);
    }
    // Just used: the waiting bot is told why, and the turn keeps both.
    expect(await host.browserRoom.enter("bot-b", Date.now() + 100)).toMatch(/^2 browsers are already open/);
    expect(closedSessions()).toEqual([]);
    anHourLater();
    expect(await host.browserRoom.enter("bot-b", Date.now() + 1_000)).toBeNull();
    // The temporary browser would lose its sign-ins, so the turn keeps it.
    expect(closedSessions()).toEqual(["bot-a"]);
    expect(host.browserRoom.open).toBe(2);
  });

  it("counts toward the limit when a person's view started it, but not the person's own Chrome", async () => {
    ready();
    const { host } = setup(undefined, { cloudHome: true, browsersAtOnce: () => 1 });
    // The live view tells agent-browser's runtime directly; the router hides it, so it is found through a call.
    const closing = vi.spyOn(BrowserRuntime.prototype, "closeIfIdle");
    await host.browserRuntime.closeIfIdle("bot-viewed", 1);
    const agentBrowser = closing.mock.contexts[0] as BrowserRuntime;
    closing.mockRestore();
    await agentBrowser.launched("bot-viewed", keepsSignIns);
    await agentBrowser.launched("bot-mine", { command: ENGINE, env: { AGENT_BROWSER_CDP: "http://127.0.0.1:9222" } });
    expect(host.browserRoom.open).toBe(1);
  });
});

describe("boxed browsers and the files a turn uploads", () => {
  afterEach(() => chromeLauncher.boxWith(() => null));

  it.each([null, "report.txt", "Report.txt"])("gives Chrome on Windows a private copy of a workspace file (name: %s)", async (name) => {
    const work = realpathSync(mkdtempSync(join(tmpdir(), "omb-host-upload-windows-")));
    try {
      const file = join(work, "report.txt");
      writeFileSync(file, "report");
      const { host } = setup("chrome");
      vi.stubGlobal("process", { ...process, platform: "win32" });
      const [staged] = await host.uploadPaths([{ file, name }], "bot-scout", { command: "omb-cdp", args: ["bot:scout"], env: {} });
      vi.unstubAllGlobals();
      expect(staged!.startsWith(join(DATA_DIR, "browser-uploads"))).toBe(true);
      expect(readFileSync(staged!, "utf8")).toBe("report");
    } finally {
      vi.unstubAllGlobals();
      rmSync(work, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === "win32").each([false, true])("keeps workspace bytes through a symlink swap while Chrome waits for a picker (boxed: %s)", async (boxed) => {
    const work = realpathSync(mkdtempSync(join(tmpdir(), "omb-host-upload-")));
    try {
      const secret = join(work, "secret.txt");
      const workspace = join(work, "workspace");
      mkdirSync(workspace);
      const source = join(workspace, "report.txt");
      writeFileSync(source, "report");
      writeFileSync(secret, "outside secret");
      const checked = uploadableFiles([source], [workspace]);
      if ("error" in checked) throw new Error(checked.error);
      const box = { bwrap: "/usr/bin/bwrap", options: ["--unshare-pid"], seccomp: null };
      const { host } = setup("chrome", { cloudHome: true, ...(boxed ? { browserBox: () => box } : {}) });
      const paths = await host.uploadPaths(checked.files.map((file) => ({ file, name: null })), "bot-scout", { command: "omb-cdp", args: ["bot:scout"], env: {} });
      const choosers = new FileChoosers();
      let opened!: (params: Params) => void;
      const uploaded: Array<{ method: string; files: unknown; bytes: string[] }> = [];
      const session = {
        on: (_method: string, listener: (params: Params) => void) => { opened = listener; return () => {}; },
        send: async (method: string, params: Params) => { uploaded.push({ method, files: params.files, bytes: (params.files as string[]).map((path) => readFileSync(path, "utf8")) }); return {}; },
      } as unknown as CdpSession;
      choosers.watch(session);
      const answering = choosers.answer(paths);
      rmSync(source);
      symlinkSync(secret, source);
      opened({ frameId: "F", backendNodeId: 7, mode: "selectSingle" });
      await answering;
      expect(uploaded).toEqual([{ method: "DOM.setFileInputFiles", files: [expect.stringMatching(/browser-uploads/)], bytes: ["report"] }]);
      expect(paths[0]).not.toBe(source);
      expect(readFileSync(paths[0]!, "utf8")).toBe("report");
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });

  it("are copied into that browser's own profile, the one folder of the disk its box shows Chrome", async () => {
    const work = realpathSync(mkdtempSync(join(tmpdir(), "omb-host-upload-")));
    const file = join(work, "report.txt");
    writeFileSync(file, "report");
    const box = { bwrap: "/usr/bin/bwrap", options: ["--unshare-pid"], seccomp: null };
    const boxed = setup(undefined, { cloudHome: true, browserBox: () => box }).host;
    const session = "bot-scout";
    const [linked] = await boxed.uploadPaths([{ file, name: null }], session, { command: "agent-browser", env: {} });
    expect(linked!.startsWith(join(DATA_DIR, "agent-browser-profiles"))).toBe(true);
    expect(readFileSync(linked!, "utf8")).toBe("report");
    const plain = setup(undefined, { cloudHome: true }).host;
    expect(await plain.uploadPaths([{ file, name: null }], session, { command: "agent-browser", env: {} }), "unboxed, the file is given as it is").toEqual([file]);
    rmSync(work, { recursive: true, force: true });
  });
});

describe("global external browser control mode", () => {
  it("routes sessions through native CDP mychrome: keys regardless of built-in engine, updates prompt and summary, and switches back cleanly", async () => {
    const { cfg, host } = setup("agent-browser");
    cfg.browserEngine = { engine: "agent-browser", mode: "external", attachCdpUrl: "9222" };
    await host.browserEngineSwitched();

    const browser = await host.browserIntegration("scout", undefined, turn);
    expect(browser?.spec).toEqual({ command: "omb-cdp", args: ["mychrome:bot:scout"], env: {} });
    expect(host.browserSystemPrompt(undefined)).toContain("EXTERNAL desktop browser");
    expect(host.browserSystemPrompt(undefined)).not.toContain("You have your own built-in web browser");
    expect(host.signedInSitesRefusal(undefined)).toContain("your own Chrome");
    expect(await host.signedInSitesTarget({ bot: "scout" }, "team")).toMatchObject({ status: 409 });
    expect(host.engineSummary({ kind: "unavailable", reason: "no agent-browser", myChrome: true })).toMatchObject({
      kind: "engine",
      engine: "agent-browser",
      mode: "external",
      attachCdpUrl: "9222",
    });

    cfg.browserEngine = { engine: "chrome", mode: "built-in" };
    await host.browserEngineSwitched();
    const builtIn = await host.browserIntegration("scout", undefined, turn);
    expect(builtIn?.spec).toEqual({ command: "omb-cdp", args: ["bot:scout"], env: {} });
    expect(host.browserSystemPrompt(undefined)).toBe(UNIFIED_BROWSER_SYSTEM_PROMPT);
    expect(host.engineSummary({ kind: "engine", version: "0.37.0", myChrome: true }).mode).toBeUndefined();
  });
});
