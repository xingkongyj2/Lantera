// A screenshot of a pane whose window does not draw: the parking window, which is never shown, or an app window that is
// minimised or hidden. Chromium draws no frame for it, so CDP's Page.captureScreenshot would wait for good. Electron's
// capturePage makes the page draw while it captures (a hidden window's page counts as visible while a capture is under
// way), and its picture is shaped as CDP's answer would be: the same pixels for the same clip and scale, whatever the
// scale factor of the screen the window is on.

/** How long the page gets to draw a fresh frame once a capture has made it visible. */
export const FRESH_FRAME_MS = 50;

/** How long the page's own ratio is waited for. */
const RATIO_READ_MS = 500;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Whether `win` draws its views now: not when minimised or hidden. */
export function windowDraws(win) {
  if (!win || win.isDestroyed?.()) return false;
  if (win.isMinimized?.()) return false;
  return win.isVisible?.() !== false;
}

function pageZoom(view) {
  const zoom = Number(view?.zoom);
  return zoom > 0 ? zoom : 1;
}

/**
 * The page's unzoomed backing device pixel ratio, which CDP scales clips by; the window's screen may have another.
 * Read from the page (dividing out page zoom), else from the layout metrics' device and CSS widths.
 */
async function pageRatio(contents, css, device, zoom) {
  // A page under a dialog answers no script: the metrics answer then.
  const read = await Promise.race([
    contents.debugger.sendCommand("Runtime.evaluate", { expression: "window.devicePixelRatio", returnByValue: true }).catch(() => null),
    sleep(RATIO_READ_MS).then(() => null),
  ]);
  const value = Number(read?.result?.value);
  if (value > 0) return value / zoom;
  return css > 0 && device > 0 ? (device / css) / zoom : 1;
}

function captureRegion(view, zoom, clip) {
  const css = Number(view.clientWidth);
  const cssHeight = Number(view.clientHeight);
  if (clip) {
    return {
      x: Math.round(clip.x - (view.pageX ?? 0) * zoom),
      y: Math.round(clip.y - (view.pageY ?? 0) * zoom),
      width: Math.max(1, Math.round(clip.width)),
      height: Math.max(1, Math.round(clip.height)),
    };
  }
  return css > 0 && cssHeight > 0
    ? { x: 0, y: 0, width: Math.max(1, Math.round(css * zoom)), height: Math.max(1, Math.round(cssHeight * zoom)) }
    : null;
}

function encodeCapturedImage(image, region, clip, ratio, params) {
  if (region) {
    const scale = clip && Number(clip.scale) > 0 ? Number(clip.scale) : 1;
    const baseWidth = clip ? clip.width : region.width;
    const baseHeight = clip ? clip.height : region.height;
    const width = Math.max(1, Math.round(baseWidth * scale * ratio));
    const height = Math.max(1, Math.round(baseHeight * scale * ratio));
    const size = image.getSize();
    if (size.width !== width || size.height !== height) image = image.resize({ width, height, quality: "good" });
  }
  const jpeg = params.format === "jpeg";
  const bytes = jpeg ? image.toJPEG(Math.min(100, Math.max(1, Math.round(Number(params.quality) || 80)))) : image.toPNG();
  return { data: bytes.toString("base64") };
}

/**
 * Detects a viewport capture clip whose coordinates came from the other layout (1280x800 hidden vs zoomed-down panel)
 * across a Browser/Screen switch so Chromium never renders a 30% top-left tile with pane-background gutter or a 3x crop.
 */
export function normalizePaneCaptureParams(params, metrics) {
  const clip = params?.clip;
  if (!clip || params?.captureBeyondViewport) return { params, staleClip: false };
  const view = metrics?.cssVisualViewport;
  const cssW = Number(view?.clientWidth);
  const cssH = Number(view?.clientHeight);
  if (!(cssW > 0 && cssH > 0)) return { params, staleClip: false };
  const zoom = pageZoom(view);
  const viewW = cssW * zoom;
  const viewH = cssH * zoom;
  const x = Number(clip.x) || 0;
  const y = Number(clip.y) || 0;
  const width = Number(clip.width) || 0;
  const height = Number(clip.height) || 0;
  const scale = Number(clip.scale) || 1;
  const fromOrigin = x >= -2 && x <= 2 && y >= -2 && y <= 2;
  const oversizedOnZoomedPane = fromOrigin && zoom < 0.95 && (width > viewW + 4 || height > viewH + 4);
  const staleZoomedOnFullPane = fromOrigin && Math.abs(zoom - 1) <= 0.02 && scale > 1.05 && (width < viewW - 4 || height < viewH - 4);
  if (!oversizedOnZoomedPane && !staleZoomedOnFullPane) return { params, staleClip: false };
  const next = { ...params };
  delete next.clip;
  return { params: next, staleClip: true };
}

/**
 * Single compositor readback for a visible pane without CDP's clipped-capture device-metrics override,
 * avoiding single-frame viewport/compositor zoom flashes on macOS and Windows. Returns null when the clip
 * extends outside the visible viewport or the surface cannot be read back, so callers can fall back to CDP.
 */
export async function captureVisible(contents, params = {}) {
  if (params.captureBeyondViewport) return null;
  const metrics = await contents.debugger.sendCommand("Page.getLayoutMetrics");
  const { params: effectiveParams } = normalizePaneCaptureParams(params, metrics);
  const view = metrics?.cssVisualViewport ?? {};
  const zoom = pageZoom(view);
  const css = Number(view.clientWidth);
  const cssHeight = Number(view.clientHeight);
  const clip = effectiveParams.clip;
  const region = captureRegion(view, zoom, clip);
  if (clip && region) {
    const viewW = Math.ceil(css * zoom) + 2;
    const viewH = Math.ceil(cssHeight * zoom) + 2;
    if (region.x < 0 || region.y < 0 || (css > 0 && region.x + region.width > viewW) || (cssHeight > 0 && region.y + region.height > viewH)) {
      return null;
    }
  }
  const rect = clip ? region : undefined;
  const image = await contents.capturePage(rect);
  if (image.isEmpty()) return null;
  const ratio = await pageRatio(contents, css, Number(metrics?.visualViewport?.clientWidth), zoom);
  return encodeCapturedImage(image, region, clip, ratio, effectiveParams);
}

const RESIZE_SETTLE_TRIES = 4;
const RESIZE_SETTLE_MS = 30;

/**
 * Checks whether CDP layout metrics match the expected DIP viewport `size` under `zoomFactor`.
 * Returns `"unknown"` when metrics lack viewport dimensions so headless/test mocks do not stall.
 */
export function viewportFitsLayout(metrics, size, zoomFactor = 1) {
  const view = metrics?.cssVisualViewport;
  const cssWidth = Number(view?.clientWidth);
  const cssHeight = Number(view?.clientHeight);
  if (!(cssWidth > 0 && cssHeight > 0)) return "unknown";
  const scale = zoomFactor > 0 ? zoomFactor : 1;
  const zoom = pageZoom(view);
  const expectedCssWidth = size.width / scale;
  const expectedCssHeight = size.height / scale;
  const cssMatches = Math.abs(cssWidth - expectedCssWidth) <= 2 && Math.abs(cssHeight - expectedCssHeight) <= 2;
  const dipMatches = Math.abs(cssWidth * zoom - size.width) <= 2 && Math.abs(cssHeight * zoom - size.height) <= 2;
  return cssMatches && dipMatches ? "match" : "mismatch";
}

async function readCaptureLayout(contents, clip) {
  const metrics = await contents.debugger.sendCommand("Page.getLayoutMetrics");
  const view = metrics?.cssVisualViewport ?? {};
  const zoom = pageZoom(view);
  const css = Number(view.clientWidth);
  const ratio = await pageRatio(contents, css, Number(metrics?.visualViewport?.clientWidth), zoom);
  return { metrics, ratio, region: captureRegion(view, zoom, clip) };
}

/** CDP's Page.captureScreenshot answer, `{ data }` in base64, for a pane that is not drawing. */
export async function captureUndrawn(contents, params = {}, { wait = sleep, targetSize = null, targetZoom = 1 } = {}) {
  if (params.captureBeyondViewport) throw new Error("A whole-page screenshot needs the browser shown in the app window. Take a screenshot of the visible part instead.");
  const clip = params.clip;
  let layout = clip ? await readCaptureLayout(contents, clip) : null;
  let rect = clip ? layout.region : undefined;
  // The first capture makes the page visible and may hold the frame it drew before; the page then draws a fresh one.
  await contents.capturePage(rect);
  contents.invalidate?.();
  await wait(FRESH_FRAME_MS);
  if (!clip || (targetSize && viewportFitsLayout(layout.metrics, targetSize, targetZoom) === "mismatch")) {
    // Chromium defers hidden WebContents layout updates until capturePage wakes it.
    layout = await readCaptureLayout(contents, clip);
    for (let i = 0; targetSize && i < RESIZE_SETTLE_TRIES && viewportFitsLayout(layout.metrics, targetSize, targetZoom) === "mismatch"; i += 1) {
      contents.invalidate?.();
      await wait(RESIZE_SETTLE_MS);
      layout = await readCaptureLayout(contents, clip);
    }
    rect = clip ? layout.region : undefined;
  }
  const image = await contents.capturePage(rect);
  if (image.isEmpty()) throw new Error("The page did not draw, so no screenshot was taken.");
  return encodeCapturedImage(image, layout.region, clip, layout.ratio, params);
}
