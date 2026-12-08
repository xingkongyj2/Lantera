// The bots' browser as the server hosts it: the engine's runtime and live view, which session a bot's browser is, and
// the integration a turn mounts. browserEngine.engine picks agent-browser (the default) or the new Chrome engine; a
// person's own Chrome (My Chrome) stays on agent-browser either way.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import type { AppConfig } from "../config.ts";
type Audience = "team";
const audienceBrowserSuffix = (_audience: Audience): string => "";
import { browserEngineAttachCdpUrl, browserProfilePartitionId, browserProfilePartitionTarget, builtInBrowserEnabled, DATA_DIR } from "../config.ts";
import { BrowserRuntime, TransportError, attachesToChrome, browserRuntimeEnv, formatBrowserTiming } from "../browser-runtime.ts";
import { RelayTimeout, relay, relayCommand, relayInput } from "../browser-relay.ts";
import { browserSteps } from "../browser-steps.ts";
import { BrowserLive } from "../browser-live.ts";
import { BrowserThreadTabs } from "../browser-thread-tabs.ts";
import { browserEgress, type EgressSetup } from "../browser/egress/registry.ts";
import { releaseEndedGates } from "../browser/egress/release-ended.ts";
import {
  agentBrowserIntegration,
  browserDaemonFile,
  browserEngineEncryptionKey,
  prepareBrowserSessionState,
  clearBrowserSessionState,
  closeBrowserSession,
  browserEngineStatus,
  browserSessionsDirectory,
  inRunningBrowser,
  browserSessionId, isTemporaryBrowserSession, browserProfileDirectory,
  noteBrowserEngineUnavailable,
  setBrowserViewport,
} from "../browser-engine.ts";
import { BrowserRoom, defaultBrowserRoomSize, spareForRoom } from "../browser-room.ts";
import { BrowserSweep, browserIdleMs, type BrowserCleanupWireRequest } from "../browser-lifecycle-cleanup.ts";
import { exportSiteCookies, listSignedInSites, mergeCookiesIntoAgentBrowserState, signOutOfSites, type BrowserSitesTarget, type CookieExportPayload, type SignedInSites } from "../browser-sites.ts";
import { exportedToWritableCookies } from "../browser/cookie-sync.ts";
import { namedUploadPaths } from "../browser-upload.ts";
import { createBrowserDaemons } from "./browser-daemons.ts";
import { browserSessionHolders, isBrowserSessionHeld } from "./browser-seats.ts";
import type { BrowserSitesRef } from "../routes/browser-sites.ts";
import { chromeLauncher } from "../browser/chrome/launcher.ts";
import { LAUNCHER_SECCOMP_FD, browserLanguage, type LauncherBox } from "../browser/chrome/wrapper.ts";
import type { HostKind } from "../browser/chrome/flags.ts";
import { browserControlMode, browserEngineKind, browserPaneWanted, cloudDisplayWanted, externalBrowserProfileMode, type BrowserControlMode, type BrowserEngineConfig, type BrowserEngineKind, type ExternalBrowserProfileMode } from "../browser/config.ts";
import { dedicatedExternalBrowserDir, externalBrowserUnavailableMessage, launchAndWaitExternalBrowser, probeExternalBrowser, resolveExternalBrowserWsUrl, toPublicExternalBrowserProbe, type PublicExternalBrowserProbe } from "../browser/external-cdp.ts";
import { importDefaultBrowserProfile, type ExternalProfileImportResult } from "../browser/external-profile-import.ts";
import { parseSocks5Proxy } from "../browser/egress/policy.ts";
import type { Decider } from "../decider/index.ts";
import { ChromeEngine, chromeTarget, LiveRouter, profileKey, RuntimeRouter } from "../browser/engines.ts";
import { BrowserFramework } from "../browser/framework/framework.ts";
import { ceilingLines, createBrowserCeiling, killChrome, startCeilingLoop, statmBytes } from "../browser/memory-ceiling.ts";
import { BROWSER_CGROUP_ENV, browserCgroupDir, containInGroup, groupOomKills } from "../browser/memory-cgroup.ts";
import { browserProcessTree } from "../browser-processes.ts";
import { pssBytes } from "../bot-memory-cap.ts";
import { boxMemory } from "../box-memory.ts";
import { EXTERNAL_BROWSER_SYSTEM_PROMPT, UNIFIED_BROWSER_SYSTEM_PROMPT } from "../browser/prompt.ts";
import { browserRoot } from "../browser/chrome/profile.ts";
import { BrowserLastPages } from "../browser/last-pages.ts";
import type { BrowserTarget } from "../browser/service.ts";
import { PaneBackend } from "../browser/pane/backend.ts";
import { desktopPaneLink, PaneLink, type PanePort } from "../browser/pane/link.ts";
import { cookieRequests } from "../browser/cookies/requests.ts";
import { keyStoreFor, systemFiles } from "../browser/cookies/sources.ts";
import { sweep as sweepCookieCopies } from "../browser/cookies/snapshot.ts";
import { passkeyAnnotation } from "../browser/passkey-notice.ts";
import type { EngineBrowsers } from "../engine-memory.ts";
import { createBrowserReclaim, reclaimable } from "./browser-reclaim.ts";
import { BROWSER_TASKS, processBudget } from "../process-room.ts";
import { idleAfter } from "../drivers/session-idle.ts";
import { augmentedPath } from "../env-path.ts";
import { harnessMcpTokenEnv } from "../harness-mcp-token.ts";
import type { FillLoginDeps } from "../login-fill.ts";
import { AGENTS_NODE_FLAG, SPAWNED_PROXIES } from "../proxy-paths.ts";
import type { Store } from "../store.ts";
import type { TurnResources } from "../turn-resources.ts";

export interface BrowserHostDeps {
  cfg: AppConfig;
  /** Current application language for every built-in browser launch. */
  language?(): string | undefined;
  /** The store is built after this host, so it is read when used. */
  store(): Pick<Store, "bots" | "bot" | "botByThread">;
  turnResources: Pick<TurnResources, "free" | "holder" | "onClaim"> & Partial<Pick<TurnResources, "hasPrefix" | "holdersWithPrefix">>;
  activeInternalGenerationByThread: ReadonlyMap<string, string>;
  mintInternalCapability(capability: {
    botId: string; threadId: string; generation: string; browserSession: string; kind: "browser";
    depth: number; skillAuthoring: boolean; createdBots: number; openedThreads: number;
  }): string;
  DESKTOP_MANAGED: boolean;
  /** Local source dev server (`pnpm dev:server`): runs on the developer's own machine, so desktop egress (e.g. proxy fake-IP) applies. */
  LOCAL_DEV?: boolean;
  devPane?: { port: PanePort; connected(): boolean } | null;
  CLOUD_HOME: unknown;
  /** A shared company workspace: the server's network is the operator's, so the stored local-sites switch and allow-list are ignored. */
  HOSTED_WORKSPACE?: boolean;
  PORT: number;
  device?: EgressSetup["device"];
  engineMemory?: { useBrowsers(browsers: EngineBrowsers): void; selfHosted?(): boolean; roomFactor?(): number; reclaimIdle?(): Promise<boolean>; memoryShort?(times?: number): boolean; stopForBrowser?(threadId: string): boolean };
  audienceOf?(threadId: string): Audience;
  browserBox?(seccompFd: number, ro: readonly string[]): LauncherBox | null;
  browsersAtOnce?(): number;
  /** Optional System-1 Decider powering sub-second `agent_browser_act` element selection. */
  decider?: Pick<Decider, "choose">;
}

type Spec = { command: string; args?: readonly string[]; env: Record<string, string> };
const BOT_SESSION = /^bot-[A-Za-z0-9_.-]+$/;
export function sandboxInUse(runtime: Pick<BrowserRuntime, "working">, session: string): boolean {
  return runtime.working(session);
}
const BROWSER_IDLE_FLOOR_MS = 60_000;

export type HostedBrowserSitesTarget =
  | { kind: "agent"; target: BrowserSitesTarget }
  | { kind: "chrome"; target: BrowserTarget };

export function createBrowserHost(deps: BrowserHostDeps) {
  const { cfg, turnResources, activeInternalGenerationByThread, mintInternalCapability, DESKTOP_MANAGED, CLOUD_HOME, PORT } = deps;
  chromeLauncher.setLanguageProvider(deps.language);
  const store: Pick<Store, "bots" | "bot" | "botByThread"> = { get bots() { return deps.store().bots; }, bot: (id: string) => deps.store().bot(id),
    botByThread: (threadId: string) => deps.store().botByThread(threadId) };

  // Where turns wait for room (a self-hosted server under its pids limit), a new browser also waits for room for its
  // processes. `runs` is read only when a browser call asks, after usedBrowserSessions exists.
  const processRoom = deps.engineMemory?.selfHosted?.() ? processBudget.browserRoom((session) => browserRunning(session, usedBrowserSessions.get(session))) : null;
  // Only a bot waiting for a slot closes a browser a running turn holds; the idle sweep below never does.
  const browserRoom = new BrowserRoom({
    max: deps.browsersAtOnce ?? (() => defaultBrowserRoomSize()),
    spare: (session) => spareForRoom(agentBrowserRuntime.spare(session), { holds: isBrowserSessionHeld(turnResources, session), idleMs: idleMs() }),
    close: (session) => agentBrowserRuntime.closeIfIdle(session, 1),
    // Short of room for its processes, an idle engine goes before this browser waits or is refused (session-idle.ts).
    ...(processRoom ? { admit: async (session: string) => {
      if (processBudget.short(BROWSER_TASKS, 0)) await deps.engineMemory?.reclaimIdle?.().catch(() => false);
      return processRoom.enter(session);
    } } : {}),
  });
  const agentBrowserThreadTabs = new BrowserThreadTabs();
  const browserLastPages = new BrowserLastPages(join(browserRoot(DATA_DIR), "last-pages.json"));
  const agentBrowserRuntime: BrowserRuntime = new BrowserRuntime({
    closeBrowser: (session, spec) => closeBrowserSession(spec.command, browserRuntimeEnv({ ...spec.env, AGENT_BROWSER_SESSION: session })),
    applyViewport: (spec, size) => setBrowserViewport(spec.command, spec.env, size),
    // A browser a person's view started counts toward the limit too. It is not refused, so a bot's next new one waits.
    launch: {
      ready: (spec) => chromeLauncher.ready(spec),
      started: (session, spec) => {
        if (!attachesToChrome(spec.env ?? {})) browserRoom.entered(session);
        return chromeLauncher.started(session, spec);
      },
      stopped: (session) => chromeLauncher.stopped(session),
    },
    room: browserRoom,
    relayCommand: (spec, session, command, timeoutMs) => relayCommand(spec, session, command, timeoutMs).catch((error: unknown) => {
      throw error instanceof RelayTimeout ? new TransportError(error.message) : error;
    }),
    threadTabs: agentBrowserThreadTabs,
    lastPages: browserLastPages,
    tabCommand: (session, spec, args, timeoutMs) => inRunningBrowser(spec.command, browserRuntimeEnv({ ...spec.env, AGENT_BROWSER_SESSION: session }), args, timeoutMs),
    isThreadWatched: (session, threadId) => agentBrowserLive.hasViewerFor(session, threadId),
    steps: browserSteps,
    onTiming: process.env.OMB_BROWSER_TIMING === "1" ? (timing) => console.info(formatBrowserTiming(timing)) : undefined,
  });
  const browserBox = deps.browserBox;
  const boxed = Boolean(browserBox?.(LAUNCHER_SECCOMP_FD, []));
  if (browserBox) chromeLauncher.boxWith(() => browserBox(LAUNCHER_SECCOMP_FD, []));
  const agentBrowserLive = new BrowserLive({ runtime: agentBrowserRuntime, threadTabs: agentBrowserThreadTabs, lastPages: browserLastPages, devTools: {
    url: (port) => relay(port, { action: "cdp_url" }, { timeoutMs: 5_000, maxBytes: 65_536 }).then((answer) => answer.data?.cdpUrl),
  } });
  const host: HostKind = DESKTOP_MANAGED ? "desktop" : CLOUD_HOME || existsSync("/.dockerenv") ? "container" : "server";
  // On local desktop (packaged or dev Electron bridge), keep browsers open on their final page unless idleTimeoutMinutes is explicitly configured.
  const paneLink = DESKTOP_MANAGED
    ? desktopPaneLink(true)
    : deps.devPane
      ? new PaneLink(deps.devPane.port, { readyWaitMs: 2_000 })
      : null;
  const desktopPaneActive = () => (DESKTOP_MANAGED ? Boolean(paneLink) : Boolean(paneLink && (deps.devPane?.connected() || paneLink.available)));
  const idleMs = () => {
    if ((DESKTOP_MANAGED || desktopPaneActive()) && cfg.browserEngine?.idleTimeoutMinutes === undefined) return 0;
    const configured = browserIdleMs(cfg, { cloudHome: Boolean(CLOUD_HOME) });
    return idleAfter(configured, Math.min(configured, BROWSER_IDLE_FLOOR_MS), deps.engineMemory?.roomFactor?.() ?? 1);
  };
  const isExternalBrowserMode = (): boolean => browserControlMode(cfg) === "external";
  const externalProbeOptions = (cdpUrl?: string, externalProfile?: ExternalBrowserProfileMode) => {
    const target = cdpUrl !== undefined ? cdpUrl.trim() : (browserEngineAttachCdpUrl(cfg) ?? "");
    return {
      attachCdpUrl: target || null,
      externalProfile: externalProfile ?? externalBrowserProfileMode(cfg),
      dedicatedUserDataDir: dedicatedExternalBrowserDir(DATA_DIR),
    };
  };
  const isAttachedSpec = (session: string, spec: { command: string; args?: readonly string[]; env: NodeJS.ProcessEnv }): boolean => {
    if (attachesToChrome(spec.env)) return true;
    const key = chromeTarget(session, spec)?.key;
    return key !== undefined && (key.startsWith("mychrome:") || key.startsWith("cdp:"));
  };
  const chromeEngine = new ChromeEngine({
    dataDir: DATA_DIR,
    host,
    ...(paneLink ? { pane: { backend: new PaneBackend(paneLink, DATA_DIR, (key) => browserEgress.open(key), { identity: () => cfg.browserEngine?.paneIdentity ?? "native" }), wanted: () => browserPaneWanted(cfg, { desktopPane: desktopPaneActive() }) } } : {}),
    external: {
      resolveWsUrl: () => resolveExternalBrowserWsUrl(externalProbeOptions()),
      active: () => isExternalBrowserMode(),
    },
    egressPort: (key) => browserEgress.open(key),
    egressNotice: (key) => browserEgress.takeNotice(key),
    idleMs,
    language: deps.language,
    cloudDisplay: () => cloudDisplayWanted(cfg, host),
    held: (session) => isBrowserSessionHeld(turnResources, session),
    lastPages: browserLastPages,
    log: (line) => console.warn(line),
  });
  const browserFramework = new BrowserFramework({
    decider: deps.decider,
    config: () => cfg,
    dataDir: DATA_DIR,
  });
  const EXTERNAL_CONNECT_ERR = /No running Chrome instance|remote-debugging|Failed to connect to Chrome|ECONNREFUSED|auto-connect|DevToolsActivePort/i;
  const enrichExternalError = async (session: string, spec: { command: string; args?: readonly string[]; env: NodeJS.ProcessEnv }, answer: unknown): Promise<unknown> => {
    if (!isExternalBrowserMode() || !isAttachedSpec(session, spec) || chromeTarget(session, spec)) return answer;
    const record = answer as { isError?: unknown; content?: Array<{ type?: string; text?: string }> } | null;
    if (!record || record.isError !== true || !Array.isArray(record.content)) return answer;
    const combined = record.content.map((part) => (part.type === "text" && typeof part.text === "string" ? part.text : "")).join("\n");
    if (!EXTERNAL_CONNECT_ERR.test(combined)) return answer;
    const probe = await probeExternalBrowser(externalProbeOptions()).catch(() => null);
    if (!probe || probe.available) return answer;
    return { ...record, content: [{ type: "text", text: externalBrowserUnavailableMessage(probe) }] };
  };
  const browserRuntime = new RuntimeRouter(agentBrowserRuntime, chromeEngine, {
    refusal: (session, spec, params) => (isAttachedSpec(session, spec) ? null : browserEgress.callRefusal(params)),
    room: (session, spec, params) => (!processRoom || isAttachedSpec(session, spec) || (params as { name?: unknown } | null)?.name === "agent_browser_close"
      ? Promise.resolve(null) : processRoom.enter(session)),
    annotate: (spec, result) => passkeyAnnotation(chromeEngine.onPane(spec) ? "pane" : DESKTOP_MANAGED ? "desktop" : "server")(spec, result),
    afterCall: (session, spec, answer) => enrichExternalError(session, spec, withCeilingNote(session, answer)),
    framework: browserFramework,
  });
  const browserLive = new LiveRouter(agentBrowserLive, chromeEngine);
  const usedBrowserSessions = new Map<string, Spec>();
  const audiences = { variants: () => [""], note: (_suffix: string) => {} };
  const browserAudience = (_threadId: string | undefined): Audience => "team";
  const egressHost = DESKTOP_MANAGED || deps.LOCAL_DEV ? "desktop" : "server";
  // Self-hosted servers only: the owner's switch for this server's own sites and its local network. A shared company
  // workspace's network is the operator's, so its stored switch and allow-list are ignored, like MausBot Cloud's.
  const hostedServer = egressHost === "server" && Boolean(deps.HOSTED_WORKSPACE);
  const sitesSwitch = egressHost === "server" && !hostedServer;
  browserEgress.configure({ host: egressHost, config: () => (hostedServer ? undefined : cfg.browserEngine?.egress) });
  /** A live bot's, profile's or temporary browser of this data dir, for any audience. */
  const belongs = (session: string) => isTemporaryBrowserSession(session) || audiences.variants().some((suffix) =>
    store.bots.some((bot) => browserSessionId(bot.id + suffix, "") === session)
    || (cfg.browserProfiles ?? []).some((profile) => !usesMyChrome(profile.id) && browserSessionId("", browserProfilePartitionId(profile) + suffix) === session));
  // The agent-browser daemon outlives its MCP transport and this server; My Chrome is the person's own. A Cloud home's
  // HOME is this server's alone, so a deleted bot's browser there is closed too.
  const agentBrowserSweep = new BrowserSweep({
    engine: () => { const engine = browserEngineStatus(); return engine.kind === "ready" ? engine.binaryPath : null; },
    owns: (session) => belongs(session) || (Boolean(CLOUD_HOME) && BOT_SESSION.test(session)),
    live: (session) => usedBrowserSessions.has(session) && belongs(session),
    held: (session) => isBrowserSessionHeld(turnResources, session),
    closeIdle: (session) => browserRuntime.closeIfIdle(session, idleMs(), usedBrowserSessions.get(session)),
  });
  // A browser that has ended keeps no loopback listener: its gate opens again with it, on the same port where it can, and
  // the session's launch settings are worked out again then.
  const releaseGates = () => releaseEndedGates({ sessions: () => browserEgress.sessions(), release: async (session) => { usedBrowserSessions.delete(session); await browserEgress.release(session); },
    env: (session) => { const spec = usedBrowserSessions.get(session); return spec && !chromeTarget(session, spec) ? spec.env : null; },
    running: (session) => browserRunning(session, usedBrowserSessions.get(session)),
    inUse: (session) => isBrowserSessionHeld(turnResources, session) || agentBrowserRuntime.working(session) });
  let gateTimer: ReturnType<typeof setInterval> | undefined;
  // Every 15 s, and every 3 s while a browser is large with memory getting short: a browser can take a small home's memory in minutes.
  let ceilingLoop: { stop(): void } | undefined;
  const browserSweep = {
    start() {
      gateTimer = setInterval(() => void releaseGates().catch(() => undefined), 60_000);
      gateTimer.unref?.();
      if (browserCeiling) ceilingLoop = startCeilingLoop(() => browserCeiling.tick());
      agentBrowserSweep.start();
      chromeEngine.start({ inUse: browserEngineKind(cfg, { desktopPane: desktopPaneActive() }) === "chrome" || isExternalBrowserMode(), prepare: builtInBrowserEnabled(cfg) });
      return browserSweep;
    },
    closeAll: () => {
      clearInterval(gateTimer);
      ceilingLoop?.stop();
      return agentBrowserSweep.closeAll();
    },
  };
  // Linux servers only: there a browser's proportional size can be read, and its memory is the home's. A Cloud home's root
  // supervisor may also have put the bots' Chrome under a kernel memory limit (browser/memory-cgroup.ts).
  const browserGroup = process.platform === "linux" ? browserCgroupDir(process.env[BROWSER_CGROUP_ENV]) : null;
  const browserCeiling = process.platform === "linux" && !DESKTOP_MANAGED ? createBrowserCeiling({
    ...(browserGroup ? {
      kernelKills: () => groupOomKills(browserGroup),
      contain: ({ pids, daemon }: { pids: readonly number[]; daemon?: number }) => { containInGroup(browserGroup, pids.filter((pid) => pid !== daemon)); },
    } : {}),
    lines: ceilingLines(boxMemory().bytes),
    browsers: async () => (await Promise.all(browserOwners().map(async ({ pid, session }) => {
      const spec = usedBrowserSessions.get(session);
      const tree = spec ? await browserProcessTree(spec.command, pid, session) : null;
      return tree ? [{ session, pids: [...tree.members.keys()], daemon: tree.daemon, started: tree.members }] : [];
    }))).flat(),
    pss: (pid) => pssBytes(pid),
    quiet: (session) => !agentBrowserRuntime.working(session),
    tabs: async (session) => {
      const tabs = (await inRunningSession(session, ["tab", "list"]))?.tabs;
      return Array.isArray(tabs) ? tabs.flatMap((tab: { tabId?: unknown; title?: unknown; url?: unknown; active?: unknown }) =>
        typeof tab.tabId === "string" ? [{ tabId: tab.tabId, title: String(tab.title ?? ""), url: String(tab.url ?? ""), active: tab.active === true }] : []) : null;
    },
    closeTab: async (session, tabId) => (await inRunningSession(session, ["tab", "close", tabId])) !== null,
    // Memory relief's rules under ordinary shortage; which bots have a turn running is not known here.
    close: async (session) => {
      const spec = usedBrowserSessions.get(session);
      if (!spec) return false;
      const working = agentBrowserRuntime.working(session), spare = agentBrowserRuntime.spare(session);
      const candidate = { session, held: isBrowserSessionHeld(turnResources, session), working, running: browserRunning(session, spec),
        attached: Boolean(chromeTarget(session, spec)) || attachesToChrome(spec.env), watched: spare === null && !working, turnRunning: false,
        savesSignIns: spare?.savesSignIns ?? spec.env.AGENT_BROWSER_RESTORE_SAVE === "auto" };
      return reclaimable(candidate, false) && browserRuntime.closeUnused(session, spec);
    },
    memoryShort: (times) => deps.engineMemory?.memoryShort?.(times) ?? false,
    quickSize: (pids) => statmBytes(pids),
    // The holder's turn is stopped first, so its line says the browser was closed; Chrome's memory then comes back at once,
    // and the daemon closes once no turn holds it (closeForMemory). Where no engine of this server runs the turn, Chrome is
    // still stopped, and the turn's next browser call fails with no line about memory.
    forceClose: async (browser) => {
      const spec = usedBrowserSessions.get(browser.session);
      if (!spec || chromeTarget(browser.session, spec) || attachesToChrome(spec.env)) return false;
      const holders = browserSessionHolders(turnResources, browser.session);
      let ending = false;
      for (const holder of holders) {
        if (deps.engineMemory?.stopForBrowser?.(holder.threadId) === true) ending = true;
      }
      killChrome(browser);
      if (!ending) void closeForMemory(browser.session, spec);
      return true;
    },
  }) : null;
  function inRunningSession(session: string, args: string[]): Promise<Record<string, unknown> | null> {
    const spec = usedBrowserSessions.get(session);
    return spec ? inRunningBrowser(spec.command, browserRuntimeEnv({ ...spec.env, AGENT_BROWSER_SESSION: session }), args).catch(() => null) : Promise.resolve(null);
  }
  function withCeilingNote(session: string, result: unknown): unknown {
    const content = (result as { content?: unknown } | null)?.content;
    const note = Array.isArray(content) ? browserCeiling?.takeNote(session) : null;
    if (!note || !Array.isArray(content)) return result;
    return { ...(result as object), content: [...content, { type: "text", text: note }] };
  }
  // The viewer and the agent must address the SAME temporary browser.
  const temporaryBrowserSessions = new Map<string, string>();
  /** The suffix an audience gives a browser's name, remembered so a deletion erases every audience's browser. */
  function noted(audience: Audience): string {
    const suffix = audienceBrowserSuffix(audience);
    audiences.note(suffix);
    return suffix;
  }
  function sessionFor(botId: string, profile: string | undefined, suffix: string): string {
    if (profile === "guest") {
      const key = botId + suffix;
      let session = temporaryBrowserSessions.get(key);
      if (!session) {
        session = browserSessionId(key, "guest");
        temporaryBrowserSessions.set(key, session);
      }
      return session;
    }
    const target = profile ? browserProfilePartitionTarget(cfg, profile) : null;
    return browserSessionId(botId + suffix, target ? target.partitionId + suffix : "");
  }
  function currentBrowserSession(botId: string, profile: string | undefined, audience: Audience = "team"): string {
    return sessionFor(botId, profile, noted(audience));
  }
  /** Every audience's browser of a bot as it is named now; a temporary one only once it started. */
  function browserSessionsOf(botId: string, profile: string | undefined): string[] {
    return audiences.variants().flatMap((suffix) => {
      if (profile !== "guest") return [sessionFor(botId, profile, suffix)];
      const session = temporaryBrowserSessions.get(botId + suffix);
      return session ? [session] : [];
    });
  }
  async function forgetTemporaryBrowser(botId: string): Promise<void> {
    await Promise.all(audiences.variants().map((suffix) => forgetTemporaryKey(botId + suffix)));
  }
  async function forgetTemporaryKey(key: string): Promise<void> {
    const session = temporaryBrowserSessions.get(key);
    if (!session) return;
    temporaryBrowserSessions.delete(key);
    const spec = usedBrowserSessions.get(session);
    usedBrowserSessions.delete(session);
    if (chromeTarget(session, spec)) {
      await chromeEngine.service.close(session);
      return;
    }
    const engine = browserEngineStatus();
    if (engine.kind !== "ready") return;
    const closed = await clearBrowserSessionState(engine.binaryPath, session, {
      env: { PATH: augmentedPath() }, encryptionKey: browserEngineEncryptionKey(),
    });
    if (closed) await browserRuntime.close(session);
    else console.warn(`temporary browser ${session}: could not close its session; run agent-browser --session ${session} close on this server`);
  }
  function myChromeAvailable(): boolean {
    return DESKTOP_MANAGED || Boolean(deps.LOCAL_DEV) || browserEngineAttachCdpUrl(cfg) !== null;
  }
  function lentChromeSummary(): Record<string, never> {
    return {};
  }
  function usesMyChrome(profileId: string | undefined): boolean {
    if (isExternalBrowserMode()) return true;
    return Boolean(profileId) && myChromeAvailable()
      && cfg.browserProfiles?.some((profile) => profile.id === profileId && profile.browser === "chrome") === true;
  }
  /** Probes whether an external browser is currently reachable via CDP (dedicated profile, explicit URL, or existing browser discovery). */
  async function checkExternalBrowser(cdpUrl?: string, externalProfile?: ExternalBrowserProfileMode): Promise<PublicExternalBrowserProbe> {
    return toPublicExternalBrowserProbe(await probeExternalBrowser(externalProbeOptions(cdpUrl, externalProfile)));
  }
  /** Launches the external browser (dedicated zero-popup Chrome or existing browser) and waits for its CDP port to become ready. */
  async function launchExternalBrowser(cdpUrl?: string, externalProfile?: ExternalBrowserProfileMode): Promise<PublicExternalBrowserProbe> {
    return toPublicExternalBrowserProbe(await launchAndWaitExternalBrowser(externalProbeOptions(cdpUrl, externalProfile)));
  }
  /** Copies the user's complete default browser profile data into Lantera's dedicated zero-popup external browser directory. */
  async function importExternalBrowserProfile(): Promise<ExternalProfileImportResult> {
    for (const profile of chromeEngine.service.profiles()) {
      if (profile.key.startsWith("mychrome:") || profile.key.startsWith("cdp:")) {
        await chromeEngine.service.close(profile.session).catch(() => undefined);
      }
    }
    return importDefaultBrowserProfile({ targetDir: dedicatedExternalBrowserDir(DATA_DIR) });
  }
  /** `cloudUrl`: the session's browser runs on the bot's cloud computer, reached through this address. */
  function browserSessionSpec(binaryPath: string, session: string, profile: string | undefined, egressPort?: number, cdpUrl?: string, cloudUrl?: string) {
    const attachCdpUrl = cdpUrl ?? browserEngineAttachCdpUrl(cfg);
    const locale = browserLanguage(process.env, deps.language?.());
    return agentBrowserIntegration({
      binaryPath, session, encryptionKey: browserEngineEncryptionKey(), persistent: profile !== "guest", egressPort,
      env: { ...process.env, PATH: augmentedPath(), ...(locale ? { OMB_BROWSER_LANG: locale } : {}) },
      launcher: chromeLauncher.env(),
      ...(cloudUrl ? { attach: { cdpUrl: cloudUrl } } : usesMyChrome(profile) ? { attach: attachCdpUrl ? { cdpUrl: attachCdpUrl } : {} } : {}),
    });
  }
  function browserProfileIdOf(profile: string | undefined): string | undefined {
    const target = profile && profile !== "guest" ? browserProfilePartitionTarget(cfg, profile) : null;
    return target?.profileId ?? profile;
  }
  /**
   * Global external browser mode ALWAYS runs over Lantera's native CDP ConnectedBackend (supports Chrome 144-158
   * WebSocket-only `chrome://inspect/#remote-debugging`, auto-launches closed Chrome, and requires no agent-browser).
   * In built-in mode, follows the selected engine (`chrome` or `agent-browser`).
   */
  function onChrome(profile: string | undefined): boolean {
    if (isExternalBrowserMode()) return true;
    if (browserEngineKind(cfg, { desktopPane: desktopPaneActive() }) !== "chrome") return false;
    return !usesMyChrome(browserProfileIdOf(profile));
  }
  function chromeSpec(botId: string, profile: string | undefined, audience: Audience): { session: string; spec: ReturnType<ChromeEngine["spec"]> } {
    const suffix = noted(audience);
    const session = sessionFor(botId, profile, suffix);
    const target = profile && profile !== "guest" ? browserProfilePartitionTarget(cfg, profile) : null;
    const baseKey = profileKey(botId + suffix, session, { guest: profile === "guest", partitionId: target ? target.partitionId + suffix : null });
    const key = isExternalBrowserMode() ? `mychrome:${baseKey}` : baseKey;
    return { session, spec: chromeEngine.spec(session, key) };
  }
  /** The profile a bot's panel shows as desktop panes, or null when its browser is not one. */
  paneLink?.resolveWith((botId, threadId) => {
    const bot = store.bot(botId);
    if (!bot || bot.browser === false || !browserPaneWanted(cfg, { desktopPane: desktopPaneActive() }) || !onChrome(bot.browserProfile)) return null;
    const { session, spec } = chromeSpec(botId, bot.browserProfile, browserAudience(threadId ?? undefined));
    return chromeTarget(session, spec)?.key ?? null;
  });
  // A person's sign-in import, from their own browsers into a bot's. agent-browser keeps its profiles in its own encrypted
  // saved state, which only its running daemon writes: it takes none, and neither do temporary browsers or My Chrome.
  const cookieScratch = join(DATA_DIR, "browser", "cookie-import");
  // A copy an import left when the server stopped mid-read holds another browser's cookies in plain text.
  if (paneLink) void sweepCookieCopies(cookieScratch);
  paneLink?.answerCookieRequests(cookieRequests({
    files: systemFiles,
    keys: () => keyStoreFor(process.env),
    scratch: cookieScratch,
    destination: (botId, threadId) => {
      const bot = store.bot(botId);
      if (!bot || bot.browser === false || bot.browserProfile === "guest" || isExternalBrowserMode() || !onChrome(bot.browserProfile)) return null;
      const { session, spec } = chromeSpec(botId, bot.browserProfile, browserAudience(threadId ?? undefined));
      const target = chromeTarget(session, spec);
      return target ? chromeEngine.cookieSink(target) : null;
    },
    log: (line) => console.warn(line),
  }));
  /** Chrome for the new engine, the installed agent-browser otherwise. */
  function browserReady(profile: string | undefined): boolean {
    return onChrome(profile) ? chromeEngine.summary().kind === "engine" : browserEngineStatus().kind === "ready";
  }
  function turnIntegration(botId: string, session: string, turn: { threadId: string; generation: string }) {
    const token = mintInternalCapability({ botId, ...turn, browserSession: session,
      kind: "browser", depth: 0, skillAuthoring: false, createdBots: 0, openedThreads: 0 });
    return {
      command: process.execPath, args: [SPAWNED_PROXIES.harnessMcp, "browser"], env: {
        ...AGENTS_NODE_FLAG, [harnessMcpTokenEnv("browser")]: token, OMB_HARNESS_URL: `http://127.0.0.1:${PORT}`,
      },
    };
  }
  /** `opening`: the name of a browser tool call about to run, which may open the session's browser. */
  async function browserIntegration(botId: string, profile: string | undefined, turn?: { threadId: string; generation: string }, audience = browserAudience(turn?.threadId), _options: { opening?: string | null } = {}) {
    const profileTarget = profile && profile !== "guest" ? browserProfilePartitionTarget(cfg, profile) : null;
    const partitionId = profile === "guest" ? "guest" : (profileTarget?.partitionId ?? "");
    const browserProfileId = profileTarget?.profileId ?? profile;
    if (onChrome(profile)) {
      const { session, spec } = chromeSpec(botId, profile, audience);
      usedBrowserSessions.set(session, spec);
      return { profile: partitionId, session, spec, integration: turn ? turnIntegration(botId, session, turn) : spec };
    }
    const status = browserEngineStatus();
    if (status.kind !== "ready") {
      noteBrowserEngineUnavailable(status);
      return null;
    }
    const session = currentBrowserSession(botId, profile, audience);
    let resolvedExternalCdp: string | undefined;
    if (usesMyChrome(browserProfileId) && !browserEngineAttachCdpUrl(cfg)) {
      const probed = await probeExternalBrowser().catch(() => null);
      if (probed?.available) {
        if ((probed.source === "port-9222" || probed.source === "port-9229") && probed.endpoint) {
          resolvedExternalCdp = `http://${probed.endpoint}`;
        } else if (probed.source === "devtools-active-port" && probed.wsUrl && probed.browser !== "Google Chrome") {
          resolvedExternalCdp = probed.wsUrl;
        }
      }
    }
    const spec = browserSessionSpec(
      status.binaryPath,
      session,
      browserProfileId,
      usesMyChrome(browserProfileId) ? undefined : await browserEgress.open(session),
      resolvedExternalCdp,
    );
    usedBrowserSessions.set(session, spec);
    await prepareBrowserSessionState(status.binaryPath, session, { env: spec.env, persistent: profile !== "guest" && !attachesToChrome(spec.env), isCurrent: () => {
      const current = store.bot(botId);
      return !!current && current.browser !== false && builtInBrowserEnabled(cfg)
        && currentBrowserSession(current.id, current.browserProfile, audience) === session
        && (!turn || activeInternalGenerationByThread.get(turn.threadId) === turn.generation);
    } });
    if (!turn) return { profile: partitionId, session, spec, integration: spec };
    return { profile: partitionId, session, spec, integration: turnIntegration(botId, session, turn) };
  }
  /** A bot's browser as it runs or would run now, without preparing it; null while its engine is not installed. */
  async function currentBrowserSpec(botId: string, profile: string | undefined, audience: Audience = "team"): Promise<{ session: string; spec: Spec } | null> {
    if (onChrome(profile)) return chromeSpec(botId, profile, audience);
    const engine = browserEngineStatus();
    if (engine.kind !== "ready") return null;
    const session = currentBrowserSession(botId, profile, audience);
    const used = usedBrowserSessions.get(session);
    if (used) return { session, spec: used };
    const profileId = browserProfileIdOf(profile);
    return { session, spec: browserSessionSpec(engine.binaryPath, session, profileId, usesMyChrome(profileId) ? undefined : await browserEgress.open(session)) };
  }
  /** fill_login's reads and typing, on whichever engine runs the session. */
  function loginInput(session: string, spec: Spec, env: NodeJS.ProcessEnv): Pick<FillLoginDeps, "engine" | "insertText" | "press" | "click"> {
    if (chromeTarget(session, spec)) {
      const deps = chromeEngine.loginDeps(session);
      if (deps) return deps;
    }
    return { engine: (args) => inRunningBrowser(spec.command, env, args), ...relayInput(spec, session) };
  }
  function browserSystemPrompt(_profile: string | undefined): string {
    return isExternalBrowserMode() ? EXTERNAL_BROWSER_SYSTEM_PROMPT : UNIFIED_BROWSER_SYSTEM_PROMPT;
  }
  function signedInSitesRefusal(profile: string | undefined): string | null {
    return usesMyChrome(browserProfileIdOf(profile)) ? "This profile uses your own Chrome. Sign in and out of sites there." : null;
  }
  async function closeBrowser(session: string, spec: Spec): Promise<boolean> {
    if (!chromeTarget(session, spec)) return closeBrowserSession(spec.command, browserRuntimeEnv({ ...spec.env, AGENT_BROWSER_SESSION: session }));
    await chromeEngine.service.close(session);
    return true;
  }
  function closeThreadBrowserTabs(botId: string, threadId: string): void {
    browserLive.closeForThread(threadId);
    const bot = store.bot(botId);
    if (!bot) return;
    const session = currentBrowserSession(bot.id, bot.browserProfile);
    const spec = usedBrowserSessions.get(session);
    const runtimeSpec = spec ? { command: spec.command, args: [...(spec.args ?? [])], env: spec.env } : undefined;
    void browserRuntime.closeThreadTabs(session, runtimeSpec, threadId).catch(() => undefined);
  }
  let activeEngineKind: BrowserEngineKind = browserEngineKind(cfg, { desktopPane: desktopPaneActive() });
  let activeControlMode: BrowserControlMode = browserControlMode(cfg);
  let activeAttachCdpUrl: string | null = browserEngineAttachCdpUrl(cfg);
  /** Migrates saved/live cookies between `chrome` and `agent-browser` for all persistent bots & profiles before switching engines. */
  async function syncCookiesOnEngineSwitch(
    from: BrowserEngineKind,
    to: BrowserEngineKind,
    previousSessions: ReadonlyMap<string, Spec>,
  ): Promise<void> {
    if (from === to) return;
    const targets = new Map<string, { session: string; chromeKey: string; profileId: string | undefined }>();
    for (const bot of store.bots) {
      if (bot.browser === false || bot.browserProfile === "guest" || usesMyChrome(bot.browserProfile)) continue;
      const { session, spec } = chromeSpec(bot.id, bot.browserProfile, "team");
      const key = chromeTarget(session, spec)?.key;
      if (key && !targets.has(session)) {
        targets.set(session, { session, chromeKey: key, profileId: browserProfileIdOf(bot.browserProfile) });
      }
    }
    for (const profile of cfg.browserProfiles ?? []) {
      if (usesMyChrome(profile.id)) continue;
      const partitionId = browserProfilePartitionId(profile);
      const session = browserSessionId("", partitionId);
      const key = `shared:${partitionId}`;
      if (!targets.has(session)) {
        targets.set(session, { session, chromeKey: key, profileId: profile.id });
      }
    }
    if (!targets.size) return;
    const encryptionKey = browserEngineEncryptionKey();
    const agentStatus = browserEngineStatus();
    await Promise.allSettled([...targets.values()].map(async ({ session, chromeKey, profileId }) => {
      try {
        if (from === "agent-browser" && to === "chrome") {
          const existing = previousSessions.get(session);
          const env = existing && !chromeTarget(session, existing)
            ? existing.env
            : agentStatus.kind === "ready"
              ? browserSessionSpec(agentStatus.binaryPath, session, profileId).env
              : browserRuntimeEnv({ AGENT_BROWSER_SESSION: session, AGENT_BROWSER_ENCRYPTION_KEY: encryptionKey });
          const binaryPath = existing && !chromeTarget(session, existing)
            ? existing.command
            : agentStatus.kind === "ready"
              ? agentStatus.binaryPath
              : "";
          const exported = await exportSiteCookies(
            { binaryPath, session, env, encryptionKey },
            null,
            binaryPath ? {} : { engine: async () => null },
          );
          const writable = exportedToWritableCookies(exported.cookies);
          if (writable.length > 0) {
            await chromeEngine.importCookies({ session, key: chromeKey }, writable);
          }
        } else if (from === "chrome" && to === "agent-browser") {
          const exported = await chromeEngine.exportCookies({ session, key: chromeKey }, null);
          if (exported.cookies.length > 0) {
            const sessionsDir = browserSessionsDirectory(browserRuntimeEnv({ AGENT_BROWSER_SESSION: session }));
            mergeCookiesIntoAgentBrowserState(sessionsDir, session, encryptionKey, exported.cookies);
          }
        }
      } catch (error) {
        console.warn(`browser cookie sync (${from} → ${to}) failed for ${session}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }));
  }
  /** After browserEngine.engine / mode / surface / attachCdpUrl changed: migrates built-in cookies when switching engines, then closes old sessions and activates the new config. */
  async function browserEngineSwitched(): Promise<void> {
    const previous = activeEngineKind;
    const previousMode = activeControlMode;
    const previousAttach = activeAttachCdpUrl;
    const next = browserEngineKind(cfg, { desktopPane: desktopPaneActive() });
    const nextMode = browserControlMode(cfg);
    const nextAttach = browserEngineAttachCdpUrl(cfg);
    activeEngineKind = next;
    activeControlMode = nextMode;
    activeAttachCdpUrl = nextAttach;
    const modeOrAttachChanged = nextMode !== previousMode || nextAttach !== previousAttach;
    browserLive.closeAll();
    const previousSessions = new Map<string, Spec>();
    for (const [session, spec] of usedBrowserSessions) {
      if (!modeOrAttachChanged && attachesToChrome(spec.env)) continue;
      previousSessions.set(session, spec);
      usedBrowserSessions.delete(session);
    }
    if (previousMode !== "external" && nextMode !== "external") {
      await Promise.race([
        syncCookiesOnEngineSwitch(previous, next, previousSessions),
        sleep(8_000),
      ]).catch(() => undefined);
    }
    const closing: Array<Promise<unknown>> = [];
    for (const [session, spec] of previousSessions) {
      closing.push(closeBrowser(session, spec).then((closed) => {
        if (!closed) console.warn(`browser ${session}: could not close it after the browser engine changed`);
      }).catch(() => undefined));
    }
    closing.push(chromeEngine.service.closeAll().catch(() => undefined));
    await Promise.race([Promise.all(closing), sleep(8_000)]);
    chromeEngine.start({ inUse: next === "chrome" || nextMode === "external", prepare: builtInBrowserEnabled(cfg) });
  }
  /** Tears down dev-bridged panes when an external Electron dev window closes. */
  function disconnectDevPane(): void {
    paneLink?.disconnect();
    void browserEngineSwitched();
  }
  function browserRunning(session: string, spec: Spec | undefined): boolean {
    if (chromeTarget(session, spec)) return chromeEngine.service.runs(session);
    return existsSync(browserDaemonFile(browserRuntimeEnv({ ...spec?.env, AGENT_BROWSER_SESSION: session }), ".pid"));
  }
  const browserDaemons = createBrowserDaemons();
  /** Each running agent-browser daemon (its session's pid file) with the bots whose browser it is: one bot's own, or a
   * profile's several bots share. For the per-bot footprint (perf/bot-footprint.ts): one small file read a session. */
  function browserOwners(): Array<{ pid: number; start?: string; session: string; botIds: string[]; kind: "browser" }> {
    return [...usedBrowserSessions].flatMap(([session, spec]) => {
      // A browser attached to the person's own Chrome is theirs, not a bot's.
      if (chromeTarget(session, spec) || attachesToChrome(spec.env)) return [];
      let pid: number;
      try { pid = Number(readFileSync(browserDaemonFile(browserRuntimeEnv({ ...spec.env, AGENT_BROWSER_SESSION: session }), ".pid"), "utf8").trim()); } catch { return []; }
      // Only a pid checked to run this session's daemon (the file may outlive it on a Cloud's volume): browser-daemons.ts.
      const daemon = browserDaemons.owner(spec.command, session, pid);
      if (!daemon) return [];
      const botIds = store.bots.filter((bot) => browserSessionsOf(bot.id, bot.browserProfile).includes(session)).map((bot) => bot.id);
      return [{ ...daemon, session, botIds, kind: "browser" as const }];
    });
  }
  /** Closes the browsers of the conversations whose engine the memory cap stopped (bot-memory-cap.ts), as one stopped for
   * memory is: each conversation's own session, so on a Team Cloud the same bot's browsers for other members stay open;
   * never one on the person's own Chrome, never a profile another bot uses. */
  async function closeCapBrowsers(threadIds: readonly string[]): Promise<void> {
    const sessions = new Map<string, Spec>();
    for (const threadId of threadIds) {
      const browser = threadBrowser(threadId), botId = store.botByThread(threadId)?.id;
      const { session, spec } = browser ?? {};
      if (session === undefined || !spec || chromeTarget(session, spec) || attachesToChrome(spec.env)) continue;
      if (store.bots.some((other) => other.id !== botId && browserSessionsOf(other.id, other.browserProfile).includes(session))) continue;
      sessions.set(session, spec);
    }
    await Promise.all([...sessions].map(([session, spec]) => closeForMemory(session, spec)));
  }
  /** The browser a thread's bot would start; a temporary one has no session until its first call. My Chrome is the person's own. */
  function threadBrowser(threadId: string): { session: string | undefined; spec: Spec | undefined } | null {
    const bot = store.botByThread(threadId);
    if (!bot || bot.browser === false || bot.computer === "off" || !builtInBrowserEnabled(cfg) || usesMyChrome(bot.browserProfile)) return null;
    const audience = browserAudience(threadId);
    const session = bot.browserProfile === "guest" ? temporaryBrowserSessions.get(bot.id + audienceBrowserSuffix(audience)) : currentBrowserSession(bot.id, bot.browserProfile, audience);
    return { session, spec: session === undefined ? undefined : usedBrowserSessions.get(session) };
  }
  /** Tried until no turn holds the browser and no call runs in it, or for 30 s: the stopped turn may still be settling. */
  async function closeForMemory(session: string, spec: Spec): Promise<void> {
    for (let attempt = 0; attempt < 15 && browserRunning(session, spec); attempt++) {
      if (!isBrowserSessionHeld(turnResources, session) && await browserRuntime.closeUnused(session, spec)) {
        console.info(`browser ${session}: closed to free memory after its bot was stopped`);
        return;
      }
      await sleep(2_000);
    }
  }
  // Memory relief's early close of unused browsers (host/browser-reclaim.ts): attached and Chrome-engine ones never.
  const browserReclaim = createBrowserReclaim({
    candidates: (busy) => {
      const busySessions = new Set(busy.flatMap((threadId) => threadBrowser(threadId)?.session ?? []));
      return [...usedBrowserSessions].map(([session, spec]) => {
        const working = agentBrowserRuntime.working(session), spare = agentBrowserRuntime.spare(session);
        return { session, held: isBrowserSessionHeld(turnResources, session), working, running: browserRunning(session, spec),
          attached: Boolean(chromeTarget(session, spec)) || attachesToChrome(spec.env), watched: spare === null && !working, turnRunning: busySessions.has(session),
          savesSignIns: spare?.savesSignIns ?? spec.env.AGENT_BROWSER_RESTORE_SAVE === "auto" };
      });
    },
    close: (session) => { const spec = usedBrowserSessions.get(session); return spec ? browserRuntime.closeUnused(session, spec) : Promise.resolve(false); },
  });
  const engineBrowsers: EngineBrowsers = {
    starts: (threadId) => {
      const browser = threadBrowser(threadId);
      return browser !== null && (browser.session === undefined || !browserRunning(browser.session, browser.spec));
    },
    which: (threadId) => threadBrowser(threadId)?.session,
    running: (threadId) => {
      const browser = threadBrowser(threadId);
      return browser?.session !== undefined && browserRunning(browser.session, browser.spec);
    },
    stopped: (threadId) => {
      const browser = threadBrowser(threadId);
      return browser?.session !== undefined && browser.spec ? closeForMemory(browser.session, browser.spec) : undefined;
    },
    reclaimUnused: (pressure) => browserReclaim.reclaim(pressure),
    anyRunning: () => [...usedBrowserSessions].some(([session, spec]) => browserRunning(session, spec)),
  };
  deps.engineMemory?.useBrowsers(engineBrowsers);
  /** A deleted bot's or profile's browser on the new engine, whatever the flag says now. */
  function eraseChromeBrowser(request: { type: string; botId?: string; partitionId?: string }): Promise<boolean> {
    if (request.type === "lantera:browser-bot-deleted" && request.botId) {
      browserLastPages.clearSession(browserSessionId(request.botId, ""));
      return chromeEngine.erase({ kind: "bot", id: request.botId, partitionId: "" });
    }
    if (request.partitionId) {
      browserLastPages.clearSession(browserSessionId("", request.partitionId));
      return chromeEngine.erase({ kind: "profile", id: request.partitionId, partitionId: request.partitionId });
    }
    return Promise.resolve(true);
  }
  /**
   * The agent-browser whose saved sessions a deletion erases: the one Lantera installed, or on a Cloud home the
   * image's own. Another one on PATH may be a wrapper whose failing close would hold the cleanup journal forever, so
   * it only closes the running browser.
   */
  function cleanupEngine(): { binaryPath: string } | null {
    const managed = browserEngineStatus({ managedOnly: true });
    if (managed.kind === "ready") return managed;
    const used = browserEngineStatus();
    return CLOUD_HOME && used.kind === "ready" ? used : null;
  }
  /** A deleted bot's or profile's browser on both engines, for every audience: stopped and its saved sign-ins erased;
   * true once that is done. */
  async function eraseDeletedBrowser(request: BrowserCleanupWireRequest): Promise<boolean> {
    const results = await Promise.all(audiences.variants().map((suffix) => eraseOneBrowser({
      ...request, ...(request.botId ? { botId: request.botId + suffix } : {}), ...(request.partitionId ? { partitionId: request.partitionId + suffix } : {}),
    })));
    return results.every(Boolean);
  }
  async function eraseOneBrowser(request: BrowserCleanupWireRequest): Promise<boolean> {
    const session = request.type === "lantera:browser-bot-deleted" && request.botId ? browserSessionId(request.botId, "")
      : request.partitionId ? browserSessionId("", request.partitionId) : null;
    const engine = cleanupEngine();
    const erased = async (name: string) => {
      if (!engine) {
        const used = browserEngineStatus();
        if (used.kind === "ready") void closeBrowserSession(used.binaryPath, browserRuntimeEnv({ AGENT_BROWSER_SESSION: name }));
        return true;
      }
      const ok = await clearBrowserSessionState(engine.binaryPath, name, { encryptionKey: browserEngineEncryptionKey() });
      if (!ok) console.warn(`browser cleanup: could not clear saved state for session ${name}; restart Lantera to retry this profile's cleanup. Do not use state clear --all: it erases other profiles too.`);
      return ok;
    };
    const results = await Promise.all([eraseChromeBrowser(request), ...session ? [erased(session)] : []]);
    return results.every(Boolean);
  }
  /** A person who left a Team Cloud: their own browser of every bot and every shared profile, stopped and its saved
   * sign-ins and profile folder erased. True once that is done. */
  async function eraseAudienceBrowsers(audience: Audience): Promise<boolean> {
    const suffix = audienceBrowserSuffix(audience);
    if (!suffix || !audiences.variants().includes(suffix)) return true;
    const requests: BrowserCleanupWireRequest[] = [
      ...store.bots.map((bot) => ({ type: "lantera:browser-bot-deleted" as const, requestId: "team-member-left", botId: bot.id + suffix })),
      ...(cfg.browserProfiles ?? []).filter((profile) => !usesMyChrome(profile.id)).map((profile) => ({
        type: "lantera:browser-profile-deleted" as const, requestId: "team-member-left", partitionId: browserProfilePartitionId(profile) + suffix })),
    ];
    return (await Promise.all(requests.map((request) => eraseOneBrowser(request)))).every(Boolean);
  }
  /** Chrome receives private copies; a boxed agent-browser reads them from its own profile's folder. */
  function uploadPaths(files: ReadonlyArray<{ file: string; name: string | null }>, session: string, spec: Spec): Promise<string[]> {
    const chrome = chromeTarget(session, spec);
    const folder = boxed && !chrome ? join(browserProfileDirectory(session), "omb-uploads") : join(DATA_DIR, "browser-uploads");
    return namedUploadPaths(files, folder, Date.now(), { everyFile: boxed || Boolean(chrome) });
  }
  /** The saved sign-ins of a bot's or a shared profile's browser, for one audience. */
  async function signedInSitesTarget(which: BrowserSitesRef, audience: Audience = "team"): Promise<HostedBrowserSitesTarget | { status: number; error: string }> {
    let session: string;
    let profile: string | undefined;
    let chromeTargetKey: string | null = null;
    if ("profile" in which) {
      const target = browserProfilePartitionTarget(cfg, which.profile);
      if (!target) return { status: 404, error: "This browser profile was removed." };
      const suffix = noted(audience);
      session = browserSessionId("", target.partitionId + suffix);
      profile = target.profileId;
      chromeTargetKey = profileKey("", session, { guest: false, partitionId: target.partitionId + suffix });
    } else {
      const bot = store.bot(which.bot);
      if (!bot) return { status: 404, error: "no such bot" };
      if (bot.browserProfile === "guest") return { status: 409, error: "A temporary browser saves no sign-ins." };
      profile = bot.browserProfile;
      if (onChrome(profile)) {
        const spec = chromeSpec(bot.id, profile, audience);
        session = spec.session;
        chromeTargetKey = spec.spec.args[0] ?? null;
      } else {
        session = currentBrowserSession(bot.id, profile, audience);
      }
    }
    const refusal = signedInSitesRefusal(profile);
    if (refusal) return { status: 409, error: refusal };
    if (onChrome(profile) && chromeTargetKey) {
      return { kind: "chrome", target: { session, key: chromeTargetKey } };
    }
    const engine = browserEngineStatus();
    if (engine.kind !== "ready") return { status: 409, error: engine.reason };
    return {
      kind: "agent",
      target: { binaryPath: engine.binaryPath, session, env: browserSessionSpec(engine.binaryPath, session, browserProfileIdOf(profile), await browserEgress.open(session)).env, encryptionKey: browserEngineEncryptionKey() },
    };
  }

  function listBrowserSites(target: HostedBrowserSitesTarget): Promise<SignedInSites> {
    return target.kind === "chrome" ? chromeEngine.listSites(target.target) : listSignedInSites(target.target);
  }

  function signOutBrowserSites(target: HostedBrowserSitesTarget, site: string | null): Promise<SignedInSites> {
    return target.kind === "chrome" ? chromeEngine.signOut(target.target, site) : signOutOfSites(target.target, site);
  }

  function exportBrowserCookies(target: HostedBrowserSitesTarget, site: string | null): Promise<CookieExportPayload> {
    return target.kind === "chrome" ? chromeEngine.exportCookies(target.target, site) : exportSiteCookies(target.target, site);
  }
  /** What Settings shows of the engine that runs bots' browsers here. */
  function engineSummary<T extends { kind: "engine" | "unavailable"; myChrome: boolean }>(agentBrowser: T): (T | (ReturnType<ChromeEngine["summary"]> & { myChrome: boolean })) & { engine: BrowserEngineKind; mode?: BrowserControlMode; externalProfile?: ExternalBrowserProfileMode; attachCdpUrl?: string; pane?: true; cookieImport?: true; noChrome?: true; serverSites?: boolean; proxyConfigured?: boolean; proxySaved?: boolean; worker?: BrowserEngineConfig["worker"] } {
    const serverSites = sitesSwitch ? { serverSites: cfg.browserEngine?.egress?.localNetwork === true } : {};
    const desktopPane = desktopPaneActive();
    const engine = browserEngineKind(cfg, { desktopPane });
    const mode = browserControlMode(cfg);
    const externalProfile = externalBrowserProfileMode(cfg);
    const attachCdpUrl = browserEngineAttachCdpUrl(cfg);
    const proxyValue = cfg.browserEngine?.egress?.proxy;
    const proxySaved = typeof proxyValue === "string" && proxyValue.trim().length > 0;
    const proxyConfigured = builtInBrowserEnabled(cfg) && !hostedServer && parseSocks5Proxy(proxyValue) !== null;
    const paneEnabled = desktopPane && browserPaneWanted(cfg, { desktopPane });
    const chromeSummary = paneEnabled ? { kind: "engine" as const, version: "omb-cdp", chrome: "Electron" } : chromeEngine.summary();
    return {
      ...(engine === "chrome" || mode === "external" ? { ...chromeSummary, myChrome: agentBrowser.myChrome, ...lentChromeSummary(), engine } : { ...agentBrowser, engine }),
      ...(mode === "external" ? { mode, externalProfile } : {}),
      ...(attachCdpUrl ? { attachCdpUrl } : {}),
      ...(paneEnabled ? { pane: true as const } : {}),
      ...(desktopPane && engine === "chrome" && mode !== "external" ? { cookieImport: true as const } : {}),
      ...(engine !== "chrome" && mode !== "external" && agentBrowser.kind === "engine" && chromeLauncher.runsShellForWantOfChrome() ? { noChrome: true as const } : {}),
      ...serverSites,
      ...(proxyConfigured ? { proxyConfigured: true } : {}),
      ...(proxySaved ? { proxySaved: true } : {}),
      ...(cfg.browserEngine?.worker ? { worker: cfg.browserEngine.worker } : {}),
    };
  }

  return {
    browserRuntime, browserLive, browserRoom, usedBrowserSessions, browserSweep, temporaryBrowserSessions, browserIdleMs: idleMs,
    currentBrowserSession, forgetTemporaryBrowser, myChromeAvailable, lentChromeSummary, usesMyChrome, checkExternalBrowser, launchExternalBrowser, importExternalBrowserProfile, browserSessionSpec, browserIntegration,
    browserReady, currentBrowserSpec, loginInput, browserSystemPrompt, signedInSitesRefusal, closeBrowser, closeThreadBrowserTabs, browserEngineSwitched, disconnectDevPane,
    eraseDeletedBrowser, engineSummary, engineBrowsers, browserAudience, browserSessionsOf, signedInSitesTarget, listBrowserSites, signOutBrowserSites, exportBrowserCookies, uploadPaths,
    eraseAudienceBrowsers, browserOwners, closeCapBrowsers,
    cloudBrowserBusy: (_owner: string) => false,
    cloudBrowserReport: () => null,
    cloudBrowserSweep: () => Promise.resolve(),
  };
}
