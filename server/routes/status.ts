import { readBotActivity } from "../activity.ts";
import { browserEngineStatus, ensureChrome, installAgentBrowserBinary, resolveAgentBrowserBinary } from "../browser-engine.ts";
import { externalBrowserProfileMode, type ExternalBrowserProfileMode } from "../browser/config.ts";
import { dedicatedExternalBrowserDir, launchAndWaitExternalBrowser, probeExternalBrowser, toPublicExternalBrowserProbe, type PublicExternalBrowserProbe } from "../browser/external-cdp.ts";
import { importDefaultBrowserProfile, type ExternalProfileImportResult } from "../browser/external-profile-import.ts";
import { browserEngineAttachCdpUrl, DATA_DIR, EVENTS_DIR, NATIVE_DIR, instanceConfigs, type AppConfig } from "../config.ts";
import { decisionsCsv, readDecisionRange, readDecisions } from "../decision-log.ts";
import { doctorSummary } from "../doctor/start.ts";
import { flushNativeLog } from "../drivers/native.ts";
import type { EventLogDrops } from "../harness/bus.ts";
import { reportableServerVersion } from "../environment.ts";
import { noteKeyAccepted, noteKeyRejected } from "../key-rejections.ts";
import { loadPlanUsage, planAccountsFromInstances } from "../plan-usage.ts";
import { checkProviderKey, PROVIDER_KEY_KINDS, providerBaseUrl, type AiKeyKind } from "../provider-key-check.ts";
import type { Store } from "../store.ts";
import { readThreadEvents } from "../thread-events.ts";
import { parseUsageRange } from "../usage-ledger.ts";
import type { ConfigStatus } from "./config.ts";
import { fromPairedDevice, type RequestAuth } from "../request-auth.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface StatusRouteDeps {
  store: Pick<Store, "bot" | "bots" | "tasks" | "groupByThread">;
  cfg: AppConfig;
  staticDir: string | null;
  sharedWorkspaceFullAccessEnabled(): boolean;
  configStatus(): ConfigStatus;
  broadcast(payload: Record<string, unknown>): void;
  browserEngineInstall: { get(): Promise<void> | null; set(install: Promise<void> | null): void };
  browserEngineInstallError: { set(error: string | null): void };
  checkExternalBrowser?(cdpUrl?: string, externalProfile?: ExternalBrowserProfileMode): Promise<PublicExternalBrowserProbe>;
  launchExternalBrowser?(cdpUrl?: string, externalProfile?: ExternalBrowserProfileMode): Promise<PublicExternalBrowserProbe>;
  importExternalBrowserProfile?(): Promise<ExternalProfileImportResult>;
  threadShown?(auth: RequestAuth): (threadId: string) => boolean;
  boxOn?(): boolean;
  eventLogDrops?(): EventLogDrops;
}


export function createStatusRoutes(deps: StatusRouteDeps): RouteHandler {
  const {
    store, cfg, staticDir: STATIC_DIR, sharedWorkspaceFullAccessEnabled,
    configStatus, broadcast, browserEngineInstall, browserEngineInstallError,
  } = deps;
  const version = reportableServerVersion();
  return async ({ req, res, url, path, method, auth, json, readBody }) => {
    let m: RegExpMatchArray | null = null;
    const shown = deps.threadShown?.(auth) ?? (() => true);
    // The packaged app's port fallback: the forked child proves it is ours by echoing its pid.
    if (method === "GET" && path === "/api/health") {
      // The data checks of this version's first start (server/doctor/start.ts): counts and check names only.
      const doctor = doctorSummary();
      return json(res, 200, { app: "lantera", ...(version ? { version } : {}), pid: process.pid, static: Boolean(STATIC_DIR), capabilities: {
        guardedMessages: 1, guardedRequests: 1, guardedFullAccess: 1, guardedOnBehalfOf: 1,
        ...(sharedWorkspaceFullAccessEnabled() ? { sharedWorkspaceFullAccess: 1 } : {}),
      }, ...(deps.boxOn ? { box: deps.boxOn() ? "on" : "off" } : {}), ...(deps.eventLogDrops ? { eventLogDrops: deps.eventLogDrops() } : {}), ...(doctor ? { doctor } : {}) });
    }
    // JSON-only, so a form posted from another local page cannot start the install. One install at a time.
    if (method === "POST" && path === "/api/browser-engine/install") {
      const mediaType = String(req.headers["content-type"] ?? "").split(";", 1)[0].trim().toLowerCase();
      if (mediaType !== "application/json") {
        return json(res, 415, { error: "content-type must be application/json" });
      }
      if (!browserEngineInstall.get()) {
        const status = browserEngineStatus();
        if (status.kind === "unavailable" && !status.installable) return json(res, 409, { error: status.reason });
        browserEngineInstallError.set(null);
        browserEngineInstall.set((async () => {
          const binary = resolveAgentBrowserBinary() ?? await installAgentBrowserBinary({ log: (line) => console.log(line) });
          await ensureChrome(binary, { log: (line) => console.log(line) });
        })().then(
          () => { browserEngineInstallError.set(null); },
          (error: unknown) => { browserEngineInstallError.set(error instanceof Error ? error.message : String(error)); },
        ).finally(() => {
          browserEngineInstall.set(null);
          broadcast({ kind: "config", ...configStatus() });
        }));
        broadcast({ kind: "config", ...configStatus() });
      }
      return json(res, 202, { installing: true });
    }

    if (method === "POST" && path === "/api/browser-engine/external-check") {
      res.setHeader("cache-control", "no-store");
      const body = await readBody(req, 8_192).catch(() => ({}));
      const rawCdpUrl = typeof body?.cdpUrl === "string" ? body.cdpUrl : undefined;
      const rawProfile = body?.externalProfile === "dedicated" || body?.externalProfile === "existing"
        ? body.externalProfile as ExternalBrowserProfileMode
        : undefined;
      const result = deps.checkExternalBrowser
        ? await deps.checkExternalBrowser(rawCdpUrl, rawProfile)
        : toPublicExternalBrowserProbe(await probeExternalBrowser({
          attachCdpUrl: rawCdpUrl !== undefined ? (rawCdpUrl.trim() || null) : browserEngineAttachCdpUrl(cfg),
          externalProfile: rawProfile ?? externalBrowserProfileMode(cfg),
          dedicatedUserDataDir: dedicatedExternalBrowserDir(DATA_DIR),
        }));
      return json(res, 200, result);
    }

    if (method === "POST" && path === "/api/browser-engine/external-launch") {
      res.setHeader("cache-control", "no-store");
      const body = await readBody(req, 8_192).catch(() => ({}));
      const rawCdpUrl = typeof body?.cdpUrl === "string" ? body.cdpUrl : undefined;
      const rawProfile = body?.externalProfile === "dedicated" || body?.externalProfile === "existing"
        ? body.externalProfile as ExternalBrowserProfileMode
        : undefined;
      const result = deps.launchExternalBrowser
        ? await deps.launchExternalBrowser(rawCdpUrl, rawProfile)
        : toPublicExternalBrowserProbe(await launchAndWaitExternalBrowser({
          attachCdpUrl: rawCdpUrl !== undefined ? (rawCdpUrl.trim() || null) : browserEngineAttachCdpUrl(cfg),
          externalProfile: rawProfile ?? externalBrowserProfileMode(cfg),
          dedicatedUserDataDir: dedicatedExternalBrowserDir(DATA_DIR),
        }));
      return json(res, 200, result);
    }

    if (method === "POST" && path === "/api/browser-engine/external-import") {
      res.setHeader("cache-control", "no-store");
      if (fromPairedDevice(req, auth)) {
        return json(res, 403, { ok: false, error: "Profile import is only available on this computer." });
      }
      const result = deps.importExternalBrowserProfile
        ? await deps.importExternalBrowserProfile()
        : await importDefaultBrowserProfile({ targetDir: dedicatedExternalBrowserDir(DATA_DIR) });
      return json(res, 200, result);
    }

    m = path.match(/^\/api\/threads\/([\w-]+)\/events$/);
    if (m && method === "GET") {
      const threadId = m[1];
      const known =
        store.bots.some((b) => store.tasks(b.id).some((t) => t.threadId === threadId)) ||
        Boolean(store.groupByThread(threadId));
      if (!known) return json(res, 404, { error: "no such thread" });
      const rawLimit = url.searchParams.get("limit");
      const parsedLimit = rawLimit === null ? undefined : Number(rawLimit);
      if (parsedLimit !== undefined && (!Number.isInteger(parsedLimit) || parsedLimit <= 0)) {
        return json(res, 400, { error: "limit must be a positive whole number" });
      }
      const limit = parsedLimit;
      flushNativeLog(threadId);
      return json(res, 200, readThreadEvents({ eventsDir: EVENTS_DIR, nativeDir: NATIVE_DIR, threadId, limit }));
    }

    // Subscription windows (5-hour and weekly). Unlisted, so it stays admin.
    if (method === "GET" && path === "/api/plan-usage") {
      res.setHeader("cache-control", "no-store");
      const report = await loadPlanUsage({
        accounts: planAccountsFromInstances(instanceConfigs(cfg)),
        refresh: url.searchParams.get("refresh") === "1",
      });
      return json(res, 200, report);
    }

    // One read-only request from this server; the verdict never carries the key.
    if (method === "POST" && path === "/api/keys/test") {
      const body = await readBody(req, 8192);
      const provider = body?.provider;
      // A phone tests the key it pasted, at the address the computer already uses: never a saved key, never its own URL.
      const pairedDevice = fromPairedDevice(req, auth);
      if (pairedDevice && typeof body?.key !== "string") return json(res, 400, { error: "Paste a key to test." });
      if (!PROVIDER_KEY_KINDS.includes(provider as AiKeyKind)) {
        return json(res, 400, { error: `provider must be one of ${PROVIDER_KEY_KINDS.join(", ")}` });
      }
      const kind = provider as AiKeyKind;
      const saved = { anthropic: cfg.anthropic, deepseek: cfg.deepseek, qwenApi: cfg.qwenApi, openaiCompat: cfg.openaiCompat }[kind];
      if (body?.key !== undefined && typeof body.key !== "string") {
        return json(res, 400, { error: "key must be a string" });
      }
      const key = typeof body?.key === "string" ? body.key.trim() : saved?.key?.trim() || "";
      if (!key) return json(res, 400, { error: "No key to test. Paste one or save one first." });
      if (key.length > 512) return json(res, 400, { error: "That does not look like an API key." });
      const url = !pairedDevice && typeof body?.url === "string" && body.url.trim() ? body.url.trim() : (saved && "url" in saved ? saved.url : undefined);
      res.setHeader("cache-control", "no-store");
      const verdict = await checkProviderKey({ provider: kind, key, url });
      if (kind !== "anthropic") {
        const base = providerBaseUrl(kind, url);
        if (verdict.ok) noteKeyAccepted(base, key);
        else if (verdict.reason === "rejected") noteKeyRejected(base, key);
      }
      return json(res, 200, verdict);
    }

    if (method === "GET" && path === "/api/decisions") {
      const rawLimit = url.searchParams.get("limit");
      const parsedLimit = rawLimit === null ? undefined : Number(rawLimit);
      if (parsedLimit !== undefined && (!Number.isInteger(parsedLimit) || parsedLimit <= 0)) {
        return json(res, 400, { error: "limit must be a positive whole number" });
      }
      return json(res, 200, { decisions: readDecisions(DATA_DIR, parsedLimit ?? 200) });
    }
    if (method === "GET" && path === "/api/decisions.csv") {
      const range = parseUsageRange(url.searchParams.get("from"), url.searchParams.get("to"));
      if (!range) return json(res, 400, { error: "from and to must be YYYY-MM-DD, from no later than to, at most a year apart" });
      const stamp = (date: Date) => date.toISOString().slice(0, 10);
      res.writeHead(200, {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="decisions-${stamp(range.from)}-${stamp(range.to)}.csv"`,
        "cache-control": "no-store",
      });
      res.end(decisionsCsv(readDecisionRange(DATA_DIR, range)));
      return;
    }

    m = path.match(/^\/api\/bots\/([\w-]+)\/activity$/);
    if (m && method === "GET") {
      const bot = store.bot(m[1]);
      if (!bot) return json(res, 404, { error: "no such bot" });
      const rawLimit = url.searchParams.get("limit");
      const parsedLimit = rawLimit === null ? undefined : Number(rawLimit);
      if (parsedLimit !== undefined && (!Number.isInteger(parsedLimit) || parsedLimit <= 0)) {
        return json(res, 400, { error: "limit must be a positive whole number" });
      }
      const threadIds = [...new Set([bot.threadId, ...store.tasks(bot.id).map((task) => task.threadId)])].filter(shown);
      return json(res, 200, {
        rows: readBotActivity({ dataDir: DATA_DIR, eventsDir: EVENTS_DIR, botId: bot.id, threadIds, limit: parsedLimit ?? 300 }),
      });
    }
    return PASS;
  };
}
