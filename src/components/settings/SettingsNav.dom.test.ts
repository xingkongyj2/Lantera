// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { initialState, StoreContext } from "@/state/store";
import { fullContext, visiblePages } from "./settings-index";
import { SettingsNav } from "./SettingsNav";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const place = { name: "This computer", kind: "computer" as const, color: null, named: false };
let host: HTMLDivElement;
let root: Root;

const render = (advanced: boolean) => {
  const ctx = fullContext({ advanced });
  act(() => root.render(createElement(StoreContext.Provider, { value: { state: initialState, dispatch: vi.fn() } as never },
    createElement(SettingsNav, { ctx, place, pages: visiblePages(ctx), current: "appearance", query: "", hits: [], keyHits: [], narrow: false,
      onQuery: vi.fn(), onOpen: vi.fn(), onHit: vi.fn(), onKey: vi.fn(), onClose: vi.fn() }))));
};
const groupPages = (owner: string) => [...host.querySelectorAll(`[data-settings-group="${owner}"] [data-settings-page]`)]
  .map((node) => node.getAttribute("data-settings-page"));

beforeEach(() => {
  setLocale("en");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "no route" }, { status: 404 })));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("the settings nav groups", () => {
  it("lists Appearance with the place's pages, right after Features", () => {
    render(false);
    const pages = groupPages("place");
    expect(pages[pages.length - 2]).toBe("features");
    expect(pages[pages.length - 1]).toBe("appearance");
    expect(groupPages("app")).toEqual(["app"]);
  });

  it("keeps Appearance after Features in Advanced too, leaving General under This app", () => {
    render(true);
    const pages = groupPages("place");
    expect(pages[pages.length - 2]).toBe("features");
    expect(pages[pages.length - 1]).toBe("appearance");
    expect(groupPages("app")).toEqual(["app", "general"]);
  });

  it("separates the groups by the same gap as the rows inside a group", () => {
    render(false);
    const groups = [...host.querySelectorAll<HTMLElement>("[data-settings-group]")];
    expect(groups.length).toBe(2);
    expect(groups[1]!.className).toContain("mt-0.5");
    expect(groups[1]!.className).not.toContain("mt-4");
    expect((groups[0]!.children[1] as HTMLElement).className).toContain("mt-0.5");
  });
});
