// @vitest-environment happy-dom
// The section against a fake preload bridge: the switch on the spare computer, and adding one from the main computer.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";

vi.mock("@/state/store", () => ({ useStore: () => ({ state: { config: {} } }), api: async () => ({ sessions: [] }) }));

const { AlwaysOnHomeSection } = await import("./AlwaysOnHomeSection");

const home = (over: Partial<AlwaysOnHomeState> = {}): AlwaysOnHomeState =>
  ({ available: true, on: false, platform: "darwin", openAtLogin: false, awake: "off", updates: "by-itself", ...over });

let host: HTMLDivElement;
let root: Root;
const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector);
const text = () => host.textContent ?? "";

beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  delete (globalThis as { ogb?: unknown }).ogb;
});

function render(onConnect = vi.fn()) {
  flushSync(() => root.render(createElement(AlwaysOnHomeSection, { onConnect })));
  return { onConnect };
}

describe("on the spare computer", () => {
  it("one switch named Auto start, and nothing else under it", async () => {
    let saved = home();
    const set = vi.fn(async (on: boolean) => (saved = home({ on, openAtLogin: on, awake: on ? "holding" : "off" })));
    (globalThis as { ogb?: unknown }).ogb = { platform: "darwin", alwaysOnHome: { state: vi.fn(async () => saved), set } };
    render();
    await vi.waitFor(() => expect($("[data-always-on-switch] [role=switch]")).not.toBeNull());
    expect(text()).toContain("Auto start");
    expect($("[data-always-on-details]")).toBeNull();
    flushSync(() => $<HTMLButtonElement>("[data-always-on-switch] [role=switch]")!.click());
    await vi.waitFor(() => expect(set).toHaveBeenCalledWith(true));
    await vi.waitFor(() => expect($<HTMLButtonElement>("[data-always-on-switch] [role=switch]")!.getAttribute("aria-checked")).toBe("true"));
    expect($("[data-always-on-details]")).toBeNull();
    expect($("[data-always-on-status]")).toBeNull();
    expect($("[data-always-on-system]")).toBeNull();
    expect(text()).not.toContain("Opens at login");
    expect(text()).not.toContain("Next:");
  });

  it("a set that fails says so, and the switch stays as it was", async () => {
    const set = vi.fn(async () => { throw new Error("no"); });
    (globalThis as { ogb?: unknown }).ogb = { platform: "darwin", alwaysOnHome: { state: async () => home(), set } };
    render();
    await vi.waitFor(() => expect($("[data-always-on-switch] [role=switch]")).not.toBeNull());
    flushSync(() => $<HTMLButtonElement>("[data-always-on-switch] [role=switch]")!.click());
    await vi.waitFor(() => expect($("[role=alert]")?.textContent).toBe("Could not change this. Try again."));
    expect($<HTMLButtonElement>("[data-always-on-switch] [role=switch]")!.getAttribute("aria-checked")).toBe("false");
  });

  it("while this one is a home, adding another is left out", async () => {
    (globalThis as { ogb?: unknown }).ogb = {
      platform: "darwin",
      alwaysOnHome: { state: async () => home({ on: true }), set: vi.fn() },
      environments: { state: async () => ({ environments: [] }), onStatus: () => () => {} },
      workspaces: { probe: vi.fn() },
    };
    render();
    await vi.waitFor(() => expect($("[data-always-on-switch] [role=switch]")).not.toBeNull());
    expect($("[data-always-on-steps]")).toBeNull();
    expect($("[data-settings-disclosure=add-always-on]")).toBeNull();
  });
});

describe("on the main computer", () => {
  const environments = (servers: Array<{ id: string; name: string; origin?: string; home?: boolean; kind?: "local" | "remote" }>, status: unknown[] = []) => ({
    state: vi.fn(async () => ({ localOrigin: "http://127.0.0.1:8799", remote: false, packaged: true, activeId: "local", environments: servers })),
    status: vi.fn(async () => status),
    switch: vi.fn(async () => {}),
    onStatus: () => () => {},
  });
  const unfold = async () => {
    await vi.waitFor(() => expect($("[data-settings-disclosure=add-always-on] button")).not.toBeNull());
    flushSync(() => $<HTMLButtonElement>("[data-settings-disclosure=add-always-on] button")!.click());
  };

  it("walks through adding one: the steps, then Connect, which is Add your own server's steps", async () => {
    const env = environments([{ id: "local", name: "This computer", kind: "local" }]);
    (globalThis as { ogb?: unknown }).ogb = { platform: "darwin", environments: env, workspaces: { probe: vi.fn(), makeHome: vi.fn() } };
    render();
    await vi.waitFor(() => expect($("[data-settings-disclosure=add-always-on] button")).not.toBeNull());
    expect(text()).toContain("Add a Mac mini or other always-on computer");
    flushSync(() => $<HTMLButtonElement>("[data-settings-disclosure=add-always-on] button")!.click());
    expect($("[data-always-on-steps]")?.textContent).toContain("Auto start");
    expect($("[data-always-on-steps]")?.textContent).toContain("节点小宝");
    const { onConnect } = render();
    flushSync(() => $<HTMLButtonElement>("[data-always-on-connect]")!.click());
    expect(onConnect).toHaveBeenCalledOnce();
    expect(document.querySelector("[role=dialog]")).toBeNull();
  });

  it("once added: how it is doing, Open its bots, and Make … my home in one tap while main offers it, as on the rail", async () => {
    const env = environments([
      { id: "local", name: "This computer", kind: "local" },
      { id: "cloud", name: "My Cloud", kind: "remote", origin: "https://cloud.example.test", home: true },
      { id: "mini", name: "Mac mini", kind: "remote", origin: "http://mini.tail1234.ts.net:8799" },
    ], [{ id: "mini", state: "connected", since: 1, version: "0.1.166", behind: false, install: null }]);
    const makeHome = vi.fn(async () => ({ started: true }));
    (globalThis as { ogb?: unknown }).ogb = { platform: "darwin", environments: env, workspaces: { probe: vi.fn(), makeHome, places: vi.fn(async () => ({ places: [], add: {} })), homeOffers: vi.fn(async () => ["mini"]) } };
    render();
    await unfold();
    await vi.waitFor(() => expect($("[data-always-on-move]")).not.toBeNull());
    expect($("[data-always-on-computer=cloud]"), "My Cloud is not a computer added by hand").toBeNull();
    await vi.waitFor(() => expect($("[data-always-on-health]")?.textContent).toBe("Online"));
    expect(text()).toContain("Mac mini has its own circle at the left edge of the window");
    expect(text()).toContain("Bots there use its screen, browser and files");
    flushSync(() => $<HTMLButtonElement>("[data-always-on-open]")!.click());
    expect(env.switch).toHaveBeenCalledWith("mini");
    expect($("[data-always-on-move]")?.textContent).toBe("Make Mac mini my home");
    expect(text()).toContain("Make Mac mini my home moves this computer's bots, chats, memory and routines there");
    flushSync(() => $<HTMLButtonElement>("[data-always-on-move]")!.click());
    await vi.waitFor(() => expect(makeHome).toHaveBeenCalledWith("mini"));
  });

  it("says main's own words when it can't move there", async () => {
    const env = environments([{ id: "mini", name: "Mac mini", kind: "remote", origin: "http://mini.tail1234.ts.net:8799" }]);
    const makeHome = vi.fn(async () => { throw new Error("This server can't be your bots' home."); });
    (globalThis as { ogb?: unknown }).ogb = { platform: "darwin", environments: env, workspaces: { probe: vi.fn(), makeHome, places: vi.fn(async () => ({ places: [], add: {} })), homeOffers: vi.fn(async () => ["mini"]) } };
    render();
    await unfold();
    await vi.waitFor(() => expect($("[data-always-on-move]")).not.toBeNull());
    flushSync(() => $<HTMLButtonElement>("[data-always-on-move]")!.click());
    await vi.waitFor(() => expect($("[role=alert]")?.textContent).toBe("This server can't be your bots' home."));
  });

  it("a server main doesn't offer it for (or no longer, once the move is done): no Make … my home; the fold stays closed until asked", async () => {
    const env = environments([{ id: "mini", name: "Mac mini", kind: "remote", origin: "http://mini.tail1234.ts.net:8799" }],
      [{ id: "mini", state: "connected", since: 1, version: "0.1.166", behind: false, install: null }]);
    let offers = ["mini"];
    let changed = () => {};
    const homeOffers = vi.fn(async () => offers);
    (globalThis as { ogb?: unknown }).ogb = { platform: "darwin", environments: env,
      workspaces: { probe: vi.fn(), makeHome: vi.fn(), homeOffers, onChanged: (cb: () => void) => { changed = cb; return () => {}; } } };
    render();
    await vi.waitFor(() => expect(homeOffers).toHaveBeenCalled());
    expect($("[data-always-on-steps]"), "a saved server doesn't open the fold by itself").toBeNull();
    await unfold();
    await vi.waitFor(() => expect($("[data-always-on-move]")).not.toBeNull());
    offers = [];
    changed();
    await vi.waitFor(() => expect($("[data-always-on-move]")).toBeNull());
    expect($("[data-always-on-computer=mini]")).not.toBeNull();
    expect(text()).not.toContain("Make Mac mini my home");
    expect(text()).toContain("Mac mini has its own circle");
  });

  it("an older app with no offers to read shows no Make … my home", async () => {
    const env = environments([{ id: "mini", name: "Mac mini", kind: "remote", origin: "http://mini.tail1234.ts.net:8799" }]);
    (globalThis as { ogb?: unknown }).ogb = { platform: "darwin", environments: env, workspaces: { probe: vi.fn(), makeHome: vi.fn() } };
    render();
    await unfold();
    await vi.waitFor(() => expect($("[data-always-on-computer=mini]")).not.toBeNull());
    expect($("[data-always-on-move]")).toBeNull();
  });

  it("nothing at all where neither part can run (an older app, or a browser)", () => {
    (globalThis as { ogb?: unknown }).ogb = {};
    render();
    expect(host.innerHTML).toBe("");
  });
});
