import { describe, expect, it } from "vitest";

import { windowBackground, windowChromeOptions } from "./window-chrome.mjs";

describe("window chrome", () => {
  it("opens macOS unframed by default with traffic lights inset into the sidebar header, and leaves Windows/Linux native", () => {
    expect(windowChromeOptions("darwin")).toEqual({
      titleBarStyle: "hiddenInset",
      trafficLightPosition: { x: 16, y: 20 },
    });
    expect(windowChromeOptions("win32")).toEqual({});
    expect(windowChromeOptions("linux")).toEqual({});
  });

  it("supports an explicit framed top bar when opted in", () => {
    expect(windowChromeOptions("darwin", true)).toEqual({
      titleBarStyle: "hiddenInset",
      trafficLightPosition: { x: 12, y: 7 },
    });
    expect(windowChromeOptions("win32", true)).toEqual({
      titleBarStyle: "hidden",
    });
    expect(windowChromeOptions("linux", true)).toEqual({});
  });

  it("paints the light or dark canvas before the renderer loads", () => {
    expect(windowBackground(true)).toBe("#121212");
    expect(windowBackground(false)).toBe("#f5f4f2");
  });
});
