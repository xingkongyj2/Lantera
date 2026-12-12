// The bots' browsers as native views in the app window: one WebContentsView per tab on the profile's own partition,
// its debugger relayed to the app's own server, shown over the Browser panel's rectangle when the panel asks.
// Security: views are created and their debuggers attached only here, never for a webContents the renderer names;
// the renderer only says which bot's panel shows where.
import { randomUUID } from "node:crypto";
import path from "node:path";

import desktopWorkspace from "./desktop-workspace.cjs";
import { paneBaseUserAgent, paneIdentityMode, paneRequestUserAgent, paneTabUserAgent } from "./browser-pane-identity.mjs";
import { PANE_MESSAGE, PANE_PARTITION, PANE_TABS_PER_BROWSER, paneMessageToMain } from "./browser-pane-wire.mjs";
import { RESTORE_PROMPT, takeDialogs } from "./browser-pane-dialogs.mjs";
import { createEchoes } from "./browser-pane-input.mjs";
import { createDialogGate } from "./browser-pane-under-dialog.mjs";
import { captureUndrawn, captureVisible, normalizePaneCaptureParams, viewportFitsLayout, windowDraws } from "./browser-pane-capture.mjs";
import { createBrowserPaneCookieStore } from "./browser-pane-cookie-store.mjs";

const { normalizeDesktopWorkspaceBounds } = desktopWorkspace;
const PERSON_INPUT = new Set(["mouseDown", "keyDown", "rawKeyDown", "char", "mouseWheel", "gestureScrollBegin", "touchStart"]);
const PING_MS = 250;
const RESOLVE_MS = 5_000;
/** A window.open this soon after the person's own press or key, with Chromium's user gesture, is the person's. */
const GESTURE_MS = 1_000;
const POPUP_SIZE = { width: 520, height: 680 };
/** Commands that leave the page: an open dialog would hold them for good, as the page cannot unload under it. */
const LEAVING = new Set(["Page.navigate", "Page.reload", "Page.navigateToHistoryEntry", "Page.close"]);
const CAPTURE_MS = 10_000;
const HIDDEN_SIZE = { width: 1280, height: 800 };
const DESKTOP_FIT_WIDTH = 1280;
const DESKTOP_FIT_HEIGHT = 800;
const MIN_ZOOM_FACTOR = 0.25;
const MAX_ZOOM_FACTOR = 5;
const DEFAULT_PANE_BG = "#faf9f7";
/** Granted as a normal profile has them; everything else is refused without a prompt. */
const GRANTED = new Set(["clipboard-sanitized-write", "fullscreen", "pointerLock"]);
const BOT = /^[\w.-]{1,128}$/;
const PROFILE = /^[\w.:-]{1,128}$/;

/**
 * Edge-to-edge desktop viewport zoom for a native WebContentsView slot (inspired by koi-space's BrowserPool):
 * renders at native Retina sharpness with zero JPEG compression while keeping a desktop-class CSS viewport
 * when the panel is narrower or shorter than 1280x800, and 1:1 when expanded.
 */
export function fitPaneZoom(bounds, userZoom = 1) {
  if (!bounds || !(bounds.width > 0) || !(bounds.height > 0)) return 1;
  const fit = Math.min(1, bounds.width / DESKTOP_FIT_WIDTH, bounds.height / DESKTOP_FIT_HEIGHT);
  const manual = Number.isFinite(userZoom) && userZoom > 0 ? userZoom : 1;
  return Math.max(MIN_ZOOM_FACTOR, Math.min(MAX_ZOOM_FACTOR, fit * manual));
}

const originOf = (url) => { try { return new URL(url).origin; } catch { return ""; } };
const isObject = (value) => Object.prototype.toString.call(value) === "[object Object]";
/**
 * Security: a sign-in import reads the person's own browsers, so only the app window's own top page may ask for one:
 * not another window, and not a frame inside it. This holds while the app frames a bot's pages only from another origin
 * or sandboxed (published apps and web panels refuse the app's own origin): a same-origin frame could call the top
 * page's bridge.
 */
export function fromAppWindow(event, window) {
  if (!window || window.isDestroyed() || event?.sender !== window.webContents || event.senderFrame !== event.sender.mainFrame) {
    throw new Error("Sign-in import belongs to the main app window");
  }
}

const NO_PANEL = Object.freeze({ botId: null, threadId: null, profile: null, wanted: false, bounds: null, browser: null, zoom: 1, borderRadius: 0, interactive: false, overlay: null });
const samePanel = (a, b) => a.botId === b.botId && a.threadId === b.threadId && a.profile === b.profile;
const sameRect = (a, b) => Boolean(a && b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height);
const sameOptionalRect = (a, b) => (a === null && b === null) || sameRect(a, b);
const sameOverlay = (a, b) => {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.active === b.active
    && a.blockInput === b.blockInput
    && a.showParticles === b.showParticles
    && a.showBanner === b.showBanner
    && a.variant === b.variant
    && a.title === b.title
    && a.subtitle === b.subtitle
    && a.stopLabel === b.stopLabel
    && a.stopDisabled === b.stopDisabled;
};
const samePanelState = (a, b) => samePanel(a, b)
  && a.wanted === b.wanted
  && sameOptionalRect(a.bounds, b.bounds)
  && a.zoom === b.zoom
  && a.borderRadius === b.borderRadius
  && a.interactive === b.interactive
  && sameOverlay(a.overlay, b.overlay);

function normalizeOverlayInput(raw) {
  if (!isObject(raw) || raw.active !== true) return null;
  const blockInput = raw.blockInput === true;
  const showParticles = raw.showParticles !== false;
  const showBanner = raw.showBanner !== false;
  if (!blockInput && !showParticles && !showBanner) return null;
  return {
    active: true,
    blockInput,
    showParticles,
    showBanner,
    variant: raw.variant === "user" ? "user" : "ai",
    title: typeof raw.title === "string" ? raw.title.slice(0, 120) : "",
    subtitle: typeof raw.subtitle === "string" ? raw.subtitle.slice(0, 200) : "",
    stopLabel: typeof raw.stopLabel === "string" ? raw.stopLabel.slice(0, 60) : "",
    stopDisabled: raw.stopDisabled === true,
  };
}

/**
 * `createView(options)`: a WebContentsView. `createPopup(options)`: a BrowserWindow, for a sign-in popup the person
 * opened. `createParking()`: a BrowserWindow never shown, which holds the panes while the app window is closed, so a
 * bot's pages, sign-ins and its one cookie jar live on; only while `keepsRunning()`, as a window that stays would keep
 * the app from quitting when its last window closes, and never once `quitting()`, as a window made then cancels the quit.
 * `fromPartition(name)`: Electron's session. `cookieDir`: optional directory for encrypted partition cookie mirrors.
 * `owner()`: the app window or null. `chromeVersion`: process.versions.chrome. `overlay`: optional transparent takeover overlay controller.
 */
export function createBrowserPanes({ createView, createPopup = null, createParking = null, keepsRunning = () => false, quitting = () => false, fromPartition, cookieDir = null, owner, chromeVersion, overlay = null, backgroundColor = () => DEFAULT_PANE_BG, platform = process.platform, log = () => {}, now = Date.now, captureMs = CAPTURE_MS }) {
  const isWindows = platform === "win32";
  const isMac = platform === "darwin";
  const browsers = new Map();
  const configured = new Set();
  /** Per partition: Electron's own UA, read before this module changed it, and the identity mode in force. */
  const identities = new Map();
  const cookieStore = cookieDir ? createBrowserPaneCookieStore({ dir: cookieDir, log }) : null;
  const ephemeralCookieStore = createBrowserPaneCookieStore({ log });
  const sessions = new Map();
  const pings = new Map();
  const resolving = new Map();
  const asking = new Map();
  const watched = new WeakSet();
  let server = null;
  let tabCount = 0;
  let requests = 0;
  let asks = 0;
  let showGeneration = 0;
  let panel = NO_PANEL;
  let parking = null;
  /** Chromium's own client hints of this app's Chromium, read once from a pane. */
  let hints = null;

  /** Where panes live: the app window, or the parking window while there is none. */
  function host() {
    const win = owner();
    if (win && !win.isDestroyed()) return win;
    if (!createParking || !keepsRunning() || quitting()) return null;
    if (!parking || parking.isDestroyed()) {
      try {
        parking = createParking();
      } catch (error) {
        log(`browser pane: could not keep panes without a window: ${error?.message ?? error}`);
        parking = null;
      }
    }
    return parking;
  }

  /** Moves a pane's view into `target`; a view sits in one window at a time. */
  function place(entry, target) {
    if (entry.popup || !target || entry.window === target) return;
    try { if (entry.window && !entry.window.isDestroyed()) entry.window.contentView.removeChildView(entry.view); } catch {}
    target.contentView.addChildView(entry.view);
    entry.window = target;
    entry.rect = null;
  }

  const post = (message) => {
    try {
      server?.postMessage({ type: PANE_MESSAGE, ...message });
    } catch (error) {
      log(`browser pane: could not reach the server: ${error?.message ?? error}`);
    }
  };

  function tabOf(contents) {
    for (const [key, browser] of browsers) {
      for (const entry of browser.tabs.values()) if (entry.contents === contents) return { key, browser, entry };
    }
    return null;
  }

  /** Every download is saved into the profile's download folder, never through a Save dialog, and reported. */
  function download(item, contents) {
    const found = tabOf(contents);
    if (!found) {
      item.cancel();
      return;
    }
    const { key, browser, entry } = found;
    const guid = randomUUID();
    const file = path.join(browser.downloads, guid);
    item.setSavePath(file);
    browser.items.set(guid, item);
    post({ op: "download", browser: key, tab: entry.tab, guid, state: "begin", url: item.getURL(), name: item.getFilename() });
    item.on("updated", () => {
      post({ op: "download", browser: key, tab: entry.tab, guid, state: "inProgress", received: item.getReceivedBytes(), total: item.getTotalBytes() });
    });
    item.once("done", (_event, state) => {
      browser.items.delete(guid);
      const completed = state === "completed";
      post({ op: "download", browser: key, tab: entry.tab, guid, state: completed ? "completed" : "canceled", received: item.getReceivedBytes(), total: item.getTotalBytes(), ...(completed ? { path: file } : {}) });
    });
  }

  function configure(partition, mode) {
    const session = fromPartition(partition);
    sessions.set(partition, session);
    if (!identities.has(partition)) identities.set(partition, { electron: session.getUserAgent(), mode });
    const identity = identities.get(partition);
    identity.mode = paneIdentityMode(mode);
    session.setUserAgent(paneBaseUserAgent(identity.electron, identity.mode));
    if (configured.has(partition)) return session;
    configured.add(partition);
    // Only the User-Agent header: client hints stay Chromium's own.
    session.webRequest.onBeforeSendHeaders((details, callback) => {
      const wanted = paneRequestUserAgent(identity.electron, identity.mode, details);
      const name = Object.keys(details.requestHeaders).find((header) => header.toLowerCase() === "user-agent") ?? "User-Agent";
      callback({ requestHeaders: details.requestHeaders[name] === wanted ? details.requestHeaders : { ...details.requestHeaders, [name]: wanted } });
    });
    session.setPermissionRequestHandler((_contents, permission, callback) => callback(GRANTED.has(permission)));
    session.setPermissionCheckHandler((_contents, permission) => GRANTED.has(permission));
    session.on("will-download", (_event, item, contents) => download(item, contents));
    return session;
  }

  function targetLayout(key) {
    if (panel.bounds && panel.browser === key) {
      const size = { width: panel.bounds.width, height: panel.bounds.height };
      return { size, zoom: fitPaneZoom(size, panel.zoom) };
    }
    return { size: HIDDEN_SIZE, zoom: 1 };
  }

  function sameSize(a, b) {
    return Boolean(a && b && a.width === b.width && a.height === b.height);
  }

  function applyZoom(entry, factor, { force = false } = {}) {
    if (entry.popup || entry.contents.isDestroyed?.()) return;
    if (!force && entry.zoom === factor) return;
    entry.zoom = factor;
    try { entry.contents.setZoomFactor?.(factor); } catch {}
  }

  function applyBackground(entry, color) {
    if (entry.popup || entry.bgColor === color) return;
    entry.bgColor = color;
    try { entry.view.setBackgroundColor?.(color); } catch {}
  }

  function applyBorderRadius(entry, radius) {
    if (entry.popup || entry.borderRadius === radius) return;
    entry.borderRadius = radius;
    entry.view.setBorderRadius?.(radius);
  }

  function applyVisible(entry, visible) {
    if (entry.popup || entry.viewVisible === visible) return;
    entry.viewVisible = visible;
    entry.view.setVisible(visible);
  }

  function applyRect(entry, bounds, { force = false } = {}) {
    if (!force && sameRect(entry.rect, bounds)) return;
    entry.rect = { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
    entry.view.setBounds(bounds);
  }

  function placeBoundsWithZoom(entry, bounds, size, zoom, { forceBounds = false, forceZoom = false } = {}) {
    const prevZoom = entry.zoom ?? 1;
    const rectChanged = forceBounds || !sameRect(entry.rect, bounds);
    const zoomChanged = forceZoom || prevZoom !== zoom;
    if (!rectChanged && !zoomChanged) {
      entry.bounds = size;
      return;
    }
    // Enlarge zoom before enlarging bounds so Chromium never sees a transient largeBounds / smallZoom viewport spike (Electron 43).
    if (zoom > prevZoom) {
      if (zoomChanged) applyZoom(entry, zoom, { force: forceZoom });
      if (rectChanged) applyRect(entry, bounds, { force: forceBounds });
    } else {
      if (rectChanged) applyRect(entry, bounds, { force: forceBounds });
      if (zoomChanged) applyZoom(entry, zoom, { force: forceZoom });
    }
    entry.bounds = size;
  }

  function offscreenOrigin(win) {
    const [width, height] = win.getContentSize();
    return isWindows
      ? { x: width + 16, y: height + 16 }
      : { x: Math.max(0, width - 1), y: Math.max(0, height - 1) };
  }

  /** Move the pane to the 1px corner before changing its size and zoom, so a visible pane never reflows over the panel. */
  function parkAtCorner(entry, target) {
    const corner = offscreenOrigin(entry.window);
    // Move before resizing: at the corner the reflow that follows each call stays off the window.
    applyRect(entry, { ...corner, width: entry.rect?.width ?? target.size.width, height: entry.rect?.height ?? target.size.height });
    applyZoom(entry, target.zoom, { force: true });
    applyRect(entry, { ...corner, ...target.size });
    entry.bounds = target.size;
  }

  function cancelTransitions(entry) {
    entry.transitionId += 1;
    entry.priming = null;
    entry.hiding = null;
  }

  function isInteractiveTab(key, entry) {
    if (entry.popup) return true;
    const browser = browsers.get(key);
    return Boolean(panel.wanted && panel.interactive && panel.browser === key && browser?.active === entry.tab && entry.visible);
  }

  function blurPaneIfFocused(entry, hostWin) {
    if (entry.popup || entry.contents.isDestroyed?.()) return;
    if (!entry.contents.isFocused?.()) return;
    if (!hostWin || hostWin.isDestroyed?.() || hostWin.webContents?.isDestroyed?.()) return;
    try { hostWin.webContents?.focus?.(); } catch {}
  }

  function syncOverlay(shownIn, shownAny) {
    const effectiveOverlay = shownAny
      ? panel.interactive
        ? panel.overlay
        : panel.overlay
          ? { ...panel.overlay, blockInput: true }
          : {
            active: true,
            blockInput: true,
            showParticles: false,
            showBanner: false,
            variant: "ai",
            title: "",
            subtitle: "",
            stopLabel: "",
            stopDisabled: false,
          }
      : null;
    try {
      overlay?.sync({
        window: shownIn,
        bounds: shownAny ? panel.bounds : null,
        visible: shownAny,
        borderRadius: panel.borderRadius ?? 0,
        overlay: effectiveOverlay,
      });
    } catch (error) {
      log(`browser pane: could not sync overlay: ${error?.message ?? error}`);
    }
  }

  function layout({ immediateHide = false } = {}) {
    const win = owner();
    const shownIn = win && !win.isDestroyed() ? win : null;
    let shownAny = false;
    for (const [key, browser] of browsers) {
      // Chromium shares per-origin zoom via Session HostZoomMap, so every tab in one browser partition stays on the same target size and zoom.
      const target = targetLayout(key);
      for (const [tab, entry] of browser.tabs) {
        if (entry.popup) continue;
        const visible = Boolean(shownIn && panel.wanted && panel.bounds && panel.browser === key && browser.active === tab);
        try {
          if (visible) {
            shownAny = true;
            const becomingVisible = !entry.visible;
            if (becomingVisible || entry.hiding) {
              entry.transitionId += 1;
              entry.hiding = null;
            }
            if (entry.window !== shownIn) place(entry, shownIn);
            else if (becomingVisible) shownIn.contentView.addChildView(entry.view);
            applyBackground(entry, backgroundColor());
            applyBorderRadius(entry, panel.borderRadius ?? 0);
            const wasPriming = Boolean(entry.priming);
            const targetChanged = !sameSize(entry.bounds, target.size) || entry.zoom !== target.zoom;
            if (wasPriming && targetChanged) {
              entry.transitionId += 1;
              entry.priming = null;
            }
            const remaps = targetChanged || entry.boundsDirty || !sameRect(entry.rect, panel.bounds);
            // A primed show lands the pane itself once its viewport and compositor frame fit.
            const priming = entry.priming || ((isMac || isWindows) && Boolean(entry.target) && (becomingVisible || wasPriming) && remaps && windowDraws(shownIn) && primeShow(key, entry, target));
            if (!priming) {
              placeBoundsWithZoom(entry, panel.bounds, target.size, target.zoom, {
                forceBounds: becomingVisible && (entry.boundsDirty || !isWindows),
                forceZoom: becomingVisible,
              });
              applyVisible(entry, true);
            }
            entry.boundsDirty = false;
            if (!panel.interactive) blurPaneIfFocused(entry, shownIn);
          } else {
            blurPaneIfFocused(entry, shownIn ?? entry.window);
            if (entry.priming) {
              entry.transitionId += 1;
              entry.priming = null;
            }
            const changed = !sameSize(entry.bounds, target.size);
            const remaps = changed || entry.zoom !== target.zoom;
            const onPanel = entry.visible && entry.window && !entry.window.isDestroyed() && entry.window !== parking;
            if (onPanel && remaps) {
              if (isWindows) {
                // On Windows, hide before resizing so the view never flashes at the bottom-right corner.
                entry.transitionId += 1;
                applyVisible(entry, false);
                placeBoundsWithZoom(entry, { x: 0, y: 0, ...target.size }, target.size, target.zoom);
                entry.boundsDirty = true;
              } else {
                // On macOS Electron 43, setBounds on a hidden WebContentsView is not delivered to the renderer; move to
                // the 1px corner first so the pane never reflows over the panel, then keep it drawing at the corner
                // until Blink and Viz commit the hidden layout before hiding.
                entry.visible = false;
                entry.boundsDirty = true;
                if (!immediateHide && windowDraws(entry.window) && primeHide(key, entry, target)) {
                  // primeHide owns parkAtCorner, settling, and hiding once settled.
                } else {
                  parkAtCorner(entry, target);
                  applyVisible(entry, false);
                  applyRect(entry, { x: 0, y: 0, ...target.size });
                }
              }
            } else {
              if (entry.hiding && remaps) {
                entry.transitionId += 1;
                entry.hiding = null;
              }
              if (!entry.hiding) {
                if (changed || entry.zoom !== target.zoom) {
                  placeBoundsWithZoom(entry, { x: 0, y: 0, ...target.size }, target.size, target.zoom);
                  if (changed && !entry.visible && entry.paintHolds === 0) entry.boundsDirty = true;
                }
                if (entry.paintHolds === 0) applyVisible(entry, false);
              }
            }
          }
        } catch (error) {
          log(`browser pane: could not place ${tab}: ${error?.message ?? error}`);
        }
        entry.visible = visible;
      }
    }
    syncOverlay(shownIn, shownAny);
  }

  /**
   * Known open risk: Chromium draws nothing for a view it does not show, and a screenshot of an undrawn page waits for a
   * frame that never comes. A hidden pane is shown for the capture with all but one pixel past the window's corner; one
   * in a window that draws nothing (parked, minimised or hidden) is captured with captureUndrawn instead.
   */
  function paintHold(key, entry) {
    const win = entry.window;
    if (entry.visible || entry.popup || !win || win.isDestroyed() || win === parking) return () => {};
    const { size: page, zoom } = targetLayout(key);
    const origin = offscreenOrigin(win);
    entry.paintHolds += 1;
    placeBoundsWithZoom(entry, { ...origin, ...page }, page, zoom, { forceBounds: true, forceZoom: true });
    entry.boundsDirty = false;
    applyVisible(entry, true);
    placeBoundsWithZoom(entry, { ...origin, ...page }, page, zoom, { forceBounds: true, forceZoom: true });
    let released = false;
    return () => {
      if (released) return;
      released = true;
      entry.paintHolds = Math.max(0, entry.paintHolds - 1);
      if (entry.visible || entry.paintHolds > 0) return;
      const latest = targetLayout(key);
      if (!sameSize(entry.bounds, latest.size) || entry.zoom !== latest.zoom) {
        const curOrigin = win.isDestroyed() ? origin : offscreenOrigin(win);
        placeBoundsWithZoom(entry, { ...curOrigin, ...latest.size }, latest.size, latest.zoom);
      }
      applyVisible(entry, false);
      applyRect(entry, { x: 0, y: 0, ...latest.size });
    };
  }

  const HIDDEN_FLUSH_STEP_MS = 25;
  const HIDDEN_FLUSH_ATTEMPTS = 5;
  const SETTLE_METRICS_MS = 250;
  const SETTLE_DEADLINE_MS = 650;
  const SETTLE_ATTEMPTS = 8;
  const SETTLE_FRAME_MS = 250;
  const SETTLE_CAPTURE_MS = 250;
  const METRICS_TIMEOUT = Symbol("metrics-timeout");

  async function commitCompositorFrame(entry, isCurrent) {
    if (!isCurrent()) return;
    if (!entry.gate.open) {
      await Promise.race([
        entry.contents.debugger.sendCommand("Runtime.evaluate", {
          expression: "new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))",
          awaitPromise: true,
          returnByValue: true,
        }).catch(() => null),
        new Promise((resolve) => setTimeout(resolve, SETTLE_FRAME_MS)),
      ]);
    }
    if (!isCurrent()) return;
    await Promise.race([
      Promise.resolve(entry.contents.capturePage?.()).catch(() => null),
      new Promise((resolve) => setTimeout(resolve, SETTLE_CAPTURE_MS)),
    ]);
  }

  async function settleViewport(entry, target, isCurrent) {
    let matched = false;
    const deadline = Date.now() + SETTLE_DEADLINE_MS;
    for (let i = 0; i < SETTLE_ATTEMPTS && isCurrent(); i += 1) {
      const remaining = deadline - Date.now();
      if (i > 0 && remaining <= 0) break;
      const timeoutMs = Math.max(HIDDEN_FLUSH_STEP_MS, Math.min(SETTLE_METRICS_MS, remaining > 0 ? remaining : SETTLE_METRICS_MS));
      const metrics = await Promise.race([
        entry.contents.debugger.sendCommand("Page.getLayoutMetrics").catch(() => null),
        new Promise((resolve) => setTimeout(() => resolve(METRICS_TIMEOUT), timeoutMs)),
      ]);
      if (!isCurrent()) return false;
      if (metrics === METRICS_TIMEOUT) {
        // A busy SPA main thread delays CDP metrics during resize; keep waiting instead of treating timeout as settled.
        applyZoom(entry, target.zoom, { force: true });
        entry.contents.invalidate?.();
        continue;
      }
      const fit = viewportFitsLayout(metrics, target.size, target.zoom);
      if (fit === "unknown") return true;
      if (fit === "match") {
        matched = true;
        break;
      }
      // Desktop panes never intentionally emulate device metrics; clear any leaked override (e.g. from CDP fullPage capture) so setBounds takes effect again.
      await entry.contents.debugger.sendCommand("Emulation.clearDeviceMetricsOverride").catch(() => {});
      if (!isCurrent()) return false;
      applyZoom(entry, target.zoom, { force: true });
      entry.contents.invalidate?.();
      await new Promise((resolve) => setTimeout(resolve, HIDDEN_FLUSH_STEP_MS));
    }
    if (!isCurrent()) return false;
    if (matched) await commitCompositorFrame(entry, isCurrent);
    return matched;
  }

  /**
   * A pane leaving its hidden size changes bounds and zoom; Chromium lays the page out between the two calls, so showing
   * it at the panel straight away presents one frame of the page reflowed to a size it never settles at. Stage it off
   * the panel (0px overlap on Windows Aura, 1px corner on macOS CoreAnimation) until both CSS layout and DIP zoom fit
   * the panel and the compositor commits a frame, then move it over the panel (a move keeps the size, so it never reflows again).
   */
  function primeShow(key, entry, target) {
    const win = entry.window;
    if (!win || win.isDestroyed()) return false;
    const [width, height] = win.getContentSize();
    if (!(width > 0 && height > 0)) return false;
    const token = ++entry.transitionId;
    const stage = { ...offscreenOrigin(win), ...target.size };
    entry.visible = true;
    const wanted = () => panel.wanted && Boolean(panel.bounds) && panel.browser === key && entry.visible && !entry.popup && !entry.contents.isDestroyed?.();
    const current = () => {
      const latest = targetLayout(key);
      return entry.transitionId === token && sameSize(latest.size, target.size) && latest.zoom === target.zoom;
    };
    const isCurrent = () => wanted() && current();
    // Mark priming before changing zoom/bounds so any transitional screencast frame is dropped.
    let finishPriming;
    const priming = new Promise((resolve) => { finishPriming = resolve; });
    entry.priming = priming;
    // Position and zoom off-panel before showing so the view never appears at (0, 0) or reflows at 420x262 @ 1x;
    // Electron 43 drops hidden setBounds, so apply bounds and zoom again once visible.
    placeBoundsWithZoom(entry, stage, target.size, target.zoom, { forceBounds: true, forceZoom: true });
    applyVisible(entry, true);
    placeBoundsWithZoom(entry, stage, target.size, target.zoom, { forceBounds: true, forceZoom: true });
    void settleViewport(entry, target, isCurrent).catch(() => false).then(() => {
      if (entry.priming === priming) entry.priming = null;
      if (entry.transitionId !== token) return;
      if (!wanted()) {
        applyVisible(entry, false);
        entry.visible = false;
        return;
      }
      if (!current()) {
        entry.visible = false;
        layout();
        return;
      }
      applyRect(entry, panel.bounds);
      syncOverlay(win, true);
    }).finally(() => finishPriming());
    return true;
  }

  /**
   * Moves a visible macOS pane off the panel to the 1px corner, switches it back to its hidden size and 1:1 zoom,
   * and waits for Blink and the compositor to commit that layout before hiding it so Screen previews never capture
   * a small panel viewport at 1:1 zoom.
   */
  function primeHide(key, entry, target) {
    const win = entry.window;
    if (!win || win.isDestroyed()) return false;
    const [width, height] = win.getContentSize();
    if (!(width > 0 && height > 0)) return false;
    const token = ++entry.transitionId;
    const isCurrent = () => {
      if (entry.transitionId !== token || entry.visible || entry.popup || entry.contents.isDestroyed?.()) return false;
      const latest = targetLayout(key);
      return sameSize(latest.size, target.size) && latest.zoom === target.zoom;
    };
    let finishHiding;
    const hiding = new Promise((resolve) => { finishHiding = resolve; });
    entry.hiding = hiding;
    parkAtCorner(entry, target);
    void settleViewport(entry, target, isCurrent).catch(() => false).then((settled) => {
      if (entry.hiding === hiding) entry.hiding = null;
      if (entry.transitionId !== token || entry.visible || entry.popup || entry.contents.isDestroyed?.()) return;
      entry.boundsDirty = !settled;
      if (entry.paintHolds === 0) {
        applyVisible(entry, false);
        const latest = targetLayout(key);
        applyRect(entry, { x: 0, y: 0, ...latest.size });
      }
    }).finally(() => finishHiding());
    return true;
  }

  async function probeHiddenViewport(contents, target) {
    if (!contents || contents.isDestroyed?.() || !contents.debugger?.isAttached?.()) return "unknown";
    const metrics = await Promise.race([
      contents.debugger.sendCommand("Page.getLayoutMetrics").catch(() => null),
      new Promise((resolve) => setTimeout(() => resolve(METRICS_TIMEOUT), SETTLE_METRICS_MS)),
    ]);
    if (metrics === METRICS_TIMEOUT) return "timeout";
    return viewportFitsLayout(metrics, target.size, target.zoom);
  }

  function ensureHiddenBoundsFlushed(key, entry) {
    if (!isWindows || !entry.boundsDirty || entry.visible || entry.popup || !windowDraws(entry.window)) {
      return Promise.resolve();
    }
    if (entry.boundsFlush) return entry.boundsFlush;
    const token = ++entry.transitionId;
    const flush = (async () => {
      entry.settling += 1;
      try {
        const target = targetLayout(key);
        const stillHidden = () => entry.transitionId === token && !entry.visible && !entry.popup && !entry.contents.isDestroyed?.() && windowDraws(entry.window);
        const needsRetry = (fit) => fit === "mismatch" || fit === "timeout";
        applyRect(entry, { x: 0, y: 0, ...target.size });
        applyZoom(entry, target.zoom, { force: true });
        await entry.contents.capturePage?.().catch(() => null);
        if (!stillHidden()) return;
        entry.contents.invalidate?.();

        let state = await probeHiddenViewport(entry.contents, target);
        for (let i = 0; i < HIDDEN_FLUSH_ATTEMPTS && needsRetry(state) && stillHidden(); i += 1) {
          if (state === "mismatch") {
            await entry.contents.debugger.sendCommand("Emulation.clearDeviceMetricsOverride").catch(() => {});
            if (!stillHidden()) return;
          }
          await new Promise((resolve) => setTimeout(resolve, HIDDEN_FLUSH_STEP_MS));
          if (!stillHidden()) return;
          applyZoom(entry, target.zoom, { force: true });
          entry.contents.invalidate?.();
          state = await probeHiddenViewport(entry.contents, target);
        }

        const win = entry.window;
        if (needsRetry(state) && stillHidden() && win && !win.isDestroyed?.() && win !== parking) {
          const [winW, winH] = win.getContentSize();
          if (winW > 0 && winH > 0) {
            entry.paintHolds += 1;
            try {
              // Electron 43/Aura can ignore setBounds on a hidden WebContentsView; place outside [0, winW) x [0, winH) so 0 pixels enter the window.
              const offWindow = { ...offscreenOrigin(win), ...target.size };
              placeBoundsWithZoom(entry, offWindow, target.size, target.zoom, { forceBounds: true, forceZoom: true });
              applyVisible(entry, true);
              placeBoundsWithZoom(entry, offWindow, target.size, target.zoom, { forceBounds: true, forceZoom: true });
              await entry.contents.capturePage?.().catch(() => null);
              if (stillHidden()) entry.contents.invalidate?.();
              const settled = await settleViewport(entry, target, stillHidden);
              if (settled) state = "match";
            } finally {
              entry.paintHolds = Math.max(0, entry.paintHolds - 1);
              if (!entry.visible && entry.paintHolds === 0) {
                applyVisible(entry, false);
                const latest = targetLayout(key);
                placeBoundsWithZoom(entry, { x: 0, y: 0, ...latest.size }, latest.size, latest.zoom);
              }
            }
          }
        } else if (state === "match" && stillHidden()) {
          await commitCompositorFrame(entry, stillHidden);
        }

        if (entry.transitionId === token && !entry.visible) {
          const latest = targetLayout(key);
          entry.boundsDirty = !sameSize(latest.size, target.size) || latest.zoom !== target.zoom || needsRetry(state);
        }
      } finally {
        entry.settling = Math.max(0, entry.settling - 1);
      }
    })().finally(() => {
      if (entry.boundsFlush === flush) entry.boundsFlush = null;
    });
    entry.boundsFlush = flush;
    return flush;
  }

  function ping(key, entry) {
    entry.personAt = now();
    const last = pings.get(key);
    if (last !== undefined && last.tab === entry.tab && now() - last.at < PING_MS) return;
    pings.set(key, { tab: entry.tab, at: now() });
    post({ op: "input", browser: key, tab: entry.tab });
  }

  async function targetOf(contents) {
    const { frameTree } = await contents.debugger.sendCommand("Page.getFrameTree");
    return String(frameTree.frame.id);
  }

  /**
   * Chromium leaves the client hints out of a navigation's request once a session's user agent is overridden without
   * them (measured on Electron 43: page fetches had them, the document request had none). So each pane also gets its
   * user agent through CDP with Chromium's own metadata, read once from a pane's about:blank: the brands and versions a
   * page reads, never invented ones.
   */
  async function clientHints(contents) {
    if (hints) return hints;
    const { result } = await contents.debugger.sendCommand("Runtime.evaluate", {
      expression: "navigator.userAgentData.getHighEntropyValues(['architecture','bitness','model','platformVersion','fullVersionList','wow64','formFactors']).then((v) => ({ ...v, brands: navigator.userAgentData.brands, mobile: navigator.userAgentData.mobile, platform: navigator.userAgentData.platform }))",
      awaitPromise: true,
      returnByValue: true,
    });
    const value = result?.value;
    if (!isObject(value) || !Array.isArray(value.brands)) return null;
    hints = {
      brands: value.brands, fullVersionList: value.fullVersionList ?? value.brands, platform: String(value.platform ?? ""), platformVersion: String(value.platformVersion ?? ""),
      architecture: String(value.architecture ?? ""), model: String(value.model ?? ""), mobile: value.mobile === true, bitness: String(value.bitness ?? ""), wow64: value.wow64 === true,
      ...(Array.isArray(value.formFactors) ? { formFactors: value.formFactors } : {}),
    };
    return hints;
  }

  async function presentAs(entry, userAgent) {
    const metadata = await clientHints(entry.contents).catch(() => null);
    if (!metadata) return;
    await entry.contents.debugger.sendCommand("Emulation.setUserAgentOverride", { userAgent, userAgentMetadata: metadata }).catch(() => undefined);
  }

  function tabAgent(browser, url) {
    const identity = identities.get(browser.partition);
    return identity ? paneTabUserAgent(identity.electron, identity.mode, url) : null;
  }

  /** What every pane gets before the server sees it: prompt back, and its identity with Chromium's own hints. */
  async function prepare(browser, entry) {
    await entry.contents.debugger.sendCommand("Page.addScriptToEvaluateOnNewDocument", { source: RESTORE_PROMPT, runImmediately: true }).catch(() => undefined);
    const agent = tabAgent(browser, entry.contents.getURL());
    entry.agent = agent;
    if (agent) await presentAs(entry, agent);
  }

  function info(key, entry) {
    if (!entry.target) return;
    post({ op: "tab", browser: key, tab: entry.tab, target: entry.target, url: entry.contents.getURL() || "about:blank", title: entry.contents.getTitle(), ...(entry.opener ? { opener: entry.opener } : {}) });
  }

  /** Why no tab can open in this browser now, or null. */
  function tabRefusal(key) {
    const browser = browsers.get(key);
    const win = host();
    if (!browser) return "Target closed";
    if (!win || win.isDestroyed()) return "No app window can hold a browser pane now.";
    if (browser.tabs.size >= PANE_TABS_PER_BROWSER) return `This browser already has ${PANE_TABS_PER_BROWSER} tabs open. Close one before opening another.`;
    return null;
  }

  function webPreferences(browser) {
    // devTools off: DevTools would take the debugger from the bot (one client per webContents), and opening it once lost
    // the passkey fail-fast for good. CDP and debugger.attach still work with it off (measured on Electron 43).
    return { partition: browser.partition, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, backgroundThrottling: false, safeDialogs: true, devTools: false };
  }

  /** A sign-in popup the person's own click opened: Chromium's user gesture, the person's input, no bot input. */
  function personOpened(entry, url) {
    const report = entry.windowOpen;
    return Boolean(report && report.userGesture && report.url === url && now() - report.at < GESTURE_MS)
      && now() - entry.personAt < GESTURE_MS && !entry.echoes.inFlight && now() - entry.botInputAt >= GESTURE_MS;
  }

  function canWindowPopup(win) {
    if (!createPopup) return false;
    // macOS Electron opens child BrowserWindows of a fullscreen parent in fullscreen (electron#39612),
    // and closing a fullscreen popup via window.close() leaves an empty black Space.
    return !(isMac && (win?.isFullScreen?.() || win?.isSimpleFullScreen?.()));
  }

  function closePopupWindow(popup, contents) {
    const closeContents = () => {
      try { if (!contents.isDestroyed()) contents.close({ waitForBeforeUnload: false }); } catch {}
    };
    if (popup.isDestroyed()) {
      closeContents();
      return;
    }
    if (isMac && popup.isFullScreen?.()) {
      let finished = false;
      let fallback = null;
      const finish = () => {
        if (finished) return;
        finished = true;
        if (fallback) clearTimeout(fallback);
        try { if (!popup.isDestroyed()) popup.close(); } catch {}
        closeContents();
      };
      popup.once("leave-full-screen", finish);
      popup.once("closed", finish);
      fallback = setTimeout(finish, 1_500);
      fallback.unref?.();
      try { popup.setFullScreen?.(false); } catch { finish(); }
      return;
    }
    try { popup.close(); } catch {}
    closeContents();
  }

  /**
   * A popup the person opened becomes a real child window on the pane's session (except while the macOS host window is
   * in fullscreen, where it opens as an in-panel tab to avoid macOS fullscreen child-window black Spaces), its opener
   * kept; one windowed popup per opener. Anything else becomes a tab, its opener kept as well.
   */
  function openPopup(key, entry, details) {
    if (tabRefusal(key)) return { action: "deny" };
    if (canWindowPopup(host()) && personOpened(entry, details.url)) {
      const open = entry.popupChild && browsers.get(key)?.tabs.get(entry.popupChild);
      if (open && !open.popup.isDestroyed()) {
        open.popup.focus();
        return { action: "deny" };
      }
      return {
        action: "allow",
        createWindow: (options) => {
          const child = createTab(key, { adopt: options?.webContents, opener: entry.tab, windowed: true });
          entry.popupChild = child.tab;
          void prepare(browsers.get(key), child).then(() => targetOf(child.contents)).then((target) => { child.target = target; info(key, child); }, () => removeTab(key, child.tab));
          return child.contents;
        },
      };
    }
    return {
      action: "allow",
      createWindow: (options) => {
        const popup = createTab(key, { adopt: options?.webContents, opener: entry.tab });
        void prepare(browsers.get(key), popup).then(() => targetOf(popup.contents)).then((target) => { popup.target = target; info(key, popup); }, () => removeTab(key, popup.tab));
        return popup.contents;
      },
    };
  }

  function createTab(key, { background = false, adopt, opener, windowed = false } = {}) {
    const refusal = tabRefusal(key);
    if (refusal) throw new Error(refusal);
    const browser = browsers.get(key);
    const win = host();
    let view = null;
    let popup = null;
    let initialBg = null;
    if (windowed) {
      popup = createPopup({
        parent: win, modal: false, show: true, autoHideMenuBar: true, fullscreenable: false, ...POPUP_SIZE,
        webPreferences: webPreferences(browser), ...(adopt ? { webContents: adopt } : {}),
      });
    } else {
      view = createView({ webPreferences: webPreferences(browser), ...(adopt ? { webContents: adopt } : {}) });
      initialBg = backgroundColor();
      try { view.setBackgroundColor?.(initialBg); } catch {}
    }
    const contents = (popup ?? view).webContents;
    contents.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");
    const entry = {
      tab: `p${++tabCount}`, view, popup, contents, window: null, target: null, visible: false, viewVisible: null, bounds: null, rect: null, bgColor: initialBg, borderRadius: null, zoom: 1, boundsDirty: false, paintHolds: 0, priming: null, hiding: null, settling: 0, transitionId: 0, captureQueue: Promise.resolve(), echoes: createEchoes(now), botInputAt: -Infinity,
      personAt: -Infinity, windowOpen: null, agent: null, ...(opener ? { opener } : {}),
      gate: createDialogGate({ apply: (method, params) => contents.debugger.sendCommand(method, params) }),
    };
    entry.dialogs = takeDialogs(contents, { opened: () => entry.gate.open, warn: log });
    contents.debugger.attach("1.3");
    browser.tabs.set(entry.tab, entry);
    contents.debugger.on("message", (_event, method, params, sessionId) => {
      if (method === "Page.screencastFrame" && !sessionId && isObject(params)) {
        const target = targetLayout(key);
        const meta = isObject(params.metadata) ? params.metadata : null;
        const frameWidth = Number(meta?.deviceWidth);
        const frameHeight = Number(meta?.deviceHeight);
        const sizeMismatch = frameWidth > 0 && frameHeight > 0
          && (Math.abs(frameWidth - target.size.width) > 2 || Math.abs(frameHeight - target.size.height) > 2);
        if (entry.priming || entry.hiding || entry.settling || entry.boundsDirty || sizeMismatch) {
          if (params.sessionId !== undefined) {
            void contents.debugger.sendCommand("Page.screencastFrameAck", { sessionId: params.sessionId }).catch(() => {});
          }
          return;
        }
      }
      if (method === "Page.windowOpen" && !sessionId && isObject(params)) entry.windowOpen = { url: String(params.url), userGesture: params.userGesture === true, at: now() };
      if (method === "Page.javascriptDialogOpening") entry.gate.opened();
      if (method === "Page.javascriptDialogClosed") {
        entry.gate.closed();
        entry.dialogs.closed();
      }
      post({ op: "event", browser: key, tab: entry.tab, method, params: isObject(params) ? params : {}, ...(sessionId ? { session: sessionId } : {}) });
    });
    // Sites with a rule of their own see it in the page's navigator.userAgent too.
    contents.on("did-start-navigation", (_event, url, isInPlace, isMainFrame) => {
      if (!isMainFrame || isInPlace) return;
      // A page that leaves has no dialog open, should CDP's close event have gone missing.
      if (entry.gate.open) entry.gate.closed();
      const agent = tabAgent(browser, url);
      if (agent && agent !== entry.agent) {
        entry.agent = agent;
        contents.setUserAgent(agent);
        void presentAs(entry, agent);
      }
    });
    contents.debugger.on("detach", () => removeTab(key, entry.tab));
    contents.on("render-process-gone", () => removeTab(key, entry.tab, true));
    contents.on("destroyed", () => removeTab(key, entry.tab));
    for (const event of ["did-navigate", "did-navigate-in-page", "page-title-updated"]) contents.on(event, () => info(key, entry));
    // Re-apply desktop fit zoom unconditionally on navigation and load events: Electron 43 resets per-origin HostZoomMap zoom on navigation even when getZoomFactor() still reports the previous value, and cross-origin hidden navigations can inherit the last visible bounds.
    for (const event of ["did-navigate", "dom-ready", "did-finish-load"]) {
      contents.on(event, () => {
        applyZoom(entry, targetLayout(key).zoom, { force: true });
        if (!entry.visible && !entry.popup) entry.boundsDirty = true;
      });
    }
    // Electron 43 only fires before-input-event for real user keyboard events, never for CDP Input.dispatch*;
    // blocking it while non-interactive prevents residual keyboard focus from reaching a view-only pane without affecting bots.
    contents.on("before-input-event", (event) => {
      if (!isInteractiveTab(key, entry)) event.preventDefault();
    });
    contents.on("input-event", (_event, input) => {
      if (entry.echoes.take(input)) return;
      if (!entry.popup && panel.wanted && panel.browser === key && !panel.interactive) return;
      if (PERSON_INPUT.has(input?.type)) ping(key, entry);
    });
    contents.setWindowOpenHandler((details) => openPopup(key, entry, details));
    if (popup) {
      // The person sees whose page this is, whatever its title says.
      popup.on("page-title-updated", (event) => {
        event.preventDefault();
        popup.setTitle(originOf(contents.getURL()));
      });
      if (isMac) {
        let closingAfterFullScreen = false;
        popup.on("close", (event) => {
          if (closingAfterFullScreen || !popup.isFullScreen?.()) return;
          event.preventDefault();
          closingAfterFullScreen = true;
          const finish = () => {
            if (!popup.isDestroyed()) popup.close();
          };
          popup.once("leave-full-screen", finish);
          try { popup.setFullScreen?.(false); } catch { finish(); }
        });
      }
      popup.on("closed", () => removeTab(key, entry.tab));
    } else {
      const initial = targetLayout(key);
      placeBoundsWithZoom(entry, { x: 0, y: 0, ...initial.size }, initial.size, initial.zoom);
      applyVisible(entry, false);
      win.contentView.addChildView(view);
      entry.window = win;
      if (!background) browser.active = entry.tab;
    }
    layout();
    return entry;
  }

  function removeTab(key, tab, crashed = false) {
    const browser = browsers.get(key);
    const entry = browser?.tabs.get(tab);
    if (!entry) return;
    cancelTransitions(entry);
    browser.tabs.delete(tab);
    if (entry.opener) {
      const opener = browser.tabs.get(entry.opener);
      if (opener?.popupChild === tab) opener.popupChild = null;
    }
    if (browser.active === tab) {
      const opener = entry.opener ? browser.tabs.get(entry.opener) : null;
      browser.active = opener && !opener.popup
        ? entry.opener
        : ([...browser.tabs.entries()].reverse().find(([, candidate]) => !candidate.popup)?.[0] ?? null);
    }
    try { entry.dialogs.dispose(); } catch {}
    try { if (entry.contents.debugger.isAttached()) entry.contents.debugger.detach(); } catch {}
    if (entry.popup) {
      closePopupWindow(entry.popup, entry.contents);
    } else {
      try { entry.view.setVisible(false); } catch {}
      try { if (!entry.window.isDestroyed()) entry.window.contentView.removeChildView(entry.view); } catch {}
      try { if (!entry.contents.isDestroyed()) entry.contents.close({ waitForBeforeUnload: false }); } catch {}
    }
    post({ op: "tab-gone", browser: key, tab, ...(crashed ? { crashed: true } : {}) });
    layout();
  }

  function flushPartitionSync(partition) {
    if (!partition) return;
    cookieStore?.flushSync(partition, sessions.get(partition));
  }

  async function flushPartition(partition) {
    if (!partition) return;
    const session = sessions.get(partition);
    if (cookieStore) {
      await cookieStore.flush(partition, session);
      return;
    }
    try { session?.flushStorageData?.(); } catch {}
    if (typeof session?.cookies?.flushStore === "function") {
      try { await session.cookies.flushStore(); } catch {}
    }
  }

  async function flushAllSessions() {
    const list = [...sessions.entries()].map(([partition, session]) => ({ partition, session }));
    if (cookieStore) {
      await cookieStore.flushAll(list);
      return;
    }
    await Promise.all(list.map(async ({ session }) => {
      try { session?.flushStorageData?.(); } catch {}
      if (typeof session?.cookies?.flushStore === "function") {
        try { await session.cookies.flushStore(); } catch {}
      }
    }));
  }

  function closeBrowser(key, announce = true) {
    const browser = browsers.get(key);
    if (!browser) return;
    if (announce) void flushPartition(browser.partition);
    else flushPartitionSync(browser.partition);
    for (const tab of browser.tabs.keys()) removeTab(key, tab);
    for (const item of browser.items.values()) {
      try { item.cancel(); } catch {}
    }
    browsers.delete(key);
    pings.delete(key);
    if (announce) post({ op: "closed", browser: key, reason: "closed by the app" });
  }

  async function open(message) {
    const win = host();
    if (!win || win.isDestroyed()) {
      post({ op: "failed", browser: message.browser, error: "The app window is closed.", reason: "no-window" });
      return;
    }
    try {
      closeBrowser(message.browser, false);
      const session = configure(message.partition, message.identity);
      await cookieStore?.ensureReady(message.partition, session);
      // Security: the panes reach the network only through the profile's egress gate, as a launched Chrome does.
      await session.setProxy({ proxyRules: `socks5://127.0.0.1:${message.egress}`, proxyBypassRules: "<-loopback>" });
      browsers.set(message.browser, { partition: message.partition, downloads: message.downloads, tabs: new Map(), items: new Map(), active: null });
      post({ op: "opened", browser: message.browser, version: chromeVersion, userAgent: session.getUserAgent() });
      // The profile a panel shows may have just changed.
      if (panel.botId) void ask();
      layout();
    } catch (error) {
      post({ op: "failed", browser: message.browser, error: error?.message ?? String(error) });
    }
  }

  /** A renderer that reloads or crashes never hides what its panel showed. */
  function watchRenderer(win) {
    if (watched.has(win.webContents)) return;
    watched.add(win.webContents);
    const hide = () => {
      panel = NO_PANEL;
      layout({ immediateHide: true });
    };
    win.webContents.on("did-start-navigation", (_event, _url, isInPlace, isMainFrame) => { if (isMainFrame && !isInPlace) hide(); });
    win.webContents.on("render-process-gone", hide);
  }

  async function create(message) {
    try {
      const entry = createTab(message.browser, { background: message.background === true });
      // A webContents that never loaded a document answers no debugger command (Electron 43): load one first.
      await entry.contents.loadURL("about:blank").catch(() => undefined);
      await prepare(browsers.get(message.browser), entry);
      entry.target = await targetOf(entry.contents);
      if (message.url !== "about:blank") void entry.contents.loadURL(message.url).catch(() => undefined);
      post({ op: "created", browser: message.browser, req: message.req, tab: entry.tab, target: entry.target, url: message.url, title: "" });
    } catch (error) {
      post({ op: "answer", browser: message.browser, req: message.req, error: { message: error?.message ?? String(error) } });
    }
  }

  /** Runs one Page.captureScreenshot at a time per WebContents so Chromium 146 never overlaps DeviceMetricsOverride state. */
  function enqueueCapture(entry, task) {
    const previous = entry.captureQueue ?? Promise.resolve();
    const next = previous.then(task, task);
    entry.captureQueue = next.then(() => undefined, () => undefined);
    return next;
  }

  async function command(message) {
    const entry = browsers.get(message.browser)?.tabs.get(message.tab);
    if (!entry) {
      post({ op: "answer", browser: message.browser, req: message.req, error: { message: "Target closed" } });
      return;
    }
    const capture = message.method === "Page.captureScreenshot" && !message.session;
    const execute = async () => {
      if (browsers.get(message.browser)?.tabs.get(message.tab) !== entry || entry.contents.isDestroyed?.()) {
        post({ op: "answer", browser: message.browser, req: message.req, error: { message: "Target closed" } });
        return;
      }
      const input = message.method.startsWith("Input.");
      const needsSettledLayout = !message.session && (
        capture
        || message.method === "Page.getLayoutMetrics"
        || message.method === "Page.startScreencast"
        || input
        || message.method === "Runtime.evaluate"
        || message.method.startsWith("DOM.")
      );
      if (needsSettledLayout) {
        while (entry.priming || entry.hiding) {
          await (entry.priming ?? entry.hiding).catch(() => {});
        }
        if (browsers.get(message.browser)?.tabs.get(message.tab) !== entry || entry.contents.isDestroyed?.()) {
          post({ op: "answer", browser: message.browser, req: message.req, error: { message: "Target closed" } });
          return;
        }
      }
      const syncHiddenBounds = !capture && entry.boundsDirty && !entry.visible && !entry.popup
        && (message.method === "Page.getLayoutMetrics" || message.method === "Page.startScreencast")
        && !message.session;
      const draws = windowDraws(entry.window);
      const visibleClip = capture && entry.visible && !entry.popup && draws
        && !message.params?.captureBeyondViewport && isObject(message.params?.clip);
      const hiddenMacClip = !isWindows && capture && !entry.visible && !entry.popup && draws
        && !message.params?.captureBeyondViewport && isObject(message.params?.clip);
      // On Windows, capturing a hidden pane with capturePage avoids briefly showing the view at the window corner.
      const windowsHiddenCapture = isWindows && capture && !entry.visible && !entry.popup && draws && !message.params?.captureBeyondViewport;
      // A pane in a window that draws nothing (the parking window, a minimised or hidden app window) is captured the way
      // a hidden window's page can be.
      const undrawn = (capture && !entry.popup && ((Boolean(parking) && entry.window === parking) || !draws)) || windowsHiddenCapture;
      const flushWindowsHidden = isWindows && entry.boundsDirty && !entry.visible && !entry.popup && draws
        && !message.session
        && (syncHiddenBounds || capture || input || message.method === "Runtime.evaluate" || message.method.startsWith("DOM."));
      const flushMacHidden = !isWindows && entry.boundsDirty && !entry.visible && !entry.popup && draws
        && !message.session && (capture || syncHiddenBounds);
      const wasHiddenView = !entry.viewVisible;
      const release = (capture && !undrawn && !visibleClip) || (!isWindows && syncHiddenBounds && draws)
        ? paintHold(message.browser, entry)
        : () => {};
      const answered = input ? entry.echoes.expect(message.method, message.params) : null;
      let timer;
      try {
        if (LEAVING.has(message.method) && !message.session) await dismissDialog(entry);
        const runCommand = async () => {
          let needsWindowsFlush = flushWindowsHidden;
          if (!needsWindowsFlush && isWindows && capture && !entry.visible && !entry.popup && draws && !message.session) {
            const target = targetLayout(message.browser);
            const fit = await probeHiddenViewport(entry.contents, target);
            if (fit === "mismatch" || fit === "timeout") {
              entry.boundsDirty = true;
              needsWindowsFlush = true;
            }
          }
          if (needsWindowsFlush) await ensureHiddenBoundsFlushed(message.browser, entry);
          let needsMacSettle = flushMacHidden;
          if (!needsMacSettle && !isWindows && capture && !entry.visible && !entry.popup && draws && !message.session) {
            const target = targetLayout(message.browser);
            const fit = await probeHiddenViewport(entry.contents, target);
            if (fit === "mismatch" || fit === "timeout") needsMacSettle = true;
          }
          let macSettled = false;
          if (needsMacSettle) {
            const target = targetLayout(message.browser);
            const token = ++entry.transitionId;
            entry.settling += 1;
            try {
              macSettled = await settleViewport(entry, target, () => entry.transitionId === token && !entry.visible && !entry.popup && !entry.contents.isDestroyed?.());
              if (entry.transitionId === token && !entry.visible) entry.boundsDirty = !macSettled;
            } finally {
              entry.settling = Math.max(0, entry.settling - 1);
            }
          }
          let commandParams = message.params;
          if (capture && !message.session && isObject(commandParams?.clip) && !commandParams.captureBeyondViewport) {
            const metrics = await entry.contents.debugger.sendCommand("Page.getLayoutMetrics").catch(() => null);
            const normalized = normalizePaneCaptureParams(commandParams, metrics);
            if (normalized.staleClip) commandParams = normalized.params;
          }
          if (visibleClip || hiddenMacClip) {
            if (hiddenMacClip && wasHiddenView && !macSettled) {
              await commitCompositorFrame(entry, () => !entry.visible && !entry.popup && !entry.contents.isDestroyed?.());
            }
            const readback = await captureVisible(entry.contents, commandParams).catch(() => null);
            if (readback) return readback;
          }
          if (undrawn) {
            const target = targetLayout(message.browser);
            return captureUndrawn(entry.contents, commandParams, { targetSize: target.size, targetZoom: target.zoom });
          }
          return entry.contents.debugger.sendCommand(message.method, commandParams, message.session);
        };
        const sent = entry.gate.run(message.method, message.params, runCommand);
        // Chromium keeps an undrawn capture pending for good: the bot hears why instead of waiting.
        const result = capture ? await Promise.race([sent, new Promise((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error(`The page did not draw within ${captureMs / 1000} s, so no screenshot was taken.`)), captureMs);
        })]) : await sent;
        post({ op: "answer", browser: message.browser, req: message.req, result: isObject(result) ? result : {} });
      } catch (error) {
        post({ op: "answer", browser: message.browser, req: message.req, error: { message: error?.message ?? String(error), ...(typeof error?.code === "number" ? { code: error.code } : {}) } });
      } finally {
        clearTimeout(timer);
        if (input) {
          answered?.();
          entry.botInputAt = now();
        }
        release();
      }
    };
    if (capture) await enqueueCapture(entry, execute);
    else await execute();
  }

  /** The bot leaves the page: a dialog it left open is dismissed first, and CDP reports it closed. */
  async function dismissDialog(entry) {
    if (entry.gate.open) await entry.contents.debugger.sendCommand("Page.handleJavaScriptDialog", { accept: false }).catch(() => undefined);
    else if (entry.dialogs.waiting) entry.dialogs.dismiss();
  }

  function handle(message) {
    switch (message.op) {
      case "hello":
        post({ op: "hello" });
        return;
      case "open": return void open(message);
      case "create": return void create(message);
      case "cdp": return void command(message);
      case "front": {
        const browser = browsers.get(message.browser);
        if (!browser?.tabs.has(message.tab)) return;
        const entry = browser.tabs.get(message.tab);
        if (entry.popup) {
          try { if (!entry.popup.isDestroyed()) entry.popup.focus(); } catch {}
          return;
        }
        const alreadyActive = browser.active === message.tab;
        const needsShow = panel.wanted && panel.browser === message.browser && !entry.visible;
        if (alreadyActive && !needsShow) return;
        browser.active = message.tab;
        layout();
        return;
      }
      case "close-tab": return removeTab(message.browser, message.tab);
      case "close": return closeBrowser(message.browser);
      case "cancel-download": {
        const item = browsers.get(message.browser)?.items.get(message.guid);
        try { item?.cancel(); } catch {}
        return;
      }
      case "erase": {
        if (!PANE_PARTITION.test(message.partition)) return;
        const session = fromPartition(message.partition);
        sessions.delete(message.partition);
        void Promise.all([
          session.clearStorageData(),
          session.clearCache(),
          cookieStore ? cookieStore.erase(message.partition) : Promise.resolve(),
        ]).catch((error) => log(`browser pane: could not erase a profile: ${error?.message ?? error}`));
        return;
      }
      case "resolved": {
        const resolve = resolving.get(message.req);
        resolving.delete(message.req);
        resolve?.(message.browser);
        return;
      }
      case "set-cookies": return void setCookies(message);
      case "get-cookies": return void getCookies(message);
      case "clear-cookies": return void clearCookies(message);
      case "cookie-sources-result":
      case "cookie-import-result":
      case "cookie-offer-result":
      case "hold-result": {
        const answer = asking.get(message.req);
        asking.delete(message.req);
        answer?.(message);
        return;
      }
    }
  }

  /** An import's cookies into a pane's partition. Security: a refused cookie is counted, never named or logged. */
  async function setCookies(message) {
    const session = fromPartition(message.partition);
    sessions.set(message.partition, session);
    if (cookieStore) await cookieStore.ensureReady(message.partition, session);
    let written = 0;
    let refused = 0;
    for (const cookie of message.cookies) {
      try {
        await session.cookies.set(cookie);
        written++;
      } catch {
        refused++;
      }
    }
    if (written > 0) await flushPartition(message.partition);
    post({ op: "cookies-set", req: message.req, written, refused });
  }

  /** Reads cookies for a partition so admin routes can list signed-in sites and export CK. Security: never log cookie values. */
  async function getCookies(message) {
    try {
      const session = fromPartition(message.partition);
      sessions.set(message.partition, session);
      const store = cookieStore ?? ephemeralCookieStore;
      const cookies = await store.getCookies(message.partition, session);
      post({ op: "cookies-got", req: message.req, cookies });
    } catch {
      post({ op: "cookies-got", req: message.req, cookies: [] });
    }
  }

  /** Clears cookies and site storage for one site (or the whole partition when `site` is omitted). */
  async function clearCookies(message) {
    try {
      const session = fromPartition(message.partition);
      if (message.site) sessions.set(message.partition, session);
      else sessions.delete(message.partition);
      const store = cookieStore ?? ephemeralCookieStore;
      const cookies = await store.clearSiteCookies(message.partition, session, message.site ?? null);
      post({ op: "cookies-cleared", req: message.req, cookies });
    } catch {
      post({ op: "cookies-cleared", req: message.req, cookies: [] });
    }
  }

  /** The person's import requests, to the server and back; `fallback` when it does not answer. */
  function askServer(op, fields, fallback, timeoutMs) {
    if (!server) return Promise.resolve(fallback);
    const req = ++requests;
    return new Promise((resolve) => {
      const timer = setTimeout(() => { asking.delete(req); resolve(fallback); }, timeoutMs);
      asking.set(req, (message) => { clearTimeout(timer); resolve(message); });
      post({ op, req, ...fields });
    });
  }

  function importInput(input) {
    if (!isObject(input) || typeof input.botId !== "string" || !BOT.test(input.botId) || typeof input.site !== "string" || input.site.length > 2048
      || (input.source !== undefined && (typeof input.source !== "string" || !/^[a-z][a-z0-9-]{0,31}$/.test(input.source)))) {
      throw new Error("Sign-in import input is invalid");
    }
    return { botId: input.botId, threadId: typeof input.threadId === "string" && BOT.test(input.threadId) ? input.threadId : null, site: input.site };
  }

  function resolveBrowser(botId, threadId) {
    if (!server) return Promise.resolve(null);
    const req = ++requests;
    return new Promise((resolve) => {
      const timer = setTimeout(() => { resolving.delete(req); resolve(null); }, RESOLVE_MS);
      resolving.set(req, (browser) => { clearTimeout(timer); resolve(browser); });
      post({ op: "which", req, botId, threadId });
    });
  }

  /** Asks the server which browser the panel shows. No answer is kept as an answer: the next show or open asks again. */
  async function ask() {
    const asked = panel;
    const generation = ++asks;
    const browser = await resolveBrowser(asked.botId, asked.threadId);
    if (!samePanel(asked, panel) || generation !== asks) return;
    panel = { ...panel, browser };
    layout();
  }

  return {
    /** A new server child: the panes the old one drove are gone with it. */
    attach(proc) {
      if (!proc || browsers.size > 0) void flushAllSessions();
      for (const key of browsers.keys()) closeBrowser(key, false);
      for (const resolve of resolving.values()) resolve(null);
      resolving.clear();
      panel = NO_PANEL;
      server = proc;
      post({ op: "hello" });
    },

    /** True when the message was a pane message from the current server. */
    receive(proc, raw) {
      if (!isObject(raw) || raw.type !== PANE_MESSAGE) return false;
      if (proc !== server) return true;
      const message = paneMessageToMain(raw);
      if (!message) {
        log("browser pane: refused a malformed message from the server");
        return true;
      }
      handle(message);
      return true;
    },

    /** The Browser panel of `botId` (in `threadId`, on browser profile `profile`) is at `bounds`, shown or not. */
    async show(input) {
      if (!isObject(input) || typeof input.botId !== "string" || !BOT.test(input.botId)) throw new Error("Browser pane input is invalid");
      const threadId = typeof input.threadId === "string" && BOT.test(input.threadId) ? input.threadId : null;
      const profile = typeof input.profile === "string" && PROFILE.test(input.profile) ? input.profile : null;
      const win = owner();
      if (win && !win.isDestroyed()) watchRenderer(win);
      const wanted = input.visible === true && Boolean(win) && !win.isDestroyed();
      const gen = ++showGeneration;
      const rawAppZoom = wanted ? Number(win.webContents?.getZoomFactor?.()) : 1;
      const appZoom = Number.isFinite(rawAppZoom) && rawAppZoom > 0 ? rawAppZoom : 1;
      const scaledInputBounds = wanted && isObject(input.bounds) && appZoom !== 1
        ? {
          x: input.bounds.x * appZoom,
          y: input.bounds.y * appZoom,
          width: input.bounds.width * appZoom,
          height: input.bounds.height * appZoom,
        }
        : input.bounds;
      const bounds = wanted
        ? normalizeDesktopWorkspaceBounds(scaledInputBounds, win.getContentSize())
        : input.bounds === null ? null : panel.bounds;
      const zoom = Number.isFinite(input.zoom) && input.zoom > 0 ? Math.max(MIN_ZOOM_FACTOR, Math.min(MAX_ZOOM_FACTOR, input.zoom)) : 1;
      const borderRadius = Number.isFinite(input.borderRadius) && input.borderRadius >= 0 ? Math.min(32, Math.round(input.borderRadius * appZoom)) : 0;
      const overlayState = wanted ? normalizeOverlayInput(input.overlay) : null;
      const interactive = wanted
        ? (input.interactive === undefined ? overlayState?.blockInput !== true : input.interactive === true)
        : false;
      const next = { botId: input.botId, threadId, profile };
      const currentBrowser = samePanel(next, panel) && panel.browser ? browsers.get(panel.browser) : null;
      const currentEntry = currentBrowser?.active ? currentBrowser.tabs.get(currentBrowser.active) : null;
      let snapshot;
      let finishSnapshotHide = null;
      let snapshotHidePromise = null;
      if (!wanted && input.captureSnapshot === true && currentEntry && currentEntry.visible && !currentEntry.priming && !currentEntry.popup && !currentEntry.contents.isDestroyed?.() && windowDraws(currentEntry.window)) {
        // Gate CDP metrics/screencast/captures synchronously while capturing the pre-hide snapshot so the Screen preview
        // cannot read the panel's zoomed-down layout before primeHide restores 1280x800 @ 1x.
        snapshotHidePromise = new Promise((resolve) => { finishSnapshotHide = resolve; });
        currentEntry.hiding = snapshotHidePromise;
        try {
          const captured = await Promise.race([
            Promise.resolve(currentEntry.contents.capturePage?.()).catch(() => null),
            new Promise((resolve) => setTimeout(() => resolve(null), 50)),
          ]);
          if (captured && !captured.isEmpty?.()) {
            const png = captured.toPNG?.();
            if (png && png.length > 0) {
              snapshot = `data:image/png;base64,${png.toString("base64")}`;
            } else {
              const jpeg = captured.toJPEG?.(95);
              if (jpeg && jpeg.length > 0) snapshot = `data:image/jpeg;base64,${jpeg.toString("base64")}`;
            }
          }
        } catch {}
        if (gen !== showGeneration) {
          if (currentEntry.hiding === snapshotHidePromise) currentEntry.hiding = null;
          finishSnapshotHide?.();
          const liveBrowser = panel.browser ? browsers.get(panel.browser) : null;
          return { shown: Boolean(panel.wanted && liveBrowser?.active), ...(snapshot ? { snapshot } : {}) };
        }
      }
      const nextPanel = samePanel(next, panel)
        ? { ...panel, wanted, bounds, zoom, borderRadius, interactive, overlay: overlayState }
        : { ...next, wanted, bounds, browser: null, zoom, borderRadius, interactive, overlay: overlayState };
      const activeBrowser = nextPanel.browser ? browsers.get(nextPanel.browser) : null;
      const activeEntry = activeBrowser?.active ? activeBrowser.tabs.get(activeBrowser.active) : null;
      const visibilityMatches = nextPanel.wanted
        ? Boolean(activeEntry && activeEntry.visible)
        : [...browsers.values()].every((browser) => [...browser.tabs.values()].every((entry) => !entry.visible));
      const unchanged = samePanelState(panel, nextPanel) && panel.browser !== null && visibilityMatches;
      panel = nextPanel;
      if (snapshotHidePromise && currentEntry.hiding === snapshotHidePromise) currentEntry.hiding = null;
      if (!unchanged) layout();
      finishSnapshotHide?.();
      if (panel.browser === null) await ask();
      const shownBrowser = panel.browser ? browsers.get(panel.browser) : null;
      const shownEntry = shownBrowser?.active ? shownBrowser.tabs.get(shownBrowser.active) : null;
      // A primed show or hide resolves once the pane has settled at its target layout.
      if (shownEntry?.priming) await shownEntry.priming.catch(() => {});
      if (!panel.wanted) {
        const hiding = [...browsers.values()].flatMap((browser) => [...browser.tabs.values()].map((entry) => entry.hiding).filter(Boolean));
        if (hiding.length > 0) await Promise.all(hiding.map((promise) => promise.catch(() => {})));
      }
      return {
        shown: Boolean(panel.wanted && shownBrowser?.active),
        ...(snapshot ? { snapshot } : {}),
      };
    },

    /** The browsers and profiles a sign-in can be imported from: names only. */
    async cookieSources() {
      const answer = await askServer("cookie-sources", {}, { sources: [] }, RESOLVE_MS * 2);
      return answer.sources;
    },

    /** Whether a site's sign-in can be imported into a bot's browser, and why not. */
    async cookieOffer(input) {
      const answer = await askServer("cookie-offer", importInput(input), { offered: false, reason: "unreadable" }, RESOLVE_MS * 2);
      return { offered: answer.offered, ...(answer.reason ? { reason: answer.reason } : {}) };
    },

    /** One site's sign-in from the person's own browser into a bot's: counts and a reason code come back, never a cookie. */
    async importCookies(input) {
      const request = importInput(input);
      if (typeof input.source !== "string" || typeof input.profile !== "string" || !input.profile || input.profile.length > 512) throw new Error("Sign-in import input is invalid");
      // The person may sit at a Keychain prompt for a while.
      const answer = await askServer("cookie-import", { ...request, source: input.source, profile: input.profile }, { result: { ok: false, reason: "unreadable" } }, 180_000);
      return answer.result;
    },

    /**
     * The person takes the tab the Browser panel of `botId` shows from the bot (`held`), or hands it back. The server
     * checks the tab is that panel's; the answer says whether the tab is now held.
     */
    async hold(input) {
      if (!isObject(input) || typeof input.botId !== "string" || !BOT.test(input.botId) || typeof input.held !== "boolean") throw new Error("Browser pane input is invalid");
      const threadId = typeof input.threadId === "string" && BOT.test(input.threadId) ? input.threadId : null;
      const browser = samePanel({ botId: input.botId, threadId, profile: panel.profile }, panel) ? panel.browser : null;
      const tab = browser ? browsers.get(browser)?.active : null;
      if (!tab) return { held: false };
      const answer = await askServer("hold", { botId: input.botId, threadId, browser, tab, held: input.held }, { held: false }, RESOLVE_MS * 2);
      return { held: answer.held };
    },

    /** Flushes Chromium cookie stores, DOM storage, and encrypted pane cookie vaults before exit. */
    async flushCookies() {
      await flushAllSessions();
    },

    /** Every pane closes, and the parking window with them: the app is quitting or its server is gone. */
    closeAll() {
      if (cookieStore) cookieStore.flushAllSync([...sessions.entries()].map(([partition, session]) => ({ partition, session })));
      try { overlay?.destroy(); } catch {}
      for (const key of browsers.keys()) closeBrowser(key);
      try { if (parking && !parking.isDestroyed()) parking.destroy(); } catch {}
      parking = null;
    },

    /** True when `win` is the hidden parking host or a browser-pane popup window, not an app window. */
    ownsWindow(win) {
      if (!win) return false;
      if (win === parking) return true;
      for (const browser of browsers.values()) {
        for (const entry of browser.tabs.values()) {
          if (entry.popup === win) return true;
        }
      }
      return false;
    },

    /** A new app window opened: move parked panes back into it and release the hidden parking host. */
    windowOpened(win) {
      if (!win || win.isDestroyed() || !parking) return;
      const oldParking = parking;
      for (const browser of browsers.values()) {
        for (const entry of browser.tabs.values()) {
          if (entry.popup || entry.window !== oldParking || entry.contents.isDestroyed()) continue;
          try {
            applyVisible(entry, false);
            place(entry, win);
            entry.visible = false;
            entry.boundsDirty = true;
          } catch (error) {
            log(`browser pane: could not reattach a parked pane: ${error?.message ?? error}`);
          }
        }
      }
      parking = null;
      try { if (!oldParking.isDestroyed()) oldParking.destroy(); } catch {}
      layout();
    },

    /**
     * The app window closed: its panes move to the parking window and keep running, pages, sign-ins and all, so a bot
     * goes on in the same browser. A pane Electron already destroyed with the window is a tab gone, as its own event
     * reports; the profile's partition, and so its sign-ins, stay either way.
     */
    windowClosed(win) {
      panel = NO_PANEL;
      try { overlay?.hide(); } catch {}
      // Nobody is left at the window a hold was taken from: the bot may go on.
      if (server) post({ op: "let-go" });
      if (quitting()) {
        this.closeAll();
        return;
      }
      // No pane in that window: nothing to keep, and so no window to make.
      const kept = [...browsers.values()].some((browser) => [...browser.tabs.values()].some((entry) => !entry.popup && entry.window === win));
      if (!kept) return;
      const target = host();
      if (!target) {
        this.closeAll();
        return;
      }
      for (const browser of browsers.values()) {
        for (const entry of browser.tabs.values()) {
          if (entry.popup || entry.window !== win) continue;
          cancelTransitions(entry);
          entry.visible = false;
          if (!target || entry.contents.isDestroyed()) continue;
          try {
            applyVisible(entry, false);
            target.contentView.addChildView(entry.view);
            entry.window = target;
          } catch (error) {
            log(`browser pane: could not keep a pane without its window: ${error?.message ?? error}`);
          }
        }
      }
    },
  };
}
