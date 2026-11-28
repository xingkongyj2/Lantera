// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { placeInitials, refreshPlaces, type RailPlace, type RailState } from "@/lib/places";
import { PlacesRail, matchingPlaces, placeLabel, shownPlaces } from "./PlacesRail";
import { DesktopWorkspaceSwitcher } from "./DesktopWorkspaceSwitcher";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const place = (id: string, name: string, extra: Partial<RailPlace> = {}): RailPlace => ({
  id, name, color: null, kind: "server", opens: true, ...extra,
});
const PLACES: RailPlace[] = [
  place("local", "This computer", { kind: "computer", color: "teal", active: true }),
  place("work", "Work", { kind: "computer", profile: "work", named: true, color: "purple" }),
  place("vps", "Office", { kind: "server", server: true }),
  place("studio", "Studio Mini", { kind: "server", attention: true }),
];
let host: HTMLDivElement;
let root: Root | null = null;
let rail: RailState;
const workspaces = {
  state: vi.fn(async () => ({ local: true, name: "This computer" })),
  menu: vi.fn(async () => {}),
  places: vi.fn(async () => rail),
  open: vi.fn(async () => {}),
  add: vi.fn(async (..._args: unknown[]): Promise<unknown> => undefined),
  onChanged: vi.fn(() => () => {}),
};

async function mount(element: ReturnType<typeof createElement>) {
  root = createRoot(host);
  await act(async () => {
    await refreshPlaces();
    root!.render(element);
  });
}
const tile = (id: string) => host.querySelector<HTMLButtonElement>(`[data-rail-place="${id}"]`);
const click = (el: Element | null) => act(async () => { (el as HTMLElement).click(); });

beforeEach(() => {
  setLocale("en");
  rail = { places: PLACES, add: { link: true, address: false, local: true } };
  workspaces.open.mockReset().mockResolvedValue(undefined);
  Object.assign(window, { ogb: { workspaces, rail: { expand: vi.fn(async () => {}), onSkin: () => () => {} } } });
  host = document.createElement("div");
  document.body.append(host);
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  host.remove();
});

it("computes initials, labels, overflow window, and search matches for local and server places", () => {
  expect(placeInitials("Studio Mini")).toBe("SM");
  expect(placeLabel(PLACES[0]!)).toBe("This computer");
  expect(placeLabel(PLACES[3]!)).toContain("Studio Mini");
  expect(matchingPlaces(PLACES, "office").map((p) => p.id)).toEqual(["vps"]);
  expect(shownPlaces(PLACES, 2).map((p) => p.id)).toEqual(["local", "work"]);
});

it("renders places and opens the chosen place through the workspaces bridge", async () => {
  await mount(createElement(PlacesRail));
  expect(tile("local")).not.toBeNull();
  expect(tile("vps")).not.toBeNull();
  await click(tile("vps"));
  expect(workspaces.open).toHaveBeenCalledWith("vps");
});

it("hides the inline switcher beside the window rail", async () => {
  rail = { places: [], add: { link: false, address: false }, beside: true };
  await mount(createElement("div", null, createElement(PlacesRail), createElement(DesktopWorkspaceSwitcher, { inline: true })));
  expect(host.querySelector("[data-places-rail]")).toBeNull();
  expect(host.querySelector("[data-switcher-beside-rail]")?.className).toBe("hidden");
});

it("opens the context menu on a place tile and recolors it", async () => {
  const expand = vi.fn(async () => {});
  const recolor = vi.fn(async () => ({ outcome: "saved" as const, look: null }));
  rail = {
    places: [
      place("local", "This computer", { kind: "computer", active: true, color: "teal", paint: { swatch: "green" } }),
      place("vps", "Office", { kind: "server", paint: { swatch: null } }),
    ],
    add: { link: true, address: false },
  };
  Object.assign(window, { ogb: { workspaces: { ...workspaces, recolor }, rail: { expand, onSkin: () => () => {} } } });
  await mount(createElement(PlacesRail, { chrome: true }));
  await act(async () => {
    host.querySelector('[data-rail-place="local"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  const menu = host.querySelector('[data-rail-menu="local"]');
  expect(menu?.querySelector("[aria-checked='true']")?.getAttribute("data-swatch")).toBe("green");
  await click(menu!.querySelector("[data-swatch='slate']"));
  await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
  expect(recolor).toHaveBeenCalledWith("local", "slate");
});
