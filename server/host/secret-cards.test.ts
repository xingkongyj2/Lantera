import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import "../server-line-packs.ts";
import type { BotRecord, Message } from "../store.ts";
import { createSecretCards, type SecretCardsDeps } from "./secret-cards.ts";
import { CREDENTIAL_TARGETS } from "../../shared/credential-request.ts";
import { redactBotAuthored } from "../message-redaction.ts";
import { redactSecretsInText } from "../redact.ts";
import { TEAM_READER, VaultStore } from "../vault-store.ts";
import { BotLogins } from "../bot-logins.ts";
import { OnePasswordLogins, sdkOnePasswordClient } from "../onepassword.ts";
import { fakeOnePasswordSdk } from "../testing/fake-onepassword.ts";
import type { LoginBots } from "../../shared/logins.ts";

vi.mock("../data-format.ts", async (importOriginal) => ({
  ...await importOriginal<typeof import("../data-format.ts")>(),
  DATA_FORMAT: { reads: 2, writes: 2 },
}));

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

/** `privateTo`: a Team Cloud's private chats, by conversation, and whose each is; any other conversation is the team's. */
function fixture(language?: string, linked?: (vaultStore: VaultStore) => SecretCardsDeps["botLogins"], privateTo: Record<string, string> = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), "omb-secret-cards-"));
  dirs.push(dataDir);
  const lines: Message[] = [];
  let ids = 0;
  const store = {
    activePath: () => [...lines],
    messagesFor: () => lines,
    appendMessage: (_threadId: string, message: Omit<Message, "id" | "at">) => {
      const full = { id: `m${++ids}`, at: Date.now(), ...message } as Message;
      lines.push(full);
      return full;
    },
    patchMessage: (_threadId: string, id: string, patch: Partial<Message>) => Object.assign(lines.find((one) => one.id === id)!, patch),
    botByThread: () => null,
    groupByThread: () => undefined,
    onChange: () => () => {},
  };
  const bot = { id: "ledger", name: "Ledger" } as BotRecord;
  const vaultStore = new VaultStore({ dataDir });
  const resumed: string[] = [];
  const cards = createSecretCards({
    store: store as never, cfg: {} as never, vaultStore, vaultReader: (threadId) => ({ person: privateTo[threadId] ?? null, team: true }),
    botLogins: linked?.(vaultStore) ?? { credentialConfig: (config) => ({ ...config, onePassword: { connected: false } }), linkedSecret: async () => null },
    phoneSecrets: { provide: async () => {}, open: () => {} } as never, phoneSecretSubmissions: { has: () => false } as never,
    connectorThread: () => ({ bot, group: undefined }), answerCardNode: (_thread, _id, text) => { resumed.push(text); return true; }, followCard: () => {}, dataDir, providerKeysRefused: false,
    layerFolder: () => dataDir, turnVm: () => undefined, ...(language ? { threadLanguage: () => language } : {}),
  });
  return { cards, lines, bot, vaultStore, resumed, dataDir };
}

describe("the card a bot asks for a key or secret with", () => {
  it.each([
    ["greenferenceApiKey", "secretCard.greenference.description"],
    ["modelgoApiKey", "secretCard.modelgo.description"],
  ] as const)("keeps the fallback and structured description for %s", async (credentialId, baseCode) => {
    const { cards, lines, bot } = fixture();
    const reason = "For the requested report.";
    expect((await cards.requestCredential(bot, "ledger-main", { credentialId, reason: `  ${reason}  ` })).status).toBe(201);
    expect(lines[0]!.secret).toMatchObject({
      description: `${CREDENTIAL_TARGETS[credentialId].description} ${reason} Ledger can use it but never read it back.`,
      descriptionParts: { baseCode, reason, bot: "Ledger" },
    });
  });

  it.each(["greenferenceApiKey"] as const)("scrubs the structured description data for %s", async (credentialId) => {
    const { cards, lines, bot } = fixture();
    const key = `sk-ant-api03-${"abcdefghijklmnopqrstuvwxyz0123456789"}`;
    const reason = `Use ${key} for this report.`;
    bot.name = `Ledger ${key}`;
    await cards.requestCredential(bot, "ledger-main", { credentialId, reason });
    const scrubbed = redactBotAuthored(lines[0]!);
    expect(JSON.stringify(scrubbed)).not.toContain(key);
    expect(scrubbed.secret?.descriptionParts).toMatchObject({
      reason: redactSecretsInText(reason),
      bot: redactSecretsInText(bot.name),
    });
    expect(lines[0]!.secret!.descriptionParts!.reason).toBe(reason);
  });

  it("asks in the language of the conversation's person", async () => {
    const { cards, lines, bot } = fixture("de");
    expect((await cards.requestCredential(bot, "ledger-main", { credentialId: "xaiApiKey" })).status).toBe(201);
    expect((await cards.requestCredential(bot, "ledger-main", { label: "Stripe-Testschlüssel", reason: "Für Testzahlungen.", delivery: "file" })).status).toBe(201);
    expect(lines.map((line) => line.text)).toEqual([
      "Gib xAI API key sicher in OpenMausBot auf deinem Telefon oder Computer ein. Es wird nie in den Chat übernommen.",
      "Gib Stripe-Testschlüssel sicher in OpenMausBot auf deinem Telefon oder Computer ein. Es wird nie in den Chat übernommen.",
    ]);
    expect(lines[0]!.secret!.description).toBe("Used by the built-in Grok provider. Ledger kann es verwenden, aber nie auslesen.");
    expect(lines[1]!.secret!.description)
      .toBe("Für Testzahlungen. Die Befehle von Ledger können es 24 Stunden lang aus einer privaten Datei lesen; es wird nie in den Chat übernommen. OpenMausBot bewahrt es sicher auf, damit Ledger es wieder nutzen kann, ohne dich erneut zu fragen.");
  });

  it("asks in English where no language is known", async () => {
    const { cards, lines, bot } = fixture();
    await cards.requestCredential(bot, "ledger-main", { label: "Notion token", reason: "For Notion's MCP server.", delivery: "ref" });
    expect(lines[0]!.text).toBe("Securely provide the Notion token from OpenMausBot on your phone or computer. It is never added to chat.");
    expect(lines[0]!.secret!.description).toBe("For Notion's MCP server. Ledger gets a one-use reference for OpenMausBot's own tools and never sees it. OpenMausBot keeps it safely, so Ledger can use it again without asking you.");
  });
});

describe("a secret a card saves to the Vault", () => {
  const KEY = "sk_test_fake-card-vault-1";
  const ask = (one: ReturnType<typeof fixture>, threadId: string, extra: Record<string, unknown> = {}) =>
    one.cards.requestCredential(one.bot, threadId, { label: "Stripe secret key", reason: "For test charges.", delivery: "ref", ...extra });
  const refIn = (text: unknown) => /secret-ref:[0-9a-f]{32}/u.exec(String(text))?.[0];

  it("accepts a 64 KiB custom value without putting it in the card or resume message", async () => {
    const one = fixture();
    const card = await ask(one, "t1");
    const id = String(card.body.messageId);
    const value = "large-fixture--!".repeat(4_096);
    expect(one.cards.saveCustomSecret("ledger", "t1", id, value + "x").status).toBe(400);
    const saved = one.cards.saveCustomSecret("ledger", "t1", id, value);
    expect(saved.status).toBe(200);
    expect(one.vaultStore.secretValues()[0] === value).toBe(true);
    expect(JSON.stringify([one.lines, one.resumed, saved])).not.toContain("large-fixture--!");
  });

  it("is kept for the asking bot, and its next ask, in any conversation and after any ref is spent, gets a fresh one with no card", async () => {
    const one = fixture();
    const card = await ask(one, "t1");
    expect(card.status).toBe(201);
    expect(one.cards.saveCustomSecret("ledger", "t1", String(card.body.messageId), `  ${KEY} `).status).toBe(200);
    expect(one.vaultStore.listSecrets(TEAM_READER)).toMatchObject([{ name: "Stripe secret key", source: "card", bots: ["ledger"], refOnly: true }]);
    const fromCard = refIn(one.resumed[0]);
    expect(fromCard).toBeDefined();
    const spent = one.cards.redeemMcpServer({ env: { STRIPE_SECRET_KEY: fromCard } }, "ledger", "t1", "stripe");
    if (spent.ok) spent.commit();
    const again = await ask(one, "t2", { label: "stripe-secret-key" });
    expect(again.status).toBe(200);
    const fresh = refIn(again.body.text);
    expect(fresh).toBeDefined();
    expect(fresh).not.toBe(fromCard);
    expect(one.lines.filter((line) => line.kind === "secret")).toHaveLength(1);
    const used = one.cards.redeemMcpServer({ env: { STRIPE_SECRET_KEY: fresh } }, "ledger", "t2", "stripe");
    const pointer = `vault:${one.vaultStore.listSecrets(TEAM_READER)[0]!.id}`;
    expect(used.ok && used.value).toEqual({ env: { STRIPE_SECRET_KEY: pointer } });
    expect(one.vaultStore.listSecrets(TEAM_READER)[0]!.lastUsedAt).toBeGreaterThan(0);
    expect(JSON.stringify([one.lines, one.resumed, again, one.vaultStore.listSecrets(TEAM_READER)])).not.toContain(KEY);
  });

  it("redeems as a vault: pointer to the saved item, kept out of config.json, and gives only that server the item once it is saved", async () => {
    const one = fixture();
    const card = await ask(one, "t1");
    one.cards.saveCustomSecret("ledger", "t1", String(card.body.messageId), KEY);
    const item = one.vaultStore.listSecrets(TEAM_READER)[0]!.id;
    const redeemed = one.cards.redeemMcpServer({ headers: { Authorization: `Bearer ${refIn(one.resumed[0])}` } }, "ledger", "t1", "stripe");
    expect(redeemed.ok && redeemed.value).toEqual({ headers: { Authorization: `Bearer vault:${item}` } });
    expect(JSON.stringify(redeemed)).not.toContain(KEY);
    expect(one.vaultStore.mcpServerKeys("stripe")).toEqual([]);
    if (redeemed.ok) redeemed.commit();
    expect(one.vaultStore.mcpServerKeys("stripe")).toEqual([item]);
  });

  it("is not another bot's, and a file for one saved for OpenMausBot's tools only needs its own card", async () => {
    const one = fixture();
    one.vaultStore.saveSecret({ name: "Stripe secret key", value: KEY, source: "card", bots: ["ledger"], refOnly: true });
    expect((await one.cards.requestCredential({ ...one.bot, id: "quill", name: "Quill" }, "t9", { label: "Stripe secret key", reason: "r", delivery: "ref" })).status).toBe(201);
    expect(await ask(one, "t1", { delivery: "file" })).toMatchObject({ status: 201, body: { savedAs: "ref" } });
    const savedAsRef = "Stripe secret key is already saved, but only for OpenMausBot's own tools. Ledger needs it as a file for its commands, so enter it again here.";
    expect(one.lines.at(-1)!.secret!.description).toContain(savedAsRef);
    expect(one.lines[0]!.secret!.description).not.toContain(savedAsRef);
  });

  it("says nothing of a saved one on a file card when none is saved", async () => {
    const one = fixture();
    expect((await ask(one, "t1", { delivery: "file" })).status).toBe(201);
    expect(one.lines[0]!.secret!.description).not.toContain("already saved");
  });

  it("is written to a file for the bot's commands, which the Vault remakes when asked again", async () => {
    const one = fixture();
    const item = one.vaultStore.saveSecret({ name: "Stripe secret key", value: KEY, source: "settings", bots: "all" });
    const answer = await ask(one, "t1", { delivery: "file" });
    const file = join(one.dataDir, ".openmausbot-secrets", "t1", `vault-${item.id}`);
    expect(answer).toMatchObject({ status: 200, body: { text: expect.stringContaining(`to the file ${file}`) } });
    expect(readFileSync(file, "utf8")).toBe(KEY);
    rmSync(file);
    await ask(one, "t1", { delivery: "file" });
    expect(readFileSync(file, "utf8")).toBe(KEY);
  });

  it("is asked for again when the bot says the saved one is wrong, and the new value replaces it", async () => {
    const one = fixture();
    one.vaultStore.saveSecret({ name: "Stripe secret key", value: KEY, source: "card", bots: ["ledger"], refOnly: true });
    const card = await ask(one, "t1", { replace: true });
    expect(card.status).toBe(201);
    one.cards.saveCustomSecret("ledger", "t1", String(card.body.messageId), "sk_test_fake-card-vault-2");
    expect(one.vaultStore.secretValues()).toEqual(["sk_test_fake-card-vault-2"]);
  });
});

describe("on a Team Cloud, a secret typed into a card in a member's private chat", () => {
  const ADA = "p_ada0000000000000000000", BEN = "p_ben0000000000000000000";
  const KEY = "sk_test_fake-ada-own-1";
  const team = () => fixture(undefined, undefined, { "ada-chat": ADA, "ada-routine": ADA, "ben-chat": BEN, "ben-routine": BEN });
  const ask = (one: ReturnType<typeof fixture>, threadId: string, extra: Record<string, unknown> = {}) =>
    one.cards.requestCredential(one.bot, threadId, { label: "Stripe secret key", reason: "For test charges.", delivery: "ref", ...extra });
  async function adaSaves(one: ReturnType<typeof fixture>) {
    const card = await ask(one, "ada-chat");
    expect(one.cards.saveCustomSecret("ledger", "ada-chat", String(card.body.messageId), KEY).status).toBe(200);
    return one.vaultStore.listSecrets({ person: ADA, team: false })[0]!;
  }

  it("is hers: the same bot gets it in her own chats, and nowhere else is it saved", async () => {
    const one = team();
    const own = await adaSaves(one);
    expect(own).toMatchObject({ name: "Stripe secret key", source: "card", bots: ["ledger"] });
    expect(JSON.stringify(own)).not.toContain(ADA);
    for (const threadId of ["ada-chat", "ada-routine"]) expect((await ask(one, threadId)).status, threadId).toBe(200);
    for (const threadId of ["ben-chat", "ben-routine", "ledger-main", "room-1"]) {
      const asked = await ask(one, threadId);
      expect(asked.status, `${threadId}: a card, as if nothing were saved`).toBe(201);
      expect(one.cards.savedChoices("ledger", threadId, String(asked.body.messageId)), `${threadId}: never offered by name`).toEqual([]);
      expect(await ask(one, threadId, { delivery: "file" }), `${threadId}: a file`).toMatchObject({ status: 201, body: expect.not.objectContaining({ savedAs: expect.anything() }) });
    }
    expect(one.vaultStore.listSecrets(TEAM_READER), "an admin's view").toEqual([]);
    expect(one.vaultStore.listSecrets({ person: BEN, team: false })).toEqual([]);
    expect(JSON.stringify([one.lines, one.resumed])).not.toContain(KEY);
  });

  it("is never offered by name under Use a saved one outside her own chats", async () => {
    const one = team();
    const live = await ask(one, "ada-chat", { label: "STRIPE_LIVE_KEY" });
    one.cards.saveCustomSecret("ledger", "ada-chat", String(live.body.messageId), KEY);
    const own = one.vaultStore.listSecrets({ person: ADA, team: false })[0]!;
    for (const threadId of ["ben-chat", "ledger-main", "room-1"]) {
      const card = await ask(one, threadId);
      expect(one.cards.savedChoices("ledger", threadId, String(card.body.messageId)), threadId).toEqual([]);
      expect(await one.cards.useSavedSecret("ledger", threadId, String(card.body.messageId), own.id), threadId).toMatchObject({ status: 404 });
    }
    const mine = await ask(one, "ada-chat");
    expect(one.cards.savedChoices("ledger", "ada-chat", String(mine.body.messageId))).toEqual([{ id: own.id, name: "STRIPE_LIVE_KEY" }]);
  });

  it("never goes into an MCP server, which serves the whole team, even from her own chat", async () => {
    const one = team();
    const own = await adaSaves(one);
    const ref = /secret-ref:[0-9a-f]{32}/u.exec(one.resumed[0]!)?.[0];
    const redeemed = one.cards.redeemMcpServer({ env: { STRIPE: ref } }, "ledger", "ada-chat", "stripe");
    expect(redeemed).toEqual({ ok: false, error: expect.stringContaining("Stripe secret key is the person's own") });
    expect(one.vaultStore.mcpServerKeys("stripe")).toEqual([]);
    expect(one.vaultStore.serversUsingKey(own.id)).toEqual([]);
  });

  it("leaves the team's secret of the same name as it was, which every other chat still gets", async () => {
    const one = team();
    const shared = one.vaultStore.saveSecret({ name: "Stripe secret key", value: "sk_test_fake-team", source: "settings", bots: ["ledger"] });
    const card = await ask(one, "ada-chat", { replace: true });
    one.cards.saveCustomSecret("ledger", "ada-chat", String(card.body.messageId), KEY);
    expect(one.vaultStore.secret(shared.id)?.value).toBe("sk_test_fake-team");
    expect(one.vaultStore.usableSecret("Stripe secret key", "ledger", "ref", { person: ADA, team: true })?.value).toBe(KEY);
    expect(one.vaultStore.usableSecret("Stripe secret key", "ledger", "ref", { person: BEN, team: true })?.id).toBe(shared.id);
    for (const threadId of ["ben-chat", "ledger-main", "room-1"]) expect((await ask(one, threadId)).status, threadId).toBe(200);
  });

  it("is the team's when typed in a shared chat, as before", async () => {
    const one = team();
    const card = await ask(one, "ledger-main");
    one.cards.saveCustomSecret("ledger", "ledger-main", String(card.body.messageId), KEY);
    expect(one.vaultStore.listSecrets(TEAM_READER)).toHaveLength(1);
    for (const threadId of ["ada-chat", "ben-chat", "room-1"]) expect((await ask(one, threadId)).status, threadId).toBe(200);
  });
});

describe("Use a saved one on a secret card", () => {
  const KEY = "sk_test_fake-picked-1";
  const card = async (one: ReturnType<typeof fixture>, extra: Record<string, unknown> = {}) =>
    String((await one.cards.requestCredential(one.bot, "t1", { label: "Stripe secret key", reason: "For test charges.", delivery: "ref", ...extra })).body.messageId);

  it("offers saved secrets whose names could fit, by name only; picking one lets the bot use it and answers the card", async () => {
    const one = fixture();
    const kept = one.vaultStore.saveSecret({ name: "STRIPE_LIVE_KEY", value: KEY, source: "settings", bots: ["quill"] });
    one.vaultStore.saveSecret({ name: "GitHub token", value: "ghp_fake-unrelated", source: "settings", bots: "all" });
    const id = await card(one);
    expect(one.cards.savedChoices("ledger", "t1", id)).toEqual([{ id: kept.id, name: "STRIPE_LIVE_KEY" }]);
    expect(await one.cards.useSavedSecret("ledger", "t1", id, kept.id)).toMatchObject({ status: 200, body: { provided: true, resumed: true } });
    expect(one.vaultStore.listSecrets(TEAM_READER).find((secret) => secret.id === kept.id)).toMatchObject({ bots: ["quill", "ledger"], lastUsedAt: expect.any(Number) });
    const ref = /secret-ref:[0-9a-f]{32}/u.exec(one.resumed[0]!)?.[0];
    const used = one.cards.redeemMcpServer({ env: { STRIPE: ref } }, "ledger", "t1", "stripe");
    expect(used.ok && used.value).toEqual({ env: { STRIPE: `vault:${kept.id}` } });
    expect(one.cards.savedChoices("ledger", "t1", id)).toEqual([]);
    expect(await one.cards.useSavedSecret("ledger", "t1", id, kept.id)).toMatchObject({ status: 409 });
    expect(JSON.stringify([one.lines, one.resumed])).not.toContain(KEY);
  });

  it("never offers one given only to the app's own tools for a file, the same-named one the bot already has, or one not offered", async () => {
    const one = fixture();
    one.vaultStore.saveSecret({ name: "Stripe test key", value: "fake-ref-only", source: "card", bots: ["quill"], refOnly: true });
    expect(one.cards.savedChoices("ledger", "t1", await card(one, { delivery: "file" }))).toEqual([]);
    one.vaultStore.saveSecret({ name: "Stripe secret key", value: "fake-wrong-one", source: "settings", bots: ["ledger"] });
    const replace = await card(one, { replace: true });
    expect(one.cards.savedChoices("ledger", "t1", replace).map((choice) => choice.name)).toEqual(["Stripe test key"]);
    expect(await one.cards.useSavedSecret("ledger", "t1", replace, "not-offered")).toMatchObject({ status: 404 });
    expect(one.resumed).toEqual([]);
  });
});

describe("a secret a linked 1Password holds", () => {
  const TOKEN = "ops_fake-service-account-token";
  const NOTION = "secret_fake-notion-token-123";
  function linked(options: { grants?: Record<string, LoginBots>; fail?: () => Error | null } = {}) {
    const { sdk, calls } = fakeOnePasswordSdk({ token: TOKEN, fail: options.fail, vaults: { v1: { title: "Shared", items: [
      { id: "n1", title: "Notion token", category: "ApiCredentials", urls: [], fields: [{ id: "credential", title: "credential", fieldType: "Concealed", value: NOTION }] },
    ] } } });
    const held: string[] = [];
    const one = fixture(undefined, (vaultStore) => new BotLogins(vaultStore, new OnePasswordLogins({ token: () => TOKEN, grants: () => options.grants ?? {},
      connect: (token) => sdkOnePasswordClient(sdk, token, "0.0.0") }), () => [], (value) => held.push(value)));
    return { ...one, calls, held };
  }
  const ask = (one: ReturnType<typeof fixture>, extra: Record<string, unknown> = {}) =>
    one.cards.requestCredential(one.bot, "t1", { label: "notion-token", reason: "For Notion.", delivery: "ref", ...extra });

  it("is handed over by ref with no card, read from 1Password only then, and never saved or shown", async () => {
    const one = linked();
    const answer = await ask(one);
    expect(answer.status).toBe(200);
    expect(one.calls.filter((call) => call === "items.getAll v1 n1")).toHaveLength(2);
    expect(one.held).toEqual([NOTION]);
    const ref = /secret-ref:[0-9a-f]{32}/u.exec(String(answer.body.text))?.[0];
    const used = one.cards.redeemMcpServer({ env: { NOTION_TOKEN: ref } }, "ledger", "t1", "stripe");
    expect(used.ok && used.value).toEqual({ env: { NOTION_TOKEN: expect.stringMatching(/^vault:linked-[0-9a-f]{32}$/u) } });
    expect(one.lines).toEqual([]);
    expect(one.vaultStore.listSecrets(TEAM_READER)).toEqual([]);
    expect(JSON.stringify(answer)).not.toContain(NOTION);
  });

  it("is written to a private file for the bot's commands", async () => {
    const one = linked();
    const answer = await ask(one, { delivery: "file" });
    const file = /to the file (\S+)\. /u.exec(String(answer.body.text))?.[1];
    expect(file?.startsWith(join(one.dataDir, ".openmausbot-secrets", "t1", "vault-linked-"))).toBe(true);
    expect(readFileSync(file!, "utf8")).toBe(NOTION);
    if (process.platform !== "win32") expect(statSync(file!).mode & 0o777).toBe(0o600);
  });

  it("is not for a bot its 1Password vault is kept from, which gets a card instead", async () => {
    const one = linked({ grants: { v1: ["quill"] } });
    expect(await ask(one)).toMatchObject({ status: 201 });
    expect(one.held).toEqual([]);
  });

  it("comes after one saved in the Vault, and isn't read when the bot says it is wrong", async () => {
    const one = linked();
    one.vaultStore.saveSecret({ name: "Notion token", value: "secret_fake-saved", source: "settings", bots: "all" });
    expect((await ask(one)).status).toBe(200);
    expect(await ask(one, { replace: true })).toMatchObject({ status: 201 });
    expect(one.held).toEqual([]);
  });

  it("is offered on a card asking under another name, read from 1Password only when picked", async () => {
    const one = linked();
    const id = String((await ask(one, { label: "Notion workspace key" })).body.messageId);
    expect(one.held).toEqual([]);
    const choices = one.cards.savedChoices("ledger", "t1", id);
    expect(choices).toEqual([{ id: expect.any(String), name: "Notion token", provider: "1password" }]);
    expect(await one.cards.useSavedSecret("ledger", "t1", id, choices[0]!.id)).toMatchObject({ status: 200 });
    expect(one.held).toEqual([NOTION]);
    const ref = /secret-ref:[0-9a-f]{32}/u.exec(one.resumed[0]!)?.[0];
    const used = one.cards.redeemMcpServer({ env: { NOTION_TOKEN: ref } }, "ledger", "t1", "stripe");
    expect(used.ok && used.value).toEqual({ env: { NOTION_TOKEN: expect.stringMatching(/^vault:linked-[0-9a-f]{32}$/u) } });
    expect(one.vaultStore.listSecrets(TEAM_READER)).toEqual([]);
  });

  it("tells the bot in plain words when 1Password can't be read, with no card", async () => {
    let failure: Error | null = null;
    const one = linked({ fail: () => failure });
    await ask(one);
    failure = new Error("getaddrinfo ENOTFOUND my.1password.com");
    expect(await ask(one)).toEqual({ status: 502, body: { error: "notion-token is in a linked password manager, but it could not be read: Could not reach 1Password. Check the internet connection and try again." } });
    expect(one.lines).toEqual([]);
  });
});
