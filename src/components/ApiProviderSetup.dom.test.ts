// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { ApiProviderStatus } from "@/state/config-status";

const fx = vi.hoisted(() => ({
  dispatch: vi.fn(),
  refreshInstances: vi.fn(async () => {}),
  refreshModels: vi.fn(async () => {}),
  status: { configured: true, last4: "3456" } as ApiProviderStatus,
  savedKey: "sk-saved-123456",
  fetch: vi.fn(),
}));
vi.mock("@/state/store-select", () => ({
  useStoreActions: () => ({ dispatch: fx.dispatch, refreshInstances: fx.refreshInstances, refreshModels: fx.refreshModels }),
}));

const { ApiProviderSetup } = await import("./ApiProviderSetup");

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  setLocale("en");
  fx.dispatch.mockReset();
  fx.status = { configured: true, last4: "3456" };
  fx.savedKey = "sk-saved-123456";
  fx.fetch.mockReset();
  fx.fetch.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/api/config/api-key")) {
      return new Response(JSON.stringify({ key: fx.savedKey }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (url.includes("/api/config") && init?.method === "PUT") {
      return new Response(JSON.stringify({ deepseek: { configured: true, last4: "3456" } }), { status: 200, headers: { "content-type": "application/json" } });
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
  vi.stubGlobal("fetch", fx.fetch);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  flushSync(() => root.render(createElement(ApiProviderSetup, { id: "deepseek", status: fx.status, instance: undefined })));
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const keyInput = () => host.querySelector<HTMLInputElement>("[data-api-key-input]")!;
const modelInput = () => host.querySelector<HTMLInputElement>("[data-api-model-input]")!;
const saveButton = () => host.querySelector<HTMLButtonElement>("[data-api-save]")!;
const putBody = () => {
  const call = fx.fetch.mock.calls.find(([url, init]) => String(url).includes("/api/config") && (init as RequestInit)?.method === "PUT");
  return call ? JSON.parse(String((call[1] as RequestInit).body)) : null;
};
const typeInto = (input: HTMLInputElement, value: string) => {
  flushSync(() => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

it("shows the saved key masked, reveals it with the eye, and has no enable switch or remove button", async () => {
  await settle();
  expect(keyInput().type).toBe("password");
  expect(keyInput().value).toBe("sk-saved-123456");
  expect(host.querySelector("[data-api-enable-switch]")).toBeNull();
  expect(host.querySelector("[data-api-remove-key]")).toBeNull();
  expect(keyInput().placeholder).toBe("");

  flushSync(() => host.querySelector<HTMLButtonElement>(`[aria-label="Show API key"]`)!.click());
  expect(keyInput().type).toBe("text");
  expect(keyInput().value).toBe("sk-saved-123456");
});

it("saves an edited key and always enables the provider", async () => {
  await settle();
  typeInto(keyInput(), "sk-new-999");
  expect(saveButton().disabled).toBe(false);
  flushSync(() => saveButton().click());
  await settle();
  expect(putBody()).toEqual({
    deepseek: { enabled: true, url: "https://api.deepseek.com", model: "deepseek-v4-pro", thinkingEnabled: true, thinkingProtocol: "deepseek", key: "sk-new-999" },
  });
});

it("clears the saved key when the field is emptied and saved", async () => {
  await settle();
  typeInto(keyInput(), "");
  flushSync(() => saveButton().click());
  await settle();
  expect(putBody()?.deepseek?.key).toBe("");
});

it("leaves the saved key alone when only the model changes", async () => {
  await settle();
  typeInto(modelInput(), "my-own-model");
  flushSync(() => saveButton().click());
  await settle();
  const body = putBody();
  expect(body?.deepseek?.model).toBe("my-own-model");
  expect(body?.deepseek).not.toHaveProperty("key");
});

it("offers all preset models in a styled dropdown while accepting a typed custom model", async () => {
  await settle();
  expect(modelInput().value).toBe("deepseek-v4-pro");
  expect(modelInput().placeholder).toBe("");
  expect(host.querySelector("datalist")).toBeNull();

  flushSync(() => modelInput().click());
  const options = [...document.body.querySelectorAll<HTMLElement>('[role="listbox"] [role="option"]')]
    .map((option) => option.dataset.comboboxOption);
  expect(options).toEqual(["deepseek-flash", "deepseek-v4-pro"]);

  flushSync(() => document.body.querySelector<HTMLElement>('[data-combobox-option="deepseek-flash"]')!.click());
  expect(modelInput().value).toBe("deepseek-flash");

  typeInto(modelInput(), "deepseek-custom-x");
  expect(modelInput().value).toBe("deepseek-custom-x");
});

it("uses OptionSelect for openaiCompat thinking protocol and saves the picked protocol", async () => {
  flushSync(() => root.render(createElement(ApiProviderSetup, {
    id: "openaiCompat",
    status: { configured: true, url: "https://gateway.example.com/v1", model: "my-model", thinkingProtocol: "auto" },
    instance: undefined,
  })));
  await settle();
  const trigger = host.querySelector<HTMLButtonElement>('[data-api-thinking-protocol="openaiCompat"]')!;
  flushSync(() => trigger.click());
  flushSync(() => document.body.querySelector<HTMLElement>('[data-combobox-option="qwen"]')!.click());
  flushSync(() => saveButton().click());
  await settle();
  expect(putBody()?.openaiCompat?.thinkingProtocol).toBe("qwen");
});

it("keeps save disabled until something changes", async () => {
  await settle();
  expect(saveButton().disabled).toBe(true);
});
