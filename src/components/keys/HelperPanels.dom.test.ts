// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { ConfigStatus } from "@/state/config-status";
import { IMAGE_MODEL_CHOICES, normalizeImageGenerationUrl } from "../../../shared/image-generation";

const fx = vi.hoisted(() => ({
  api: vi.fn(),
  dispatch: vi.fn(),
  config: null as ConfigStatus | null,
}));
vi.mock("@/state/store", () => ({ api: fx.api }));
vi.mock("@/state/store-select", () => ({
  sameFields: () => false,
  useStoreSelector: (select: (state: { config: ConfigStatus | null }) => unknown) => select({ config: fx.config }),
  useStoreDispatch: () => fx.dispatch,
}));

const { AliyunImagePanel, JevDeciderPanel } = await import("./HelperPanels");

let host: HTMLDivElement;
let root: Root;

const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
};
const buttons = () => [...host.querySelectorAll("button")];
const byText = (text: string) => buttons().find((button) => button.textContent?.trim() === text)!;
const saveButton = () => host.querySelector<HTMLButtonElement>(".ui-button-primary")!;
const keyInput = (index = 0) => host.querySelectorAll<HTMLInputElement>("[data-key-input]")[index]!;
const putBodies = () => fx.api.mock.calls
  .filter(([path, init]) => path === "/api/config" && (init as { method?: string } | undefined)?.method === "PUT")
  .map(([, init]) => JSON.parse((init as { body: string }).body));
const typeInto = (input: HTMLInputElement, value: string) => {
  flushSync(() => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const pressEye = (label: string) => flushSync(() => host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click());

beforeEach(() => {
  setLocale("en");
  fx.api.mockReset();
  fx.dispatch.mockReset();
  fx.config = {
    decider: { provider: "jev", configured: true, enabled: true, jobs: { roomRouting: true } },
    savedKeys: { jevApiKey: { configured: true, last4: "3456" }, customDeciderKey: { configured: false } },
    helpers: { own: { jev: true, workersAi: false, openrouter: false }, extraction: { ready: true } },
    imageGen: {
      configured: true,
      provider: "aliyun",
      primary: { provider: "aliyun", model: "wan2.6-t2i", configured: true },
      aliyunUrl: "",
      aliyunConfigured: true,
      aliyunSharedFromQwen: false,
    },
  } as ConfigStatus;
  fx.config.savedKeys = { ...fx.config.savedKeys, aliyunImageApiKey: { configured: true, last4: "3456" } };
  fx.api.mockImplementation(async (path: string, init?: { method?: string; body?: string }) => {
    if (path.startsWith("/api/config/api-key")) {
      if (path.includes("id=jev")) return { key: "sk-jev-123456" };
      if (path.includes("id=customDecider")) return { key: "sk-custom-123456" };
      return { key: "sk-aliyun-123456" };
    }
    if (path === "/api/config" && init?.method === "PUT") return fx.config;
    if (path === "/api/decider/test") return { ok: true, latencyMs: 12 };
    if (path === "/api/images/test") return { ok: true };
    throw new Error(`unexpected api: ${path}`);
  });
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
});

function render(element: ReturnType<typeof createElement>) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  flushSync(() => root.render(element));
}

it("Jev: shows the saved key masked, reveals it with the eye, and has no remove, replace or hint text", async () => {
  render(createElement(JevDeciderPanel));
  await settle();
  expect(keyInput().type).toBe("password");
  expect(keyInput().value).toBe("sk-jev-123456");
  expect(keyInput().placeholder).toBe("");
  expect(host.textContent).not.toContain("Remove the saved key");
  expect(host.textContent).not.toContain("paste to replace");
  expect(host.textContent).not.toContain("Fast routing");
  pressEye("Show key");
  expect(keyInput().type).toBe("text");
  expect(keyInput().value).toBe("sk-jev-123456");
});

it("Jev: saves an edited key and always enables the provider", async () => {
  render(createElement(JevDeciderPanel));
  await settle();
  typeInto(keyInput(), "sk-new-999");
  flushSync(() => saveButton().click());
  await settle();
  expect(putBodies()).toEqual([{ decider: { key: "sk-new-999", provider: "jev", enabled: true } }]);
});

it("Jev: clears the saved key when the field is emptied and saved", async () => {
  render(createElement(JevDeciderPanel));
  await settle();
  typeInto(keyInput(), "");
  flushSync(() => saveButton().click());
  await settle();
  expect(putBodies()).toEqual([{ decider: { key: "" } }]);
});

it("Jev: tests the saved key", async () => {
  render(createElement(JevDeciderPanel));
  await settle();
  flushSync(() => byText("Test").click());
  await settle();
  expect(fx.api).toHaveBeenCalledWith("/api/decider/test", { method: "POST", body: JSON.stringify({ provider: "jev", key: "sk-jev-123456" }) });
  expect(host.textContent).toContain("Jev answered in 12 ms.");
});

it("Jev: custom mode has no placeholders and saves the endpoint, model, protocol and key together", async () => {
  render(createElement(JevDeciderPanel));
  await settle();
  flushSync(() => host.querySelector<HTMLButtonElement>(`[data-jev-mode="custom"]`)!.click());
  const url = host.querySelector<HTMLInputElement>("[data-jev-custom-url]")!;
  const model = host.querySelector<HTMLInputElement>("[data-jev-custom-model]")!;
  expect(url.placeholder).toBe("");
  expect(model.placeholder).toBe("");
  expect(keyInput().placeholder).toBe("");
  flushSync(() => host.querySelector<HTMLButtonElement>("[data-jev-custom-api]")!.click());
  flushSync(() => document.body.querySelector<HTMLElement>('[data-combobox-option="decisions"]')!.click());
  typeInto(url, "https://gateway.example.com/v1");
  typeInto(model, "qwen3.8-flash");
  typeInto(keyInput(), "sk-custom-new");
  flushSync(() => saveButton().click());
  await settle();
  expect(putBodies()).toEqual([{
    decider: { customBaseUrl: "https://gateway.example.com/v1", customModel: "qwen3.8-flash", customApi: "decisions", provider: "custom", enabled: true, customKey: "sk-custom-new" },
  }]);
});

it("Aliyun: shows the saved key masked, offers all preset models in a styled dropdown, and accepts a typed model", async () => {
  render(createElement(AliyunImagePanel));
  await settle();
  const model = host.querySelector<HTMLInputElement>("[data-aliyun-image-model]")!;
  expect(model.value).toBe("wan2.6-t2i");
  expect(model.placeholder).toBe("");
  expect(host.querySelector("datalist")).toBeNull();
  flushSync(() => model.click());
  const options = [...document.body.querySelectorAll<HTMLElement>('[role="listbox"] [role="option"]')]
    .map((option) => option.dataset.comboboxOption);
  expect(options).toEqual(IMAGE_MODEL_CHOICES.aliyun.map((choice) => choice.id));
  flushSync(() => document.body.querySelector<HTMLElement>('[data-combobox-option="qwen-image-max"]')!.click());
  expect(model.value).toBe("qwen-image-max");
  expect(keyInput().type).toBe("password");
  expect(keyInput().value).toBe("sk-aliyun-123456");
  expect(keyInput().placeholder).toBe("");
  expect(host.textContent).not.toContain("Remove the saved key");
  pressEye("Show key");
  expect(keyInput().type).toBe("text");
});

it("Aliyun: saves a typed model without touching the key", async () => {
  render(createElement(AliyunImagePanel));
  await settle();
  typeInto(host.querySelector<HTMLInputElement>("[data-aliyun-image-model]")!, "my-own-model");
  flushSync(() => saveButton().click());
  await settle();
  expect(putBodies()).toEqual([{ imageGen: { primary: { provider: "aliyun", model: "my-own-model" } } }]);
});

it("Aliyun: clears the saved key when the field is emptied and saved", async () => {
  render(createElement(AliyunImagePanel));
  await settle();
  typeInto(keyInput(), "");
  flushSync(() => saveButton().click());
  await settle();
  expect(putBodies()).toEqual([{ imageGen: { aliyunKey: "" } }]);
});

it("Aliyun: the custom endpoint field has no placeholder and saves a normalized URL", async () => {
  render(createElement(AliyunImagePanel));
  await settle();
  flushSync(() => byText("Custom endpoint").click());
  const url = host.querySelector<HTMLInputElement>("input[type=url]")!;
  expect(url.placeholder).toBe("");
  typeInto(url, "https://dashscope.aliyuncs.com/api/v1");
  flushSync(() => saveButton().click());
  await settle();
  expect(putBodies()).toEqual([{ imageGen: { aliyunUrl: normalizeImageGenerationUrl("https://dashscope.aliyuncs.com/api/v1") } }]);
});

it("Aliyun: says it reuses the Qwen key when no separate key is saved", async () => {
  fx.config = {
    ...fx.config,
    imageGen: { ...fx.config!.imageGen!, aliyunConfigured: false, aliyunSharedFromQwen: true },
    savedKeys: {},
  } as ConfigStatus;
  render(createElement(AliyunImagePanel));
  await settle();
  expect(host.textContent).toContain("Reusing your Qwen");
  expect(keyInput().value).toBe("");
  expect(keyInput().placeholder).toBe("");
});