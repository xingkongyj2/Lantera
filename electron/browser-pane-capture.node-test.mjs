import assert from "node:assert/strict";
import test from "node:test";

import { captureUndrawn, captureVisible, normalizePaneCaptureParams, viewportFitsLayout, windowDraws } from "./browser-pane-capture.mjs";

function fakeImage(width, height, label, calls) {
  return {
    label,
    isEmpty: () => width === 0,
    getSize: () => ({ width, height }),
    resize(size) { calls.push(["resize", size]); return fakeImage(size.width, size.height, label, calls); },
    toPNG: () => Buffer.from(`png ${width}x${height} ${label}`),
    toJPEG: (quality) => Buffer.from(`jpeg ${width}x${height} q${quality} ${label}`),
  };
}

/**
 * A pane whose page is 365x576 CSS px at the page's device pixel ratio `pageRatio`, in a window on a screen of scale
 * `screen`: capturePage gives screen pixels. The first capture holds the frame drawn before the bot's action.
 */
function fakeContents({ pageRatio = 1, screen = 1, zoom = 1, empty = false, unreadable = false } = {}) {
  const calls = [];
  let captures = 0;
  return {
    calls,
    debugger: {
      async sendCommand(method) {
        calls.push([method]);
        if (method === "Runtime.evaluate") {
          if (unreadable) throw new Error("A JavaScript dialog is open on the page");
          return { result: { type: "number", value: pageRatio * zoom } };
        }
        return {
          cssVisualViewport: { pageX: 0, pageY: 400, clientWidth: 365, clientHeight: 576, ...(zoom !== 1 ? { zoom } : {}) },
          visualViewport: { clientWidth: 365 * pageRatio * zoom, clientHeight: 576 * pageRatio * zoom, ...(zoom !== 1 ? { zoom } : {}) },
        };
      },
    },
    invalidate() { calls.push(["invalidate"]); },
    async capturePage(rect) {
      calls.push(["capturePage", rect]);
      captures++;
      const width = rect ? rect.width : Math.round(365 * zoom);
      const height = rect ? rect.height : Math.round(576 * zoom);
      return fakeImage(empty ? 0 : width * screen, height * screen, captures === 1 ? "before" : "fresh", calls);
    },
  };
}

const text = (answer) => Buffer.from(answer.data, "base64").toString();
const now = { wait: async () => {} };

test("draws the viewport as CDP would, at the page's ratio whatever the window's screen, from a fresh frame", async () => {
  for (const [pageRatio, screen, expected] of [[1, 1, "365x576"], [2, 2, "730x1152"], [2, 1, "730x1152"], [1, 2, "365x576"]]) {
    const contents = fakeContents({ pageRatio, screen });
    assert.equal(text(await captureUndrawn(contents, {}, now)), `png ${expected} fresh`, `page ${pageRatio}, screen ${screen}`);
    assert.deepEqual(contents.calls.map(([name]) => name).filter((name) => name === "capturePage" || name === "invalidate"), ["capturePage", "invalidate", "capturePage"]);
  }
});

test("takes the driver's clip in page coordinates at its scale: one picture pixel per CSS pixel, at either screen scale", async () => {
  // The driver asks for scale 1/ratio so the picture has one pixel per CSS pixel.
  for (const [pageRatio, screen] of [[1, 1], [2, 2], [2, 1], [1, 2]]) {
    const contents = fakeContents({ pageRatio, screen });
    const answer = await captureUndrawn(contents, { format: "jpeg", quality: 80, clip: { x: 0, y: 400, width: 365, height: 576, scale: 1 / pageRatio } }, now);
    assert.equal(text(answer), "jpeg 365x576 q80 fresh", `page ${pageRatio}, screen ${screen}`);
    assert.deepEqual(contents.calls.find(([name]) => name === "capturePage"), ["capturePage", { x: 0, y: 0, width: 365, height: 576 }]);
  }
});

test("falls back on the layout metrics for the page's ratio where the page cannot be read", async () => {
  const contents = fakeContents({ pageRatio: 2, screen: 1, unreadable: true });
  assert.equal(text(await captureUndrawn(contents, { clip: { x: 0, y: 400, width: 365, height: 576, scale: 0.5 } }, now)), "png 365x576 fresh");
});

test("refuses a whole-page capture and says when nothing was drawn", async () => {
  await assert.rejects(captureUndrawn(fakeContents(), { captureBeyondViewport: true }, now), /whole-page/);
  await assert.rejects(captureUndrawn(fakeContents({ empty: true }), {}, now), /did not draw/);
});

test("maps zoomed DIP clips and page ratios back to full CSS-pixel dimensions", async () => {
  const zoom = 0.5;
  for (const [pageRatio, screen] of [[1, 1], [2, 2], [2, 1]]) {
    const contents = fakeContents({ pageRatio, screen, zoom });
    const answer = await captureUndrawn(contents, {
      format: "png",
      clip: { x: 0, y: 400 * zoom, width: 365 * zoom, height: 576 * zoom, scale: 1 / (pageRatio * zoom) },
    }, now);
    assert.equal(text(answer), "png 365x576 fresh", `page ${pageRatio}, screen ${screen}`);
    assert.deepEqual(contents.calls.find(([name]) => name === "capturePage"), ["capturePage", { x: 0, y: 0, width: 183, height: 288 }]);
  }
});

test("knows a minimised or hidden window draws nothing", () => {
  const win = (minimised, visible) => ({ isDestroyed: () => false, isMinimized: () => minimised, isVisible: () => visible });
  assert.equal(windowDraws(win(false, true)), true);
  assert.equal(windowDraws(win(true, true)), false);
  assert.equal(windowDraws(win(false, false)), false);
  assert.equal(windowDraws(null), false);
});

test("captures a visible pane in a single capturePage readback without invalidate or sleep, returning null when out of viewport", async () => {
  const contents = fakeContents({ pageRatio: 2, screen: 2, zoom: 0.5 });
  const answer = await captureVisible(contents, {
    format: "png",
    clip: { x: 0, y: 400 * 0.5, width: 365 * 0.5, height: 576 * 0.5, scale: 1 / (2 * 0.5) },
  });
  assert.equal(text(answer), "png 365x576 before");
  assert.deepEqual(
    contents.calls.map(([name]) => name).filter((name) => name === "capturePage" || name === "invalidate"),
    ["capturePage"],
  );
  assert.equal(await captureVisible(fakeContents(), { captureBeyondViewport: true }), null);
  assert.equal(await captureVisible(fakeContents(), { clip: { x: 0, y: 0, width: 100, height: 100, scale: 1 } }), null);
  assert.equal(await captureVisible(fakeContents({ empty: true }), {}), null);
});

test("reads layout metrics after waking an undrawn full-viewport pane so pending 1280x800 resize is not shrunk back", async () => {
  for (const delayedSettle of [false, true]) {
    let woken = false;
    let settled = false;
    let metricsReads = 0;
    const resizedTo = [];
    const makeImage = (w, h) => ({
      isEmpty: () => false,
      getSize: () => ({ width: w, height: h }),
      resize: ({ width, height }) => {
        resizedTo.push({ width, height });
        return makeImage(width, height);
      },
      toPNG: () => Buffer.from(`${w}x${h}`),
      toJPEG: () => Buffer.from(`${w}x${h}`),
    });
    const contents = {
      capturePage: async () => {
        if (!woken) {
          woken = true;
          return makeImage(380, 238);
        }
        return settled ? makeImage(1280, 800) : makeImage(380, 238);
      },
      invalidate: () => {
        if (woken) settled = true;
      },
      debugger: {
        sendCommand: async (method) => {
          if (method === "Runtime.evaluate") return { result: { value: 1 } };
          if (method === "Page.getLayoutMetrics") {
            metricsReads += 1;
            const ready = delayedSettle ? metricsReads >= 2 : woken;
            if (!delayedSettle && woken) settled = true;
            return {
              cssVisualViewport: ready
                ? { clientWidth: 1280, clientHeight: 800, zoom: 1, pageX: 0, pageY: 0 }
                : { clientWidth: 380, clientHeight: 238, zoom: 1, pageX: 0, pageY: 0 },
              visualViewport: ready ? { clientWidth: 1280 } : { clientWidth: 380 },
            };
          }
          return {};
        },
      },
    };
    const out = await captureUndrawn(
      contents,
      { format: "png" },
      { wait: async () => {}, targetSize: { width: 1280, height: 800 }, targetZoom: 1 },
    );
    assert.deepEqual(resizedTo, [], `delayedSettle=${delayedSettle} should not resize 1280x800 down to stale 380x238`);
    assert.equal(Buffer.from(out.data, "base64").toString(), "1280x800");
  }
});

test("viewportFitsLayout checks both CSS layout dimensions and DIP zoom factor", () => {
  const panelSize = { width: 420, height: 262 };
  const panelZoom = 420 / 1280;
  // Stale 1280x800 @ zoom=1 has matching CSS width/height but wrong DIP width/zoom.
  assert.equal(
    viewportFitsLayout({ cssVisualViewport: { clientWidth: 1280, clientHeight: 800, zoom: 1 } }, panelSize, panelZoom),
    "mismatch",
  );
  // Mid-reflow 420x262 @ zoom=1 has matching DIP width/height but wrong CSS layout width (zoomed-in flash).
  assert.equal(
    viewportFitsLayout({ cssVisualViewport: { clientWidth: 420, clientHeight: 262, zoom: 1 } }, panelSize, panelZoom),
    "mismatch",
  );
  // Target settled layout: 1280x800 CSS at panelZoom (420x262 DIP).
  assert.equal(
    viewportFitsLayout({ cssVisualViewport: { clientWidth: 1280, clientHeight: 798.5, zoom: panelZoom } }, panelSize, panelZoom),
    "match",
  );
});

test("captureUndrawn settles a mismatched hidden layout even when params.clip is provided", async () => {
  let woken = false;
  let settled = false;
  let metricsReads = 0;
  const captureRects = [];
  const makeImage = (w, h) => ({
    isEmpty: () => false,
    getSize: () => ({ width: w, height: h }),
    resize: ({ width, height }) => makeImage(width, height),
    toPNG: () => Buffer.from(`${w}x${h}`),
    toJPEG: () => Buffer.from(`${w}x${h}`),
  });
  const contents = {
    capturePage: async (rect) => {
      captureRects.push(rect ? { ...rect } : null);
      if (!woken) woken = true;
      return settled ? makeImage(1280, 800) : makeImage(380, 238);
    },
    invalidate: () => {
      if (woken) settled = true;
    },
    debugger: {
      sendCommand: async (method) => {
        if (method === "Runtime.evaluate") return { result: { value: 1 } };
        if (method === "Page.getLayoutMetrics") {
          metricsReads += 1;
          const ready = settled && metricsReads >= 2;
          return {
            cssVisualViewport: ready
              ? { clientWidth: 1280, clientHeight: 800, zoom: 1, pageX: 0, pageY: 0 }
              : { clientWidth: 380, clientHeight: 238, zoom: 1, pageX: 120, pageY: 40 },
            visualViewport: ready ? { clientWidth: 1280 } : { clientWidth: 380 },
          };
        }
        return {};
      },
    },
  };
  const out = await captureUndrawn(
    contents,
    { format: "jpeg", quality: 90, clip: { x: 0, y: 0, width: 1280, height: 800, scale: 1 } },
    { wait: async () => {}, targetSize: { width: 1280, height: 800 }, targetZoom: 1 },
  );
  assert.ok(metricsReads >= 2, `expected metrics to be re-read after wake/invalidate, got ${metricsReads}`);
  assert.deepEqual(captureRects.at(-1), { x: 0, y: 0, width: 1280, height: 800 });
  assert.equal(Buffer.from(out.data, "base64").toString(), "1280x800");
});

test("normalizePaneCaptureParams strips stale cross-layout viewport clips while preserving real element clips", () => {
  const zoomedMetrics = { cssVisualViewport: { clientWidth: 1280, clientHeight: 800, zoom: 369 / 1280, pageX: 0, pageY: 0 } };
  const fullMetrics = { cssVisualViewport: { clientWidth: 1280, clientHeight: 800, zoom: 1, pageX: 0, pageY: 0 } };

  // Stale 1280x800 clip arriving on a 369x229 zoomed panel would otherwise paint a 29% top-left tile with pane-bg gutter.
  const oversized = normalizePaneCaptureParams(
    { format: "jpeg", quality: 80, clip: { x: 0, y: 0, width: 1280, height: 800, scale: 1 } },
    zoomedMetrics,
  );
  assert.equal(oversized.staleClip, true);
  assert.equal(oversized.params.clip, undefined);

  // Stale 369x229 @ scale=3.46 clip arriving on a 1280x800 @ 1x pane would otherwise blow up the top-left corner 3.5x.
  const staleZoomed = normalizePaneCaptureParams(
    { format: "jpeg", quality: 80, clip: { x: 0, y: 0, width: 369, height: 229, scale: 1280 / 369 } },
    fullMetrics,
  );
  assert.equal(staleZoomed.staleClip, true);
  assert.equal(staleZoomed.params.clip, undefined);

  // Legitimate full-viewport clip matching the zoomed panel stays intact.
  const matchedZoomed = normalizePaneCaptureParams(
    { format: "jpeg", quality: 80, clip: { x: 0, y: 0, width: 369, height: 230, scale: 1280 / 369 } },
    zoomedMetrics,
  );
  assert.equal(matchedZoomed.staleClip, false);
  assert.ok(matchedZoomed.params.clip);

  // Legitimate element clip (top-left or offset) at zoom=1 stays intact.
  const elementClip = normalizePaneCaptureParams(
    { format: "png", clip: { x: 0, y: 0, width: 200, height: 120, scale: 0.5 } },
    fullMetrics,
  );
  assert.equal(elementClip.staleClip, false);
  assert.deepEqual(elementClip.params.clip, { x: 0, y: 0, width: 200, height: 120, scale: 0.5 });
});
