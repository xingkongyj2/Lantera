// @vitest-environment happy-dom
// On the desktop app with browserEngine.surface "pane", the panel tells the app where its page area is, and the
// app's native view hides whenever an overlay covers it; with the setting off the panel never asks.
import { act, createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot } from "@/state/store";
import { newChatThreadId } from "@/state/new-chat";
import { browserPaneSnapshotKey, clearAllBrowserPaneSnapshots, recordBrowserLiveCanvas } from "@/lib/browser-pane-snapshot";

const engine: { engine: string; kind: string; pane?: true } = { engine: "chrome", kind: "engine" };
const storeFixture = vi.hoisted(() => ({ groups: [] as unknown[], bots: [] as unknown[] }));
const dispatch = vi.hoisted(() => vi.fn());
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({ state: { ...original.initialState, groups: storeFixture.groups, bots: storeFixture.bots, config: { browserEngine: engine } }, dispatch }) };
});
vi.mock("@/lib/page-visible", () => ({ usePageVisible: () => true }));
vi.mock("@/lib/browser-pip", () => ({ supportsBrowserPictureInPicture: () => false, useBrowserPictureInPicture: () => "" }));
const streamed = vi.hoisted(() => [] as unknown[]);
const surface = vi.hoisted(() => ({ props: null as null | { onConnectedChange(next: boolean): void; onControl?(control: Record<string, unknown> | null): void; onMessage?(message: Record<string, unknown>): void } }));
vi.mock("./browser/StreamSurface", async () => {
  const { useEffect } = await import("react");
  return {
    StreamSurface: (props: { onConnectedChange(next: boolean): void; onClient?(client: unknown): void; onControl?(control: Record<string, unknown> | null): void; onMessage?(message: Record<string, unknown>): void }) => {
      surface.props = props;
      useEffect(() => {
        props.onClient?.({ send: (message: unknown) => { streamed.push(message); return true; }, stop: () => {} });
        props.onConnectedChange(true);
      }, []);
      return null;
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
const RECT = { left: 300, top: 120, width: 900, height: 700, right: 1200, bottom: 820, x: 300, y: 120, toJSON: () => ({}) };
const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

let host: HTMLDivElement;
let root: Root;
let show: ReturnType<typeof vi.fn>;
let overlayStopListener: (() => void) | null = null;
const pageArea = () => host.querySelector("[data-native-view-host]");

beforeEach(() => {
  dispatch.mockReset();
  storeFixture.groups = [];
  storeFixture.bots = [];
  surface.props = null;
  show = vi.fn(async () => ({ shown: true }));
  overlayStopListener = null;
  (window as unknown as { ogb: unknown }).ogb = {
    browserPane: {
      show,
      onOverlayStop: (listener: () => void) => {
        overlayStopListener = listener;
        return () => { if (overlayStopListener === listener) overlayStopListener = null; };
      },
    },
  };
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(RECT as DOMRect);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  clearAllBrowserPaneSnapshots();
  flushSync(() => root.unmount());
  host.remove();
  delete engine.pane;
  delete (window as unknown as { ogb?: unknown }).ogb;
  vi.restoreAllMocks();
});

const REAL_TABS = { type: "tabs", tabs: [{ tabId: "t1", title: "Example", url: "https://example.com/", active: true }] };
const BLANK_TABS = { type: "tabs", tabs: [{ tabId: "t1", title: "", url: "about:blank", active: true }] };

describe("the browser panel's native pane", () => {
  it("never asks the app for a pane while the setting is off", async () => {
    flushSync(() => root.render(createElement(LiveBrowser, { bot })));
    await settle();
    expect(show).not.toHaveBeenCalled();
    expect(pageArea()).toBeNull();
  });

  it("shows the pane over the page area once a real page is open, and hides it on blank tabs, overlays and leaving", async () => {
    engine.pane = true;
    flushSync(() => root.render(createElement(LiveBrowser, { bot })));
    await settle();
    expect(pageArea()).not.toBeNull();
    // Before a real URL opens (and on about:blank), keep the native pane hidden and show the empty browser scene.
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({ visible: false });
    expect(host.querySelector("[data-browser-empty]")).not.toBeNull();

    await act(async () => surface.props!.onMessage?.(REAL_TABS));
    await settle();
    expect(show).toHaveBeenLastCalledWith({
      botId: "scout",
      threadId: "thread-scout",
      profile: null,
      bounds: { x: 300, y: 120, width: 900, height: 700 },
      visible: true,
      zoom: 1,
      borderRadius: 10,
      interactive: false,
      overlay: {
        active: true,
        blockInput: true,
        showParticles: false,
        showBanner: false,
        variant: "ai",
        title: "Scout in control",
        subtitle: "",
        stopLabel: "Take control",
        stopDisabled: false,
      },
    });
    expect(host.querySelector("[data-browser-empty]")).toBeNull();

    // Switching to a newly opened blank tab hides the native pane and renders the empty scene cleanly (no dark about:blank flash).
    await act(async () => surface.props!.onMessage?.({
      type: "tabs",
      tabs: [
        { tabId: "t1", title: "Example", url: "https://example.com/", active: false },
        { tabId: "t2", title: "", url: "about:blank", active: true },
      ],
    }));
    await settle();
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({ visible: false, bounds: null });
    expect(host.querySelector("[data-browser-empty]")).not.toBeNull();

    await act(async () => surface.props!.onMessage?.(REAL_TABS));
    await settle();
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({ visible: true });

    const overlay = document.createElement("div");
    overlay.setAttribute("role", "menu");
    overlay.style.opacity = "1";
    document.body.append(overlay);
    await settle();
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({ visible: false });
    overlay.remove();
    await settle();
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({ visible: true });

    flushSync(() => root.unmount());
    expect(show.mock.calls.at(-1)?.[0]).toEqual({ botId: "scout", threadId: "thread-scout", profile: null, bounds: null, visible: false });
    root = createRoot(host);
  });

  it("stops the stream's frames while the app shows the pane, and has them again once it hides", async () => {
    engine.pane = true;
    streamed.length = 0;
    flushSync(() => root.render(createElement(LiveBrowser, { bot })));
    await settle();
    await act(async () => surface.props!.onMessage?.(REAL_TABS));
    await settle();
    const covers = () => streamed.filter((message) => (message as { type?: string }).type === "covered").map((message) => (message as { covered: boolean }).covered);
    await vi.waitFor(() => expect(covers().at(-1)).toBe(true));
    const overlay = document.createElement("div");
    overlay.setAttribute("role", "menu");
    overlay.style.opacity = "1";
    document.body.append(overlay);
    await vi.waitFor(() => expect(covers().at(-1)).toBe(false));
    overlay.remove();
    await vi.waitFor(() => expect(covers().at(-1)).toBe(true));
  });

  it("keeps the frames where the app did not show the pane", async () => {
    engine.pane = true;
    streamed.length = 0;
    show.mockImplementation(async () => ({ shown: false }));
    flushSync(() => root.render(createElement(LiveBrowser, { bot })));
    await settle();
    await act(async () => surface.props!.onMessage?.(REAL_TABS));
    await settle();
    expect(streamed.some((message) => (message as { type?: string; covered?: boolean }).type === "covered" && (message as { covered: boolean }).covered)).toBe(false);
  });

  it("shows the pane again by itself after its server restarts and the stream reconnects", async () => {
    engine.pane = true;
    flushSync(() => root.render(createElement(LiveBrowser, { bot })));
    await settle();
    await act(async () => surface.props!.onMessage?.(REAL_TABS));
    await settle();
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({ visible: true });
    // The server restarts: the stream drops and reconnects, the new server says its browser is starting, and the
    // covered view draws no frame; then the browser lists its tab.
    await act(async () => surface.props!.onConnectedChange(false));
    await settle();
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({ visible: false });
    await act(async () => { surface.props!.onConnectedChange(true); surface.props!.onMessage?.({ type: "starting" }); });
    await settle();
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({ visible: false });
    const asked = show.mock.calls.length;
    await act(async () => surface.props!.onMessage?.(REAL_TABS));
    await settle();
    expect(show.mock.calls.length).toBeGreaterThan(asked);
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({ visible: true });
  });

  it("syncs the AI control overlay only during active turns on real pages, clears particles once the turn ends, and toggles control from the overlay", async () => {
    engine.pane = true;
    streamed.length = 0;
    flushSync(() => root.render(createElement(LiveBrowser, { bot: { ...bot, busy: true } })));
    await settle();
    await act(async () => {
      surface.props!.onMessage?.(BLANK_TABS);
      surface.props!.onControl?.({ canOperate: true, controller: "unclaimed", owned: false, dialog: null });
    });
    await settle();
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({ visible: false });
    expect(host.querySelector("[data-browser-empty]")).not.toBeNull();

    await act(async () => {
      surface.props!.onMessage?.({ type: "tabs", tabs: [{ tabId: "t1", title: "Example", url: "https://example.com/", active: true }] });
    });
    await settle();
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({
      visible: true,
      interactive: false,
      overlay: {
        active: true,
        blockInput: true,
        showParticles: true,
        showBanner: false,
        variant: "ai",
        title: "Scout in control",
        subtitle: "",
        stopLabel: "Take control",
        stopDisabled: false,
      },
    });
    const maximize = host.querySelector<HTMLButtonElement>('[aria-label="Maximize"]');
    await act(async () => { maximize?.click(); });
    await settle();
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({
      visible: true,
      interactive: false,
      overlay: {
        active: true,
        blockInput: true,
        showParticles: true,
        showBanner: true,
        variant: "ai",
        title: "Scout in control",
        subtitle: "",
        stopLabel: "Take control",
        stopDisabled: false,
      },
    });
    expect(overlayStopListener).not.toBeNull();
    await act(async () => { overlayStopListener?.(); });
    await settle();
    expect(streamed).toContainEqual({ type: "takeControl" });

    await act(async () => {
      surface.props!.onControl?.({ canOperate: true, controller: "you", owned: true, dialog: null });
    });
    await settle();
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({
      visible: true,
      interactive: true,
      overlay: {
        active: true,
        blockInput: false,
        showParticles: false,
        showBanner: true,
        variant: "user",
        title: "You have control",
        subtitle: "",
        stopLabel: "Hand back",
        stopDisabled: false,
      },
    });
    await act(async () => { overlayStopListener?.(); });
    await settle();
    expect(streamed.at(-1)).toEqual({ type: "releaseControl" });
    // Handing back re-locks the native pane immediately without waiting for the server control round-trip.
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({
      visible: true,
      interactive: false,
      overlay: {
        active: true,
        blockInput: true,
      },
    });

    // Once the conversation finishes (busy=false), particles turn off while view-only input blocking stays active until the person takes control.
    await act(async () => {
      surface.props!.onControl?.({ canOperate: true, controller: "unclaimed", owned: false, dialog: null });
      root.render(createElement(LiveBrowser, { bot: { ...bot, busy: false } }));
    });
    await settle();
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({
      visible: true,
      interactive: false,
      overlay: {
        active: true,
        blockInput: true,
        showParticles: false,
        showBanner: true,
        variant: "ai",
      },
    });
    const restore = host.querySelector<HTMLButtonElement>('[aria-label="Restore size"]');
    await act(async () => { restore?.click(); });
    await settle();
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({
      visible: true,
      interactive: false,
      overlay: {
        active: true,
        blockInput: true,
        showParticles: false,
        showBanner: false,
      },
    });

    // Taking control in side-panel mode unlocks direct interaction and detaches the overlay completely.
    await act(async () => {
      surface.props!.onControl?.({ canOperate: true, controller: "you", owned: true, dialog: null });
    });
    await settle();
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({ visible: true, interactive: true, overlay: null });
  });

  it("stays fresh and disconnected on a blank new chat, hides any prior thread pane, and materializes on address submit", async () => {
    engine.pane = true;
    streamed.length = 0;
    const onMaterializeNewChat = vi.fn();

    // First show a real thread's native pane.
    flushSync(() => root.render(createElement(LiveBrowser, { bot, onMaterializeNewChat })));
    await settle();
    await act(async () => surface.props!.onMessage?.(REAL_TABS));
    await settle();
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({ threadId: "thread-scout", visible: true });

    // Switching to a blank new chat immediately hides the old pane and renders the clean empty browser state.
    surface.props = null;
    const blankBot = { ...bot, threadId: newChatThreadId(bot.id) };
    flushSync(() => root.render(createElement(LiveBrowser, { bot: blankBot, onMaterializeNewChat })));
    await settle();
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({ threadId: "thread-scout", visible: false });
    expect(surface.props).toBeNull();
    expect(host.querySelector("[data-browser-empty]")).not.toBeNull();
    const address = host.querySelector<HTMLInputElement>('input[aria-label="Browser address"]')!;
    expect(address.readOnly).toBe(false);

    // Submitting a URL in the blank chat materializes the new conversation instead of connecting to the draft id.
    await act(async () => {
      address.focus();
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setValue.call(address, "https://example.com");
      address.dispatchEvent(new Event("input", { bubbles: true }));
      address.form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(onMaterializeNewChat).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: "makeNewChat",
      botId: "scout",
      threadId: newChatThreadId("scout"),
    }));

    // Once the store switches to the newly created thread and its stream connects, it takes control and navigates.
    streamed.length = 0;
    flushSync(() => root.render(createElement(LiveBrowser, { bot: { ...bot, threadId: "thread-new" }, onMaterializeNewChat })));
    await settle();
    await act(async () => {
      surface.props!.onControl?.({ canOperate: true, controller: "unclaimed", owned: false, dialog: null });
    });
    await settle();
    expect(streamed).toContainEqual({ type: "takeControl" });
    await act(async () => {
      surface.props!.onControl?.({ canOperate: true, controller: "you", owned: true, dialog: null });
    });
    await settle();
    expect(streamed).toContainEqual({ type: "navigate", url: "https://example.com/" });
  });

  it("hibernates silently on desktop without any asleep prompt and wakes automatically on focus or interaction", async () => {
    engine.pane = true;
    streamed.length = 0;
    flushSync(() => root.render(createElement(LiveBrowser, { bot })));
    await settle();
    await act(async () => {
      surface.props!.onControl?.({ canOperate: true, controller: "unclaimed", owned: false, dialog: null });
      surface.props!.onMessage?.(REAL_TABS);
    });
    await settle();
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({ visible: true });

    // Background hibernation hides the native pane silently with zero asleep UI prompt or Wake button.
    await act(async () => surface.props!.onMessage?.({ type: "asleep" }));
    await settle();
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({ visible: false });
    expect(host.textContent).not.toContain("closed after it sat unused");
    expect(host.querySelector("[data-browser-empty]")).toBeNull();
    expect(streamed).not.toContainEqual({ type: "wake" });

    // Focusing the desktop window silently wakes the hibernated browser.
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    await settle();
    expect(streamed).toContainEqual({ type: "wake" });

    // Once awake with the remembered tab restored, the native pane shows again seamlessly.
    await act(async () => {
      surface.props!.onMessage?.({ type: "awake" });
      surface.props!.onMessage?.(REAL_TABS);
    });
    await settle();
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({ visible: true });

    // Clicking the browser card directly while silently hibernated also wakes immediately.
    streamed.length = 0;
    await act(async () => surface.props!.onMessage?.({ type: "asleep" }));
    await settle();
    const card = host.querySelector<HTMLElement>("[data-browser-card]")!;
    await act(async () => { card.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); });
    await settle();
    expect(streamed).toContainEqual({ type: "wake" });
  });

  it("retries showing the native pane on subsequent tabs updates when an earlier show returned shown:false", async () => {
    engine.pane = true;
    streamed.length = 0;
    show.mockResolvedValue({ shown: false });
    flushSync(() => root.render(createElement(LiveBrowser, { bot })));
    await settle();
    await act(async () => surface.props!.onMessage?.(REAL_TABS));
    await settle();
    expect(streamed.some((message) => (message as { type?: string; covered?: boolean }).type === "covered" && (message as { covered: boolean }).covered)).toBe(false);

    show.mockResolvedValue({ shown: true });
    const callsBefore = show.mock.calls.length;
    await act(async () => surface.props!.onMessage?.({
      type: "tabs",
      tabs: [{ tabId: "t1", title: "12306", url: "https://kyfw.12306.cn/otn/leftTicket/init", active: true }],
    }));
    await settle();
    expect(show.mock.calls.length).toBeGreaterThan(callsBefore);
    expect(streamed).toContainEqual({ type: "covered", covered: true });
  });

  it("shows the AI control particle overlay in a room resource lane while the room speaker is active, and keeps the stream covered across Browser/Screen switches", async () => {
    engine.pane = true;
    streamed.length = 0;
    const laneBot: Bot = {
      ...bot,
      threadId: "lane-room-1",
      busy: false,
      activity: "idle",
      tasks: [{
        threadId: "lane-room-1",
        title: "Ops Room · QQ Mail",
        createdAt: 1,
        busy: false,
        activity: "idle",
        openedBy: { botId: bot.id, name: bot.name, threadId: "room-thread-1", kind: "work", roomLane: true, at: 1 },
      }],
    };
    storeFixture.groups = [{
      id: "room-1",
      threadId: "room-thread-1",
      working: true,
      busyBotId: bot.id,
      tasks: [{ threadId: "room-thread-1", title: "Ops Room", createdAt: 1, working: true, busyBotId: bot.id }],
    }];
    storeFixture.bots = [{ id: bot.id, activity: "working" }];

    flushSync(() => root.render(createElement(LiveBrowser, { bot: laneBot, active: true })));
    await settle();
    await act(async () => {
      surface.props!.onControl?.({ canOperate: true, controller: "unclaimed", owned: false, dialog: null });
      surface.props!.onMessage?.(REAL_TABS);
    });
    await settle();
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({
      visible: true,
      overlay: {
        active: true,
        showParticles: true,
        variant: "ai",
      },
    });

    // Switching away to Screen and back to Browser keeps the hidden Browser stream covered with no spurious uncover.
    streamed.length = 0;
    flushSync(() => root.render(createElement(LiveBrowser, { bot: laneBot, active: false })));
    await settle();
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({ visible: false, bounds: null });
    expect(streamed.some((message) => (message as { type?: string; covered?: boolean }).type === "covered" && (message as { covered: boolean }).covered === false)).toBe(false);

    // Switching back to Browser keeps the fallback StreamSurface canvas hidden (opacity-0) while bridge.show primes.
    let resolveShow!: (value: { shown: boolean }) => void;
    show.mockImplementation(() => new Promise((resolve) => { resolveShow = resolve; }));
    flushSync(() => root.render(createElement(LiveBrowser, { bot: laneBot, active: true })));
    await settle();
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({ visible: true });
    expect(host.querySelector("[data-browser-page-area] > div")?.className).toContain("opacity-0");
    expect(streamed.some((message) => (message as { type?: string; covered?: boolean }).type === "covered" && (message as { covered: boolean }).covered === false)).toBe(false);

    show.mockImplementation(async () => ({ shown: true }));
    await act(async () => { resolveShow({ shown: true }); });
    await settle();
    expect(host.querySelector("[data-browser-page-area] > div")?.className).toContain("opacity-0");

    // Once the room turn finishes, particles turn off while view-only input blocking stays active.
    storeFixture.groups = [{
      id: "room-1",
      threadId: "room-thread-1",
      working: false,
      busyBotId: null,
      tasks: [{ threadId: "room-thread-1", title: "Ops Room", createdAt: 1, working: false, busyBotId: null }],
    }];
    flushSync(() => root.render(createElement(LiveBrowser, { bot: { ...laneBot }, active: true })));
    await settle();
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({
      visible: true,
      interactive: false,
      overlay: {
        active: true,
        blockInput: true,
        showParticles: false,
        showBanner: false,
      },
    });

    // If the native pane fails to show, the fallback StreamSurface canvas becomes visible again.
    show.mockImplementation(async () => ({ shown: false }));
    flushSync(() => root.render(createElement(LiveBrowser, { bot: { ...laneBot }, active: false })));
    await settle();
    flushSync(() => root.render(createElement(LiveBrowser, { bot: { ...laneBot }, active: true })));
    await settle();
    expect(host.querySelector("[data-browser-page-area] > div")?.className).not.toContain("opacity-0");
  });

  it("renders a synchronous Frame-0 poster canvas from the Screen preview while connecting and priming, and requests captureSnapshot when hiding", async () => {
    engine.pane = true;
    const snapKey = browserPaneSnapshotKey(bot.id, bot.threadId, bot.browserProfile ?? null);
    const liveCanvas = document.createElement("canvas");
    liveCanvas.width = 1280;
    liveCanvas.height = 800;
    recordBrowserLiveCanvas(snapKey, liveCanvas);

    // Hold bridge.show pending so we observe the exact priming window on switching into Browser.
    let resolveShow!: (value: { shown: boolean }) => void;
    show.mockImplementation(() => new Promise((resolve) => { resolveShow = resolve; }));

    // Before tabs arrive, the poster canvas suppresses the white connecting overlay and empty scene.
    flushSync(() => root.render(createElement(LiveBrowser, { bot, active: true })));
    expect(host.querySelector("[data-browser-pane-poster]")).not.toBeNull();
    expect(host.querySelector(".computer-browser-overlay")).toBeNull();
    expect(host.querySelector("[data-browser-empty]")).toBeNull();

    // Once real tabs arrive, the poster stays visible while bridge.show primes off-panel.
    await act(async () => {
      surface.props!.onMessage?.(REAL_TABS);
    });
    await settle();
    expect(host.querySelector("[data-browser-pane-poster]")).not.toBeNull();
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({ visible: true });

    show.mockImplementation(async () => ({ shown: true }));
    await act(async () => { resolveShow({ shown: true }); });
    await settle();

    // Switching away from a shown Browser pane requests captureSnapshot: true so returning later avoids a white screen.
    flushSync(() => root.render(createElement(LiveBrowser, { bot, active: false })));
    await settle();
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({ visible: false, bounds: null, captureSnapshot: true });
  });

  it("keeps browser tabs and native pane locked until Take control is granted, even when held from another view", async () => {
    engine.pane = true;
    streamed.length = 0;
    flushSync(() => root.render(createElement(LiveBrowser, { bot })));
    await settle();
    await act(async () => {
      surface.props!.onControl?.({ canOperate: true, controller: "unclaimed", owned: false, dialog: null });
      surface.props!.onMessage?.({
        type: "tabs",
        tabs: [
          { tabId: "t1", title: "Mail", url: "https://wx.mail.qq.com/", active: true },
          { tabId: "t2", title: "Docs", url: "https://example.com/", active: false },
        ],
      });
    });
    await settle();

    const tabs = () => [...host.querySelectorAll<HTMLButtonElement>('button[role="tab"]')];
    expect(tabs().every((tab) => tab.disabled)).toBe(true);
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({
      visible: true,
      interactive: false,
      overlay: { active: true, blockInput: true, showParticles: false, showBanner: false },
    });

    // Held from another view (owned: true, controller: "agent") still keeps this view non-interactive.
    await act(async () => {
      surface.props!.onControl?.({ canOperate: true, controller: "agent", owned: true, dialog: null });
    });
    await settle();
    expect(tabs().every((tab) => tab.disabled)).toBe(true);
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({
      visible: true,
      interactive: false,
      overlay: { active: true, blockInput: true },
    });

    // Once this view takes control (controller: "you"), tabs unlock and the native pane becomes interactive.
    await act(async () => {
      surface.props!.onControl?.({ canOperate: true, controller: "you", owned: true, dialog: null });
    });
    await settle();
    expect(tabs().every((tab) => !tab.disabled)).toBe(true);
    expect(show.mock.calls.at(-1)?.[0]).toMatchObject({
      visible: true,
      interactive: true,
      overlay: null,
    });
  });
});
