import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { ConfigStatus, InstanceInfo } from "@/state/store";

const fixture = vi.hoisted(() => ({ config: {} as Partial<ConfigStatus>, instances: [] as InstanceInfo[] }));
vi.mock("@/state/store", async (original) => {
  const store = await original<typeof import("@/state/store")>();
  return { ...store, useStore: () => ({ state: { ...store.initialState, config: fixture.config, instances: fixture.instances }, dispatch: vi.fn() }) };
});

const { KeyRow } = await import("./KeyRow");
const { cleanKey, looksLikeKey, tregVerdict } = await import("./key-save");

beforeEach(() => {
  fixture.config = {};
  fixture.instances = [];
  vi.stubGlobal("window", {});
  setLocale("en");
});
afterEach(() => vi.unstubAllGlobals());

const render = (props: ComponentProps<typeof KeyRow>) => renderToStaticMarkup(createElement(KeyRow, props));

describe("an empty key row", () => {
  it("is a calm field with the key's shape, show and hide, one Save and where to get a key", () => {
    const html = render({ id: "deepseek" });
    expect(html).toContain("DeepSeek API key");
    expect(html).toMatch(/<input[^>]*type="password"[^>]*placeholder="sk-…"[^>]*aria-label="DeepSeek API key"[^>]*value=""/);
    expect(html).toContain('aria-label="Show key"');
    expect(html.match(/data-key-save=/g)).toHaveLength(1);
    expect(html).toMatch(/data-key-save="true"[^>]*disabled=""/);
    expect(html).toMatch(/<a href="https:\/\/platform\.deepseek\.com\/api_keys"[^>]*>Get a key/);
    expect(html).not.toContain("Connected");
    expect(html).not.toContain("data-key-masked");
  });

  it("shows the unified cloud desktop provider switcher, region picker, and console link without verbose guide blocks", () => {
    const html = render({ id: "box" });
    expect(html).toContain("data-cloud-sandbox-config");
    expect(html).toContain("data-sandbox-region");
    expect(html).toContain('placeholder="e2b_…"');
    expect(html).toContain("https://console.aliyun.com/sandbox/cn-beijing/sandbox-instances");
    expect(html).not.toContain("data-cloud-sandbox-guide");
    expect(html).not.toContain("Billing &amp; sleep:");
  });
});

describe("a saved key", () => {
  it("shows the key masked to its last four, Connected with a check, and Replace and Remove beside it", () => {
    fixture.config = { deepseek: { configured: true, last4: "a1b2" } };
    const html = render({ id: "deepseek" });
    expect(html).toContain("••••••••a1b2");
    expect(html).toContain("DeepSeek API key is saved and ends in a1b2");
    expect(html).toContain(">Connected<");
    expect(html).toContain("data-key-replace");
    expect(html).toContain("data-key-remove");
    expect(html).not.toContain("<input");
    expect(html).toContain('data-key-state="saved"');
  });

  it("says Saved, not Connected, for a key nothing can test", () => {
    fixture.config = { savedKeys: { openaiImageApiKey: { configured: true, last4: "9z9z" } } };
    const html = render({ id: "imageOpenai" });
    expect(html).toContain(">Saved<");
    expect(html).not.toContain(">Connected<");
    expect(html).toContain("••••••••9z9z");
  });

  it("masks a saved key it has no hint for, never showing an empty field", () => {
    fixture.config = { deepseek: { configured: true } };
    const html = render({ id: "deepseek" });
    expect(html).toMatch(/<span aria-hidden="true">••••••••<\/span>/);
    expect(html).not.toContain("<input");
  });

  it("marks a key its provider has since rejected as not working, keeping it in view to replace", () => {
    fixture.config = { deepseek: { configured: true, last4: "a1b2" } };
    fixture.instances = [{ instanceId: "deepseek", driverKind: "openai-compat", displayName: "DeepSeek API", access: "api",
      snapshot: { state: "available", authenticated: false }, models: { default: "deepseek-v4-pro", options: [] } } as unknown as InstanceInfo];
    const html = render({ id: "deepseek" });
    expect(html).toContain(">Didn&#x27;t work<");
    expect(html).toContain("Didn&#x27;t work: The provider rejected this key.");
    expect(html).toContain("••••••••a1b2");
    expect(html).toContain("data-key-replace");
  });
});

describe("what a pasted key goes through", () => {
  it("drops the spaces, line breaks, quotes and invisible characters a copy brings along", () => {
    expect(cleanKey("  sk-proj-abc123\n")).toBe("sk-proj-abc123");
    expect(cleanKey('"sk-proj-abc123"')).toBe("sk-proj-abc123");
    expect(cleanKey("​sk-proj-abc123﻿")).toBe("sk-proj-abc123");
  });

  it("refuses text that is not a key", () => {
    expect(looksLikeKey("sk-proj-abc123_DEF")).toBe(true);
    expect(looksLikeKey("The mascots are ready")).toBe(false);
    expect(looksLikeKey("sk-abc\n")).toBe(false);
  });

  it("says treg is working with the balance, or names the exact problem", () => {
    expect(tregVerdict({ ok: true, check: "treg", balanceUsd: 4.25 } as never)).toBe("treg is working ✓ Balance: $4.25.");
    expect(tregVerdict({ ok: true })).toBe("treg is working ✓");
    expect(tregVerdict({ ok: false, message: "treg rejected this key. Copy it again from treg.to." })).toBe("treg rejected this key. Copy it again from treg.to.");
  });
});
