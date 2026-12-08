// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { ConfigStatus, InstanceInfo } from "@/state/store";

const fx = vi.hoisted(() => ({
  refreshInstances: vi.fn(),
  dispatch: vi.fn(),
  config: { deepseek: { configured: true, last4: "9z9z" } } as Partial<ConfigStatus>,
}));
vi.mock("@/state/store", async (original) => {
  const actual = await original<typeof import("@/state/store")>();
  const instances = [{ instanceId: "deepseek", driverKind: "deepseekAgent", displayName: "DeepSeek Harness", snapshot: { state: "unavailable" },
    install: { platform: "linux", command: { linux: "npm install -g @deepseek-ai/dsh" } }, models: { default: "m", options: [] } }] as unknown as InstanceInfo[];
  return {
    ...actual,
    useStore: () => ({ state: { ...actual.initialState, config: fx.config, instances }, dispatch: fx.dispatch, refreshInstances: fx.refreshInstances }),
  };
});
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));

const { KeyRow } = await import("./KeyRow");

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  setLocale("en");
  fx.refreshInstances.mockReset();
  fx.dispatch.mockReset();
  fx.config = { deepseek: { configured: true, last4: "9z9z" } };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  flushSync(() => root.render(createElement(KeyRow, { id: "deepseek" })));
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const checkAgain = () => host.querySelector<HTMLButtonElement>("[data-key-engine-check]")!;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

it("says when Check again could not reach the server, and clears that on the next try", async () => {
  fx.refreshInstances.mockRejectedValueOnce(new Error("fixture offline"));
  flushSync(() => checkAgain().click());
  expect(fx.refreshInstances).toHaveBeenCalledWith({ reportErrors: true });
  await settle();
  expect(host.querySelector("[data-key-engine-missing] [role=alert]")?.textContent).toContain("fixture offline");
  expect(checkAgain().disabled).toBe(false);

  fx.refreshInstances.mockResolvedValueOnce(undefined);
  flushSync(() => checkAgain().click());
  await settle();
  expect(host.querySelector("[data-key-engine-missing] [role=alert]")).toBeNull();
});

it("persists cloud sandbox region changes immediately when already configured", async () => {
  const updatedConfig = {
    box: { configured: true, last4: "ab12", provider: "aliyun" as const, region: "cn-shanghai", domain: "", template: "" },
  };
  const fetched = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
    new Response(JSON.stringify(updatedConfig), { status: 200, headers: { "content-type": "application/json" } }));
  vi.stubGlobal("fetch", fetched);
  fx.config = { box: { configured: true, last4: "ab12", provider: "aliyun", region: "cn-beijing" } };
  flushSync(() => root.render(createElement(KeyRow, { id: "box" })));
  const region = host.querySelector<HTMLSelectElement>("[data-sandbox-region]")!;
  expect(region.value).toBe("cn-beijing");
  flushSync(() => {
    region.value = "cn-shanghai";
    region.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settle();
  const putCall = fetched.mock.calls.find(([url, init]) => String(url).includes("/api/config") && init?.method === "PUT");
  expect(putCall).toBeTruthy();
  expect(JSON.parse(String(putCall![1]?.body))).toEqual({
    box: { provider: "aliyun", region: "cn-shanghai", domain: "", template: "" },
  });
  expect(fx.dispatch).toHaveBeenCalledWith({ type: "configStatus", config: updatedConfig });
});
