import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RequestAuth } from "../request-auth.ts";
import { SITE_FILE } from "./netlify-sites.ts";
import { createPublishedApps, linkPattern, type PublishedAppsDeps } from "./published-apps.ts";

const TOKEN = "nfp_published_apps_host_token_0123456789";

const bots = [
  { id: "mira", name: "Mira", threadId: "main", tasks: [{ threadId: "main" }, { threadId: "ada-chat" }, { threadId: "ben-chat" }] },
  { id: "adas-maus", name: "Ada's MausBot", threadId: "ada-maus-chat", tasks: [{ threadId: "ada-maus-chat" }] },
  { id: "bens-own", name: "Ledger", threadId: "ledger-main", tasks: [{ threadId: "ledger-main" }] },
];
const rooms = [{ id: "launch", threadId: "room-thread", memberIds: ["mira"] }];
const OWNER = { kind: "loopback", trust: "owner", scopes: ["admin", "client"] } as unknown as RequestAuth;

const site = (name: string, extra: Record<string, unknown> = {}) => ({
  version: 1, siteId: `id-${name}`, name, url: `https://${name}.netlify.app`, adminUrl: `https://app.netlify.com/projects/${name}`, title: `${name} site`,
  createdAt: "2026-11-10T10:00:00.000Z", publishedAt: "2026-11-10T10:05:00.000Z", access: "public", ...extra,
});

let dataDir = "";
let messages: Record<string, Array<{ role: string; text?: string; from?: { botId?: string } }>>;
const calls: Array<{ url: string; auth: string | undefined; method: string | undefined }> = [];
let netlifyStatus = 204;
const workspace = (botId: string) => join(dataDir, "workspaces", botId);
const ownFolder = (botId: string, threadId: string) => join(dataDir, "task-workspaces", botId, threadId);
const record = (botId: string, folder: string, value: unknown) => {
  const dir = join(workspace(botId), folder);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, SITE_FILE), JSON.stringify(value));
  return join(dir, SITE_FILE);
};

function apps(over: Partial<PublishedAppsDeps> = {}) {
  return createPublishedApps({
    bots: () => bots, rooms: () => rooms, messages: (threadId) => messages[threadId] ?? [],
    folders: (bot) => [workspace(bot.id), ...[bot.threadId, ...(bot.tasks ?? []).map((task) => task.threadId)].map((threadId) => ownFolder(bot.id, threadId))],
    ownFolder,
    netlifyToken: () => TOKEN,
    home: "/nowhere/home", env: {}, now: () => Date.now(),
    fetch: (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), auth: (init?.headers as Record<string, string> | undefined)?.authorization, method: init?.method });
      return new Response(netlifyStatus === 204 ? null : `{"message":"${TOKEN}"}`, { status: netlifyStatus });
    }) as typeof fetch,
    ...over,
  });
}

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "published-apps-host-"));
  record("mira", "adas-shop", site("adas-shop"));
  record("mira", "team-site", site("team-site", { publishedAt: "2026-11-11T09:00:00.000Z", access: "private" }));
  record("mira", "bens-plan", site("bens-plan"));
  record("mira", "room-site", site("room-site"));
  record("adas-maus", "diary", site("adas-diary"));
  messages = {
    "ada-chat": [{ role: "user", text: "publish my shop" }, { role: "bot", text: "Published: https://adas-shop.netlify.app. The link is public." }],
    main: [{ role: "bot", text: "Team site is live at [team-site](https://team-site.netlify.app/)" }],
    "ben-chat": [{ role: "bot", text: "Done: https://bens-plan.netlify.app" }],
    "room-thread": [{ role: "bot", from: { botId: "mira" }, text: "Here: https://room-site.netlify.app/index.html" }],
    "ada-maus-chat": [{ role: "bot", text: "https://adas-diary.netlify.app" }],
  };
  calls.length = 0;
  netlifyStatus = 204;
});
afterEach(() => { rmSync(dataDir, { recursive: true, force: true }); vi.restoreAllMocks(); });

describe("the list on a person's own server", () => {
  it("has every bot's Netlify sites, newest first, each under the bot whose folder it is", async () => {
    const listed = await apps().list();
    expect(listed.map((app) => app.title)).toEqual(["team-site site", "adas-shop site", "bens-plan site", "room-site site", "adas-diary site"]
      .sort((a, b) => listed.find((app) => app.title === b)!.publishedAt - listed.find((app) => app.title === a)!.publishedAt));
    expect(listed[0]).toEqual({
      id: "netlify-mira-id-team-site", source: "netlify", title: "team-site site", url: "https://team-site.netlify.app/", bot: { id: "mira", name: "Mira" },
      publishedAt: Date.parse("2026-11-11T09:00:00.000Z"), access: "netlify-team", manageUrl: "https://app.netlify.com/projects/team-site", canDelete: true,
    });
    expect(listed.every((app) => app.canDelete)).toBe(true);
  });

  it("puts a record under the bot whose folder holds it, whatever bot the record claims to be", async () => {
    record("adas-maus", "forged", site("forged", { botId: "mira", botName: "Mira" }));
    const forged = (await apps().list()).find((app) => app.title === "forged site")!;
    expect(forged).toMatchObject({ id: "netlify-adas-maus-id-forged", bot: { id: "adas-maus", name: "Ada's MausBot" } });
  });

  it("reads each bot's folders once for requests that come together", async () => {
    const folders = vi.fn((bot: { id: string }) => [workspace(bot.id)]);
    const made = apps({ folders });
    await Promise.all([made.list(), made.list(), made.lists("https://adas-shop.netlify.app/")]);
    expect(folders).toHaveBeenCalledTimes(bots.length);
  });

  it("names the conversation whose own folder holds a site's record, so the card opens it", async () => {
    mkdirSync(join(ownFolder("mira", "ada-chat"), "portfolio"), { recursive: true });
    writeFileSync(join(ownFolder("mira", "ada-chat"), "portfolio", SITE_FILE), JSON.stringify(site("portfolio")));
    const listed = await apps().list();
    expect(listed.find((app) => app.title === "portfolio site")?.threadId).toBe("ada-chat");
    expect(listed.find((app) => app.title === "adas-shop site")).not.toHaveProperty("threadId");
  });
});

describe("the address in a message", () => {
  it("matches the site's own address and its pages, never a longer host or name", () => {
    const link = linkPattern("https://bright-bakery.netlify.app/");
    for (const text of ["https://bright-bakery.netlify.app", "at https://bright-bakery.netlify.app.", "[site](https://bright-bakery.netlify.app/menu)", "HTTPS://Bright-Bakery.netlify.app/"]) expect(link.test(text), text).toBe(true);
    for (const text of ["https://bright-bakery.netlify.app.evil.test", "https://bright-bakery.netlify.apps", "https://bright-bakery-2.netlify.app", "http://bright-bakery.netlify.app", "bright-bakery.netlify.app"]) expect(link.test(text), text).toBe(false);
    const standIn = linkPattern("http://127.0.0.1:4010/live/abc/");
    expect(standIn.test("http://127.0.0.1:4010/live/abc/index.html")).toBe(true);
    expect(standIn.test("http://127.0.0.1:4010/live/abcd/")).toBe(false);
  });
});

describe("deleting a published app", () => {
  it("deletes the owner's Netlify site with the saved token and removes its record, so the card is gone", async () => {
    const made = apps(), file = join(workspace("mira"), "adas-shop", SITE_FILE);
    expect(await made.remove(OWNER, "netlify-mira-id-adas-shop")).toEqual({ status: 200, body: { ok: true } });
    expect(calls).toEqual([{ url: "https://api.netlify.com/api/v1/sites/id-adas-shop", auth: `Bearer ${TOKEN}`, method: "DELETE" }]);
    expect(existsSync(file)).toBe(false);
    expect((await made.list()).map((app) => app.title)).not.toContain("adas-shop site");
    expect(existsSync(join(workspace("mira"), "team-site", SITE_FILE))).toBe(true);
  });

  it("counts a site Netlify no longer has as deleted", async () => {
    netlifyStatus = 404;
    expect((await apps().remove(OWNER, "netlify-mira-id-adas-shop")).status).toBe(200);
    expect(existsSync(join(workspace("mira"), "adas-shop", SITE_FILE))).toBe(false);
  });

  it("says so and offers Manage on Netlify when no saved token can be used, and deletes nothing", async () => {
    const answer = await apps({ netlifyToken: () => null }).remove(OWNER, "netlify-mira-id-adas-shop");
    expect(answer).toEqual({ status: 409, body: { error: expect.stringContaining("can't be deleted from here"), code: "no_token", manageUrl: "https://app.netlify.com/projects/adas-shop" } });
    expect(calls).toEqual([]);
    expect(existsSync(join(workspace("mira"), "adas-shop", SITE_FILE))).toBe(true);
  });

  it("keeps the record and offers Manage on Netlify when Netlify refuses the token, and says only that it failed otherwise", async () => {
    netlifyStatus = 401;
    expect(await apps().remove(OWNER, "netlify-mira-id-adas-shop")).toMatchObject({ status: 409, body: { code: "token_refused", manageUrl: "https://app.netlify.com/projects/adas-shop" } });
    netlifyStatus = 500;
    expect(await apps().remove(OWNER, "netlify-mira-id-adas-shop")).toEqual({ status: 502, body: { error: "The app could not be deleted. Try again.", code: "failed" } });
    expect(existsSync(join(workspace("mira"), "adas-shop", SITE_FILE))).toBe(true);
  });

  it("never puts the token in an answer or a log line", async () => {
    const logged: unknown[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) vi.spyOn(console, method).mockImplementation((...args) => { logged.push(...args); });
    const answers = [];
    for (const status of [204, 404, 401, 403, 500]) {
      netlifyStatus = status;
      record("mira", "adas-shop", site("adas-shop"));
      answers.push(await apps().remove(OWNER, "netlify-mira-id-adas-shop"));
    }
    answers.push(await apps({ fetch: (async () => { throw new Error(`socket closed sending Bearer ${TOKEN}`); }) as typeof fetch }).remove(OWNER, "netlify-mira-id-team-site"));
    expect(answers.map((answer) => answer.status)).toEqual([200, 200, 409, 409, 502, 502]);
    expect(JSON.stringify(answers) + logged.map(String).join("\n")).not.toContain(TOKEN);
  });
});
