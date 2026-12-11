// @vitest-environment happy-dom
// Settings → Features: the always-on home's Auto start switch sits with the other switches.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

vi.mock("@/state/store-select", () => ({ useStoreSelector: () => undefined, useStoreDispatch: () => vi.fn() }));

const { FeaturesPage } = await import("./FeaturesPage");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root | null = null;
const mount = async () => {
  root = createRoot(host);
  await act(async () => { root!.render(createElement(FeaturesPage)); });
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
};
const autoStart = () => host.querySelector<HTMLButtonElement>("[data-feature-switch=autoStart]");

beforeEach(() => { setLocale("en"); host = document.createElement("div"); document.body.append(host); });
afterEach(async () => { await act(async () => root?.unmount()); root = null; host.remove(); });

it("shows Auto start with the state the shell reports, and flips it through the shell's bridge", async () => {
  const set = vi.fn(async (on: boolean) => ({ available: true, on, platform: "darwin", openAtLogin: false, awake: "off", updates: "by-itself" }));
  Object.assign(window, { ogb: { alwaysOnHome: { state: vi.fn(async () => ({ available: true, on: false, platform: "darwin", openAtLogin: false, awake: "off", updates: "by-itself" })), set } } });
  await mount();
  expect(host.textContent).toContain("Auto start");
  expect(autoStart()?.getAttribute("aria-checked")).toBe("false");
  await act(async () => { autoStart()!.click(); await Promise.resolve(); });
  expect(set).toHaveBeenCalledWith(true);
  expect(autoStart()?.getAttribute("aria-checked")).toBe("true");
});

it("says the switch could not change when the shell refuses it", async () => {
  Object.assign(window, { ogb: { alwaysOnHome: {
    state: vi.fn(async () => ({ available: true, on: false, platform: "darwin", openAtLogin: false, awake: "off", updates: "by-itself" })),
    set: vi.fn(async () => { throw new Error("no"); }),
  } } });
  await mount();
  await act(async () => { autoStart()!.click(); await Promise.resolve(); });
  expect(host.querySelector("[role=alert]")?.textContent).toBe("Could not change this. Try again.");
  expect(autoStart()?.getAttribute("aria-checked")).toBe("false");
});

it("leaves the row out where the shell has no always-on bridge", async () => {
  Object.assign(window, { ogb: {} });
  await mount();
  expect(host.textContent).not.toContain("Auto start");
  expect(autoStart()).toBeNull();
});