// Sibling transparent WebContentsView stacked above the native browser pane: renders the full-area
// view-only input shield and optional AI particle/edge-glow layer (blocking all user clicks/scroll/context-menu
// until the person explicitly takes control), or a compact bottom-center floating pill once the person holds control.

export const BROWSER_OVERLAY_PATH = "/browser-overlay";

const PILL_BOX_WIDTH = 340;
const PILL_BOX_HEIGHT = 64;
const PILL_BOX_BOTTOM_INSET = 4;

const EMPTY_STATE = Object.freeze({
  active: false,
  blockInput: false,
  showParticles: false,
  showBanner: false,
  variant: "ai",
  title: "",
  subtitle: "",
  stopLabel: "",
  stopDisabled: false,
});

function normalizeState(raw) {
  if (!raw || typeof raw !== "object" || raw.active !== true) return EMPTY_STATE;
  const blockInput = raw.blockInput === true;
  const showParticles = raw.showParticles !== false;
  const showBanner = raw.showBanner !== false;
  if (!blockInput && !showParticles && !showBanner) return EMPTY_STATE;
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

function sameState(a, b) {
  return a.active === b.active
    && a.blockInput === b.blockInput
    && a.showParticles === b.showParticles
    && a.showBanner === b.showBanner
    && a.variant === b.variant
    && a.title === b.title
    && a.subtitle === b.subtitle
    && a.stopLabel === b.stopLabel
    && a.stopDisabled === b.stopDisabled;
}

/** Bounds of the compact bottom-center pill view so user clicks pass straight through to the native page around it. */
export function pillOverlayBounds(bounds) {
  if (!bounds || !(bounds.width > 0) || !(bounds.height > 0)) return null;
  const width = Math.min(Math.max(bounds.width - 16, 1), PILL_BOX_WIDTH);
  const height = Math.min(bounds.height, PILL_BOX_HEIGHT);
  const x = bounds.x + Math.round((bounds.width - width) / 2);
  const y = bounds.y + Math.max(0, bounds.height - height - PILL_BOX_BOTTOM_INSET);
  return { x, y, width, height };
}

function sameBounds(a, b) {
  return Boolean(a && b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height);
}

/**
 * `createView(options)`: a WebContentsView.
 * `preload`: path to `browser-overlay-preload.cjs`.
 * `url()`: the local server's `/browser-overlay` URL, or null when unavailable.
 */
export function createBrowserPaneOverlay({ createView, preload, url, log = () => {} }) {
  let view = null;
  let hostWindow = null;
  let attached = false;
  let loaded = false;
  let currentUrl = null;
  let state = EMPTY_STATE;
  let wantVisible = false;
  let viewVisible = false;
  let lastBounds = null;
  let lastRadius = null;

  const pushState = () => {
    if (!view || !loaded || view.webContents.isDestroyed()) return;
    try {
      view.webContents.send("browser-overlay:state", state);
    } catch {}
  };

  const setViewVisible = (target, next) => {
    if (viewVisible === next) return;
    viewVisible = next;
    try { target.setVisible?.(next); } catch {}
  };

  const ensureTopmost = (win, activeView) => {
    const children = win.contentView.children;
    const isTop = Array.isArray(children) ? children.at(-1) === activeView : false;
    if (attached && hostWindow === win && isTop) return;
    if (attached && hostWindow === win && Array.isArray(children) && children.includes(activeView)) {
      try { win.contentView.removeChildView(activeView); } catch {}
    }
    win.contentView.addChildView(activeView);
    hostWindow = win;
    attached = true;
  };

  const ensureView = () => {
    const targetUrl = typeof url === "function" ? url() : null;
    if (!targetUrl) return null;
    if (view && !view.webContents.isDestroyed()) {
      if (currentUrl !== targetUrl) {
        currentUrl = targetUrl;
        loaded = false;
        setViewVisible(view, false);
        void view.webContents.loadURL(targetUrl).catch((error) => log(`browser overlay: ${error?.message ?? error}`));
      }
      return view;
    }
    view = createView({
      webPreferences: {
        preload,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
      },
    });
    view.setBackgroundColor?.("#00000000");
    try { view.setVisible?.(false); } catch {}
    viewVisible = false;
    lastBounds = null;
    lastRadius = null;
    loaded = false;
    currentUrl = targetUrl;
    const contents = view.webContents;
    contents.setWindowOpenHandler?.(() => ({ action: "deny" }));
    contents.on("context-menu", (event) => {
      event?.preventDefault?.();
    });
    // Return keyboard focus to the host window after a blocked click lands on the shield so app shortcuts (e.g. Escape) keep working.
    contents.on("input-event", (_event, input) => {
      if (input?.type !== "mouseUp" || !state.blockInput) return;
      queueMicrotask(() => {
        if (!state.blockInput || !hostWindow || hostWindow.isDestroyed?.()) return;
        try {
          if (!hostWindow.webContents?.isDestroyed?.()) hostWindow.webContents?.focus?.();
        } catch {}
      });
    });
    contents.on("dom-ready", () => {
      if (loaded) pushState();
    });
    contents.on("did-finish-load", () => {
      loaded = true;
      pushState();
      if (wantVisible && view && !view.webContents.isDestroyed() && attached && hostWindow && !hostWindow.isDestroyed()) {
        ensureTopmost(hostWindow, view);
        setViewVisible(view, true);
      }
    });
    contents.on("render-process-gone", () => {
      loaded = false;
      if (view) setViewVisible(view, false);
      if (currentUrl) void contents.loadURL(currentUrl).catch(() => {});
    });
    void contents.loadURL(targetUrl).catch((error) => log(`browser overlay: ${error?.message ?? error}`));
    return view;
  };

  const detach = () => {
    wantVisible = false;
    if (!view) return;
    setViewVisible(view, false);
    if (attached && hostWindow && !hostWindow.isDestroyed()) {
      try { hostWindow.contentView.removeChildView(view); } catch {}
    }
    attached = false;
    hostWindow = null;
    lastBounds = null;
    lastRadius = null;
  };

  return {
    owns(event) {
      return Boolean(view && !view.webContents.isDestroyed() && event?.sender === view.webContents);
    },

    warm() {
      ensureView();
    },

    sync({ window: win, bounds, visible, borderRadius = 0, overlay = null }) {
      const nextState = normalizeState(overlay);
      const shouldShow = Boolean(visible && nextState.active && bounds && win && !win.isDestroyed());
      const changed = !sameState(state, nextState);
      state = nextState;

      if (!shouldShow) {
        if (changed) pushState();
        detach();
        return;
      }

      const activeView = ensureView();
      if (!activeView) {
        detach();
        return;
      }
      if (hostWindow && hostWindow !== win && !hostWindow.isDestroyed()) {
        try { hostWindow.contentView.removeChildView(activeView); } catch {}
        attached = false;
        lastBounds = null;
        lastRadius = null;
      }
      const pillOnly = !nextState.blockInput && !nextState.showParticles && nextState.showBanner;
      const targetBounds = pillOnly ? pillOverlayBounds(bounds) : bounds;
      if (!targetBounds) {
        detach();
        return;
      }
      wantVisible = true;
      const nextRadius = pillOnly ? 0 : Math.max(0, Math.round(borderRadius));
      if (lastRadius !== nextRadius) {
        lastRadius = nextRadius;
        activeView.setBorderRadius?.(nextRadius);
      }
      if (!sameBounds(lastBounds, targetBounds)) {
        lastBounds = { ...targetBounds };
        activeView.setBounds(targetBounds);
      }
      // Re-add only when not already topmost in contentView z-order; detaching/re-adding on every sync flickers on Windows.
      ensureTopmost(win, activeView);
      if (changed) pushState();
      // Reveal only after the transparent overlay document finished loading to prevent an initial opaque flash on Windows.
      if (loaded) setViewVisible(activeView, true);
    },

    hide() {
      state = EMPTY_STATE;
      pushState();
      detach();
    },

    destroy() {
      const target = view;
      state = EMPTY_STATE;
      detach();
      view = null;
      loaded = false;
      currentUrl = null;
      if (!target) return;
      try {
        if (!target.webContents.isDestroyed()) target.webContents.close({ waitForBeforeUnload: false });
      } catch {}
    },
  };
}
