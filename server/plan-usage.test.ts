import { tmpdir } from "node:os";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearPlanUsageCache,
  fetchPlanUsage,
  fileCredentialReader,
  loadPlanUsage,
  parseCodexUsage,
  planAccountsFromInstances,
  type PlanAccount,
  type PlanFetch,
  type PlanResponse,
} from "./plan-usage.ts";

const SECRET = "plan-usage-fixture-secret";
const NOW = 1_800_000_000_000;

beforeEach(() => {
  clearPlanUsageCache();
});

function jsonResponse(body: unknown, status = 200): PlanResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
  };
}

/** A plan account for one driver, named as the panel names it. */
function account(driver: PlanAccount["driver"], extras: Partial<PlanAccount> = {}): PlanAccount {
  const name = driver === "codex" ? "Codex" : "Google Gemini";
  return {
    id: driver,
    name,
    driver,
    environment: {},
    ...extras,
  };
}

describe("plan usage parsers", () => {
  it("classifies Codex windows by duration and does not stuff a 30-day window into weekly", () => {
    const parsed = parseCodexUsage({
      plan_type: "plus",
      access_token: SECRET,
      rate_limit: {
        primary_window: { used_percent: 10, limit_window_seconds: 18000, reset_at: 1_800_000_000 },
        secondary_window: { used_percent: 40, limit_window_seconds: 604800, reset_at: 1_800_000_000 },
      },
      additional_rate_limits: [
        { used_percent: 5, limit_window_seconds: 30 * 86400, reset_at: 1_800_000_000_000 },
      ],
    });
    expect(parsed.plan).toBe("plus");
    expect(parsed.fiveHour).toMatchObject({
      available: true,
      usedPercent: 10,
      remainingPercent: 90,
      resetsAt: new Date(1_800_000_000_000).toISOString(),
    });
    expect(parsed.weekly).toMatchObject({ available: true, usedPercent: 40, remainingPercent: 60 });
    expect(parsed.extra).toEqual([
      expect.objectContaining({
        label: "30-day",
        usedPercent: 5,
        remainingPercent: 95,
        resetsAt: new Date(1_800_000_000_000).toISOString(),
      }),
    ]);
    expect(parsed.models).toEqual([]);
    expect(JSON.stringify(parsed)).not.toContain(SECRET);
  });

  it("marks Codex credits only for a positive balance or an unlimited account", () => {
    const flag = (credits: unknown) => parseCodexUsage({ plan_type: "plus", ...(credits === undefined ? {} : { credits }) }).codexCredits;
    expect(flag({ has_credits: true, unlimited: false, balance: "12.50" })).toBe(true);
    expect(flag({ has_credits: false, unlimited: true, balance: null })).toBe(true);
    const odd = [
      undefined, null, "yes", 1, [], {},
      { has_credits: "true", unlimited: 1 }, { has_credits: null, unlimited: null },
      { has_credits: false, unlimited: false, balance: "0" },
      { has_credits: true, unlimited: false, balance: "0" },
      { has_credits: true, balance: null },
      { has_credits: true, balance: "abc" },
      { has_credits: true, balance: true },
      { has_credits: true, balance: "1,234.00" },
    ];
    for (const credits of odd) expect(flag(credits)).toBeUndefined();
  });

  it("keeps Codex model windows separate from the account plan", () => {
    const parsed = parseCodexUsage({
      plan_type: "pro",
      rate_limit: {
        primary_window: { used_percent: 10, limit_window_seconds: 18000, reset_at: 1_800_000_000 },
        secondary_window: { used_percent: 40, limit_window_seconds: 604800, reset_at: 1_800_000_000 },
      },
      additional_rate_limits: [
        {
          limit_name: "GPT-5.3-Codex-Spark",
          rate_limit: {
            primary_window: { used_percent: 5, limit_window_seconds: 18000, reset_at: 1_800_000_000 },
            secondary_window: { used_percent: 12, limit_window_seconds: 604800, reset_at: 1_800_000_000 },
          },
        },
      ],
    });
    expect(parsed.fiveHour.usedPercent).toBe(10);
    expect(parsed.weekly.usedPercent).toBe(40);
    expect(parsed.models).toEqual([
      {
        name: "GPT-5.3-Codex-Spark",
        windows: [
          expect.objectContaining({ label: "5-hour", usedPercent: 5, remainingPercent: 95 }),
          expect.objectContaining({ label: "Weekly", usedPercent: 12, remainingPercent: 88 }),
        ],
      },
    ]);
  });
});

describe("plan usage fetcher", () => {
  it("does not call fetch when the Codex token is expired", async () => {
    const fetchImpl = vi.fn<PlanFetch>();
    const report = await fetchPlanUsage([account("codex", { id: "work", name: "Work Codex" })], {
      fetch: fetchImpl,
      now: () => NOW,
      credentials: fileCredentialReader({
        now: () => NOW,
        env: { HOME: tmpdir(), USERPROFILE: tmpdir() },
        readText: () => JSON.stringify({ tokens: { access_token: SECRET }, expires_at: NOW - 60_000 }),
      }),
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(report.providers).toEqual([
      expect.objectContaining({ id: "work", name: "Work Codex", driver: "codex", ok: false, error: "Sign in again in Codex" }),
    ]);
    expect(JSON.stringify(report)).not.toContain(SECRET);
  });

  it("turns a 401 into ok:false without throwing and returns the ok Codex account", async () => {
    const fetchImpl = vi.fn<PlanFetch>(async (_url, init) => {
      if (init.headers["ChatGPT-Account-Id"] === "acct-bad") return jsonResponse(SECRET, 401);
      return jsonResponse({
        rate_limit: {
          primary_window: { used_percent: 10, limit_window_seconds: 18000, reset_at: 1_800_000_000 },
          secondary_window: { used_percent: 40, limit_window_seconds: 604800, reset_at: 1_800_000_000 },
        },
      });
    });
    const report = await fetchPlanUsage(
      [account("codex", { id: "bad", name: "Bad Codex" }), account("codex", { id: "good", name: "Good Codex" })],
      {
        fetch: fetchImpl,
        now: () => NOW,
        credentials: {
          read: (entry) => ({ token: SECRET, accountId: entry.id === "bad" ? "acct-bad" : "acct-1", expired: false }),
        },
      },
    );
    expect(report.providers.map((provider) => [provider.id, provider.ok, provider.error])).toEqual([
      ["bad", false, "Sign in again in Codex"],
      ["good", true, null],
    ]);
    expect(report.providers[1]?.fiveHour.remainingPercent).toBe(90);
    expect(report.providers[1]?.weekly.remainingPercent).toBe(60);
    expect(JSON.stringify(report)).not.toContain(SECRET);
  });

  it("caches a report for 45 seconds unless refresh is set", async () => {
    const fetchImpl = vi.fn<PlanFetch>(async () => jsonResponse({
      rate_limit: {
        primary_window: { used_percent: 25, limit_window_seconds: 18000, reset_at: 1_800_000_000 },
        secondary_window: { used_percent: 40, limit_window_seconds: 604800, reset_at: 1_800_000_000 },
      },
    }));
    const accounts = [account("codex")];
    const credentials = { read: () => ({ token: SECRET, accountId: null, expired: false }) };
    await loadPlanUsage({ accounts, now: NOW, fetch: fetchImpl, credentials });
    await loadPlanUsage({ accounts, now: NOW + 10_000, fetch: fetchImpl, credentials });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await loadPlanUsage({ accounts, refresh: true, now: NOW + 11_000, fetch: fetchImpl, credentials });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    await loadPlanUsage({ accounts, now: NOW + 11_000 + 45_000, fetch: fetchImpl, credentials });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("serves a caller that asks for some of a report's accounts from that read, and reads again for one it does not hold", async () => {
    const fetchImpl = vi.fn<PlanFetch>(async () => jsonResponse({
      rate_limit: {
        primary_window: { used_percent: 25, limit_window_seconds: 18000, reset_at: 1_800_000_000 },
        secondary_window: { used_percent: 40, limit_window_seconds: 604800, reset_at: 1_800_000_000 },
      },
    }));
    const both = [account("codex"), account("codex", { id: "second", name: "Second" })];
    const credentials = { read: () => ({ token: SECRET, accountId: null, expired: false }) };
    await loadPlanUsage({ accounts: both, now: NOW, fetch: fetchImpl, credentials });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const some = await loadPlanUsage({ accounts: [both[1]!], now: NOW + 1_000, fetch: fetchImpl, credentials });
    expect(some.providers.map((row) => row.id)).toEqual(["second"]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect((await loadPlanUsage({ accounts: both, now: NOW + 2_000, fetch: fetchImpl, credentials })).providers).toHaveLength(2);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    await loadPlanUsage({ accounts: [account("codex", { id: "third", name: "Third" })], now: NOW + 3_000, fetch: fetchImpl, credentials });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    await loadPlanUsage({ accounts: [{ ...both[1]!, configDir: "/elsewhere" }], now: NOW + 4_000, fetch: fetchImpl, credentials });
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it("does not share the cache when CODEX_HOME changes", async () => {
    const fetchImpl = vi.fn<PlanFetch>(async () => jsonResponse({
      rate_limit: { primary_window: { used_percent: 25, limit_window_seconds: 18000, reset_at: 1_800_000_000 } },
    }));
    const credentials = { read: () => ({ token: SECRET, accountId: null, expired: false }) };
    await loadPlanUsage({
      accounts: [account("codex", { id: "same", environment: { CODEX_HOME: "/tmp/one" } })],
      now: NOW,
      fetch: fetchImpl,
      credentials,
    });
    await loadPlanUsage({
      accounts: [account("codex", { id: "same", environment: { CODEX_HOME: "/tmp/two" } })],
      now: NOW + 1_000,
      fetch: fetchImpl,
      credentials,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("lists configured Codex and Google Gemini accounts and skips other engines", () => {
    expect(planAccountsFromInstances({
      codex: { driver: "codex" },
      google: { driver: "antigravityAgent", displayName: "  Work Google  " },
      kimi: { driver: "kimiAgent", displayName: "Kimi" },
      qwen: { driver: "qwenAgent", displayName: "Qwen" },
      deepseek: { driver: "openai-compat", displayName: "DeepSeek" },
    })).toEqual([
      { id: "codex", name: "Codex", driver: "codex", environment: {} },
      { id: "google", name: "Work Google", driver: "antigravity", environment: {} },
    ]);
  });

  it("reads no usage for a ChatGPT-plan provider, whose sign-in is not the shared Codex login", async () => {
    // Reading ~/.codex/auth.json for it reported (and held) the default Codex account's limit on a different account.
    const accounts = planAccountsFromInstances({
      codex: { driver: "codex" },
      chatgpt: { driver: "codex", displayName: "ChatGPT plan", config: { authMode: "chatgpt-plan" } },
    });
    // Still listed, so a refusal-based hold names it properly.
    expect(accounts).toEqual([
      { id: "codex", name: "Codex", driver: "codex", environment: {} },
      { id: "chatgpt", name: "ChatGPT plan", driver: "codex", environment: {}, noUsage: true },
    ]);
    const fetchImpl = vi.fn<PlanFetch>(async () => jsonResponse({ rate_limit: { primary_window: { used_percent: 100 } } }));
    const report = await fetchPlanUsage(accounts, {
      fetch: fetchImpl,
      now: () => NOW,
      credentials: { read: () => ({ token: SECRET, accountId: null, expired: false }) },
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(report.providers.map((row) => row.id)).toEqual(["codex"]);
  });

  it("reads every Antigravity instance unless usageMeter is false", async () => {
    const accounts = planAccountsFromInstances({
      codex: { driver: "codex" },
      google: { driver: "antigravityAgent", displayName: "Google" },
      quiet: { driver: "antigravityAgent", displayName: "Quiet", config: { usageMeter: false } },
    });
    expect(accounts).toEqual([
      { id: "codex", name: "Codex", driver: "codex", environment: {} },
      { id: "google", name: "Google", driver: "antigravity", environment: {} },
      { id: "quiet", name: "Quiet", driver: "antigravity", environment: {}, noUsage: true },
    ]);
  });
});
