import { fileURLToPath } from "node:url";
import nativeText from "./native-text.cjs";
import skinOverlay from "./skin-overlay.cjs";

const { DEFAULT_SKIN, isKnownSkin, skinIsLight } = skinOverlay;
const BRAND_NAME = "Lantera";
const attribute = (value) => String(value).replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");

const LANTERA_MARK_SVG = `<svg class="brand-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><circle cx="12" cy="12" r="9.2" stroke-width="2.05"/><circle cx="12.75" cy="11.25" r="5.8" stroke-width="1.75" stroke-opacity="0.78"/><circle cx="13.5" cy="10.5" r="2.9" stroke-width="1.45" stroke-opacity="0.58"/><circle cx="14.1" cy="9.9" r="1.1" fill="currentColor" stroke="none"/></svg>`;
const LANTERA_WORDMARK_SVG = `<svg class="brand-wordmark" viewBox="10.4 8.4 123.2 17.2" fill="none" stroke="currentColor" stroke-width="2.05" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M 12 10 L 12 24 L 21 24"/><path d="M 28 24 L 34 10 L 40 24 M 32 19.6 L 36 19.6"/><path d="M 48 24 L 48 10 L 58 24 L 58 10"/><path d="M 65 10 L 77 10 M 71 10 L 71 24"/><path d="M 84 10 L 94 10 M 84 17 L 92.2 17 M 84 24 L 94 24"/><path d="M 102 10 L 102 24 M 105.6 10 L 108.5 10 A 3.5 3.5 0 0 1 108.5 17 L 105.6 17 M 108 17 L 112.5 24"/><path d="M 120 24 L 126 10 L 132 24 M 124 19.6 L 128 19.6"/></svg>`;

export function startupScreenHtml(_iconPath, { t = nativeText.englishText.t, lang = "en", skin = DEFAULT_SKIN, updatedTo = null } = {}) {
  const appName = attribute(t("native.appName"));
  const opening = attribute(updatedTo ? t("native.splash.updatedOpening", { version: `v${updatedTo}` }) : t("native.splash.openingWorkspace"));
  const badgeHtml = updatedTo ? `<div class="updated-pill"><span class="updated-dot" aria-hidden="true"></span><span>${attribute(`v${updatedTo}`)}</span></div>` : "";
  const resolvedSkin = typeof skin === "string" && isKnownSkin(skin) ? skin : DEFAULT_SKIN;
  const colorScheme = skinIsLight(resolvedSkin) ? "light" : "dark";
  return `<!doctype html><html lang="${attribute(lang)}" data-skin="${resolvedSkin}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="${colorScheme}"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'"><title>${appName}</title><style>
  :root{--surface:radial-gradient(ellipse 84% 72% at 50% 16%,#ffffff 0%,#fdfdfc 56%,#f5f4f2 100%);--edge:rgba(11,11,12,.08);--sheen:inset 0 1px 0 rgba(255,255,255,.92);--ink:#0b0b0c;--ink-secondary:#5c5853;--ink-tertiary:#66625c;--control-hover:rgba(11,11,12,.06);--control-active:rgba(11,11,12,.09);--focus:#45423e;--spinner-track:rgba(11,11,12,.12);--spinner-head:#0b0b0c;--pill-bg:rgba(11,11,12,.05);--emerald:#22b573}
  :root[data-skin="midnight"]{--surface:radial-gradient(ellipse 84% 72% at 50% 16%,#1f2023 0%,#141416 56%,#101012 100%);--edge:rgba(255,255,255,.09);--sheen:inset 0 1px 0 rgba(255,255,255,.06);--ink:#f5f5f5;--ink-secondary:rgba(245,245,245,.66);--ink-tertiary:rgba(245,245,245,.52);--control-hover:rgba(245,245,245,.08);--control-active:rgba(245,245,245,.12);--focus:#459ffe;--spinner-track:rgba(245,245,245,.15);--spinner-head:#f5f5f5;--pill-bg:rgba(245,245,245,.08);--emerald:#38d591}
  *{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;overflow:hidden;font-family:"Segoe UI",-apple-system,BlinkMacSystemFont,"PingFang SC","HarmonyOS Sans SC","Microsoft YaHei UI","Microsoft YaHei",system-ui,sans-serif;color:var(--ink);background:transparent;-webkit-font-smoothing:antialiased}
  main{height:100%;position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px 32px 28px;border:1px solid var(--edge);border-radius:20px;background:var(--surface);box-shadow:var(--sheen);-webkit-app-region:drag}
  .brand{display:flex;align-items:center;justify-content:center;gap:13px;margin:0 0 22px;color:var(--ink);user-select:none;animation:enter 280ms cubic-bezier(.22,1,.36,1) both}
  .brand-mark{width:34px;height:34px;flex:none;animation:mark-breathe 3.6s ease-in-out infinite}
  .brand-wordmark{height:28px;width:auto;flex:none}
  .updated-pill{display:inline-flex;align-items:center;gap:6px;margin:0 0 14px;padding:3px 10px;border-radius:999px;background:var(--pill-bg);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px;font-weight:500;color:var(--ink);user-select:none;animation:enter 320ms cubic-bezier(.22,1,.36,1) 60ms both}
  .updated-dot{width:6px;height:6px;border-radius:999px;background:var(--emerald);box-shadow:0 0 0 3px color-mix(in srgb,var(--emerald) 24%,transparent)}
  .status{display:inline-flex;align-items:center;gap:8px;max-width:100%;color:var(--ink-secondary);font-size:13px;font-weight:450;line-height:18px;letter-spacing:.01em;user-select:none;animation:enter 280ms cubic-bezier(.22,1,.36,1) 40ms both}
  .spinner{width:13px;height:13px;flex:none;border-radius:50%;border:1.5px solid var(--spinner-track);border-top-color:var(--spinner-head);animation:spin .85s linear infinite}
  button{position:absolute;right:14px;top:14px;width:28px;height:28px;display:grid;place-items:center;padding:0;color:var(--ink-tertiary);border:0;border-radius:8px;background:transparent;cursor:pointer;-webkit-app-region:no-drag;transition:color 120ms ease,background-color 120ms ease}
  button:hover{color:var(--ink);background:var(--control-hover)}button:active{color:var(--ink);background:var(--control-active)}button:focus-visible{outline:2px solid var(--focus);outline-offset:2px}button svg{pointer-events:none}
  @keyframes spin{to{transform:rotate(360deg)}}@keyframes enter{from{opacity:0;transform:translateY(4px) scale(.97)}to{opacity:1;transform:none}}@keyframes mark-breathe{0%,100%{transform:scale(1)}50%{transform:scale(1.045)}}@media(prefers-reduced-motion:reduce){.brand,.brand-mark,.updated-pill,.status{animation:none}.spinner{animation:none;border-color:var(--spinner-head)}button{transition:none}}
  </style></head><body><main><button type="button" aria-label="${attribute(t("native.common.close"))}" onclick="window.startupScreen.close()"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button><h1 class="brand" aria-label="${BRAND_NAME}">${LANTERA_MARK_SVG}${LANTERA_WORDMARK_SVG}</h1>${badgeHtml}<div class="status" role="status" aria-live="polite"><span class="spinner" aria-hidden="true"></span>${opening}</div></main></body></html>`;
}

export function createStartupScreen({
  BrowserWindow, iconPath, platform = process.platform, isQuitting, onQuit,
  onHide, isHidden = () => false, onShow, onFinished, onReveal, t = nativeText.englishText.t, lang, skin = DEFAULT_SKIN, updatedTo = null,
}) {
  let disposed = false, revealed = false, fallback, resolveReady;
  const ready = new Promise(resolve => { resolveReady = resolve; });
  const splash = new BrowserWindow({
    width: 440, height: 300, resizable: false, maximizable: false,
    fullscreenable: false, frame: false, transparent: true,
    backgroundColor: "#00000000", show: false, icon: iconPath,
    title: t("native.appName"), autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true, sandbox: true, nodeIntegration: false,
      preload: fileURLToPath(new URL("./startup-screen-preload.cjs", import.meta.url)),
    },
  });
  splash.setMenu(null);
  if (platform === "win32" && iconPath && typeof splash.setIcon === "function") {
    try { splash.setIcon(iconPath); } catch {}
  }
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clearTimeout(fallback);
    resolveReady();
    if (!splash.isDestroyed()) splash.destroy();
    onFinished?.();
  };
  splash.on("close", event => {
    if (disposed || isQuitting()) return;
    event.preventDefault();
    if (platform === "win32" && onHide) onHide(splash);
    else onQuit();
  });
  // Renderer window.close() bypasses BrowserWindow's cancellable close path, so the page asks for the native one.
  splash.webContents.on("ipc-message", (_event, channel) => {
    if (channel === "startup-screen:close" && !disposed) splash.close();
  });
  let shown = false;
  const showSplash = () => {
    if (shown || disposed || isQuitting()) return;
    shown = true; splash.show(); resolveReady();
  };
  splash.once("ready-to-show", showSplash);
  // Some Wayland compositors (COSMIC) never paint a hidden window, so ready-to-show never comes.
  splash.webContents.once("did-finish-load", () => {
    const grace = setTimeout(showSplash, 500);
    grace.unref?.();
  });
  splash.on("show", () => onShow?.(splash));
  splash.once("closed", resolveReady);
  // The splash stays until the main window replaces it: as the only window, destroying it would quit the app.
  splash.webContents.once("render-process-gone", resolveReady);
  let said = null;
  const say = () => {
    if (said === null || disposed || splash.isDestroyed()) return;
    void splash.webContents.executeJavaScript(`(() => { const line = document.querySelector('.status'); if (line?.lastChild) line.lastChild.textContent = ${JSON.stringify(said)}; })()`).catch(() => {});
  };
  splash.webContents.on("did-finish-load", say);
  const startupFallback = setTimeout(resolveReady, 10_000);
  startupFallback.unref?.();
  void splash.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(startupScreenHtml(iconPath, { t, lang, skin, updatedTo })))
    .catch(resolveReady);
  const attach = (win, { maximized = false } = {}) => {
    const reveal = (via) => {
      if (revealed || win.isDestroyed() || isQuitting()) return;
      revealed = true;
      onReveal?.(isHidden() ? "hidden" : via);
      const minimized = !splash.isDestroyed() && splash.isMinimized();
      if (isHidden()) {
        win.setSkipTaskbar(true);
        win.hide();
        if (maximized) win.once("show", () => win.maximize());
      } else {
        if (maximized) win.maximize();
        if (minimized) { win.showInactive(); win.minimize(); }
        else { win.show(); win.focus(); }
      }
      dispose();
    };
    win.webContents.on("did-finish-load", () => {
      if (revealed || win.isDestroyed() || isQuitting()) return;
      void win.webContents.executeJavaScript(`new Promise(resolve => {
        const root = document.getElementById('root');
        if (!root || root.childElementCount) { resolve(); return; }
        const observer = new MutationObserver(() => {
          if (root.childElementCount) { observer.disconnect(); resolve(); }
        });
        observer.observe(root, { childList: true });
      })`).then(() => reveal("painted"), () => reveal("shown"));
    });
    win.webContents.once("render-process-gone", () => reveal("crashed"));
    win.once("show", () => { if (!revealed) { revealed = true; onReveal?.("shown"); dispose(); } });
    win.once("closed", dispose);
    fallback = setTimeout(() => reveal("timeout"), 10_000);
    fallback.unref?.();
  };
  /** The line under the name, in place of "Opening your workspace…". */
  const status = (text) => { said = String(text); say(); };
  return { ready, attach, dispose, status, window: splash };
}
