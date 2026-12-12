import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AlertTriangle, Download, Hand, Loader2, LockKeyhole, Moon, RefreshCw, X } from "lucide-react";
import { BrowserWindowIcon } from "./PlaceIcons";
import { browserUnavailableReason } from "@/lib/feature-flags";
import { t } from "@/lib/i18n";
import { usePageVisible } from "@/lib/page-visible";
import { isRealBrowserPageUrl } from "@/lib/place";
import { browserConversationActive } from "@/lib/room-threads";
import type { ExternalBrowserProbe, ExternalProfileImportResult } from "@/state/config-status";
import { api, useStore, type Bot, type ConfigStatus } from "@/state/store";
import { isNewChatThread } from "@/state/new-chat";
import { BrowserProfilesManager } from "./BrowserProfilesManager";
import { AiControlEffect } from "./browser/ai-control-effect";
import { BrowserControlPill, ChromeRow, type BrowserNav, type BrowserTab } from "./browser/ChromeRow";
import { ExtensionsMenu, extensionsOf, type BrowserExtension } from "./browser/ExtensionsMenu";
import { MoreMenu } from "./browser/MoreMenu";
import { PasskeyNotice } from "./browser/PasskeyNotice";
import { StreamSurface, type StreamSurfaceHandle, type SurfaceConnect } from "./browser/StreamSurface";
import { TuanziEmptyScene } from "./tuanzi/TuanziEmptyScenes";
import { usePaneHold } from "./viewer-pill-host";
import { createBrowserControl, startsInteraction, streamTransport, type BrowserControl, type BrowserTakeStatus } from "@/lib/browser-control";
import { resolveAddressBarInput } from "@/lib/browser-address";
import { closeBrowserPictureInPicture, openBrowserPictureInPicture, supportsBrowserPictureInPicture, useBrowserPictureInPicture } from "@/lib/browser-pip";
import { browserStreamAccess, createPreviewStreamClient, type PreviewStreamClient, type PreviewStreamControl, type PreviewStreamInput, type PreviewViewportSetting } from "@/lib/browser-stream-client";
import { browserPaneSnapshotKey, clearBrowserPaneSnapshot, getBrowserPosterSnapshot, paintBrowserPoster, recordBrowserDataUrlSnapshot } from "@/lib/browser-pane-snapshot";
import { createLiveStreamClient, type LiveResume, type LiveStreamClient } from "@/lib/browser-stream-v1";
import { BROWSER_HELD_ELSEWHERE } from "../../shared/browser-held";
import { passkeyWallAt } from "../../shared/passkey-wall";
import { followBounds } from "@/lib/follow-bounds";
import { useNativeViewObscured } from "@/lib/native-view-obscured";
import { CookieImportDialog, cookieImportAvailable, siteOfAddress } from "./browser/cookie-import";

const BrowserDesktop = lazy(() => import("./browser/BrowserDesktop").then((module) => ({ default: module.BrowserDesktop })));

const button = "rounded-full p-1.5 text-ink-tertiary transition-colors hover:bg-ink/[0.06] hover:text-ink disabled:opacity-40 disabled:cursor-not-allowed";
const TAKE_TRIES = 3;
const TAKE_RETRY_MS = 800;
const NO_NAV: BrowserNav = { url: "", loading: false, canGoBack: false, canGoForward: false };
const BLANK_CONTROL: PreviewStreamControl = { canOperate: true, controller: "unclaimed", generation: 0, owned: false, dialog: null };
type PendingBlankAction = { kind: "take" } | { kind: "navigate"; url: string } | { kind: "tabNew" };
type PendingWakeAction =
  | { kind: "take" }
  | { kind: "navigate"; url: string }
  | { kind: "history"; delta: -1 | 1 }
  | { kind: "reload" }
  | { kind: "tabSelect"; tabId: string }
  | { kind: "tabClose"; tabId: string }
  | { kind: "tabNew" };

/** `expand`: open the browser full size, as a handoff's Take over does. */
export type BrowserSignIn = { url: string; site: string; nonce: number; expand?: boolean };
/** A page to open in a new tab once the view is connected and awake: a published page's Open (usePageOpener). */
export type BrowserPage = { url: string; nonce: number };

function measureEdgeAlignedBounds(element: HTMLElement | null): { x: number; y: number; width: number; height: number } | null {
  const rect = element?.getBoundingClientRect();
  if (!rect || rect.width < 1 || rect.height < 1) return null;
  const x = Math.round(rect.left);
  const y = Math.round(rect.top);
  const right = Number.isFinite(rect.right) ? rect.right : rect.left + rect.width;
  const bottom = Number.isFinite(rect.bottom) ? rect.bottom : rect.top + rect.height;
  const width = Math.max(1, Math.round(right) - x);
  const height = Math.max(1, Math.round(bottom) - y);
  return { x, y, width, height };
}

function tabsOf(value: unknown): BrowserTab[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((tab) => tab && typeof tab === "object" && typeof tab.tabId === "string"
    ? [{ tabId: tab.tabId, title: typeof tab.title === "string" ? tab.title : "", url: typeof tab.url === "string" ? tab.url : "", active: tab.active === true }]
    : []);
}

/**
 * A bot's browser: the page fills the panel on either engine, streamed over the v2 WebSocket when the new engine runs
 * it, else over the v1 live view. Security: a new connection never replays old input. Only the server gives this view a
 * hold: one of the same person's, when none of their views uses it or when they take it over here.
 */
export function LiveBrowser({
  bot,
  signIn,
  page,
  active = true,
  onMaterializeNewChat,
}: {
  bot: Bot;
  signIn?: BrowserSignIn;
  page?: BrowserPage;
  /** False while its panel tab is hidden: its stream keeps running, its native pane does not. */
  active?: boolean;
  onMaterializeNewChat?: () => void;
}) {
  const { state, dispatch } = useStore();
  const [fallback, setFallback] = useState(false);
  const controlMode = state.config?.browserEngine?.mode ?? "built-in";
  const stream = state.config?.browserEngine?.engine === "chrome" && !fallback;
  const [noDesktop, setNoDesktop] = useState(false);
  const desktopView = stream && state.config?.browserEngine?.desktopView === true && !noDesktop;
  // The desktop app shows this browser natively over the page area; the stream underneath shows through any overlay.
  const silentSleep = Boolean(window.ogb?.browserPane);
  const paneMode = stream && state.config?.browserEngine?.pane === true && silentSleep;
  // The page shows as a remote desktop or a native pane, not from the stream's pictures: the stream's tab list, which comes
  // once the browser runs, ends the starting state rather than a first picture.
  const pageNotFromFrames = useRef(false);
  pageNotFromFrames.current = desktopView || paneMode;
  const [attempt, setAttempt] = useState(0);
  const [connected, setConnected] = useState(false);
  const [control, setControl] = useState<PreviewStreamControl | null>(null);
  const [tabs, setTabs] = useState<BrowserTab[]>([]);
  const [nav, setNav] = useState<BrowserNav>(NO_NAV);
  const [setting, setSetting] = useState<PreviewViewportSetting>({ mode: "fill" });
  const [zoom, setZoom] = useState(1);
  const [extensions, setExtensions] = useState<BrowserExtension[] | null>(null);
  const [takeStatus, setTakeStatus] = useState<BrowserTakeStatus>("");
  const [error, setError] = useState("");
  const [notReaching, setNotReaching] = useState(false);
  const [starting, setStarting] = useState(false);
  const [gone, setGone] = useState(false);
  const [asleep, setAsleep] = useState<"" | "asleep" | "waking">("");
  const [kept, setKept] = useState(false);
  const [releasingControl, setReleasingControl] = useState(false);
  const [showProfiles, setShowProfiles] = useState(false);
  const [showTyping, setShowTyping] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [masked, setMasked] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const [passkeyDismissed, setPasskeyDismissed] = useState("");
  const floating = useBrowserPictureInPicture();
  const pageVisible = usePageVisible();
  const panel = useRef<HTMLDivElement>(null);
  const pageArea = useRef<HTMLDivElement>(null);
  const address = useRef<HTMLInputElement>(null);
  const surface = useRef<StreamSurfaceHandle>(null);
  const profilesDialog = useRef<HTMLDialogElement>(null);
  const typingDialog = useRef<HTMLDialogElement>(null);
  const clientRef = useRef<PreviewStreamClient | null>(null);
  const controlRef = useRef<PreviewStreamControl | null>(null);
  const controlListeners = useRef(new Set<(control: PreviewStreamControl | null) => void>());
  const browserControl = useRef<BrowserControl | null>(null);
  // The v1 view this panel had for this bot and profile when its stream dropped: only its reconnect gets the hold back.
  const resume = useRef<LiveResume & { key: string }>({ key: "", viewer: "" });
  const keepNow = useRef(false);
  const signInHandled = useRef(0);
  const signInExpanded = useRef(0);
  const signInWoken = useRef(0);
  const pageHandled = useRef(0);
  const signInPage = useRef<string | null>(null);
  const pageNow = useRef<string | null>(null);
  const latest = useRef({ openSignInPage: () => {}, takeControl: () => {}, toggleOverlayControl: () => {} });
  const paneHoldSet = useRef<(want: boolean) => void>(() => {});
  const paneHoldRef = useRef(false);
  const isBlankChat = isNewChatThread(bot.threadId);
  const [startingBlank, setStartingBlank] = useState(false);
  const pendingBlankAction = useRef<PendingBlankAction | null>(null);
  const pendingWakeAction = useRef<PendingWakeAction | null>(null);
  const rawSignInHelp = state.computerControl?.[bot.id]?.help;
  const signInOpen = !isBlankChat && rawSignInHelp?.place === "browser" && (rawSignInHelp.botId !== bot.id || rawSignInHelp.threadId === bot.threadId);
  const scopedThread = isBlankChat ? undefined : (bot.threadId?.trim() || undefined);
  const snapshotKey = browserPaneSnapshotKey(bot.id, scopedThread ?? null, bot.browserProfile ?? null);
  const posterCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [tabsReceived, setTabsReceived] = useState(false);
  const [posterConnectTimedOut, setPosterConnectTimedOut] = useState(false);
  const threadResetKey = bot.threadId?.trim() || "";
  const [activeThread, setActiveThread] = useState(threadResetKey);
  if (activeThread !== threadResetKey) {
    setActiveThread(threadResetKey);
    setTabs([]);
    setTabsReceived(false);
    setPosterConnectTimedOut(false);
    setExtensions(null);
    setNav(stream ? NO_NAV : { ...NO_NAV, canGoBack: true, canGoForward: true });
    setControl(null);
    setConnected(false);
    setKept(false);
    setReleasingControl(false);
    setTakeStatus("");
    setError("");
    setStarting(false);
    setGone(false);
    setNotReaching(false);
    setAsleep("");
  }
  useEffect(() => {
    pendingBlankAction.current = null;
    pendingWakeAction.current = null;
    setStartingBlank(false);
  }, [bot.id]);
  useEffect(() => {
    if (!isBlankChat && !pendingBlankAction.current) setStartingBlank(false);
  }, [isBlankChat]);
  keepNow.current = kept || signInOpen;
  const profileName = bot.browserProfile === "guest" ? t("browser.panel.temporary")
    : state.config?.browserProfiles?.find((profile) => profile.id === bot.browserProfile)?.name ?? t("browser.panel.ownBrowser", { name: bot.name });
  useEffect(() => { if (showProfiles) profilesDialog.current?.showModal(); else profilesDialog.current?.close(); }, [showProfiles]);
  useEffect(() => {
    browserControl.current?.hold(showTyping);
    if (showTyping) typingDialog.current?.showModal(); else typingDialog.current?.close();
  }, [showTyping]);

  const reconnect = useCallback(() => {
    setGone(false);
    setError("");
    setFallback(false);
    setAttempt((value) => value + 1);
  }, []);
  // Another profile or control mode may run on a different backend: reset stream fallback cleanly.
  useEffect(() => { setFallback(false); setNoDesktop(false); }, [bot.id, bot.browserProfile, scopedThread, controlMode]);
  useEffect(() => () => {
    if (controlRef.current?.controller === "you" || controlRef.current?.owned === true || paneHoldRef.current) {
      browserControl.current?.handBackNow();
      paneHoldSet.current(false);
    }
  }, [bot.id, scopedThread]);
  useEffect(() => {
    setTabs([]);
    setTabsReceived(false);
    setPosterConnectTimedOut(false);
    setExtensions(null);
    setNav(stream ? NO_NAV : { ...NO_NAV, canGoBack: true, canGoForward: true });
    setControl(null);
    controlRef.current = null;
    setKept(false);
    setReleasingControl(false);
    setTakeStatus("");
    setError("");
    setStarting(false);
    setGone(false);
    setNotReaching(false);
    setAsleep("");
    pendingWakeAction.current = null;
    pageNow.current = null;
  }, [bot.id, bot.browserProfile, scopedThread, attempt, stream, controlMode]);

  const activeRef = useRef(active);
  activeRef.current = active;
  const connect = useCallback<SurfaceConnect>((target, events) => {
    const scope: Record<string, string> = scopedThread ? { threadId: scopedThread } : {};
    // The desktop view shows the page, so the stream beside it carries no pictures.
    if (stream) return createPreviewStreamClient({ access: browserStreamAccess(bot.id, window.location, desktopView ? { ...scope, frames: "0" } : scope), ...(!activeRef.current ? { covered: true } : {}), ...target }, events);
    const key = `${bot.id}\n${bot.browserProfile ?? ""}${scopedThread ? `\n${scopedThread}` : ""}`;
    if (resume.current.key !== key) resume.current = { key, viewer: "" };
    const actionQuery = scopedThread ? `?threadId=${encodeURIComponent(scopedThread)}` : "";
    return createLiveStreamClient(bot.id, events, (body, viewerId) => api(`/api/bots/${encodeURIComponent(bot.id)}/browser/action${actionQuery}`, {
      // 120 s matches the server's browser requestTimeoutMs.
      method: "POST", body: JSON.stringify({ ...body, viewerId }), timeoutMs: 120_000,
    }), resume.current, scope, { width: target.width, height: target.height });
  }, [bot.id, bot.browserProfile, scopedThread, stream, desktopView]);

  const interact = useCallback((input: PreviewStreamInput) => {
    if (controlRef.current?.controller === "another-viewer") {
      if (startsInteraction(input)) (clientRef.current as Partial<LiveStreamClient> | null)?.transport?.dropped?.("held_elsewhere");
      setError(BROWSER_HELD_ELSEWHERE);
      return;
    }
    browserControl.current?.interact(input);
  }, []);

  const onClient = useCallback((client: PreviewStreamClient | null) => {
    clientRef.current = client;
    coveredSent.current = false;
    browserControl.current?.close();
    browserControl.current = null;
    if (!client) return;
    const transport = "transport" in client
      ? (client as LiveStreamClient).transport
      : streamTransport(client, {
        current: () => controlRef.current,
        watch: (listener) => { controlListeners.current.add(listener); return () => { controlListeners.current.delete(listener); }; },
      }, BROWSER_HELD_ELSEWHERE);
    const created = createBrowserControl({
      transport,
      owned: () => controlRef.current?.controller === "you",
      mine: () => controlRef.current?.owned === true,
      onTakeStatus: setTakeStatus,
      onError: setError,
    });
    created.keep(keepNow.current);
    browserControl.current = created;
  }, []);

  const onControl = useCallback((next: PreviewStreamControl | null) => {
    const previous = controlRef.current;
    controlRef.current = next;
    setControl(next);
    if (previous?.controller === "you" && next?.controller !== "you") {
      setKept(false);
      paneHoldSet.current(false);
    }
    if (next?.controller !== "you") setReleasingControl(false);
    if (next === null) setTakeStatus("");
    for (const listener of controlListeners.current) listener(next);
    browserControl.current?.observe();
  }, []);

  const onMessage = useCallback((message: Readonly<Record<string, unknown>>) => {
    if (message.type === "tabs") {
      const next = tabsOf(message.tabs);
      setTabs(next);
      setTabsReceived(true);
      if (pageNotFromFrames.current) setStarting(false);
      const active = next.find((tab) => tab.active);
      if (active) {
        setNav((current) => ({ ...current, url: active.url, ...(active.url !== current.url ? { loading: false } : {}) }));
        pageNow.current = active.url;
        latest.current.openSignInPage();
      } else {
        setNav(NO_NAV);
        pageNow.current = null;
      }
    } else if (message.type === "nav" && typeof message.url === "string") {
      setTabsReceived(true);
      setNav({ url: message.url, loading: message.loading === true, canGoBack: message.canGoBack === true, canGoForward: message.canGoForward === true });
      pageNow.current = message.url;
      latest.current.openSignInPage();
    } else if (message.type === "url" && typeof message.url === "string") {
      setTabsReceived(true);
      setNav((current) => ({ ...current, url: message.url as string }));
      pageNow.current = message.url;
      latest.current.openSignInPage();
    } else if (message.type === "extensions") {
      setExtensions(extensionsOf(message.extensions));
    } else if (message.type === "viewport") {
      const next = message.setting as PreviewViewportSetting | undefined;
      if (next && (next.mode === "fill" || next.mode === "preset")) setSetting(next);
      if (typeof message.zoom === "number") setZoom(message.zoom);
    } else if (message.type === "inputHalted") {
      setNotReaching(message.halted === true);
    } else if (message.type === "starting") {
      setStarting(true);
    } else if (message.type === "asleep" || message.type === "awake") {
      if (message.type === "asleep") pageNow.current = null;
      setAsleep(message.type === "asleep" ? "asleep" : "");
    }
  }, []);

  const startBlankChat = useCallback((action: PendingBlankAction) => {
    if (pendingBlankAction.current) return;
    pendingBlankAction.current = action;
    setStartingBlank(true);
    setError("");
    onMaterializeNewChat?.();
    dispatch({
      type: "makeNewChat",
      botId: bot.id,
      threadId: bot.threadId,
      onMade: () => {},
      onError: () => {
        pendingBlankAction.current = null;
        setStartingBlank(false);
      },
    });
  }, [bot.id, bot.threadId, dispatch, onMaterializeNewChat]);

  useEffect(() => { browserControl.current?.keep(kept || signInOpen); }, [kept, signInOpen]);
  const paneHold = usePaneHold(bot.id, scopedThread ?? null, paneMode && !isBlankChat, signInOpen);
  paneHoldSet.current = paneHold.set;
  paneHoldRef.current = paneHold.held;
  const wake = useCallback(() => {
    if (connected && clientRef.current?.send({ type: "wake" })) setAsleep("waking");
    else reconnect();
  }, [connected, reconnect]);
  const takeControl = () => {
    if (isBlankChat) {
      startBlankChat({ kind: "take" });
      return;
    }
    if (silentSleep && asleep) {
      pendingWakeAction.current = { kind: "take" };
      if (asleep === "asleep") wake();
      return;
    }
    setReleasingControl(false);
    setKept(true); browserControl.current?.keep(true); browserControl.current?.takeControl(); paneHold.set(true);
  };
  const handBack = () => { setReleasingControl(true); setKept(false); browserControl.current?.handBack(); paneHold.set(false); };
  const openSignInPage = () => {
    const url = signInPage.current;
    if (!url || pageNow.current === null) return;
    signInPage.current = null;
    if (!pageNow.current || pageNow.current === "about:blank") interact({ type: "navigate", url });
  };
  latest.current = {
    openSignInPage,
    takeControl,
    toggleOverlayControl: () => {
      const current = controlRef.current;
      const holding = current?.controller === "you" || current?.owned === true || (paneMode && paneHoldRef.current);
      if (holding) handBack();
      else takeControl();
    },
  };
  useEffect(() => {
    if (!signIn?.expand || signInExpanded.current === signIn.nonce) return;
    signInExpanded.current = signIn.nonce;
    setMaximized(true);
    setTakeTries(TAKE_TRIES);
  }, [signIn]);
  // Woken once per request: a browser that cannot start answers "asleep" again, and Wake stays for the person.
  useEffect(() => {
    if (!signIn || !connected || signInHandled.current === signIn.nonce) return;
    if (asleep) {
      if (asleep === "asleep" && signInWoken.current !== signIn.nonce && clientRef.current?.send({ type: "wake" })) {
        signInWoken.current = signIn.nonce;
        setAsleep("waking");
      }
      return;
    }
    signInHandled.current = signIn.nonce;
    signInPage.current = signIn.url || null;
    latest.current.takeControl();
    latest.current.openSignInPage();
  }, [signIn, connected, asleep]);
  // A take made as the view grew to full size can land while its stream reconnects: it is asked again, a few times.
  const [takeTries, setTakeTries] = useState(0);
  useEffect(() => {
    if (!takeTries || !maximized || control?.controller === "you") { if (takeTries && control?.controller === "you") setTakeTries(0); return; }
    if (!connected || takeStatus === "pending" || takeStatus === "slow") return;
    const timer = setTimeout(() => { setTakeTries((left) => left - 1); latest.current.takeControl(); }, TAKE_RETRY_MS);
    return () => clearTimeout(timer);
  }, [takeTries, maximized, connected, control, takeStatus]);

  useEffect(() => {
    if (isBlankChat || !connected || control === null || asleep || starting) return;
    const action = pendingBlankAction.current;
    if (!action) return;
    pendingBlankAction.current = null;
    setStartingBlank(false);
    latest.current.takeControl();
    if (action.kind === "navigate") interact({ type: "navigate", url: action.url });
    else if (action.kind === "tabNew") interact({ type: "tabNew" });
  }, [isBlankChat, connected, control, asleep, starting, interact]);

  useEffect(() => {
    if (!silentSleep || isBlankChat || !connected || control === null || asleep || starting) return;
    const action = pendingWakeAction.current;
    if (!action) return;
    pendingWakeAction.current = null;
    if (action.kind === "tabSelect") {
      if (controlRef.current?.controller === "you") interact({ type: "tabSelect", tabId: action.tabId });
      return;
    }
    latest.current.takeControl();
    if (action.kind === "navigate") interact({ type: "navigate", url: action.url });
    else if (action.kind === "history") interact({ type: "history", delta: action.delta });
    else if (action.kind === "reload") interact({ type: "reload" });
    else if (action.kind === "tabClose") interact({ type: "tabClose", tabId: action.tabId });
    else if (action.kind === "tabNew") interact({ type: "tabNew" });
  }, [silentSleep, isBlankChat, connected, control, asleep, starting, interact]);

  useEffect(() => {
    if (!silentSleep || isBlankChat || !connected || asleep !== "asleep") return;
    const wakeOnActivate = () => {
      if (document.visibilityState === "visible") wake();
    };
    window.addEventListener("focus", wakeOnActivate);
    document.addEventListener("visibilitychange", wakeOnActivate);
    return () => {
      window.removeEventListener("focus", wakeOnActivate);
      document.removeEventListener("visibilitychange", wakeOnActivate);
    };
  }, [silentSleep, isBlankChat, connected, asleep, wake]);

  // A new tab, so whatever the bot has open stays as it was; a sleeping browser is woken first.
  useEffect(() => {
    if (!page || pageHandled.current === page.nonce) return;
    if (isBlankChat) {
      startBlankChat({ kind: "take" });
      return;
    }
    if (!connected) return;
    if (asleep) {
      if (asleep === "asleep" && clientRef.current?.send({ type: "wake" })) setAsleep("waking");
      return;
    }
    pageHandled.current = page.nonce;
    latest.current.takeControl();
    interact({ type: "tabNew", url: page.url });
  }, [page, isBlankChat, connected, asleep, interact, startBlankChat]);

  const toggleMaximize = () => {
    setMaximized((value) => !value);
  };
  const expanded = maximized && active;
  useEffect(() => { if (!active) setMaximized(false); }, [active]);
  // The maximized panel swallows its Escape (defaultPrevented) so the same press cannot close a dialog beneath.
  // Capture: listeners registered before this panel must see the key already refused.
  useEffect(() => {
    if (!expanded) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      setMaximized(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [expanded]);

  const restart = () => {
    if (!window.confirm(t("browser.panel.confirmRestart"))) return;
    setError("");
    if (!clientRef.current?.send({ type: "restart" })) setError(t("browser.panel.notConnected"));
  };
  const togglePip = () => {
    if (floating === bot.id) { closeBrowserPictureInPicture(); return; }
    void openBrowserPictureInPicture({ botId: bot.id, threadId: scopedThread, seed: surface.current?.canvas() ?? null }).catch(() => setError(t("browser.panel.pipUnavailable")));
  };

  const heldElsewhere = control?.controller === "another-viewer";
  const you = control?.controller === "you";
  const commandsReady = connected && you && !releasingControl;
  const canSwitchTabs = commandsReady;
  // A page nobody can see keeps the stream off. A viewer holding the browser keeps it: their hold pauses the bot, so
  // closing the view to save frames would hand the browser over while nobody watches.
  const shown = !isBlankChat && (pageVisible || you);
  useEffect(() => {
    if (shown) return;
    setConnected(false);
    setError("");
  }, [shown]);
  const typingReady = commandsReady;
  const obscured = useNativeViewObscured(showProfiles || showTyping || showImport, paneMode);
  const profile = state.config?.browserProfiles?.find((candidate) => candidate.id === bot.browserProfile);
  const importable = cookieImportAvailable(state.config) && bot.browserProfile !== "guest"
    && !(profile?.browser === "chrome" && state.config?.browserEngine?.myChrome === true);
  const activeTabUrl = isBlankChat ? "" : (nav.url || tabs.find((tab) => tab.active)?.url || "");
  const aiTitle = t("browser.aiEffect.title", { name: bot.name });
  const hasPageContent = !isBlankChat && isRealBrowserPageUrl(activeTabUrl);
  const blankPage = !isBlankChat && connected && !asleep && !heldElsewhere && !gone && !starting && !hasPageContent;
  const paneInteractive = !isBlankChat && commandsReady;
  const userOwnsElsewhere = !isBlankChat && !paneInteractive && control?.owned === true;
  const aiHasControl = !isBlankChat && connected && control !== null && !paneInteractive && !userOwnsElsewhere && !heldElsewhere;
  const conversationActive = !isBlankChat && (browserConversationActive(bot, state.groups, state.bots) || control?.controller === "agent");
  const aiControlling = aiHasControl && conversationActive && hasPageContent && !asleep && !gone && !starting;
  const showAsleepOverlay = Boolean(asleep) && !silentSleep;
  const posterBounds = paneMode && active && !isBlankChat ? measureEdgeAlignedBounds(pageArea.current) : null;
  const posterSource = paneMode && active && !isBlankChat
    ? getBrowserPosterSnapshot(snapshotKey, {
      url: activeTabUrl || undefined,
      width: posterBounds?.width,
      height: posterBounds?.height,
      activeWork: aiControlling || conversationActive,
    })
    : null;
  const hasPoster = Boolean(posterSource && !posterConnectTimedOut);
  const statusOverlayShown = isBlankChat
    ? startingBlank
    : Boolean(showAsleepOverlay || heldElsewhere || gone || starting || (!connected && !hasPoster));
  const takingControl = takeStatus === "pending" || takeStatus === "slow" || startingBlank;
  const showFloatingPill = !isBlankChat && expanded && connected && control !== null && !asleep && !heldElsewhere && !gone && !starting;
  const handsBackFloating = paneInteractive || userOwnsElsewhere;
  const floatingVariant: "ai" | "user" = handsBackFloating ? "user" : "ai";
  const floatingTitle = paneInteractive
    ? t("vm.workspace.youHaveControl")
    : userOwnsElsewhere
      ? t("browser.control.held", { name: bot.name })
      : takeStatus === "pending"
        ? t("browser.control.taking")
        : takeStatus === "slow"
          ? t("browser.control.waiting", { name: bot.name })
          : aiTitle;
  const floatingActionLabel = t(handsBackFloating ? "browser.control.handBack" : "browser.control.take");
  const floatingActionDisabled = !handsBackFloating && takingControl;
  const handleFloatingAction = handsBackFloating ? handBack : takeControl;
  // Electron 43 renders about:blank as #121212 when macOS uses Dark Mode regardless of view.setBackgroundColor,
  // so keep the native pane hidden until a real page URL is active and show the empty browser scene instead.
  const paneVisible = active && !isBlankChat && paneMode && shown && connected && !asleep && !heldElsewhere && !gone && !starting && !obscured && !control?.dialog && hasPageContent;
  const paneBlockInput = !paneInteractive;
  const paneOverlay = paneBlockInput || aiControlling || showFloatingPill
    ? {
      active: true,
      blockInput: paneBlockInput,
      showParticles: aiControlling,
      showBanner: showFloatingPill,
      variant: floatingVariant,
      title: floatingTitle,
      subtitle: "",
      stopLabel: floatingActionLabel,
      stopDisabled: floatingActionDisabled,
    }
    : null;
  const paneStateRef = useRef({
    visible: paneVisible,
    zoom,
    borderRadius: expanded ? 0 : 10,
    interactive: paneInteractive,
    overlay: null as {
      active: boolean;
      blockInput: boolean;
      showParticles: boolean;
      showBanner: boolean;
      variant: "ai" | "user";
      title: string;
      subtitle: string;
      stopLabel: string;
      stopDisabled: boolean;
    } | null,
  });
  paneStateRef.current = {
    visible: paneVisible,
    zoom,
    borderRadius: expanded ? 0 : 10,
    interactive: paneInteractive,
    overlay: paneOverlay,
  };
  const placePane = useRef<() => void>(() => {});
  // While the app shows the pane, the stream underneath sends no frames; it resumes as soon as the pane hides.
  const [paneUp, setPaneUp] = useState(false);
  const [paneFailed, setPaneFailed] = useState(false);
  const covered = paneVisible && paneUp;
  const posterShown = paneMode && active && !isBlankChat && !paneFailed && !showAsleepOverlay && !heldElsewhere && !gone && !starting && !obscured && !control?.dialog && hasPoster && (hasPageContent || !tabsReceived);
  const showingBlankEmpty = (isBlankChat && !startingBlank) || (blankPage && !covered && !aiControlling && !(hasPoster && !tabsReceived));
  const hideSurfaceCanvas = showingBlankEmpty || statusOverlayShown || (silentSleep && Boolean(asleep)) || (paneVisible && !paneFailed) || posterShown;
  useEffect(() => {
    if (!hasPoster || connected) {
      setPosterConnectTimedOut(false);
      return;
    }
    const timer = setTimeout(() => setPosterConnectTimedOut(true), 2_000);
    return () => clearTimeout(timer);
  }, [hasPoster, connected]);
  useEffect(() => {
    if (asleep || (tabsReceived && blankPage)) clearBrowserPaneSnapshot(snapshotKey);
  }, [asleep, tabsReceived, blankPage, snapshotKey]);
  useLayoutEffect(() => {
    if (!posterShown || !posterCanvasRef.current || !posterSource) return;
    const repaint = () => {
      const canvas = posterCanvasRef.current;
      const area = pageArea.current;
      if (!canvas) return;
      const rect = area?.getBoundingClientRect();
      const measured = measureEdgeAlignedBounds(area);
      if (rect && measured) {
        // Align poster canvas to the exact integer DIP box passed to WebContentsView.setBounds so subpixel CSS layout
        // never causes a 0.5-1px shift when the native view lands.
        canvas.style.left = `${measured.x - rect.left}px`;
        canvas.style.top = `${measured.y - rect.top}px`;
        canvas.style.width = `${measured.width}px`;
        canvas.style.height = `${measured.height}px`;
      } else {
        canvas.style.left = "0px";
        canvas.style.top = "0px";
        canvas.style.width = "100%";
        canvas.style.height = "100%";
      }
      const effectiveSource = getBrowserPosterSnapshot(snapshotKey, {
        url: activeTabUrl || undefined,
        width: measured?.width,
        height: measured?.height,
        activeWork: aiControlling || conversationActive,
      }) ?? posterSource;
      paintBrowserPoster(canvas, effectiveSource, measured);
    };
    repaint();
    const area = pageArea.current;
    if (!area || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(repaint);
    observer.observe(area);
    return () => observer.disconnect();
  }, [posterShown, posterSource, snapshotKey, activeTabUrl, aiControlling, conversationActive, expanded, active]);
  const shownConnected = isBlankChat ? !startingBlank : connected;
  const shownControl = isBlankChat ? (startingBlank ? null : BLANK_CONTROL) : control;
  const shownTakeStatus: BrowserTakeStatus = isBlankChat ? (startingBlank ? "pending" : "") : takeStatus;
  const coveredSent = useRef(false);
  const holdCovered = paneVisible && !paneFailed && coveredSent.current;
  const streamCovered = covered || !active || holdCovered;
  useEffect(() => {
    if (!stream || (!streamCovered && !coveredSent.current) || !clientRef.current) return;
    clientRef.current.send({ type: "covered", covered: streamCovered });
    coveredSent.current = streamCovered;
  }, [stream, streamCovered, connected]);
  useEffect(() => {
    if (!paneMode) return;
    return window.ogb?.browserPane?.onOverlayStop?.(() => {
      latest.current.toggleOverlayControl();
    });
  }, [paneMode]);
  useEffect(() => {
    const bridge = window.ogb?.browserPane;
    if (!paneMode || !bridge || isBlankChat) return;
    const threadId = scopedThread ?? null;
    const profile = bot.browserProfile ?? null;
    let placed = 0;
    let wasVisibleSent = false;
    let lastVisibleSize: { width: number; height: number } | null = null;
    const place = () => {
      const measured = measureEdgeAlignedBounds(pageArea.current);
      const current = paneStateRef.current;
      const visible = current.visible && measured !== null;
      const bounds = visible ? measured : null;
      const captureSnapshot = !visible && wasVisibleSent;
      const capturedSize = captureSnapshot ? lastVisibleSize : null;
      if (visible && measured) lastVisibleSize = { width: measured.width, height: measured.height };
      wasVisibleSent = visible;
      const asked = ++placed;
      const payload = visible
        ? {
          botId: bot.id,
          threadId,
          profile,
          bounds,
          visible: true,
          zoom: current.zoom,
          borderRadius: current.borderRadius,
          interactive: current.interactive,
          overlay: current.overlay,
        }
        : { botId: bot.id, threadId, profile, bounds: null, visible: false, ...(captureSnapshot ? { captureSnapshot: true } : {}) };
      const capturedUrl = pageNow.current || undefined;
      void bridge.show(payload).then((answer) => {
        if (answer?.snapshot) recordBrowserDataUrlSnapshot(snapshotKey, answer.snapshot, Date.now(), capturedUrl, capturedSize);
        if (asked !== placed) return;
        const up = visible && answer?.shown === true;
        setPaneUp(up);
        setPaneFailed(visible && !up);
      }, () => {
        if (asked !== placed) return;
        setPaneUp(false);
        setPaneFailed(visible);
      });
    };
    placePane.current = place;
    const stop = pageArea.current ? followBounds(pageArea.current, place) : () => {};
    return () => {
      placePane.current = () => {};
      stop();
      setPaneUp(false);
      setPaneFailed(false);
      void bridge.show({ botId: bot.id, threadId, profile, bounds: null, visible: false }).catch(() => undefined);
    };
  }, [paneMode, bot.id, bot.browserProfile, scopedThread, isBlankChat, snapshotKey]);
  // A pane the app makes after the panel asked (as after a server restart) is shown once its tab is listed.
  const activeTabId = tabs.find((tab) => tab.active)?.tabId ?? "";
  useEffect(() => { placePane.current(); }, [paneVisible, paneMode, bot.id, bot.browserProfile, scopedThread, activeTabId, tabs.length, zoom, expanded, paneInteractive, aiControlling, showFloatingPill, floatingVariant, floatingTitle, floatingActionLabel, floatingActionDisabled]);
  useEffect(() => {
    if (paneVisible && !paneUp) placePane.current();
  }, [paneVisible, paneUp, tabs]);
  const pipSupported = stream && supportsBrowserPictureInPicture();
  const passkeyWall = passkeyWallAt(nav.url);
  const controlHint = t(kept || signInOpen ? "browser.control.keptHint" : "browser.control.yoursHint", { name: bot.name });
  const selectTab = useCallback((tabId: string) => {
    if (controlRef.current?.controller === "you") {
      interact({ type: "tabSelect", tabId });
    }
  }, [interact]);
  const handleChromeCommand = useCallback((command: { type: "navigate"; url: string } | { type: "history"; delta: -1 | 1 } | { type: "reload" } | { type: "tabSelect"; tabId: string } | { type: "tabClose"; tabId: string } | { type: "tabNew" }) => {
    if (isBlankChat) {
      if (command.type === "tabNew") startBlankChat({ kind: "tabNew" });
      return;
    }
    if (silentSleep && asleep) {
      pendingWakeAction.current = command.type === "navigate"
        ? { kind: "navigate", url: command.url }
        : command.type === "history"
          ? { kind: "history", delta: command.delta }
          : command.type === "reload"
            ? { kind: "reload" }
            : command.type === "tabSelect"
              ? { kind: "tabSelect", tabId: command.tabId }
              : command.type === "tabClose"
                ? { kind: "tabClose", tabId: command.tabId }
                : { kind: "tabNew" };
      if (asleep === "asleep") wake();
      return;
    }
    if (command.type === "tabSelect") {
      selectTab(command.tabId);
      return;
    }
    interact(command);
  }, [asleep, interact, isBlankChat, selectTab, silentSleep, startBlankChat, wake]);
  return <div ref={panel} className={maximized
    ? "fixed inset-0 z-50 flex flex-col overflow-hidden bg-app text-ink"
    : "flex shrink-0 flex-col gap-3 text-ink"} data-browser-transport={stream ? "stream" : "live"}>
    <div
      data-browser-card
      onPointerDown={() => {
        if (silentSleep && asleep === "asleep") wake();
      }}
      className={expanded
        ? "flex min-h-0 flex-1 flex-col overflow-hidden bg-app"
        : "computer-surface-card flex shrink-0 flex-col overflow-hidden rounded-[14px]"}
    >
      <ChromeRow
        ref={address}
        botName={bot.name}
        tabs={isBlankChat ? [] : tabs}
        nav={isBlankChat ? NO_NAV : nav}
        connected={shownConnected}
        control={shownControl}
        takeStatus={shownTakeStatus}
        hint={controlHint}
        commandsReady={commandsReady}
        blankReady={isBlankChat && !startingBlank}
        canSwitchTabs={canSwitchTabs}
        profileName={profileName}
        maximized={maximized}
        pillBelow
        onCommand={handleChromeCommand}
        onAddress={(text) => {
          const url = resolveAddressBarInput(text);
          if (isBlankChat) {
            if (url) startBlankChat({ kind: "navigate", url });
            else if (text.trim()) setError(t("browser.panel.enterAddress"));
            return;
          }
          if (silentSleep && asleep) {
            if (url) {
              pendingWakeAction.current = { kind: "navigate", url };
              if (asleep === "asleep") wake();
            } else if (text.trim()) setError(t("browser.panel.enterAddress"));
            return;
          }
          if (commandsReady && url) interact({ type: "navigate", url });
          else if (text.trim()) setError(t("browser.panel.enterAddress"));
        }}
        onTake={takeControl}
        onHandBack={handBack}
        onMaximize={toggleMaximize}
        onProfiles={() => { browserControl.current?.handBack(); setShowProfiles(true); }}
        menu={<>{stream ? <ExtensionsMenu
          ready={commandsReady}
          extensions={extensions}
          onList={() => clientRef.current?.send({ type: "extensions" })}
          onOpen={(id) => clientRef.current?.send({ type: "openExtension", id })}
        /> : null}<MoreMenu
          stream={stream}
          ready={commandsReady}
          typing={typingReady}
          setting={setting}
          zoom={zoom}
          pip={pipSupported ? { open: floating === bot.id } : null}
          onViewport={(next) => clientRef.current?.send({ type: "viewport", setting: next })}
          onZoom={(factor) => clientRef.current?.send({ type: "zoom", factor })}
          onPip={togglePip}
          onType={() => { setMasked(false); setShowTyping(true); }}
          onSecret={() => { setMasked(true); setShowTyping(true); }}
          {...(importable ? { onImport: () => setShowImport(true) } : {})}
          onReconnect={reconnect}
          onRestart={restart}
        /></>}
      />
      {(error || (notReaching && connected)) && <div role="alert" className="flex shrink-0 items-center justify-between gap-2 border-b border-hairline/30 px-3 py-2 text-[12px] text-danger"><span>{notReaching && connected ? t("browser.input.notReaching") : error}</span>{(!connected || notReaching) && <button className="shrink-0 underline" onClick={reconnect}>{t("browser.panel.reconnect")}</button>}</div>}
      {takeStatus === "stale" && <div role="status" className="shrink-0 border-b border-hairline/30 px-3 py-1.5 text-[12px] text-accent-text">{t("browser.control.stale", { name: bot.name })}</div>}
      {passkeyWall && passkeyDismissed !== nav.url && <PasskeyNotice wall={passkeyWall} botName={bot.name} onDismiss={() => setPasskeyDismissed(nav.url)} />}
      <div
        ref={pageArea}
        {...(paneMode ? { "data-native-view-host": "" } : {})}
        data-browser-page-area
        className={expanded
          ? "computer-browser-viewport relative flex min-h-0 flex-1 flex-col"
          : "computer-browser-viewport relative aspect-[16/10] w-full shrink-0 overflow-hidden"}
      >
        {shown ? (
          <div className={hideSurfaceCanvas ? "absolute inset-0 flex flex-col opacity-0" : "absolute inset-0 flex flex-col"}>
            <StreamSurface
              key={`${attempt}:${stream ? "stream" : "live"}:${bot.browserProfile ?? ""}:${scopedThread ?? ""}${desktopView ? ":desktop" : ""}`}
              ref={surface}
              connect={connect}
              input={interact}
              label={t("browser.panel.pageLabel", { name: bot.name })}
              onClient={onClient}
              onControl={onControl}
              onMessage={onMessage}
              onConnectedChange={(next) => { setConnected(next); if (next) { setStarting(false); setGone(false); setError(""); } }}
              onFirstFrame={() => setStarting(false)}
              onUnauthorized={() => { if (stream) setFallback(true); else setGone(true); }}
              onGone={() => setGone(true)}
              onClose={(code, reason) => { if (code === 1013 && reason) setError(reason); }}
              onLeave={() => address.current?.focus()}
            />
          </div>
        ) : null}
        {posterShown ? (
          <canvas
            ref={posterCanvasRef}
            data-browser-pane-poster
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-0 h-full w-full"
          />
        ) : null}
        {shown && desktopView && connected && !starting && !asleep && !gone && !heldElsewhere ? (
          <div className={showingBlankEmpty ? "pointer-events-none absolute inset-0 opacity-0" : "contents"}>
            <Suspense fallback={null}>
              <BrowserDesktop
                key={`${attempt}:${bot.browserProfile ?? ""}:${scopedThread ?? ""}`}
                botId={bot.id}
                scope={scopedThread ? { threadId: scopedThread } : {}}
                controlling={you}
                label={t("browser.panel.pageLabel", { name: bot.name })}
                onUnavailable={() => setNoDesktop(true)}
              />
            </Suspense>
          </div>
        ) : null}
        {showingBlankEmpty ? (
          <div
            data-browser-empty
            data-screen-empty="true"
            className="computer-screen-frame pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 rounded-none! px-6 text-center shadow-none!"
          >
            <TuanziEmptyScene kind="browser" size={expanded ? "md" : "sm"} />
            <div className="text-[12.5px] font-medium text-ink-secondary">{t("browser.panel.emptyTitle")}</div>
          </div>
        ) : null}
        {!covered && !asleep && !heldElsewhere && !gone && connected && !starting ? (
          <AiControlEffect
            contained
            enabled={aiControlling || showFloatingPill}
            showParticles={aiControlling}
            showBanner={showFloatingPill}
            variant={floatingVariant}
            title={floatingTitle}
            stopLabel={floatingActionLabel}
            stopDisabled={floatingActionDisabled}
            onStop={handleFloatingAction}
          />
        ) : null}
        {statusOverlayShown ? (
          <div className="computer-browser-overlay absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 p-6 text-center text-[12.5px] text-ink-secondary">
            {showAsleepOverlay ? <Moon size={22} /> : heldElsewhere ? <Hand size={22} /> : gone ? <BrowserWindowIcon size={24} /> : <Loader2 size={20} className="animate-spin" />}
            <span className="max-w-[240px] leading-[18px]">{showAsleepOverlay ? t("browser.panel.asleep") : heldElsewhere ? BROWSER_HELD_ELSEWHERE : gone ? t("browser.panel.disconnected") : !starting ? t("browser.panel.opening") : stream ? t("browser.panel.starting") : t("browser.live.botBusy", { name: bot.name })}</span>
            {showAsleepOverlay ? <button type="button" disabled={asleep === "waking"} className="computer-screen-cta inline-flex h-[30px] items-center rounded-full px-3.5 text-[12px] font-medium disabled:opacity-60" onClick={wake}>{t(asleep === "waking" ? "browser.panel.waking" : "browser.panel.wake")}</button>
              : gone ? <button type="button" className="computer-screen-cta inline-flex h-[30px] items-center rounded-full px-3.5 text-[12px] font-medium" onClick={reconnect}>{t("browser.panel.reconnect")}</button> : null}
          </div>
        ) : null}
      </div>
    </div>
    {!expanded ? (
      <div
        data-browser-control-bar
        className="shrink-0"
      >
        <BrowserControlPill
          botName={bot.name}
          connected={shownConnected}
          control={shownControl}
          takeStatus={shownTakeStatus}
          hint={controlHint}
          variant="bar"
          onTake={takeControl}
          onHandBack={handBack}
        />
      </div>
    ) : null}
    <dialog ref={profilesDialog} onClose={() => setShowProfiles(false)} onClick={(e) => { if (e.target === e.currentTarget) setShowProfiles(false); }} className="menu-surface m-auto w-[min(420px,calc(100%-32px))] max-h-[80vh] overflow-auto rounded-2xl p-5 text-ink backdrop:bg-black/30">
      <div className="mb-4 flex items-center justify-between"><h2 className="text-[15px] font-semibold">{t("browser.panel.profiles")}</h2><button className={button} aria-label={t("browser.panel.closeProfiles")} onClick={() => setShowProfiles(false)}><X size={16} /></button></div>
      {(heldElsewhere || (you && takeStatus !== "")) && <p className="mb-3 text-[12px] text-ink-secondary">{t(heldElsewhere ? "browser.profiles.heldElsewhere" : "browser.profiles.busy")}</p>}
      <BrowserProfilesManager bot={bot} disabled={heldElsewhere || takeStatus === "pending" || takeStatus === "slow"} onProfileChanged={() => { setShowProfiles(false); reconnect(); }} />
    </dialog>
    {importable ? <CookieImportDialog open={showImport} botId={bot.id} botName={bot.name} threadId={scopedThread ?? null} site={siteOfAddress(nav.url)} onClose={() => setShowImport(false)} /> : null}
    {/* Security: a password or code typed here goes only to the page's focused field; it is never held in state, logged or shown. */}
    <dialog ref={typingDialog} onClose={() => { const field = typingDialog.current?.querySelector("input"); if (field) field.value = ""; setShowTyping(false); }} className="menu-surface m-auto w-[min(420px,calc(100%-32px))] rounded-2xl p-5 text-ink backdrop:bg-black/30">
      <div className="mb-3 flex items-center justify-between"><h2 className="text-[14px] font-semibold">{masked ? t("browser.typeSecret.title") : t("browser.panel.typeTextTitle")}</h2><button className={button} aria-label={t("browser.panel.closeTyping")} onClick={() => setShowTyping(false)}><X size={16} /></button></div>
      <form className="flex flex-col gap-3" onSubmit={(e) => {
        e.preventDefault(); const field = e.currentTarget.elements.namedItem("pageText") as HTMLInputElement;
        if (typingReady && field.value) { interact({ type: "text", text: field.value }); field.value = ""; setShowTyping(false); }
      }}><input key={masked ? "secret" : "text"} name="pageText" type={masked ? "password" : "text"} aria-label={masked ? t("browser.typeSecret.field") : t("browser.panel.typeTextField")} autoComplete={masked ? "new-password" : "off"} spellCheck={false} maxLength={4096} placeholder={masked ? "••••••••" : t("browser.panel.typeTextPlaceholder")} className="computer-browser-address rounded-xl px-3 py-2 text-[13px] outline-none" />
        {masked && <p className="flex items-center gap-1 text-[12px] text-ink-tertiary"><LockKeyhole size={11} aria-hidden="true" />{t("browser.typeSecret.note")}</p>}
        <button disabled={!typingReady} className="computer-action-primary self-end rounded-full px-4 py-1.5 text-[12px] font-medium disabled:opacity-40">{t("browser.panel.typeButton")}</button></form>
    </dialog>
  </div>;
}

/** Idle status card shown in the Browser tab when global External Browser mode is active (keeps built-in browser disconnected). */
function ExternalBrowserModePanel() {
  const { dispatch } = useStore();
  const [probe, setProbe] = useState<ExternalBrowserProbe | null>(null);
  const [checking, setChecking] = useState(true);
  const [launching, setLaunching] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importFeedback, setImportFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setChecking(true);
    setError("");
    try {
      const next: ExternalBrowserProbe = await api("/api/browser-engine/external-check", {
        method: "POST",
        body: JSON.stringify({}),
      });
      setProbe(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("settings.browser.externalCheckFailed"));
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const launchNow = async () => {
    setLaunching(true);
    setError("");
    try {
      const next: ExternalBrowserProbe = await api("/api/browser-engine/external-launch", {
        method: "POST",
        body: JSON.stringify({}),
      });
      setProbe(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("settings.browser.externalCheckFailed"));
    } finally {
      setLaunching(false);
    }
  };

  const importNow = async () => {
    setImporting(true);
    setImportFeedback(null);
    setError("");
    try {
      const result: ExternalProfileImportResult = await api("/api/browser-engine/external-import", {
        method: "POST",
        body: JSON.stringify({}),
      });
      if (result.ok) {
        setImportFeedback({
          ok: true,
          text: t("settings.browser.externalImportDoneShort", { browser: result.browser ?? "Chrome", profiles: result.profiles.length }),
        });
        await launchNow();
      } else {
        const text = result.errorCode === "source_running"
          ? t("settings.browser.externalImportSourceRunning", { browser: result.browser ?? "Chrome" })
          : result.errorCode === "target_running"
            ? t("settings.browser.externalImportTargetRunning")
            : result.errorCode === "source_not_found"
              ? t("settings.browser.externalImportNotFound")
              : (result.error || t("settings.browser.externalImportFailed"));
        setImportFeedback({ ok: false, text });
      }
    } catch (cause) {
      setImportFeedback({ ok: false, text: cause instanceof Error ? cause.message : t("settings.browser.externalImportFailed") });
    } finally {
      setImporting(false);
    }
  };

  const switchToBuiltIn = async () => {
    setSwitching(true);
    setError("");
    try {
      const config: ConfigStatus = await api("/api/config", {
        method: "PATCH",
        body: JSON.stringify({ browserEngine: { mode: "built-in" } }),
      });
      dispatch({ type: "configStatus", config });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("settings.experimental.error"));
    } finally {
      setSwitching(false);
    }
  };

  const browserName = probe?.browser ?? probe?.launchableBrowser ?? "Chrome";

  return (
    <div data-testid="external-browser-panel" className="flex shrink-0 flex-col gap-3 text-ink">
      <div
        data-testid="external-browser-window"
        data-browser-empty
        data-screen-empty="true"
        className="computer-screen-frame relative flex aspect-[16/10] w-full shrink-0 flex-col items-center justify-center gap-2 overflow-hidden rounded-xl px-6 text-center"
      >
        <TuanziEmptyScene kind="browser" size="sm" />
        <div className="text-[12.5px] font-medium text-ink-secondary">{t("browser.panel.externalModeTitle")}</div>
      </div>

      <div data-testid="external-browser-details" className="computer-surface-card flex flex-col gap-2.5 rounded-xl px-3.5 py-3">
        {launching ? (
          <div className="flex items-center gap-2 text-[12.5px] font-medium text-ink">
            <Loader2 size={13} className="shrink-0 animate-spin text-ink-secondary" aria-hidden="true" />
            <span className="min-w-0 truncate">
              {t(probe?.dedicatedProfile ? "browser.panel.externalLaunchingShortDedicated" : "browser.panel.externalLaunchingShort", { browser: browserName })}
            </span>
          </div>
        ) : checking ? (
          <div className="flex items-center gap-2 text-[12.5px] text-ink-secondary">
            <Loader2 size={13} className="shrink-0 animate-spin" aria-hidden="true" />
            <span className="min-w-0 truncate">{t("settings.browser.externalChecking")}</span>
          </div>
        ) : probe?.available ? (
          <div className="flex items-center gap-2 text-[12.5px] font-medium text-ink">
            <span className="size-2 shrink-0 rounded-full bg-success" aria-hidden="true" />
            <span className="min-w-0 truncate">
              {probe.dedicatedProfile
                ? t("browser.panel.externalConnectedDedicated", { browser: probe.browser ?? "Chrome", endpoint: probe.endpoint ?? "" })
                : `${probe.browser ?? "Chrome"} · ${probe.endpoint ?? ""}`}
            </span>
          </div>
        ) : probe?.canAutoLaunch ? (
          <div className="flex items-center gap-2 text-[12.5px] font-medium text-ink">
            <span className="size-2 shrink-0 rounded-full bg-success" aria-hidden="true" />
            <span className="min-w-0">
              {t(probe.dedicatedProfile ? "browser.panel.externalReadyShortDedicated" : "browser.panel.externalReadyShort", { browser: browserName })}
            </span>
          </div>
        ) : probe ? (
          <div role="alert" className="flex items-center gap-2 text-[12.5px] font-medium text-warning">
            <AlertTriangle size={14} className="shrink-0" aria-hidden="true" />
            <span className="min-w-0">
              {probe.reasonCode === "no_browser_found" ? t("settings.browser.externalUnavailableNone") : t("settings.browser.externalUnavailableOff")}
            </span>
          </div>
        ) : null}

        <p className="text-[12px] leading-5 text-ink-secondary">
          {probe?.dedicatedProfile
            ? t("browser.panel.externalModeDedicatedSummary", { browser: browserName })
            : t("browser.panel.externalModeSummary")}
        </p>

        <div className="flex flex-wrap items-center gap-1.5">
          {!probe?.available && probe?.canAutoLaunch ? (
            <button
              type="button"
              disabled={launching || checking || switching || importing}
              onClick={() => void launchNow()}
              className="computer-action-primary inline-flex h-7 cursor-pointer items-center rounded-full px-3 text-[12px] font-medium disabled:opacity-50"
            >
              {t("settings.browser.externalLaunchNow", { browser: browserName })}
            </button>
          ) : null}
          {probe?.dedicatedProfile ? (
            <button
              type="button"
              disabled={importing || launching || checking || switching}
              onClick={() => void importNow()}
              className="computer-screen-cta inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium disabled:opacity-50"
            >
              {importing ? <Loader2 size={11} className="animate-spin" aria-hidden="true" /> : <Download size={11} aria-hidden="true" />}
              {probe.importedFrom ? t("settings.browser.externalReimportButton") : t("settings.browser.externalImportButton")}
            </button>
          ) : null}
          <button
            type="button"
            disabled={checking || launching || switching || importing}
            onClick={() => void refresh()}
            className="computer-screen-cta inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium disabled:opacity-50"
          >
            <RefreshCw size={11} aria-hidden="true" />
            {t("settings.browser.externalRecheck")}
          </button>
          <button
            type="button"
            disabled={switching || launching || importing}
            onClick={() => void switchToBuiltIn()}
            className="computer-screen-cta inline-flex h-7 cursor-pointer items-center rounded-full px-2.5 text-[12px] font-medium text-ink-secondary disabled:opacity-50"
          >
            {t("settings.browser.externalSwitchBack")}
          </button>
        </div>

        {importFeedback ? (
          <p role={importFeedback.ok ? undefined : "alert"} className={`text-[12px] leading-5 ${importFeedback.ok ? "text-success" : "text-warning"}`}>
            {importFeedback.text}
          </p>
        ) : null}
        {error ? <p role="alert" className="text-[12px] leading-5 text-danger">{error}</p> : null}
      </div>
    </div>
  );
}

export function BrowserPanel({
  bot,
  signIn,
  page,
  active = true,
  onMaterializeNewChat,
}: {
  bot: Bot;
  signIn?: BrowserSignIn;
  page?: BrowserPage;
  active?: boolean;
  onMaterializeNewChat?: () => void;
}) {
  const { state } = useStore();
  const engine = state.config?.browserEngine;
  const [requested, setRequested] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [admin, setAdmin] = useState<boolean | null>(null);
  useEffect(() => { let active = true; void api("/api/auth/session").then((session) => { if (active) setAdmin(session.scopes.includes("admin")); }).catch(() => { if (active) setAdmin(false); }); return () => { active = false; }; }, []);
  const installing = requested || engine?.installing === true;
  const install = async () => {
    setError(null); setRequested(true);
    try { await api("/api/browser-engine/install", { method: "POST" }); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setRequested(false); }
  };
  if (bot.browser === false) return <div className="p-5 text-[13px] text-ink-secondary">{t("browser.panel.enableBot")}</div>;
  if (engine?.mode === "external") return <ExternalBrowserModePanel />;
  if (engine?.kind === "engine" && !installing && !engine.installError) return <LiveBrowser key={bot.id} bot={bot} signIn={signIn} page={page} active={active} onMaterializeNewChat={onMaterializeNewChat} />;
  return <div className="computer-surface-card flex min-h-0 flex-1 flex-col items-start justify-center gap-3 rounded-xl p-5">
    <div className="text-[14px] font-semibold text-ink">{engine?.kind === "engine" ? t("browser.panel.installIncomplete") : t("browser.panel.engineNotInstalled")}</div>
    <p className="text-[12.5px] leading-relaxed text-ink-secondary">{engine?.kind === "engine" ? t("browser.panel.installIncompleteHelp") : engine?.installable && admin !== false ? t("browser.panel.engineNotInstalledHelp", { name: bot.name }) : browserUnavailableReason(state.config)}</p>
    {engine?.installable || engine?.kind === "engine" ? <button type="button" onClick={() => void install()} disabled={installing || admin !== true} className="computer-action-primary rounded-full px-4 py-1.5 text-[12.5px] font-medium disabled:opacity-60">{installing ? t("browser.panel.installing") : engine?.kind === "engine" ? t("browser.panel.retryInstall") : t("browser.panel.installEngine")}</button> : null}
    {(engine?.installError || error) && <p role="alert" className="text-[12px] text-danger">{error ?? engine?.installError}</p>}
  </div>;
}
