// @vitest-environment happy-dom
// The Maximize button overlays the window and Escape restores the panel, whose press cannot also close
// a dialog beneath.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot } from "@/state/store";

vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({ state: original.initialState, dispatch: vi.fn() }) };
});
vi.mock("@/lib/page-visible", () => ({ usePageVisible: () => true }));
vi.mock("@/lib/browser-pip", () => ({
  supportsBrowserPictureInPicture: () => false,
  useBrowserPictureInPicture: () => "",
}));
const streamed = vi.hoisted(() => [] as unknown[]);
const surface = vi.hoisted(() => ({ props: null as null | { onMessage?: (message: Record<string, unknown>) => void; onConnectedChange?: (connected: boolean) => void; onControl?: (control: Record<string, unknown> | null) => void } }));
vi.mock("./browser/StreamSurface", async () => {
  const { useEffect } = await import("react");
  return {
    StreamSurface: (props: { label: string; onClient?: (client: unknown) => void; onMessage?: (message: Record<string, unknown>) => void; onConnectedChange?: (connected: boolean) => void; onControl?: (control: Record<string, unknown> | null) => void }) => {
      surface.props = props;
      useEffect(() => {
        props.onClient?.({ send: (message: unknown) => { streamed.push(message); return true; }, stop: () => {} });
      }, []);
      return createElement("div", { "data-stub-surface": props.label });
    },
  };
});
vi.mock("./browser/BrowserProfilesManager", () => ({ BrowserProfilesManager: () => null }));
vi.mock("./browser/MoreMenu", () => ({ MoreMenu: () => null }));
vi.mock("./browser/PasskeyNotice", () => ({ PasskeyNotice: () => null }));

const { LiveBrowser } = await import("./BrowserPanel");

const bot: Bot = {
  id: "scout", threadId: "thread-scout", name: "Scout", title: "Researcher", description: "", soul: "",
  notifications: true, color: "green", unread: false, messages: [],
  modelSelection: { instanceId: "claude", model: "claude-opus-5-5" },
};

let host: HTMLDivElement;
let root: Root;
let dialogCloses: ReturnType<typeof vi.fn<() => void>>;
// What a dialog beneath the panel hears: un-prevented Escape closes it.
const onWindowKey = (event: KeyboardEvent) => {
  if (event.key === "Escape" && !event.defaultPrevented) dialogCloses();
};
const click = (element: Element | null) => {
  if (!element) throw new Error("nothing to click");
  flushSync(() => element.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
};
const pressEscape = () => {
  const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  window.dispatchEvent(event);
  return event;
};
// Passive effects and the renders they schedule.
const settle = async () => {
  for (let i = 0; i < 3; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

const panel = () => host.querySelector<HTMLElement>("[data-browser-transport]")!;
const maximizeButton = () => host.querySelector<HTMLButtonElement>('[aria-label="Maximize"], [aria-label="Restore size"]');
const skyward = () => panel().className.split(" ").includes("inset-0");

beforeEach(() => {
  dialogCloses = vi.fn();
  window.addEventListener("keydown", onWindowKey);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  flushSync(() => root.render(createElement(LiveBrowser, { bot })));
});
afterEach(() => {
  window.removeEventListener("keydown", onWindowKey);
  flushSync(() => root.unmount());
  host.remove();
});

describe("the browser panel's Maximize", () => {
  it("overlays the window from the control, then Escape restores the panel without closing a dialog beneath", async () => {
    click(maximizeButton());
    expect(skyward()).toBe(true);
    expect(maximizeButton()?.getAttribute("aria-label")).toBe("Restore size");

    const event = pressEscape();
    expect(event.defaultPrevented).toBe(true);
    await settle();
    expect(skyward()).toBe(false);
    expect(dialogCloses).not.toHaveBeenCalled();
  });

  it("exposes a single app-window maximize control without a redundant display full-screen button", () => {
    const fullscreen = host.querySelector<HTMLButtonElement>('[aria-label="Full screen"], [aria-label="Exit full screen"]');
    const icon = (button: HTMLButtonElement | null) => button?.querySelector("svg")?.getAttribute("class");
    expect(fullscreen).toBeNull();
    expect(icon(maximizeButton())).toContain("lucide-maximize-2");
    expect(maximizeButton()?.title).toBe("Maximize (fill the app window)");
  });

  it("leaves Escape to the app while the panel is its usual size", () => {
    pressEscape();
    expect(skyward()).toBe(false);
    expect(dialogCloses).toHaveBeenCalledTimes(1);
  });

  it("restores the panel when clicking Restore size", async () => {
    click(maximizeButton());
    expect(skyward()).toBe(true);
    expect(maximizeButton()?.getAttribute("aria-label")).toBe("Restore size");

    click(maximizeButton());
    await settle();
    expect(skyward()).toBe(false);
    expect(maximizeButton()?.getAttribute("aria-label")).toBe("Maximize");
  });

  it("opts out of window dragging so toolbar clicks reach buttons instead of moving the window", () => {
    expect(panel().matches("[data-browser-transport]")).toBe(true);
  });
});

describe("input that does not reach the page", () => {
  it("says so in the panel's status line, with Reconnect, until input gets through again", async () => {
    flushSync(() => surface.props?.onConnectedChange?.(true));
    flushSync(() => surface.props?.onMessage?.({ type: "inputHalted", halted: true }));
    const status = () => host.querySelector('[role="alert"]');
    expect(status()?.textContent).toContain("Your clicks and typing are not reaching the page.");
    const reconnect = [...status()!.querySelectorAll("button")].find((button) => button.textContent === "Reconnect");
    expect(reconnect).toBeTruthy();
    flushSync(() => surface.props?.onMessage?.({ type: "inputHalted", halted: false }));
    expect(status()).toBeNull();
    flushSync(() => surface.props?.onMessage?.({ type: "inputHalted", halted: true }));
    click(reconnect === undefined ? null : [...status()!.querySelectorAll("button")].find((button) => button.textContent === "Reconnect")!);
    await settle();
    expect(status()).toBeNull();
  });
});

describe("standard browser panel aspect ratio", () => {
  it("uses 16:10 in the side panel and expands to fill when maximized", () => {
    const area = () => host.querySelector<HTMLElement>("[data-browser-page-area]")!;
    expect(area().className).toContain("aspect-[16/10]");
    expect(panel().className).not.toContain("flex-1");

    click(maximizeButton());
    expect(area().className).toContain("flex-1");
    expect(area().className).not.toContain("aspect-[16/10]");
  });

  it("renders the takeover control outside the browser card instead of inside the tab strip", () => {
    const card = host.querySelector<HTMLElement>("[data-browser-card]")!;
    const controlBar = host.querySelector<HTMLElement>("[data-browser-control-bar]")!;
    const pill = controlBar.querySelector<HTMLButtonElement>("[data-pill]");
    expect(pill).not.toBeNull();
    expect(card.contains(pill)).toBe(false);
    expect(panel().contains(controlBar)).toBe(true);
  });
});

describe("AI control visual effect", () => {
  it("shows particles only during an active conversation while AI holds control on a real page, clears them once the turn ends, and floats Take/Hand back when expanded", async () => {
    streamed.length = 0;
    flushSync(() => root.render(createElement(LiveBrowser, { bot: { ...bot, busy: true } })));
    flushSync(() => surface.props?.onConnectedChange?.(true));
    flushSync(() => surface.props?.onControl?.({ canOperate: true, controller: "unclaimed", owned: false, dialog: null }));
    flushSync(() => surface.props?.onMessage?.({
      type: "tabs",
      tabs: [{ tabId: "t1", title: "", url: "about:blank", active: true }],
    }));
    expect(host.querySelector('[data-ai-control-effect="active"]')).toBeNull();
    expect(host.querySelector("[data-browser-control-bar]")).not.toBeNull();

    flushSync(() => surface.props?.onMessage?.({
      type: "tabs",
      tabs: [{ tabId: "t1", title: "Docs", url: "https://example.com/docs", active: true }],
    }));
    expect(host.querySelector('[data-ai-control-effect="active"]')).not.toBeNull();
    expect(host.querySelector("[data-ai-control-banner]")).toBeNull();

    click(maximizeButton());
    expect(host.querySelector("[data-browser-control-bar]")).toBeNull();
    expect(host.querySelector("[data-viewer-pill-row]")).toBeNull();
    const banner = host.querySelector<HTMLElement>("[data-ai-control-banner]");
    expect(banner).not.toBeNull();
    expect(banner?.dataset.controlOwner).toBe("ai");
    expect(banner?.textContent).toContain("Scout in control");
    expect(banner?.textContent).toContain("Take control");
    click(host.querySelector("[data-ai-stop-control]"));
    await settle();
    expect(streamed).toContainEqual({ type: "takeControl" });

    flushSync(() => surface.props?.onControl?.({ canOperate: true, controller: "you", owned: true, dialog: null }));
    expect(host.querySelector('[data-ai-control-effect="active"]')).toBeNull();
    const userBanner = host.querySelector<HTMLElement>("[data-ai-control-banner]");
    expect(userBanner).not.toBeNull();
    expect(userBanner?.dataset.controlOwner).toBe("user");
    expect(userBanner?.textContent).toContain("You have control");
    expect(userBanner?.textContent).toContain("Hand back");
    click(host.querySelector("[data-ai-stop-control]"));
    await settle();
    expect(streamed.at(-1)).toEqual({ type: "releaseControl" });

    // Once control returns to AI and the conversation finishes (busy=false), particles stay off.
    flushSync(() => surface.props?.onControl?.({ canOperate: true, controller: "unclaimed", owned: false, dialog: null }));
    expect(host.querySelector('[data-ai-control-effect="active"]')).not.toBeNull();
    flushSync(() => root.render(createElement(LiveBrowser, { bot: { ...bot, busy: false } })));
    expect(host.querySelector('[data-ai-control-effect="active"]')).toBeNull();
    expect(host.querySelector("[data-ai-control-banner]")).not.toBeNull();
  });
});

describe("per-conversation browser isolation", () => {
  it("clears previous conversation tabs and remounts the stream when bot.threadId changes", () => {
    flushSync(() => surface.props?.onConnectedChange?.(true));
    flushSync(() => surface.props?.onMessage?.({
      type: "tabs",
      tabs: [{ tabId: "t1", title: "Bing", url: "https://www.bing.com/", active: true }],
    }));
    expect(host.textContent).toContain("Bing");
    const firstSurface = host.querySelector("[data-stub-surface]");

    flushSync(() => root.render(createElement(LiveBrowser, { bot: { ...bot, threadId: "thread-second" } })));
    expect(host.textContent).not.toContain("Bing");
    expect(host.querySelector("[data-stub-surface]")).not.toBe(firstSurface);
  });

  it("shows the default empty browser illustration on about:blank and hides it once a page opens", () => {
    flushSync(() => surface.props?.onConnectedChange?.(true));
    flushSync(() => surface.props?.onMessage?.({
      type: "tabs",
      tabs: [{ tabId: "t1", title: "", url: "about:blank", active: true }],
    }));
    const empty = host.querySelector<HTMLElement>("[data-browser-empty]");
    expect(empty).not.toBeNull();
    expect(empty?.querySelector("svg")).not.toBeNull();
    expect(empty?.className).toContain("rounded-none!");
    expect(empty?.className).toContain("shadow-none!");
    const surfaceWrap = host.querySelector("[data-stub-surface]")?.parentElement;
    expect(surfaceWrap?.className).toContain("opacity-0");

    flushSync(() => surface.props?.onMessage?.({
      type: "tabs",
      tabs: [{ tabId: "t1", title: "Bing", url: "https://www.bing.com/", active: true }],
    }));
    expect(host.querySelector("[data-browser-empty]")).toBeNull();
    expect(host.querySelector("[data-stub-surface]")?.parentElement?.className).not.toContain("opacity-0");
  });

  it("synchronously releases control before StreamSurface closes when BrowserPanel unmounts", async () => {
    streamed.length = 0;
    flushSync(() => surface.props?.onConnectedChange?.(true));
    flushSync(() => surface.props?.onControl?.({ canOperate: true, controller: "unclaimed", owned: false, dialog: null }));
    flushSync(() => surface.props?.onMessage?.({
      type: "tabs",
      tabs: [{ tabId: "t1", title: "Mail", url: "https://mail.qq.com/", active: true }],
    }));
    click(host.querySelector("[data-browser-control-bar] [data-pill]"));
    await settle();
    flushSync(() => surface.props?.onControl?.({ canOperate: true, controller: "you", owned: true, dialog: null }));

    streamed.length = 0;
    flushSync(() => root.unmount());
    expect(streamed).toContainEqual({ type: "releaseControl" });
    root = createRoot(host);
  });
});
