import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { codexLimitResetsAt } from "./drivers/codex-errors.ts";
import { antigravityPlanWindows, antigravitySummaryWindows } from "./drivers/antigravity-usage-limits.ts";
import { engineLabel, engineLimitFromUsage, LimitResetClock, nearLimitNote, UNNAMED_LIMIT_MS } from "./limit-resets.ts";
import type { RuntimeEvent } from "../shared/runtime-events.ts";
import { parseCodexUsage, planAccountsFromInstances, type PlanProviderRow, type PlanUsageReport, type PlanWindows } from "./plan-usage.ts";

const NOW = Date.parse("2026-10-19T10:00:00Z");
const HOUR = 3_600_000;
/** Past this after its time, a hold is forgotten. */
const REFUSAL_GRACE_FOR_TEST = 10 * 60_000 + 1;
const iso = (at: number) => new Date(at).toISOString();

/** A plan-usage row for one driver, named as the usage panel names it. */
function row(id: string, driver: PlanProviderRow["driver"], windows: PlanWindows): PlanProviderRow {
  const name = driver === "codex" ? "Codex" : "Google Gemini";
  return { id, name, driver, ok: true, error: null, ...windows };
}
/** As the ChatGPT usage endpoint answers for Codex (used_percent, reset_at in epoch seconds, window length). */
const codex = (primary: [number, number | null], secondary: [number, number | null]) => row("codex", "codex", parseCodexUsage({
  plan_type: "plus",
  rate_limit: {
    ...(primary ? { primary_window: { used_percent: primary[0], limit_window_seconds: 5 * 3600, ...(primary[1] === null ? {} : { reset_at: Math.floor(primary[1] / 1000) }) } } : {}),
    ...(secondary ? { secondary_window: { used_percent: secondary[0], limit_window_seconds: 7 * 86400, ...(secondary[1] === null ? {} : { reset_at: Math.floor(secondary[1] / 1000) }) } } : {}),
  },
}));
const secondaryCodex = (secondary: [number, number | null]) => row("codex", "codex", parseCodexUsage({
  plan_type: "plus",
  rate_limit: {
    secondary_window: { used_percent: secondary[0], limit_window_seconds: 7 * 86400, ...(secondary[1] === null ? {} : { reset_at: Math.floor(secondary[1] / 1000) }) },
  },
}));
/** As Google's quota summary answers for an Antigravity sign-in: Gemini's own windows, and the allowance third-party models share. */
const antigravity = (fiveHour: [number, number], weekly: [number, number], shared: [number, number] = [0, NOW + 3 * HOUR]) => row("antigravity", "antigravity",
  antigravityPlanWindows(antigravitySummaryWindows({ groups: [
    { displayName: "Gemini Models", buckets: [
      { bucketId: "gemini-5h", window: "5h", remainingFraction: 1 - fiveHour[0] / 100, resetTime: iso(fiveHour[1]), description: "used" },
      { bucketId: "gemini-weekly", window: "weekly", remainingFraction: 1 - weekly[0] / 100, resetTime: iso(weekly[1]), description: "used" },
    ] },
    { displayName: "Claude and GPT models", buckets: [
      { bucketId: "3p-5h", window: "5h", remainingFraction: 1 - shared[0] / 100, resetTime: iso(shared[1]), description: "used" },
    ] },
  ] }, NOW)));
const report = (...providers: PlanProviderRow[]): PlanUsageReport => ({ fetchedAt: iso(NOW), providers });

describe("a Codex account's usage", () => {
  it("reaches the app's limits for a Codex instance with no setting, beside Antigravity", () => {
    const accounts = planAccountsFromInstances({ codex: { driver: "codex" }, antigravity: { driver: "antigravityAgent" } });
    const instance = new LimitResetClock({ accounts: () => accounts, now: () => NOW });
    instance.noteUsage(report(codex([38, NOW + 2 * HOUR], [12, NOW + 50 * HOUR]), antigravity([25, NOW + HOUR], [5, NOW + 90 * HOUR])));
    expect(instance.report().engines.map((limit) => [limit.engine, limit.usedPercent])).toEqual([["codex", 38], ["antigravity", 25]]);
  });

  it("stops a full reading from holding it once its config sets noUsage, and keeps a refusal's hold", () => {
    const account = { id: "codex", name: "Codex", driver: "codex" as const, environment: {} };
    let accounts: Array<typeof account & { noUsage?: true }> = [account];
    const instance = new LimitResetClock({ accounts: () => accounts, now: () => NOW });
    const full = report(codex([100, NOW + 2 * HOUR], [40, NOW + 50 * HOUR]));
    instance.noteUsage(full);
    expect(instance.blockedUntil("codex")).toBe(NOW + 2 * HOUR);
    accounts = [{ ...account, noUsage: true }];
    expect(instance.blockedUntil("codex")).toBeNull();
    instance.noteUsage(full);
    expect(instance.blockedUntil("codex")).toBeNull();
    expect(instance.report().engines).toEqual([]);
    instance.noteRefusal("codex", NOW + HOUR);
    expect(instance.blockedUntil("codex")).toBe(NOW + HOUR);
  });
});

describe("engineLimitFromUsage", () => {
  it("takes Codex's fullest window and its reset when nothing is at the limit", () => {
    expect(engineLimitFromUsage(codex([92, NOW + 2 * HOUR], [40, NOW + 50 * HOUR]))).toEqual({
      engine: "codex", name: "Codex", driver: "codex", window: "5-hour", usedPercent: 92, resetsAt: NOW + 2 * HOUR, blocked: false,
      windows: [{ window: "5-hour", usedPercent: 92, resetsAt: NOW + 2 * HOUR }, { window: "weekly", usedPercent: 40, resetsAt: NOW + 50 * HOUR }],
    });
    expect(engineLimitFromUsage(codex([10, NOW + 2 * HOUR], [95, NOW + 50 * HOUR]))).toMatchObject({ window: "weekly", usedPercent: 95, resetsAt: NOW + 50 * HOUR });
  });

  it("waits for the latest reset of every window at its limit, and knows no time when one has none", () => {
    expect(engineLimitFromUsage(codex([100, NOW + 2 * HOUR], [60, NOW + 50 * HOUR]))).toMatchObject({ blocked: true, window: "5-hour", resetsAt: NOW + 2 * HOUR });
    expect(engineLimitFromUsage(codex([100, NOW + 2 * HOUR], [100, NOW + 50 * HOUR]))).toMatchObject({ blocked: true, window: "weekly", resetsAt: NOW + 50 * HOUR });
    expect(engineLimitFromUsage(codex([100, null], [20, NOW + 50 * HOUR]))).toMatchObject({ blocked: true, resetsAt: null });
  });

  it("reads Codex's primary and secondary windows by their length", () => {
    expect(engineLimitFromUsage(codex([100, NOW + HOUR], [50, NOW + 90 * HOUR]))).toMatchObject({
      engine: "codex", driver: "codex", blocked: true, window: "5-hour", resetsAt: Math.floor((NOW + HOUR) / 1000) * 1000,
    });
    expect(engineLimitFromUsage(codex([10, NOW + HOUR], [97, NOW + 90 * HOUR]))).toMatchObject({ blocked: false, window: "weekly", usedPercent: 97 });
  });

  it("does not hold Codex at a full window while its ChatGPT credits can pay for more", () => {
    const withCredits = (credits: unknown) => row("codex", "codex", parseCodexUsage({
      plan_type: "plus",
      rate_limit: {
        primary_window: { used_percent: 100, limit_window_seconds: 5 * 3600, reset_at: Math.floor((NOW + HOUR) / 1000) },
        secondary_window: { used_percent: 50, limit_window_seconds: 7 * 86400, reset_at: Math.floor((NOW + 90 * HOUR) / 1000) },
      },
      ...(credits === undefined ? {} : { credits }),
    }));
    const resetsAt = Math.floor((NOW + HOUR) / 1000) * 1000;
    expect(engineLimitFromUsage(withCredits({ has_credits: true, unlimited: false, balance: "12.50" }))).toMatchObject({ blocked: false, window: "5-hour", usedPercent: 100, resetsAt });
    expect(engineLimitFromUsage(withCredits({ has_credits: false, unlimited: true, balance: null }))).toMatchObject({ blocked: false, usedPercent: 100 });
    expect(engineLimitFromUsage(withCredits({ has_credits: false, unlimited: false, balance: "0" }))).toMatchObject({ blocked: true, resetsAt });
    expect(engineLimitFromUsage(withCredits({ has_credits: true, unlimited: false, balance: "0" }))).toMatchObject({ blocked: true });
    for (const odd of [undefined, null, "yes", 1, [], {}, { has_credits: "true", unlimited: 1 }, { has_credits: null, unlimited: null }]) {
      expect(engineLimitFromUsage(withCredits(odd))).toMatchObject({ blocked: true, resetsAt });
    }
  });

  it("has nothing to say for a row that could not be read, and no time for a row without windows", () => {
    expect(engineLimitFromUsage({ ...codex([1, NOW], [1, NOW]), ok: false, error: "Sign in again in Codex" })).toBeNull();
    expect(engineLimitFromUsage(row("codex", "codex", parseCodexUsage({})))).toMatchObject({ usedPercent: null, resetsAt: null, blocked: false, windows: [] });
  });

  it("lists every window it read beside the one that decides, so the app can show both", () => {
    expect(engineLimitFromUsage(codex([100, NOW + 2 * HOUR], [60, NOW + 50 * HOUR]))?.windows).toEqual([
      { window: "5-hour", usedPercent: 100, resetsAt: NOW + 2 * HOUR }, { window: "weekly", usedPercent: 60, resetsAt: NOW + 50 * HOUR },
    ]);
    const weeklyOnly = secondaryCodex([30, null]);
    expect(engineLimitFromUsage(weeklyOnly)).toMatchObject({ window: "weekly", windows: [{ window: "weekly", usedPercent: 30, resetsAt: null }] });
  });
});

describe("LimitResetClock", () => {
  const dirs: string[] = [];
  afterEach(() => {
    vi.useRealTimers();
    delete process.env.OMB_TEST_PLAN_USAGE_FILE;
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });
  const accounts = [{ id: "codex", name: "Codex", driver: "codex" as const, environment: {} }];
  const clock = (options: Partial<ConstructorParameters<typeof LimitResetClock>[0]> = {}) => {
    let now = NOW;
    const instance = new LimitResetClock({ accounts: () => accounts, now: () => now, ...options });
    return { instance, at: (next: number) => { now = next; } };
  };

  it("derives the reset from usage, and recomputes when usage moves it", () => {
    const changed = vi.fn();
    const { instance } = clock({ onChange: changed });
    expect(instance.resetAt("codex")).toBeNull();
    instance.noteUsage(report(codex([95, NOW + 2 * HOUR], [10, NOW + 90 * HOUR])));
    expect(instance.resetAt("codex")).toBe(NOW + 2 * HOUR);
    instance.noteUsage(report(codex([96, NOW + 3 * HOUR], [10, NOW + 90 * HOUR])));
    expect(instance.resetAt("codex")).toBe(NOW + 3 * HOUR);
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it("trusts a refusal's own reset over the fullest window, unless usage shows a later window at its limit", () => {
    const { instance, at } = clock();
    instance.noteUsage(report(codex([80, NOW + 4 * HOUR], [60, NOW + 90 * HOUR])));
    instance.noteRefusal("codex", NOW + HOUR);
    expect(instance.resetAt("codex")).toBe(NOW + HOUR);
    expect(instance.blockedUntil("codex")).toBe(NOW + HOUR);
    instance.noteUsage(report(codex([100, NOW + HOUR], [100, NOW + 90 * HOUR])));
    expect(instance.resetAt("codex")).toBe(NOW + 90 * HOUR);
    at(NOW + 91 * HOUR);
    expect(instance.blockedUntil("codex")).toBeNull();
  });

  it("keeps a passed refusal briefly, then forgets it", () => {
    const { instance, at } = clock();
    instance.noteRefusal("codex", NOW + HOUR);
    at(NOW + HOUR + 60_000);
    expect(instance.blockedUntil("codex")).toBeNull();
    expect(instance.resetAt("codex")).toBe(NOW + HOUR);
    at(NOW + 2 * HOUR);
    expect(instance.resetAt("codex")).toBeNull();
  });

  it("blocks Codex only until its reset minute ends when it refuses within that minute", () => {
    const minute = new Date(2026, 9, 19, 17, 23, 0).getTime();
    const { instance, at } = clock();
    at(minute + 20_000);
    instance.noteRefusal("codex", codexLimitResetsAt("You've hit your usage limit. Try again at 5:23 PM.", minute + 20_000));
    expect(instance.blockedUntil("codex")).toBe(minute + 59_999);
    at(minute + 60_000);
    expect(instance.blockedUntil("codex")).toBeNull();
  });

  it("ignores a refusal that names no engine, no time or a time already past", () => {
    const { instance } = clock();
    instance.noteRefusal(undefined, NOW + HOUR);
    instance.noteRefusal("codex", undefined);
    instance.noteRefusal("codex", NOW - 1);
    expect(instance.report().engines).toEqual([]);
  });

  it("reports a refused engine as blocked even before its usage was read", () => {
    const { instance } = clock();
    instance.noteRefusal("codex", NOW + HOUR);
    expect(instance.report().engines).toEqual([expect.objectContaining({ engine: "codex", name: "Codex", blocked: true, usedPercent: 100, resetsAt: NOW + HOUR })]);
  });

  it("keeps every window it read while a refusal holds the engine", async () => {
    const { instance } = clock({ loadUsage: async () => report(codex([70, NOW + 2 * HOUR], [20, NOW + 90 * HOUR])) });
    await instance.refresh(true);
    instance.noteRefusal("codex", NOW + HOUR);
    expect(instance.limit("codex")).toMatchObject({ blocked: true, window: "5-hour", resetsAt: NOW + HOUR, windows: [
      { window: "5-hour", usedPercent: 70, resetsAt: NOW + 2 * HOUR }, { window: "weekly", usedPercent: 20, resetsAt: NOW + 90 * HOUR },
    ] });
  });

  it("reads usage at most once while it is fresh, and through the test fixture file when one is set", async () => {
    const load = vi.fn(async () => report(codex([50, NOW + HOUR], [5, NOW + 90 * HOUR])));
    const { instance, at } = clock({ loadUsage: load });
    await Promise.all([instance.ensureFresh(), instance.ensureFresh()]);
    await instance.ensureFresh();
    expect(load).toHaveBeenCalledTimes(1);
    at(NOW + 10 * 60_000);
    await instance.ensureFresh();
    expect(load).toHaveBeenCalledTimes(2);

    const dir = mkdtempSync(join(tmpdir(), "omb-limit-fixture-"));
    dirs.push(dir);
    process.env.OMB_TEST_PLAN_USAGE_FILE = join(dir, "usage.json");
    writeFileSync(process.env.OMB_TEST_PLAN_USAGE_FILE, JSON.stringify(report(codex([91, NOW + 5 * HOUR], [1, NOW + 90 * HOUR]))));
    const fixture = clock().instance;
    await fixture.refresh(true);
    expect(fixture.limit("codex")).toMatchObject({ usedPercent: 91, resetsAt: NOW + 5 * HOUR });
  });

  it("keeps the last reading through a failed read, for an hour at most and only until one of its windows resets", async () => {
    const failed: PlanProviderRow = { ...codex([0, null], [0, null]), ok: false, error: "Codex's usage could not be reached",
      fiveHour: { available: false, remainingPercent: null, usedPercent: null, resetsAt: null }, weekly: { available: false, remainingPercent: null, usedPercent: null, resetsAt: null } };
    let next = report(codex([38, NOW + 3 * HOUR], [12, NOW + 90 * HOUR]));
    const { instance, at } = clock({ loadUsage: async () => next });
    await instance.refresh(true);
    expect(instance.limit("codex")).toMatchObject({ usedPercent: 38 });
    expect(instance.limit("codex")?.checkedAt).toBeUndefined();

    next = report(failed);
    at(NOW + 10 * 60_000);
    await instance.refresh(true);
    expect(instance.report().checkedAt).toBe(NOW + 10 * 60_000);
    expect(instance.limit("codex")).toMatchObject({ usedPercent: 38, window: "5-hour", checkedAt: NOW, windows: [
      { window: "5-hour", usedPercent: 38, resetsAt: NOW + 3 * HOUR }, { window: "weekly", usedPercent: 12, resetsAt: NOW + 90 * HOUR },
    ] });
    at(NOW + HOUR);
    await instance.refresh(true);
    expect(instance.limit("codex")).toMatchObject({ usedPercent: 38, checkedAt: NOW });
    at(NOW + HOUR + 60_000);
    await instance.refresh(true);
    expect(instance.report().engines).toEqual([]);

    next = report(codex([100, NOW + 2 * HOUR], [12, NOW + 90 * HOUR]));
    await instance.refresh(true);
    expect(instance.limit("codex")).toMatchObject({ usedPercent: 100, blocked: true });
    expect(instance.blockedUntil("codex")).toBe(NOW + 2 * HOUR);
    next = report(failed);
    await instance.refresh(true);
    expect(instance.limit("codex")).toMatchObject({ usedPercent: 100, blocked: false, checkedAt: NOW + HOUR + 60_000 });
    expect(instance.blockedUntil("codex")).toBeNull();
    next = report(failed);
    at(NOW + 2 * HOUR);
    await instance.refresh(true);
    expect(instance.report().engines).toEqual([]);
  });

  it("drops an engine whose account is no longer read, failed read or not", async () => {
    let current: Array<(typeof accounts)[number] & { noUsage?: true }> = accounts;
    let next = report(codex([38, NOW + 3 * HOUR], [12, NOW + 90 * HOUR]));
    const instance = new LimitResetClock({ accounts: () => current, now: () => NOW, loadUsage: async () => next });
    await instance.refresh(true);
    next = report();
    await instance.refresh(true);
    expect(instance.report().engines).toEqual([]);
    next = report(codex([38, NOW + 3 * HOUR], [12, NOW + 90 * HOUR]));
    await instance.refresh(true);
    current = [{ ...accounts[0]!, noUsage: true }];
    expect(instance.report().engines).toEqual([]);
  });

  it("reads usage once an account is added after a refresh that had none", async () => {
    const load = vi.fn(async () => report(codex([50, NOW + HOUR], [5, NOW + 90 * HOUR])));
    let current: typeof accounts = [];
    const instance = new LimitResetClock({ accounts: () => current, now: () => NOW, loadUsage: load });
    await instance.refresh(true);
    current = accounts;
    await instance.refresh(true);
    expect(load).toHaveBeenCalledTimes(1);
  });

});

describe("an Antigravity account's usage", () => {
  const accounts = planAccountsFromInstances({ codex: { driver: "codex" }, antigravity: { driver: "antigravityAgent" } });

  it("is read beside the other engines and shows Gemini's 5-hour and weekly windows", async () => {
    const load = vi.fn(async (_asked: Array<{ id: string }>) => report(
      codex([50, NOW + HOUR], [5, NOW + 90 * HOUR]),
      antigravity([50, NOW + 2 * HOUR], [25, NOW + 60 * HOUR], [99, NOW + 4 * HOUR]),
    ));
    const instance = new LimitResetClock({ accounts: () => accounts, now: () => NOW, loadUsage: load });
    await instance.refresh(true);
    expect(load.mock.calls.map(([asked]) => asked.map((account) => account.id))).toEqual([["codex", "antigravity"]]);
    expect(instance.limit("antigravity")).toEqual({
      engine: "antigravity", name: "Google Gemini", driver: "antigravity", meter: "Gemini", window: "5-hour", usedPercent: 50, resetsAt: NOW + 2 * HOUR, blocked: false,
      windows: [{ window: "5-hour", usedPercent: 50, resetsAt: NOW + 2 * HOUR }, { window: "weekly", usedPercent: 25, resetsAt: NOW + 60 * HOUR }],
    });
  });

  it("at Gemini's limit shows the window full and its reset, and neither holds the engine nor times its reset", () => {
    const instance = new LimitResetClock({ accounts: () => accounts, now: () => NOW });
    instance.noteUsage(report(antigravity([100, NOW + 2 * HOUR], [60, NOW + 60 * HOUR])));
    expect(instance.limit("antigravity")).toMatchObject({ meter: "Gemini", window: "5-hour", usedPercent: 100, resetsAt: NOW + 2 * HOUR, blocked: false });
    expect(instance.limit("antigravity")?.held).toBeUndefined();
    expect(instance.blockedUntil("antigravity")).toBeNull();
    expect(instance.blockedUntil("antigravity", "gemini-3-pro")).toBeNull();
    expect(instance.resetAt("antigravity")).toBeNull();
  });

  it("never ends a hold on the engine by Gemini's windows, and shows the hold as the whole engine's", () => {
    const instance = new LimitResetClock({ accounts: () => accounts, now: () => NOW });
    instance.noteRefusal("antigravity", NOW + 5 * HOUR);
    instance.noteUsage(report(antigravity([10, NOW + 2 * HOUR], [20, NOW + 60 * HOUR])));
    expect(instance.blockedUntil("antigravity")).toBe(NOW + 5 * HOUR);
    const held = instance.limit("antigravity")!;
    expect(held).toMatchObject({ engine: "antigravity", name: "Google Gemini", driver: "antigravity", blocked: true, held: true, resetsAt: NOW + 5 * HOUR });
    expect(held.meter).toBeUndefined();
    expect(held.windows).toBeUndefined();
  });

  it("has no row when Google gave nothing usable, or only allowances other than Gemini's", () => {
    const instance = new LimitResetClock({ accounts: () => accounts, now: () => NOW });
    instance.noteUsage(report(codex([50, NOW + HOUR], [5, NOW + 90 * HOUR])));
    expect(instance.report().engines.map((limit) => limit.engine)).toEqual(["codex"]);
    const sharedOnly = row("antigravity", "antigravity", antigravityPlanWindows(antigravitySummaryWindows({ groups: [
      { displayName: "Claude and GPT models", buckets: [{ bucketId: "3p-weekly", window: "weekly", remainingFraction: 0.5, resetTime: iso(NOW + 30 * HOUR), description: "used" }] },
    ] }, NOW)));
    expect(engineLimitFromUsage(sharedOnly)).toBeNull();
    instance.noteUsage(report(codex([50, NOW + HOUR], [5, NOW + 90 * HOUR]), sharedOnly));
    expect(instance.report().engines.map((limit) => limit.engine)).toEqual(["codex"]);
  });

  it("is named Google Gemini when the instance has no name of its own", () => {
    expect(engineLabel("antigravity", { driverKind: "antigravityAgent" })).toBe("Google Gemini");
    expect(engineLabel("antigravity", { driverKind: "antigravityAgent", displayName: "Work Google" })).toBe("Work Google");
  });
});

describe("codexLimitResetsAt", () => {
  it("reads Codex's local clock time as today, and a full date as given", () => {
    const morning = new Date(2026, 9, 19, 9, 0, 0).getTime();
    const today = new Date(2026, 9, 19, 17, 23, 0).getTime();
    expect(codexLimitResetsAt("You've hit your usage limit. Upgrade to Pro or try again at 5:23 PM.", morning)).toBe(today);
    expect(codexLimitResetsAt("You've hit your usage limit for gpt-6.1-sol. Switch to another model now, or try again at Oct 17th, 2026 5:23 PM.", morning))
      .toBe(new Date(2026, 9, 17, 17, 23, 0).getTime());
  });

  it("reads a clock time whose minute has begun as the end of that minute, not tomorrow", () => {
    // Codex prints only the time when the reset is on its own date, and drops the seconds.
    const minute = new Date(2026, 9, 19, 17, 23, 0).getTime();
    const said = "You've hit your usage limit. Try again at 5:23 PM.";
    expect(codexLimitResetsAt(said, minute)).toBe(minute + 59_999);
    expect(codexLimitResetsAt(said, minute + 20_000)).toBe(minute + 59_999);
    expect(codexLimitResetsAt(said, minute + 90_000)).toBe(minute + 59_999);
  });

  // America/New_York repeats 1:00-1:59 AM on 2026-11-01 (05:00Z EDT, then 06:00Z EST).
  it("reads a clock time in the repeated hour after a DST change as the later one once the first has passed", () => {
    const previousTimezone = process.env.TZ;
    process.env.TZ = "America/New_York";
    try {
      const said = (time: string) => `You've hit your usage limit. Try again at ${time}.`;
      // In the second 1:30 AM, a reset at 1:50 AM is the second 1:50 AM, 20 minutes away.
      expect(iso(codexLimitResetsAt(said("1:50 AM"), Date.parse("2026-11-01T06:30:00Z"))!)).toBe("2026-11-01T06:50:00.000Z");
      // In the first 1:40 AM, a reset 40 minutes away is printed as 1:20 AM.
      expect(iso(codexLimitResetsAt(said("1:20 AM"), Date.parse("2026-11-01T05:40:00Z"))!)).toBe("2026-11-01T06:20:00.000Z");
      // A time still ahead in the first hour stays there.
      expect(iso(codexLimitResetsAt(said("1:50 AM"), Date.parse("2026-11-01T05:30:00Z"))!)).toBe("2026-11-01T05:50:00.000Z");
    } finally {
      if (previousTimezone === undefined) delete process.env.TZ;
      else process.env.TZ = previousTimezone;
    }
  });

  it("names no time when Codex gives none or the words are not a usage limit", () => {
    expect(codexLimitResetsAt("You've hit your usage limit. Try again later.")).toBeUndefined();
    expect(codexLimitResetsAt("Please try again at 5:23 PM.")).toBeUndefined();
  });
});

describe("nearLimitNote", () => {
  it("tells the turn when its engine is at 90% or more, with the reset", () => {
    const limit = engineLimitFromUsage(codex([92, Date.UTC(2026, 9, 19, 15, 40)], [10, NOW + 90 * HOUR]))!;
    expect(nearLimitNote(limit, "Codex", "UTC")).toBe(" Codex's usage limit is 92% used; it resets Mon 3:40 PM (UTC).");
    expect(nearLimitNote({ ...limit, usedPercent: 89 }, "Codex", "UTC")).toBe("");
    expect(nearLimitNote(undefined, "Codex", "UTC")).toBe("");
  });

  it("says nothing for Antigravity, whose windows are Gemini's and not the whole engine's", () => {
    const limit = engineLimitFromUsage(antigravity([95, NOW + 2 * HOUR], [10, NOW + 90 * HOUR]))!;
    expect(limit.usedPercent).toBe(95);
    expect(nearLimitNote(limit, "Antigravity", "UTC")).toBe("");
  });
});

describe("LimitResetClock and the turns that follow a refusal", () => {
  const accounts = [{ id: "codex", name: "Codex", driver: "codex" as const, environment: {} }];
  const base = { eventId: "e", provider: "codex", createdAt: "2026-10-19T10:00:00Z" };
  const started = (threadId: string) => ({ ...base, threadId, type: "turn.started" }) as RuntimeEvent;
  const refused = (threadId: string, limitResetsAt?: number) => ({ ...base, threadId, type: "runtime.error", message: "limit", ...(limitResetsAt ? { limitResetsAt } : {}) }) as RuntimeEvent;
  const completed = (threadId: string, ok: boolean) => ({ ...base, threadId, type: "turn.completed", ok }) as RuntimeEvent;
  const clock = (onChange = vi.fn()) => ({ onChange, instance: new LimitResetClock({ accounts: () => accounts, now: () => NOW, onChange }) });

  it("ends the hold when a later turn on the same engine works, even after the engine's turn map forgot it", () => {
    const { instance, onChange } = clock();
    instance.noteRuntimeEvent("codex", started("t1"));
    instance.noteRuntimeEvent(undefined, refused("t1", NOW + 11 * 24 * HOUR));
    instance.noteRuntimeEvent(undefined, completed("t1", false));
    expect(instance.blockedUntil("codex")).toBe(NOW + 11 * 24 * HOUR);
    onChange.mockClear();
    instance.noteRuntimeEvent("codex", started("t2"));
    instance.noteRuntimeEvent(undefined, completed("t2", true));
    expect(instance.blockedUntil("codex")).toBeNull();
    expect(instance.report().engines).toEqual([]);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("keeps the hold through a failed turn, a working turn on another engine, or a turn whose engine is unknown", () => {
    const { instance } = clock();
    instance.noteRuntimeEvent("codex", refused("t1", NOW + HOUR));
    instance.noteRuntimeEvent("codex", started("t2"));
    instance.noteRuntimeEvent(undefined, completed("t2", false));
    instance.noteRuntimeEvent("antigravity", started("t3"));
    instance.noteRuntimeEvent(undefined, completed("t3", true));
    instance.noteRuntimeEvent(undefined, completed("t4", true));
    expect(instance.blockedUntil("codex")).toBe(NOW + HOUR);
  });

  it("holds nothing for a refusal without an engine-wide reset", () => {
    const { instance } = clock();
    instance.noteRuntimeEvent("codex", started("t1"));
    instance.noteRuntimeEvent(undefined, refused("t1"));
    expect(instance.blockedUntil("codex")).toBeNull();
  });

  it("holds an engine an hour when its own limit names no reset, never showing that guess as a reset, until one is named or a turn works", () => {
    let now = NOW;
    const instance = new LimitResetClock({ accounts: () => accounts, now: () => now });
    const limited = (threadId: string) => ({ ...refused(threadId), limit: "engine" }) as RuntimeEvent;
    instance.noteRuntimeEvent("codex", started("t1"));
    instance.noteRuntimeEvent(undefined, limited("t1"));
    expect(instance.blockedUntil("codex")).toBe(NOW + UNNAMED_LIMIT_MS);
    expect(instance.resetAt("codex"), "a guess is no reset time").toBeNull();
    expect(instance.report().engines).toEqual([expect.objectContaining({ engine: "codex", blocked: true, resetsAt: null })]);
    instance.noteRefusal("codex", NOW + 3 * HOUR);
    expect(instance.resetAt("codex"), "a reset the engine names replaces the guess").toBe(NOW + 3 * HOUR);
    instance.noteLimit("codex", undefined);
    expect(instance.blockedUntil("codex"), "and a refusal naming none never shortens it").toBe(NOW + 3 * HOUR);
    instance.noteRuntimeEvent("codex", started("t2"));
    instance.noteRuntimeEvent(undefined, completed("t2", true));
    expect(instance.blockedUntil("codex")).toBeNull();

    instance.noteLimit("codex", undefined);
    now = NOW + UNNAMED_LIMIT_MS + 1;
    expect(instance.blockedUntil("codex"), "the guess runs out on its own").toBeNull();
  });

  it("keeps a refusal's hold through a restart, so a new conversation does not go to the limited engine first", () => {
    const dir = mkdtempSync(join(tmpdir(), "omb-limit-holds-"));
    try {
      const file = join(dir, "limit-holds.json");
      let now = NOW;
      const boot = () => new LimitResetClock({ accounts: () => accounts, now: () => now, file });
      const first = boot();
      first.noteRuntimeEvent("codex", started("t1"));
      first.noteRuntimeEvent(undefined, { ...refused("t1", NOW + 50 * HOUR), limit: "engine" } as RuntimeEvent);
      first.noteLimit("antigravity", undefined);
      now = NOW + 10 * 60_000;
      const restarted = boot();
      expect(restarted.blockedUntil("codex"), "the engine is still held after the restart").toBe(NOW + 50 * HOUR);
      expect(restarted.resetAt("codex")).toBe(NOW + 50 * HOUR);
      expect(restarted.blockedUntil("antigravity"), "a hold that named no reset keeps its re-check time").toBe(NOW + UNNAMED_LIMIT_MS);
      expect(restarted.resetAt("antigravity"), "and stays a guess").toBeNull();
      restarted.noteRuntimeEvent("codex", started("t2"));
      restarted.noteRuntimeEvent(undefined, completed("t2", true));
      expect(boot().blockedUntil("codex"), "a turn that worked ends it for good").toBeNull();
      now = NOW + UNNAMED_LIMIT_MS + REFUSAL_GRACE_FOR_TEST;
      expect(boot().blockedUntil("antigravity")).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("holds the engine until it is checked again when its refusal names a reset that already passed", () => {
    const { instance } = clock();
    instance.noteRuntimeEvent("codex", started("t1"));
    instance.noteRuntimeEvent(undefined, { ...refused("t1", NOW - 5 * 60_000), limit: "engine" } as RuntimeEvent);
    expect(instance.blockedUntil("codex")).toBe(NOW + UNNAMED_LIMIT_MS);
    expect(instance.resetAt("codex"), "a past time is no reset time").toBeNull();
  });

  it("ends a Codex hold once fresh usage shows room and no window resetting at the hold's time, as after a plan upgrade", () => {
    const codexAccounts = [{ id: "codex", name: "Codex", driver: "codex" as const, environment: {} }];
    const dir = mkdtempSync(join(tmpdir(), "omb-limit-holds-"));
    try {
      const file = join(dir, "limit-holds.json");
      const boot = () => new LimitResetClock({ accounts: () => codexAccounts, now: () => NOW, file });
      const first = boot();
      first.noteRefusal("codex", NOW + 23 * HOUR);
      first.noteUsage(report(codex([99, NOW + 2 * HOUR], [99, NOW + 23 * HOUR + 30_000])));
      expect(first.blockedUntil("codex"), "usage still showing the window that refused keeps the hold").toBe(NOW + 23 * HOUR);
      const restarted = boot();
      expect(restarted.blockedUntil("codex"), "the hold outlives a restart").toBe(NOW + 23 * HOUR);
      restarted.noteUsage(report(codex([3, NOW + 4 * HOUR], [8, NOW + 5 * 24 * HOUR])));
      expect(restarted.blockedUntil("codex")).toBeNull();
      expect(restarted.limit("codex")).toEqual(expect.objectContaining({ blocked: false, usedPercent: 8 }));
      expect(boot().blockedUntil("codex"), "and stays gone after the next restart").toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("keeps a Codex hold when the usage was read before the refusal, as a cached read can be", () => {
    const { instance } = clock();
    instance.noteRefusal("codex", NOW + 23 * HOUR);
    const room = codex([3, NOW + 4 * HOUR], [8, NOW + 5 * 24 * HOUR]);
    instance.noteUsage({ fetchedAt: iso(NOW - 30_000), providers: [room] });
    expect(instance.blockedUntil("codex"), "a read from before the refusal").toBe(NOW + 23 * HOUR);
    instance.noteUsage({ fetchedAt: iso(NOW), providers: [room] });
    expect(instance.blockedUntil("codex"), "a read from after it").toBeNull();
  });

  it("still ignores a usage read from before the refusal after a restart, including a hold saved without its start", () => {
    const dir = mkdtempSync(join(tmpdir(), "omb-limit-held-at-"));
    try {
      const file = join(dir, "limit-holds.json");
      let now = NOW;
      const codexAccounts = () => [{ id: "codex", name: "Codex", driver: "codex" as const, environment: {} }];
      const boot = () => new LimitResetClock({ accounts: codexAccounts, now: () => now, file });
      boot().noteRefusal("codex", NOW + 23 * HOUR);
      now = NOW + 5 * 60_000;
      const restarted = boot();
      const room = codex([3, NOW + 4 * HOUR], [8, NOW + 5 * 24 * HOUR]);
      restarted.noteUsage({ fetchedAt: iso(NOW - 30_000), providers: [room] });
      expect(restarted.blockedUntil("codex"), "a cached read from before the refusal").toBe(NOW + 23 * HOUR);
      restarted.noteUsage({ fetchedAt: iso(NOW + 30_000), providers: [room] });
      expect(restarted.blockedUntil("codex"), "a read from after it").toBeNull();
      // A file an earlier version wrote names no start: the hold counts from this start.
      writeFileSync(file, JSON.stringify({ codex: { until: NOW + 23 * HOUR, guessed: false } }));
      const legacy = boot();
      legacy.noteUsage({ fetchedAt: iso(NOW + 60_000), providers: [room] });
      expect(legacy.blockedUntil("codex"), "a read from before this start").toBe(NOW + 23 * HOUR);
      legacy.noteUsage({ fetchedAt: iso(now), providers: [room] });
      expect(legacy.blockedUntil("codex")).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("counts a Codex hold from its latest refusal, so a read between two refusals with the same reset does not end it", () => {
    let now = NOW;
    const instance = new LimitResetClock({ accounts: () => [{ id: "codex", name: "Codex", driver: "codex" as const, environment: {} }], now: () => now });
    instance.noteRefusal("codex", NOW + 23 * HOUR);
    now = NOW + 60_000;
    instance.noteRefusal("codex", NOW + 23 * HOUR);
    const room = codex([3, NOW + 4 * HOUR], [8, NOW + 5 * 24 * HOUR]);
    instance.noteUsage({ fetchedAt: iso(NOW + 30_000), providers: [room] });
    expect(instance.blockedUntil("codex"), "a read from before the second refusal").toBe(NOW + 23 * HOUR);
    instance.noteUsage({ fetchedAt: iso(NOW + 60_000), providers: [room] });
    expect(instance.blockedUntil("codex"), "a read from after it").toBeNull();
  });

  it("re-reads usage every few minutes while an engine is held and turns run, with nothing else waiting, and so ends a hold that reset early", async () => {
    vi.useFakeTimers({ now: NOW });
    let usage = report(codex([100, NOW + 23 * HOUR], [8, NOW + 5 * 24 * HOUR]));
    const loadUsage = vi.fn(async () => ({ ...usage, fetchedAt: iso(Date.now()) }));
    const instance = new LimitResetClock({ accounts: () => accounts, loadUsage, waiting: () => false });
    instance.start();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(loadUsage, "nothing held, nothing waiting: no reads").not.toHaveBeenCalled();
    instance.noteRuntimeEvent("codex", { eventId: "e", provider: "codex", createdAt: iso(Date.now()), threadId: "t1", type: "runtime.error",
      message: "limit", limitResetsAt: Date.now() + 23 * HOUR } as RuntimeEvent);
    await vi.advanceTimersByTimeAsync(6_000);
    expect(instance.blockedUntil("codex"), "the read soon after the refusal still shows the full window").not.toBeNull();
    usage = report(codex([2, NOW + 5 * HOUR], [8, NOW + 5 * 24 * HOUR]));
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    expect(instance.blockedUntil("codex")).toBeNull();
    instance.stop();
  });

  it("stops re-reading usage once the last hold ran out, a guessed one included", async () => {
    vi.useFakeTimers({ now: NOW });
    const loadUsage = vi.fn(async () => ({ ...report(codex([40, NOW + 3 * HOUR], [8, NOW + 5 * 24 * HOUR])), fetchedAt: iso(Date.now()) }));
    const instance = new LimitResetClock({ accounts: () => accounts, loadUsage, waiting: () => false });
    instance.start();
    instance.noteLimit("codex", undefined);
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    expect(loadUsage, "a guessed hold is polled too").toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2 * HOUR);
    loadUsage.mockClear();
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(loadUsage).not.toHaveBeenCalled();
    expect(instance.blockedUntil("codex"), "the guessed hold ran out").toBeNull();
    instance.stop();
    vi.useRealTimers();
  });

  it("holds every model of Codex at a full window", () => {
    const instance = new LimitResetClock({ accounts: () => accounts, now: () => NOW });
    instance.noteUsage(report(codex([100, NOW + 2 * HOUR], [40, NOW + 3 * 24 * HOUR])));
    expect(instance.blockedUntil("codex", "gpt-5.4")).toBe(NOW + 2 * HOUR);
  });

  it("ends a hold at once on Try again now, saved across a restart, and a new refusal holds it again", () => {
    const dir = mkdtempSync(join(tmpdir(), "limit-release-"));
    try {
      const file = join(dir, "holds.json");
      const changed = vi.fn();
      const boot = () => new LimitResetClock({ accounts: () => accounts, now: () => NOW, file, onChange: changed });
      const instance = boot();
      expect(instance.release("codex"), "nothing held").toBe(false);
      instance.noteRefusal("codex", NOW + 23 * HOUR);
      expect(instance.limit("codex")?.held, "only a hold offers Try again now").toBe(true);
      changed.mockClear();
      expect(instance.release("codex")).toBe(true);
      expect(changed).toHaveBeenCalled();
      expect(instance.blockedUntil("codex")).toBeNull();
      expect(boot().blockedUntil("codex"), "still released after a restart").toBeNull();
      instance.noteRefusal("codex", NOW + 23 * HOUR);
      expect(instance.blockedUntil("codex")).toBe(NOW + 23 * HOUR);
      instance.stop();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("never holds the engine for one model's own limit", () => {
    const { instance } = clock();
    instance.noteRuntimeEvent("codex", { ...refused("t1", NOW + 50 * HOUR), limit: "model" } as RuntimeEvent);
    instance.noteRuntimeEvent("codex", { ...refused("t1"), limit: "credits" } as RuntimeEvent);
    expect(instance.blockedUntil("codex")).toBeNull();
    expect(instance.report().engines).toEqual([]);
  });
});
