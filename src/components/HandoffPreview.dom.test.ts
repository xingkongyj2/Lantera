// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const streams = vi.hoisted(() => ({ started: 0, stopped: 0, v1Started: 0, v1Stopped: 0, scope: null as string | null, v1Scope: null as string | null, paint: null as (() => void) | null }));
vi.mock("@/lib/browser-stream-client", async (original) => ({
  ...await original<typeof import("@/lib/browser-stream-client")>(),
  createPreviewStreamClient: (target: { access: { query: Readonly<Record<string, string>> } }) => {
    streams.started += 1;
    streams.scope = target.access.query.threadId ?? null;
    return { send: () => true, stop: () => { streams.stopped += 1; } };
  },
  createPreviewFramePainter: (_canvas: HTMLCanvasElement, onPainted?: () => void) => ({
    paint: () => { onPainted?.(); },
    stop: () => undefined,
  }),
}));
vi.mock("@/lib/browser-stream-v1", async (original) => ({
  ...await original<typeof import("@/lib/browser-stream-v1")>(),
  createLiveStreamClient: (_botId: string, events: { onFrame: (jpeg: ArrayBuffer) => void; onViewport?: (size: { width: number; height: number }) => void }, _post: unknown, _resume: unknown, scope: Readonly<Record<string, string>>) => {
    streams.v1Started += 1;
    streams.v1Scope = scope.threadId ?? null;
    streams.paint = () => {
      events.onViewport?.({ width: 1440, height: 900 });
      events.onFrame(new ArrayBuffer(8));
    };
    return {
      send: () => true,
      stop: () => { streams.v1Stopped += 1; },
      transport: {} as never,
    };
  },
}));

import { closeInbox, openInbox, setInboxView } from "@/state/inbox";
import { browserPaneSnapshotKey, clearAllBrowserPaneSnapshots, recordBrowserLiveCanvas } from "@/lib/browser-pane-snapshot";
import { setLocale, t } from "@/lib/i18n";
import { initialState, StoreContext, type AppState, type Bot } from "@/state/store";
import { HandoffPreview } from "./HandoffPreview";

let container: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ botId: null, threadId: null, rows: [], anchor: null }), {
    status: 200, headers: { "content-type": "application/json" },
  })));
  streams.started = 0; streams.stopped = 0; streams.v1Started = 0; streams.v1Stopped = 0; streams.scope = null; streams.v1Scope = null; streams.paint = null;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); clearAllBrowserPaneSnapshots(); setLocale("en"); closeInbox(); setInboxView(null); container.remove(); vi.unstubAllGlobals(); });

const bot = { id: "scout", name: "Scout", threadId: "t1", messages: [], tasks: [] } as unknown as Bot;
async function show(state: Partial<AppState>, resourceThread?: string) {
  const value = { state: { ...initialState, bots: [bot], config: { browserEngine: { engine: "chrome" } }, ...state } as AppState, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  await act(async () => root.render(createElement(StoreContext.Provider, { value },
    createElement(HandoffPreview, { botId: "scout", threadId: "t1", resourceThread, place: "browser", label: "Take over", onOpen: () => undefined }))));
}

it("watches the bot's browser at card width, with one stream of its own", async () => {
  await show({});
  expect(streams.started).toBe(1);
  expect(streams.scope).toBe("t1");
  expect(container.querySelector("canvas")).not.toBeNull();
});

it("streams the bot's own conversation where its browser works, for a card asked in a room", async () => {
  await show({}, "lane-1");
  expect(streams.scope).toBe("lane-1");
  await show({ config: { browserEngine: { kind: "engine", engine: "agent-browser" } } as AppState["config"] }, "lane-1");
  expect(streams.v1Scope).toBe("lane-1");
});

it("keeps streaming live webpage content even while the Browser panel shows this bot", async () => {
  await show({ computerOpen: true, selectedId: "scout" });
  expect(streams.started).toBe(1);
  expect(container.textContent).not.toContain("Showing in the Browser panel");
  expect(container.querySelector("canvas")).not.toBeNull();
  await show({});
  expect(streams.started).toBe(1);
  expect(streams.stopped).toBe(0);
});

it("streams live frames on agent-browser and keeps previewing when Inbox hides the right panel", async () => {
  openInbox();
  await show({ computerOpen: true, selectedId: "scout", config: { browserEngine: { kind: "engine", engine: "agent-browser" } } as AppState["config"] });
  expect(streams.v1Started).toBe(1);
  expect(streams.started).toBe(0);
  const button = container.querySelector("button") as HTMLButtonElement;
  expect(button.className).not.toContain("bg-black");
  expect(button.style.aspectRatio).toBe("16 / 9");
  await act(async () => streams.paint?.());
  expect(container.querySelector('[data-preview-phase="live"]')).not.toBeNull();
  expect(button.style.aspectRatio).toBe("1440 / 900");
});

it("renders Chinese handoff preview and concise action copy under zh locale", async () => {
  setLocale("zh");
  await show({ computerOpen: true, selectedId: "scout" });
  expect(container.textContent).not.toContain("已在「浏览器」面板中显示");
  expect(container.textContent).toContain("接管");
  expect(t("handoff.title.signIn")).toBe("需要登录");
  expect(t("handoff.noPicture")).toBe("暂无画面");
  expect(t("handoff.done")).toBe("完成");
  expect(t("handoff.takeOver")).toBe("接管");
  expect(t("handoff.skip")).toBe("跳过");
  expect(t("handoff.addNote")).toBe("添加备注");
});

it("never opens preview streams when external browser mode is active", async () => {
  await show({ config: { browserEngine: { kind: "engine", engine: "chrome", mode: "external" } } as AppState["config"] });
  expect(streams.started).toBe(0);
  expect(streams.v1Started).toBe(0);
  expect(container.querySelector("canvas")).toBeNull();
});

it("keeps a captured screen frame unobstructed while connecting with the right panel open", async () => {
  setLocale("zh");
  const botWithScreen = {
    ...bot,
    messages: [{ id: "m1", kind: "screen", png: "iVBORw0KGgo=", mime: "image/png" }],
  } as unknown as Bot;
  await show({ bots: [botWithScreen], computerOpen: true, selectedId: "scout" });
  expect(container.querySelector("img")?.getAttribute("src")).toBe("data:image/png;base64,iVBORw0KGgo=");
  expect(container.textContent).not.toContain("已在「浏览器」面板中显示");
  expect(container.textContent).toContain("接管");
});

it("primes Frame 0 from the cached browser pane snapshot immediately when available", async () => {
  const source = document.createElement("canvas");
  source.width = 1280;
  source.height = 800;
  const key = browserPaneSnapshotKey("scout", "t1", null);
  recordBrowserLiveCanvas(key, source, Date.now(), "https://flights.ctrip.com/");
  const drawImage = vi.fn();
  const clearRect = vi.fn();
  const origGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = vi.fn(() => ({ drawImage, clearRect })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  try {
    await show({ computerOpen: true, selectedId: "scout" });
    expect(drawImage).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-preview-phase="live"]')).not.toBeNull();
    expect((container.querySelector("button") as HTMLButtonElement).style.aspectRatio).toBe("1280 / 800");
  } finally {
    HTMLCanvasElement.prototype.getContext = origGetContext;
  }
});
