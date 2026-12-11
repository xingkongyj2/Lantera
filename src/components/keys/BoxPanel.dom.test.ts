// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

const fx = vi.hoisted(() => ({
  api: vi.fn(),
  dispatch: vi.fn(),
  config: {} as Record<string, unknown>,
  savedKey: "e2b_saved_ab12",
}));
vi.mock("@/state/store", () => ({ api: fx.api }));
vi.mock("@/state/store-select", () => ({
  sameFields: () => false,
  useStoreSelector: (select: (state: { config: unknown }) => unknown) => select({ config: fx.config }),
  useStoreDispatch: () => fx.dispatch,
}));

const { BoxPanel } = await import("./BoxPanel");

let host: HTMLDivElement;
let root: Root;

const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
};
const keyInput = () => host.querySelector<HTMLInputElement>("[data-key-input]")!;
const saveButton = () => host.querySelector<HTMLButtonElement>(".ui-button-primary")!;
const provider = (id: string) => host.querySelector<HTMLElement>(`[data-sandbox-provider="${id}"]`)!;
const buttonByText = (text: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === text)!;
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
  fx.config = {};
  fx.savedKey = "e2b_saved_ab12";
  fx.api.mockImplementation(async (path: string, init?: { method?: string }) => {
    if (path.startsWith("/api/config/api-key")) return { key: fx.savedKey };
    if (path === "/api/config" && init?.method === "PUT") return fx.config;
    throw new Error(`unexpected api: ${path}`);
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  flushSync(() => root.render(createElement(BoxPanel)));
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
});

it("shows the saved key in the field, masked until the eye, with no placeholder and no Replace or Remove", async () => {
  fx.config = { box: { configured: true, last4: "ab12", provider: "aliyun", region: "cn-shanghai" } };
  flushSync(() => root.render(createElement(BoxPanel)));
  await settle();
  expect(fx.api).toHaveBeenCalledWith("/api/config/api-key?id=box");
  expect(keyInput().type).toBe("password");
  expect(keyInput().value).toBe("e2b_saved_ab12");
  expect(keyInput().placeholder).toBe("");
  expect(host.textContent).not.toContain("Replace");
  expect(host.textContent).not.toContain("Remove");
  pressEye("Show key");
  expect(keyInput().type).toBe("text");
});

it("saves a region change without touching the key, and stays off until something changes", async () => {
  fx.config = { box: { configured: true, last4: "ab12", provider: "aliyun", region: "cn-beijing" } };
  flushSync(() => root.render(createElement(BoxPanel)));
  await settle();
  expect(saveButton().disabled).toBe(true);
  const region = host.querySelector<HTMLSelectElement>("[data-sandbox-region]")!;
  flushSync(() => {
    region.value = "cn-shanghai";
    region.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(saveButton().disabled).toBe(false);
  flushSync(() => saveButton().click());
  await settle();
  expect(putBodies()).toEqual([{ box: { provider: "aliyun", region: "cn-shanghai", domain: "", template: "" } }]);
});

it("saves a typed key together with the chosen provider", async () => {
  flushSync(() => provider("ppio").click());
  typeInto(keyInput(), "sk_live_fixture");
  flushSync(() => saveButton().click());
  await settle();
  expect(putBodies()).toEqual([{ box: { provider: "ppio", region: "cn-beijing", domain: "", template: "", token: "sk_live_fixture" } }]);
});

it("clears the saved key when the field is emptied and saved", async () => {
  fx.config = { box: { configured: true, last4: "ab12", provider: "aliyun", region: "cn-beijing" } };
  flushSync(() => root.render(createElement(BoxPanel)));
  await settle();
  typeInto(keyInput(), "");
  flushSync(() => saveButton().click());
  await settle();
  expect(putBodies()).toEqual([{ box: { token: "" } }]);
});

it("warns when the key looks like another provider's and switches from the warning", async () => {
  typeInto(keyInput(), "sk_live_fixture");
  expect(host.textContent).toContain("looks like a PPIO Sandbox API key");
  flushSync(() => buttonByText("Switch to PPIO Sandbox").click());
  expect(provider("ppio").getAttribute("aria-selected")).toBe("true");
});

it("asks for the custom server's domain and template with no placeholder text", async () => {
  flushSync(() => provider("custom").click());
  expect(host.querySelector<HTMLInputElement>("[data-sandbox-domain]")!.placeholder).toBe("");
  expect(host.querySelector<HTMLInputElement>("[data-sandbox-template]")!.placeholder).toBe("");
  flushSync(() => provider("aliyun").click());
  flushSync(() => buttonByText("Template").click());
  expect(host.querySelector<HTMLInputElement>("[data-sandbox-template]")!.placeholder).toBe("");
});