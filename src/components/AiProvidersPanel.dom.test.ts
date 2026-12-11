// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { InstanceInfo } from "@/state/store";

const fixture = vi.hoisted(() => ({
  instances: [] as InstanceInfo[],
  config: {} as Record<string, unknown>,
  dispatch: vi.fn(),
  refreshInstances: vi.fn(async () => {}),
  refreshModels: vi.fn(async () => {}),
}));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: vi.fn(async () => undefined),
  useStore: () => ({
    state: { instances: fixture.instances, bots: [], config: fixture.config },
    dispatch: fixture.dispatch,
    refreshInstances: fixture.refreshInstances,
    refreshModels: fixture.refreshModels,
  }),
}));

const { AiProvidersPanel } = await import("./AiProvidersPanel");

const engine = (instanceId: string, driverKind: string, extra: Partial<InstanceInfo> = {}): InstanceInfo => ({
  instanceId, driverKind, displayName: instanceId, cliDefault: instanceId,
  snapshot: { state: "available", authenticated: true }, models: { default: "model", options: [] }, ...extra,
});

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  setLocale("en");
  fixture.instances = [];
  fixture.config = {};
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
});

const render = () => flushSync(() => root.render(createElement(AiProvidersPanel)));
const rowKeys = () => [...document.querySelectorAll("[data-vendor-row]")].map((row) => row.getAttribute("data-vendor-row"));
const click = (el: Element) => flushSync(() => el.dispatchEvent(new MouseEvent("click", { bubbles: true })));
const dialog = () => document.body.querySelector("[data-vendor-dialog]");

describe("Settings → AI providers", () => {
  it("lists one row per vendor and folds Qwen's subscription and API key into that row", () => {
    fixture.instances = [engine("qwen", "qwenAgent", { displayName: "Qwen" }), engine("codex", "codex", { displayName: "Codex" })];
    render();
    expect(rowKeys()).toEqual(["qwen", "codex", "deepseek", "openaiCompat"]);
    expect(document.querySelector('[data-vendor-row="qwenApi"]')).toBeNull();
    const qwen = document.querySelector('[data-vendor-row="qwen"]')!;
    expect(qwen.textContent).toContain("Qwen");
    expect(qwen.querySelector("button")!.textContent).toBe("Manage");
  });

  it("keeps the Qwen API key as its own row when no Qwen subscription exists", () => {
    render();
    expect(rowKeys()).toEqual(["deepseek", "qwenApi", "openaiCompat"]);
  });

  it("opens a dialog to choose the sign-in method for a vendor that has both", () => {
    fixture.instances = [engine("qwen", "qwenAgent")];
    render();
    click(document.querySelector('[data-vendor-toggle="qwen"]')!);
    expect(dialog()!.getAttribute("data-vendor-dialog")).toBe("qwen");
    const methods = [...document.querySelectorAll('[data-settings-segmented] [role="radio"]')].map((option) => option.textContent);
    expect(methods).toEqual(["Subscription", "API"]);
    expect(document.querySelector('[data-settings-segmented] [aria-checked="true"]')!.textContent).toBe("Subscription");
    expect(dialog()!.querySelector('[data-engine-card="qwen"]')).not.toBeNull();

    click(document.querySelectorAll('[data-settings-segmented] [role="radio"]')[1]!);
    expect(dialog()!.querySelector('[data-api-setup="qwenApi"]')).not.toBeNull();
    expect(dialog()!.querySelector('[data-engine-card="qwen"]')).toBeNull();

    click(document.querySelectorAll('[data-settings-segmented] [role="radio"]')[0]!);
    expect(dialog()!.querySelector('[data-engine-card="qwen"]')).not.toBeNull();
    expect(dialog()!.querySelector('[data-api-setup="qwenApi"]')).toBeNull();
  });

  it("shows an API-only vendor's key form straight away, with no method switch", () => {
    render();
    click(document.querySelector('[data-vendor-toggle="deepseek"]')!);
    expect(dialog()!.getAttribute("data-vendor-dialog")).toBe("deepseek");
    expect(document.querySelector("[data-settings-segmented]")).toBeNull();
    expect(dialog()!.querySelector('[data-api-setup="deepseek"]')).not.toBeNull();
  });

  it("offers Set up until one of the ways in is ready", () => {
    fixture.instances = [engine("qwen", "qwenAgent", { snapshot: { state: "available", authenticated: false } })];
    render();
    expect(document.querySelector('[data-vendor-toggle="qwen"]')!.textContent).toBe("Set up");
    fixture.config = { deepseek: { configured: true, enabled: true, model: "deepseek-v4-pro", last4: "abcd" } };
    render();
    expect(document.querySelector('[data-vendor-toggle="deepseek"]')!.textContent).toBe("Manage");
  });
});