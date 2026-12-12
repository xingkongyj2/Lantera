// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  browserPaneSnapshotKey,
  clearAllBrowserPaneSnapshots,
  clearBrowserPaneSnapshot,
  detachBrowserLiveCanvas,
  getBrowserPaneSnapshot,
  paintBrowserPoster,
  recordBrowserLiveCanvas,
} from "./browser-pane-snapshot";

function fakeCanvas(width: number, height: number): { canvas: HTMLCanvasElement; drawImage: ReturnType<typeof vi.fn>; clearRect: ReturnType<typeof vi.fn> } {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const drawImage = vi.fn();
  const clearRect = vi.fn();
  vi.spyOn(canvas, "getContext").mockReturnValue({
    drawImage,
    clearRect,
    imageSmoothingEnabled: false,
    imageSmoothingQuality: "low",
  } as unknown as CanvasRenderingContext2D);
  return { canvas, drawImage, clearRect };
}

describe("browser-pane-snapshot", () => {
  afterEach(() => {
    clearAllBrowserPaneSnapshots();
    vi.restoreAllMocks();
  });

  it("tracks the newest live canvas per bot/thread/profile and clones it on detach", () => {
    const key = browserPaneSnapshotKey("bot-1", "thread-1", "prof-a");
    const { canvas: live } = fakeCanvas(1280, 800);
    const drawCopy = vi.fn();
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      const el = origCreate(tag);
      if (tag === "canvas") {
        vi.spyOn(el as HTMLCanvasElement, "getContext").mockReturnValue({
          drawImage: drawCopy,
          imageSmoothingEnabled: false,
          imageSmoothingQuality: "low",
        } as unknown as CanvasRenderingContext2D);
      }
      return el;
    });

    recordBrowserLiveCanvas(key, live, 100);
    expect(getBrowserPaneSnapshot(key)).toBe(live);

    // Older timestamps do not overwrite a fresher frame.
    const { canvas: older } = fakeCanvas(1280, 800);
    recordBrowserLiveCanvas(key, older, 50);
    expect(getBrowserPaneSnapshot(key)).toBe(live);

    // Detaching clones the live canvas so the cached frame survives unmount.
    detachBrowserLiveCanvas(key, live);
    const cloned = getBrowserPaneSnapshot(key);
    expect(cloned).not.toBeNull();
    expect(cloned).not.toBe(live);
    expect(drawCopy).toHaveBeenCalledWith(live, 0, 0, 1280, 800);

    clearBrowserPaneSnapshot(key);
    expect(getBrowserPaneSnapshot(key)).toBeNull();
  });

  it("paints 16:10 posters edge-to-edge and top-left aligns mismatched aspect ratios like fitPaneZoom", () => {
    Object.defineProperty(window, "devicePixelRatio", { value: 2, configurable: true });
    const { canvas: source } = fakeCanvas(1280, 800);

    // 420x262 panel (1.603 aspect vs 1.600 source, <2.5% diff): fills edge-to-edge with no sliver.
    const { canvas: compact, drawImage: drawCompact } = fakeCanvas(1, 1);
    expect(paintBrowserPoster(compact, source, { width: 420, height: 262 })).toBe(true);
    expect(compact.width).toBe(840);
    expect(compact.height).toBe(524);
    expect(drawCompact).toHaveBeenCalledWith(source, 0, 0, 840, 524);

    // Expanded tall panel (1000x900): preserves 16:10 aspect anchored at top-left (0, 0).
    const { canvas: expanded, drawImage: drawExpanded } = fakeCanvas(1, 1);
    expect(paintBrowserPoster(expanded, source, { width: 1000, height: 900 })).toBe(true);
    expect(expanded.width).toBe(2000);
    expect(expanded.height).toBe(1800);
    expect(drawExpanded).toHaveBeenCalledWith(source, 0, 0, 2000, 1250);
  });
});
