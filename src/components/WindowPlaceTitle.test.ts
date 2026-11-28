// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it } from "vitest";
import { setLocale } from "@/lib/i18n";
import { windowPlaceName } from "./WindowPlaceTitle";

beforeEach(() => setLocale("en"));
afterEach(() => { delete window.ogb; });

it("the top bar names the place as the rail does: This computer, in a profile too, on any platform", () => {
  expect(windowPlaceName({ local: true, name: "This computer" })).toBe("This computer");
  window.ogb = { platform: "darwin" } as unknown as typeof window.ogb;
  expect(windowPlaceName({ local: true, name: "This computer", profile: "default" })).toBe("This computer");
  window.ogb = { platform: "win32" } as unknown as typeof window.ogb;
  expect(windowPlaceName({ local: true, name: "This computer", profile: "default" })).toBe("This computer");
});

it("a workspace added from ＋ is called by its own name in the top bar", () => {
  window.ogb = { platform: "darwin" } as unknown as typeof window.ogb;
  expect(windowPlaceName({ local: true, name: "This computer", profile: "work", profileName: "Work" })).toBe("Work");
});
