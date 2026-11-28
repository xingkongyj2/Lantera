import type { PublishedApp, PublishedAppDeleteFailure, PublishedAppDeleteRefusal } from "../../shared/published-apps.ts";
import type { RequestAuth } from "../request-auth.ts";
import { dirname, resolve } from "node:path";
import { deleteNetlifySite, findNetlifySites, forgetSiteRecord, within, type NetlifySite } from "./netlify-sites.ts";

interface AppBot { id: string; name: string; threadId: string; tasks?: ReadonlyArray<{ threadId: string }> }
interface AppRoom { threadId: string; memberIds: readonly string[]; tasks?: ReadonlyArray<{ threadId: string }> }
interface AppMessage { role: string; text?: string; from?: { botId?: string } }

export interface PublishedAppsDeps {
  bots(): readonly AppBot[];
  rooms(): readonly AppRoom[];
  messages(threadId: string): readonly AppMessage[];
  folders(bot: AppBot): readonly string[];
  ownFolder(botId: string, threadId: string): string;
  netlifyToken(botId: string, auth: RequestAuth, threadId: string | undefined): string | null;
  home: string;
  env: NodeJS.ProcessEnv;
  fetch?: typeof fetch;
  now?: () => number;
}

export const MAX_LISTED = 500;
const MAX_THREADS_SEARCHED = 300;
const SCAN_FRESH_MS = 2_000;

interface Entry {
  app: Omit<PublishedApp, "canDelete" | "threadId">;
  threads(): readonly string[];
  home?: string;
  remove(auth: RequestAuth, threadId: string | undefined): Promise<PublishedAppDeleteRefusal | null>;
}

type Shown = { app: PublishedApp; entry: Entry };
export type DeleteAnswer = { status: 200; body: { ok: true } } | { status: 403 | 404 | 409 | 502; body: PublishedAppDeleteFailure };

const REFUSALS: Record<PublishedAppDeleteRefusal, { status: 403 | 404 | 409 | 502; error: string }> = {
  gone: { status: 404, error: "No such published app." },
  forbidden: { status: 403, error: "This app isn't yours to delete." },
  no_token: { status: 409, error: "No saved Netlify token can be used for this, so the app can't be deleted from here. Delete it on Netlify." },
  token_refused: { status: 409, error: "Netlify refused the saved token, so the app can't be deleted from here. Delete it on Netlify." },
  failed: { status: 502, error: "The app could not be deleted. Try again." },
};

const escaped = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function linkPattern(url: string): RegExp {
  const { origin, pathname } = new URL(url);
  return new RegExp(`${escaped(origin + pathname.replace(/\/+$/, ""))}(?![\\w-]|\\.[\\w-])`, "i");
}

export function createPublishedApps(deps: PublishedAppsDeps) {
  const now = deps.now ?? Date.now;
  const scans = new Map<string, { at: number; sites: Promise<NetlifySite[]> }>();

  function sitesOf(bot: AppBot): Promise<NetlifySite[]> {
    const fresh = scans.get(bot.id);
    if (fresh && now() - fresh.at < SCAN_FRESH_MS) return fresh.sites;
    const sites = findNetlifySites(deps.folders(bot), { home: deps.home, env: deps.env }).catch(() => []);
    scans.set(bot.id, { at: now(), sites });
    return sites;
  }

  function botThreads(bot: AppBot): string[] {
    const own = [bot.threadId, ...(bot.tasks ?? []).map((task) => task.threadId)];
    const shared = deps.rooms().filter((room) => room.memberIds.includes(bot.id)).flatMap((room) => [room.threadId, ...(room.tasks ?? []).map((task) => task.threadId)]);
    return [...new Set([...own, ...shared])].slice(-MAX_THREADS_SEARCHED);
  }

  function postedIn(bot: AppBot, site: NetlifySite): string[] {
    const link = linkPattern(site.url), own = new Set([bot.threadId, ...(bot.tasks ?? []).map((task) => task.threadId)]);
    return botThreads(bot).filter((threadId) => deps.messages(threadId).some((message) =>
      message.role === "bot" && typeof message.text === "string" && (own.has(threadId) ? !message.from?.botId || message.from.botId === bot.id : message.from?.botId === bot.id) && link.test(message.text)));
  }

  async function removeSite(bot: AppBot, site: NetlifySite, auth: RequestAuth, threadId: string | undefined): Promise<PublishedAppDeleteRefusal | null> {
    const token = deps.netlifyToken(bot.id, auth, threadId);
    if (!token) return "no_token";
    const deleted = await deleteNetlifySite(site.siteId, token, { env: deps.env, ...(deps.fetch ? { fetch: deps.fetch } : {}) });
    if (!deleted.ok) return deleted.reason;
    await forgetSiteRecord(site, deps.folders(bot), deps.env);
    scans.delete(bot.id);
    return null;
  }

  function recordThreads(bot: AppBot, site: NetlifySite, url: string): Pick<Entry, "threads" | "home"> {
    let posted: string[] | undefined;
    const folder = dirname(resolve(site.file));
    const home = [bot.threadId, ...(bot.tasks ?? []).map((task) => task.threadId)].find((threadId) => within(folder, resolve(deps.ownFolder(bot.id, threadId))));
    return { threads: () => (home ? [home] : (posted ??= url ? postedIn(bot, { ...site, url }) : [])), ...(home ? { home } : {}) };
  }

  async function siteEntries(bots: readonly AppBot[]): Promise<Entry[]> {
    const found = await Promise.all(bots.map(async (bot) => ({ bot, sites: await sitesOf(bot) })));
    return found.flatMap(({ bot, sites }) => sites.filter((site) => !site.hosting).map((site) => ({
      app: { id: `netlify-${bot.id}-${site.siteId}`, source: "netlify" as const, title: site.title, url: site.url, bot: { id: bot.id, name: bot.name },
        publishedAt: site.publishedAt, access: site.access, ...(site.manageUrl ? { manageUrl: site.manageUrl } : {}) },
      ...recordThreads(bot, site, site.url),
      remove: (auth: RequestAuth, threadId: string | undefined) => removeSite(bot, site, auth, threadId),
    })));
  }

  async function shown(): Promise<Shown[]> {
    const entries = await siteEntries(deps.bots());
    return entries
      .map((entry) => ({ entry, app: { ...entry.app, ...(entry.home ? { threadId: entry.home } : {}), canDelete: true } }))
      .sort((a, b) => b.app.publishedAt - a.app.publishedAt)
      .slice(0, MAX_LISTED);
  }

  return {
    async list(): Promise<PublishedApp[]> {
      return (await shown()).map((one) => one.app);
    },
    async lists(url: string): Promise<boolean> {
      let asked: URL;
      try { asked = new URL(url); } catch { return false; }
      return (await shown()).some(({ app }) => {
        if (!app.url) return false;
        const base = new URL(app.url);
        return asked.origin === base.origin && asked.pathname.startsWith(base.pathname);
      });
    },
    async allowance(): Promise<{ used: number; max: number } | null> {
      return null;
    },
    async remove(auth: RequestAuth, id: string): Promise<DeleteAnswer> {
      const found = (await shown()).find((one) => one.app.id === id);
      const refusal = !found ? "gone" : await found.entry.remove(auth, found.app.threadId);
      if (!refusal) return { status: 200, body: { ok: true } };
      const { status, error } = REFUSALS[refusal];
      const manageUrl = refusal === "no_token" || refusal === "token_refused" ? found?.app.manageUrl : undefined;
      return { status, body: { error, code: refusal, ...(manageUrl ? { manageUrl } : {}) } };
    },
  };
}

export type PublishedApps = ReturnType<typeof createPublishedApps>;
