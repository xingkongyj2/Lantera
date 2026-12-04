import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resetBillingCurrencyForTest, setBillingCurrency } from "@/lib/currency";
import type { ConfigStatus } from "@/state/store";
import { budgetTone, entitledTo, UsageBudgetCards, type BudgetState } from "./UsageBudget";

const fixture = vi.hoisted(() => ({ config: null as ConfigStatus | null }));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  useStore: () => ({ state: { config: fixture.config }, dispatch: () => {} }),
}));
afterEach(() => {
  resetBillingCurrencyForTest();
  vi.unstubAllGlobals();
});

function config(features: string[], extra: Partial<ConfigStatus> = {}): ConfigStatus {
  return {
    composio: { configured: false }, box: { configured: false }, vps: { configured: false, sshAlias: "" },
    rooms: { turnTimeoutMinutes: 30 }, localVm: { mode: "shared", maxInstances: 1 },
    edition: { edition: features.length ? "enterprise" : "oss", features },
    ...extra,
  } as ConfigStatus;
}

const budget: BudgetState = { month: "2026-09", monthlyUsd: 50, spentUsd: 42.5, percent: 85, warnAtPercent: 80, warn: true, exceeded: false };

describe("usage budget and prices cards", () => {
  it("renders budget and sell prices cards in CNY by default", () => {
    fixture.config = config([], { budgets: { monthlyUsd: 50, warnAtPercent: 80 } });
    expect(entitledTo(fixture.config, "budgets")).toBe(true);
    const html = renderToStaticMarkup(createElement(UsageBudgetCards, { budget }));
    expect(html).toContain("Monthly spend limit");
    expect(html).toContain("Nearing the limit");
    expect(html).toContain("¥306.00 of ¥360.00 (85%)");
    expect(html).toContain("Limit per month (CNY)");
    expect(html).toContain('value="360"');
    expect(html).toContain('aria-valuenow="85"');
    expect(html).toContain("Sell prices");
    expect(html).toContain('value="CNY"');
  });

  it("shows USD amounts when switched to USD and keeps explicit sell-price currency", () => {
    setBillingCurrency("USD");
    fixture.config = config(["budgets", "billing"], {
      budgets: { monthlyUsd: 50, warnAtPercent: 80 },
      billing: { currency: "EUR", prices: { "claude-sonnet-5": { inputPerMillion: 4, outputPerMillion: 20 } } },
    });
    const html = renderToStaticMarkup(createElement(UsageBudgetCards, { budget: { ...budget, spentUsd: 50, percent: 100, exceeded: true } }));
    expect(html).toContain("Limit reached");
    expect(html).toContain("$50.00 of $50.00 (100%)");
    expect(html).toContain("Limit per month (USD)");
    expect(html).toContain('value="50"');
    expect(html).toContain('value="claude-sonnet-5"');
    expect(html).toContain('value="EUR"');
  });

  it("says when no cap is set and tones the bar by state", () => {
    fixture.config = config(["budgets"]);
    expect(renderToStaticMarkup(createElement(UsageBudgetCards, { budget: null }))).toContain("No limit is set");
    expect(budgetTone(null)).toBe("quiet");
    expect(budgetTone(budget)).toBe("warning");
    expect(budgetTone({ ...budget, exceeded: true })).toBe("danger");
    expect(budgetTone({ ...budget, warn: false })).toBe("quiet");
  });
});
