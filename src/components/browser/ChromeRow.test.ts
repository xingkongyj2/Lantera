import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ windowChrome: "native" as "mac-inset" | "win-caption" | "native", windowFullScreen: false }));
vi.mock("../DesktopCapabilities", async (importOriginal) => {
  const original = await importOriginal<typeof import("../DesktopCapabilities")>();
  return {
    ...original,
    useDesktopCapabilities: () => ({ capabilities: { windowChrome: fixture.windowChrome, windowFullScreen: fixture.windowFullScreen }, ready: true }),
    useCaptionChrome: () => original.captionChrome(fixture.windowChrome),
  };
});

import { setLocale } from "@/lib/i18n";
import { ChromeRow } from "./ChromeRow";

const props: ComponentProps<typeof ChromeRow> = {
  botName: "Scout", tabs: [], nav: { url: "about:blank", loading: false, canGoBack: false, canGoForward: false },
  connected: false, control: null, takeStatus: "", commandsReady: false, profileName: "Work", maximized: false, menu: null,
  onCommand: vi.fn(), onAddress: vi.fn(), onTake: vi.fn(), onHandBack: vi.fn(), onMaximize: vi.fn(), onProfiles: vi.fn(),
};

afterEach(() => {
  setLocale("en");
  fixture.windowChrome = "native";
  fixture.windowFullScreen = false;
});

describe("browser window controls", () => {
  it.each([
    ["en", "Maximize (fill the app window)", "Maximize"],
    ["zh", "最大化（填满应用窗口）", "最大化"],
  ])("renders only the app-window maximize control in %s", (locale, maximizeHint, maximize) => {
    setLocale(locale);
    const html = renderToStaticMarkup(createElement(ChromeRow, props));
    expect(html).toContain(`title="${maximizeHint}" aria-label="${maximize}"`);
    expect(html).not.toContain("browser.panel.fullscreen");
    expect(html).not.toContain('aria-label="Full screen"');
    expect(html).not.toContain('aria-label="全屏"');
  });

  it.each([
    ["en", "Restore size"],
    ["zh", "恢复大小"],
  ])("switches to the restore label while maximized in %s", (locale, restore) => {
    setLocale(locale);
    const html = renderToStaticMarkup(createElement(ChromeRow, { ...props, maximized: true }));
    expect(html).toContain(`title="${restore}" aria-label="${restore}"`);
  });

  it("clears macOS traffic lights when maximized in windowed mode, and drops the inset in native full screen", () => {
    fixture.windowChrome = "mac-inset";
    const docked = renderToStaticMarkup(createElement(ChromeRow, { ...props, maximized: false }));
    expect(docked).not.toContain("pl-[86px]");
    expect(docked).not.toContain("data-window-drag");

    const maximized = renderToStaticMarkup(createElement(ChromeRow, { ...props, maximized: true }));
    expect(maximized).toContain("pl-[86px]");
    expect(maximized).toContain("data-window-drag");

    fixture.windowFullScreen = true;
    const nativeFullScreen = renderToStaticMarkup(createElement(ChromeRow, { ...props, maximized: true }));
    expect(nativeFullScreen).not.toContain("pl-[86px]");
  });

  it("clears Windows caption buttons when maximized, including in F11 full screen", () => {
    fixture.windowChrome = "win-caption";
    const docked = renderToStaticMarkup(createElement(ChromeRow, { ...props, maximized: false }));
    expect(docked).not.toContain("pr-[140px]");
    expect(docked).not.toContain("data-window-drag");

    const maximized = renderToStaticMarkup(createElement(ChromeRow, { ...props, maximized: true }));
    expect(maximized).toContain("pr-[140px]");
    expect(maximized).toContain("data-window-drag");

    fixture.windowFullScreen = true;
    const fullScreen = renderToStaticMarkup(createElement(ChromeRow, { ...props, maximized: true }));
    expect(fullScreen).toContain("pr-[140px]");
  });
});
