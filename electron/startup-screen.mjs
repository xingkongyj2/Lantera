import { fileURLToPath } from "node:url";
import nativeText from "./native-text.cjs";
import skinOverlay from "./skin-overlay.cjs";

const { DEFAULT_SKIN, isKnownSkin, skinIsLight } = skinOverlay;
const BRAND_NAME = "Lantera";
const attribute = (value) => String(value).replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");

const HORIZON_BACKDROP_SVG = `<svg class="backdrop-svg" viewBox="0 0 440 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <defs>
    <radialGradient id="sp-aura" cx="50%" cy="22%" r="60%">
      <stop offset="0%" stop-color="var(--aura-core)" stop-opacity="var(--aura-a1)"/>
      <stop offset="48%" stop-color="var(--aura-mid)" stop-opacity="var(--aura-a2)"/>
      <stop offset="100%" stop-color="var(--aura-mid)" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="sp-dome" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="var(--dome-tint)" stop-opacity="var(--dome-a)"/>
      <stop offset="100%" stop-color="var(--dome-tint)" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="sp-arc" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="var(--arc-ink)" stop-opacity="0"/>
      <stop offset="22%" stop-color="var(--arc-ink)" stop-opacity="var(--arc-a1)"/>
      <stop offset="50%" stop-color="var(--arc-ink)" stop-opacity="var(--arc-a2)"/>
      <stop offset="78%" stop-color="var(--arc-ink)" stop-opacity="var(--arc-a1)"/>
      <stop offset="100%" stop-color="var(--arc-ink)" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="sp-arc-inner" x1="0.14" y1="0" x2="0.86" y2="0">
      <stop offset="0%" stop-color="var(--arc-ink)" stop-opacity="0"/>
      <stop offset="50%" stop-color="var(--arc-ink)" stop-opacity="var(--arc-inner-a)"/>
      <stop offset="100%" stop-color="var(--arc-ink)" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="sp-glint" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="var(--glint-ink)" stop-opacity="0"/>
      <stop offset="50%" stop-color="var(--glint-ink)" stop-opacity="var(--glint-a)"/>
      <stop offset="100%" stop-color="var(--glint-ink)" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect class="backdrop-aura" width="440" height="300" fill="url(#sp-aura)"/>
  <path d="M -20 132 A 340 340 0 0 1 460 132 L 460 320 L -20 320 Z" fill="url(#sp-dome)"/>
  <path d="M 16 116 A 340 340 0 0 1 424 116" fill="none" stroke="url(#sp-arc)" stroke-width="1"/>
  <path d="M 48 122 A 326 326 0 0 1 392 122" fill="none" stroke="url(#sp-arc-inner)" stroke-width="0.75"/>
  <path class="arc-glint" d="M 16 116 A 340 340 0 0 1 424 116" fill="none" stroke="url(#sp-glint)" stroke-width="1.6" stroke-linecap="round" pathLength="100"/>
</svg>`;

const LANTERA_MARK_SVG = `<svg class="brand-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
  <circle class="mark-ring mark-r1" cx="12" cy="12" r="9.2" stroke-width="1.95" pathLength="100"/>
  <circle class="mark-ring mark-r2" cx="12.75" cy="11.25" r="5.8" stroke-width="1.65" stroke-opacity="0.78" pathLength="100"/>
  <circle class="mark-ring mark-r3" cx="13.5" cy="10.5" r="2.9" stroke-width="1.4" stroke-opacity="0.58" pathLength="100"/>
  <circle class="mark-core" cx="14.1" cy="9.9" r="1.15" fill="currentColor" stroke="none"/>
</svg>`;

const LANTERA_WORDMARK_SVG = `<svg class="brand-wordmark" viewBox="10.4 8.4 123.2 17.2" fill="none" stroke="currentColor" stroke-width="2.05" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M 12 10 L 12 24 L 21 24"/><path d="M 28 24 L 34 10 L 40 24 M 32 19.6 L 36 19.6"/><path d="M 48 24 L 48 10 L 58 24 L 58 10"/><path d="M 65 10 L 77 10 M 71 10 L 71 24"/><path d="M 84 10 L 94 10 M 84 17 L 92.2 17 M 84 24 L 94 24"/><path d="M 102 10 L 102 24 M 105.6 10 L 108.5 10 A 3.5 3.5 0 0 1 108.5 17 L 105.6 17 M 108 17 L 112.5 24"/><path d="M 120 24 L 126 10 L 132 24 M 124 19.6 L 128 19.6"/></svg>`;

export function startupScreenHtml(_iconPath, { t = nativeText.englishText.t, lang = "en", skin = DEFAULT_SKIN, updatedTo = null } = {}) {
  const appName = attribute(t("native.appName"));
  const loadingAria = attribute(updatedTo ? t("native.splash.updatedOpening", { version: `v${updatedTo}` }) : t("native.splash.openingWorkspace"));
  const badgeHtml = updatedTo ? `<div class="updated-pill"><span class="updated-dot" aria-hidden="true"></span><span>${attribute(`v${updatedTo}`)}</span></div>` : "";
  const resolvedSkin = typeof skin === "string" && isKnownSkin(skin) ? skin : DEFAULT_SKIN;
  const colorScheme = skinIsLight(resolvedSkin) ? "light" : "dark";
  return `<!doctype html><html lang="${attribute(lang)}" data-skin="${resolvedSkin}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="${colorScheme}"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'"><title>${appName}</title><style>
  :root{
    --surface:linear-gradient(180deg,#ffffff 0%,#fdfdfc 52%,#f6f5f2 100%);
    --edge:rgba(11,11,12,.08);
    --sheen:inset 0 1px 0 rgba(255,255,255,.95),inset 0 -1px 0 rgba(11,11,12,.03);
    --ink:#0b0b0c;
    --ink-secondary:#5c5853;
    --ink-tertiary:#7a756d;
    --control-hover:rgba(11,11,12,.06);
    --control-active:rgba(11,11,12,.1);
    --focus:#45423e;
    --pill-bg:rgba(11,11,12,.045);
    --emerald:#22b573;
    --aura-core:#e4d3bc;
    --aura-mid:#ddd2c4;
    --aura-a1:.36;
    --aura-a2:.12;
    --dome-tint:#9e9282;
    --dome-a:.05;
    --arc-ink:#1e1a16;
    --arc-a1:.07;
    --arc-a2:.16;
    --arc-inner-a:.055;
    --glint-ink:#5a4a38;
    --glint-a:.42;
    --loader-track:rgba(11,11,12,.08);
    --loader-bar:linear-gradient(90deg,transparent 0%,rgba(11,11,12,.22) 22%,rgba(11,11,12,.86) 50%,rgba(11,11,12,.22) 78%,transparent 100%);
    --loader-glow:rgba(11,11,12,.12);
    --emblem-bg:rgba(255,255,255,.82);
    --emblem-ring:rgba(11,11,12,.07);
    --emblem-shadow:0 1px 2px rgba(11,11,12,.04),0 10px 26px -8px rgba(45,38,30,.14);
  }
  :root[data-skin="midnight"]{
    --surface:linear-gradient(180deg,#1a1b1e 0%,#131315 55%,#0e0e10 100%);
    --edge:rgba(255,255,255,.09);
    --sheen:inset 0 1px 0 rgba(255,255,255,.08),inset 0 -1px 0 rgba(0,0,0,.4);
    --ink:#f5f5f5;
    --ink-secondary:rgba(245,245,245,.66);
    --ink-tertiary:rgba(245,245,245,.46);
    --control-hover:rgba(245,245,245,.08);
    --control-active:rgba(245,245,245,.13);
    --focus:#459ffe;
    --pill-bg:rgba(245,245,245,.08);
    --emerald:#38d591;
    --aura-core:#d6e2f8;
    --aura-mid:#9fb4d8;
    --aura-a1:.12;
    --aura-a2:.04;
    --dome-tint:#ffffff;
    --dome-a:.03;
    --arc-ink:#f5f5f5;
    --arc-a1:.1;
    --arc-a2:.22;
    --arc-inner-a:.07;
    --glint-ink:#ffffff;
    --glint-a:.58;
    --loader-track:rgba(245,245,245,.1);
    --loader-bar:linear-gradient(90deg,transparent 0%,rgba(245,245,245,.28) 22%,rgba(245,245,245,.92) 50%,rgba(245,245,245,.28) 78%,transparent 100%);
    --loader-glow:rgba(220,232,255,.26);
    --emblem-bg:rgba(28,29,33,.82);
    --emblem-ring:rgba(255,255,255,.1);
    --emblem-shadow:0 2px 6px rgba(0,0,0,.35),0 14px 32px -10px rgba(0,0,0,.65);
  }
  *{box-sizing:border-box}
  html,body{margin:0;width:100%;height:100%;overflow:hidden;font-family:"Segoe UI",-apple-system,BlinkMacSystemFont,"PingFang SC","HarmonyOS Sans SC","Microsoft YaHei UI","Microsoft YaHei",system-ui,sans-serif;color:var(--ink);background:transparent;-webkit-font-smoothing:antialiased}
  main{height:100%;position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:28px 32px 26px;border:1px solid var(--edge);border-radius:22px;background:var(--surface);box-shadow:var(--sheen);overflow:hidden;-webkit-app-region:drag}
  .backdrop-svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:0}
  .backdrop-aura{animation:aura-breathe 5.6s ease-in-out infinite}
  .arc-glint{stroke-dasharray:18 120;stroke-dashoffset:118;animation:glint-glide 4.4s cubic-bezier(.45,.05,.55,.95) infinite}
  .stage{position:relative;z-index:1;display:flex;flex-direction:column;align-items:center;user-select:none}
  .brand{display:flex;flex-direction:column;align-items:center;gap:16px;margin:0;color:var(--ink)}
  .emblem{width:64px;height:64px;border-radius:20px;display:grid;place-items:center;background:var(--emblem-bg);box-shadow:inset 0 0 0 1px var(--emblem-ring),var(--emblem-shadow);animation:emblem-in 520ms cubic-bezier(.22,1,.36,1) both}
  .brand-mark{width:36px;height:36px;display:block}
  .mark-ring{transform-box:fill-box;transform-origin:center}
  .mark-r1{stroke-dasharray:100;animation:ring-draw 780ms cubic-bezier(.22,1,.36,1) both,ring-pulse 3.2s ease-in-out 900ms infinite}
  .mark-r2{stroke-dasharray:100;animation:ring-draw 740ms cubic-bezier(.22,1,.36,1) 90ms both,ring-pulse 3.2s ease-in-out 1080ms infinite}
  .mark-r3{stroke-dasharray:100;animation:ring-draw 700ms cubic-bezier(.22,1,.36,1) 180ms both,ring-pulse 3.2s ease-in-out 1260ms infinite}
  .mark-core{transform-box:fill-box;transform-origin:center;animation:core-in 420ms cubic-bezier(.22,1,.36,1) 260ms both,core-pulse 3.2s ease-in-out 1400ms infinite}
  .brand-wordmark{height:21px;width:auto;display:block;animation:wordmark-in 520ms cubic-bezier(.22,1,.36,1) 110ms both}
  .updated-pill{display:inline-flex;align-items:center;gap:6px;margin-top:14px;padding:3px 10px;border-radius:999px;background:var(--pill-bg);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px;font-weight:500;letter-spacing:.02em;color:var(--ink-secondary);animation:wordmark-in 420ms cubic-bezier(.22,1,.36,1) 160ms both}
  .updated-dot{width:6px;height:6px;border-radius:999px;background:var(--emerald);box-shadow:0 0 0 3px color-mix(in srgb,var(--emerald) 24%,transparent)}
  .loader{position:relative;margin-top:26px;width:112px;height:2.5px;border-radius:999px;background:var(--loader-track);overflow:hidden;animation:wordmark-in 460ms cubic-bezier(.22,1,.36,1) 190ms both}
  .loader-bar{position:absolute;inset-block:0;left:0;width:58%;border-radius:999px;background:var(--loader-bar);box-shadow:0 0 10px var(--loader-glow);animation:loader-glide 1.85s cubic-bezier(.65,0,.35,1) infinite}
  .status{margin-top:12px;min-height:16px;max-width:340px;text-align:center;color:var(--ink-tertiary);font-size:12px;font-weight:450;line-height:16px;letter-spacing:.02em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;opacity:1;transition:opacity 180ms ease}
  .status:empty{margin-top:0;min-height:0;opacity:0}
  button{position:absolute;right:14px;top:14px;z-index:2;width:28px;height:28px;display:grid;place-items:center;padding:0;color:var(--ink-tertiary);border:0;border-radius:999px;background:transparent;cursor:pointer;-webkit-app-region:no-drag;transition:color 120ms ease,background-color 120ms ease}
  button:hover{color:var(--ink);background:var(--control-hover)}
  button:active{color:var(--ink);background:var(--control-active)}
  button:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
  button svg{pointer-events:none}
  @keyframes emblem-in{from{opacity:0;transform:translateY(6px) scale(.94)}to{opacity:1;transform:none}}
  @keyframes wordmark-in{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:none}}
  @keyframes ring-draw{from{stroke-dashoffset:100;opacity:.15}to{stroke-dashoffset:0;opacity:1}}
  @keyframes ring-pulse{0%,100%{transform:scale(1);opacity:1}50%{transform:scale(1.028);opacity:.68}}
  @keyframes core-in{from{opacity:0;transform:scale(.4)}to{opacity:1;transform:scale(1)}}
  @keyframes core-pulse{0%,100%{transform:scale(1);opacity:1}50%{transform:scale(1.22);opacity:.72}}
  @keyframes aura-breathe{0%,100%{opacity:.78}50%{opacity:1}}
  @keyframes glint-glide{0%{stroke-dashoffset:118;opacity:0}14%{opacity:1}86%{opacity:1}100%{stroke-dashoffset:-22;opacity:0}}
  @keyframes loader-glide{0%{transform:translateX(-115%)}100%{transform:translateX(215%)}}
  @media(prefers-reduced-motion:reduce){
    .backdrop-aura,.arc-glint,.emblem,.brand-wordmark,.updated-pill,.loader,.loader-bar,.mark-r1,.mark-r2,.mark-r3,.mark-core{animation:none}
    .arc-glint{opacity:0}
    .loader-bar{left:21%;width:58%;transform:none}
    button,.status{transition:none}
  }
  </style></head><body><main>${HORIZON_BACKDROP_SVG}<button type="button" aria-label="${attribute(t("native.common.close"))}" onclick="window.startupScreen.close()"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button><div class="stage"><h1 class="brand" aria-label="${BRAND_NAME}"><span class="emblem">${LANTERA_MARK_SVG}</span>${LANTERA_WORDMARK_SVG}</h1>${badgeHtml}<div class="loader" role="progressbar" aria-label="${loadingAria}"><span class="loader-bar" aria-hidden="true"></span></div><div class="status" role="status" aria-live="polite"></div></div></main></body></html>`;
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
    void splash.webContents.executeJavaScript(`(() => { const line = document.querySelector('.status'); if (line) line.textContent = ${JSON.stringify(said)}; })()`).catch(() => {});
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
  /** Optional status line under the loader when startup waits on a specific host action. */
  const status = (text) => { said = String(text); say(); };
  return { ready, attach, dispose, status, window: splash };
}
