import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Hand, Loader2, Maximize2 } from "lucide-react";

import { browserStreamAccess, createPreviewFramePainter, createPreviewStreamClient, type PreviewStreamClient } from "@/lib/browser-stream-client";
import { browserPaneSnapshotKey, clearBrowserPaneSnapshot, detachBrowserLiveCanvas, getBrowserPaneSnapshotRecord, paintBrowserPoster, recordBrowserLiveCanvas, subscribeBrowserPaneSnapshot } from "@/lib/browser-pane-snapshot";
import { createLiveStreamClient } from "@/lib/browser-stream-v1";
import { t } from "@/lib/i18n";
import { usePageVisible } from "@/lib/page-visible";
import { isRealBrowserPageUrl } from "@/lib/place";
import { api } from "@/state/store";
import { useStoreSelector } from "@/state/store-select";
import { ParticleWave } from "./browser/ai-control-effect";

type PageState = "unknown" | "real" | "blank";

const LIVE_TOOL_RETRY_MS = 1_500;
const LIVE_TOOL_MAX_RETRIES = 6;

export type ScreenBrowserControlHolder = "ai" | "you" | "elsewhere";

export interface ScreenBrowserPreviewState {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  visible: boolean;
  aiHasControl: boolean;
  agentWorking: boolean;
  controlHolder?: ScreenBrowserControlHolder;
}

export async function handBackBrowserControl(botId: string, threadId?: string): Promise<void> {
  const query = threadId?.trim() ? `?threadId=${encodeURIComponent(threadId.trim())}` : "";
  await api(`/api/bots/${encodeURIComponent(botId)}/browser/hand-back${query}`, { method: "POST", body: "{}" });
}

/** Passively peeks at a bot's running built-in browser or restores its saved conversation pages without stealing control. */
export function useScreenBrowserPreview({
  botId,
  threadId,
  profile = null,
  active,
  visible = true,
  activityKey,
}: {
  botId: string;
  threadId?: string;
  profile?: string | null;
  active: boolean;
  /** False while another panel tab (such as Browser) hides Screen: keeps the stream and last frame alive without pulling frames. */
  visible?: boolean;
  activityKey: string;
}): ScreenBrowserPreviewState {
  const pageVisible = usePageVisible();
  const browserEngine = useStoreSelector((state) => state.config?.browserEngine);
  const featuresBrowser = useStoreSelector((state) => state.config?.features?.browser === true);
  const externalMode = browserEngine?.mode === "external";
  const streams = !externalMode && browserEngine?.engine === "chrome";
  const liveV1 = !externalMode && !streams && browserEngine?.kind !== "unavailable"
    && (browserEngine?.kind === "engine" || browserEngine?.engine === "agent-browser" || (!browserEngine && featuresBrowser));

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const clientRef = useRef<PreviewStreamClient | null>(null);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const connectedRef = useRef(false);
  const asleepRef = useRef(false);
  const liveRetriesRef = useRef(0);
  const prevActivityRef = useRef(activityKey);
  const liveToolActiveRef = useRef(false);
  liveToolActiveRef.current = activityKey.includes(":live:");
  const lastPaintedAtRef = useRef(0);
  const activeUrlRef = useRef("");
  const lastPaintedUrlRef = useRef("");
  const agentWorkingRef = useRef(false);

  const [hasFrame, setHasFrame] = useState(false);
  const [pageState, setPageState] = useState<PageState>("unknown");
  const [aiHasControl, setAiHasControl] = useState(true);
  const [controlHolder, setControlHolder] = useState<ScreenBrowserControlHolder>("ai");
  const [agentWorking, setAgentWorking] = useState(false);
  const [peekNonce, setPeekNonce] = useState(0);

  const scopedThread = threadId?.trim() || undefined;
  const snapshotKey = browserPaneSnapshotKey(botId, scopedThread ?? null, profile);
  const shouldConnect = active && pageVisible && (streams || liveV1);

  useEffect(() => {
    liveRetriesRef.current = 0;
    lastPaintedAtRef.current = 0;
    activeUrlRef.current = "";
    lastPaintedUrlRef.current = "";
    setHasFrame(false);
    setPageState("unknown");
    setAiHasControl(true);
    setControlHolder("ai");
    setAgentWorking(false);
  }, [botId, scopedThread]);

  useEffect(() => {
    if (prevActivityRef.current === activityKey) return;
    prevActivityRef.current = activityKey;
    liveRetriesRef.current = 0;
    if (shouldConnect && (!connectedRef.current || asleepRef.current)) {
      setPeekNonce((value) => value + 1);
    }
  }, [activityKey, shouldConnect]);

  useEffect(() => {
    if (!shouldConnect || !canvasRef.current) {
      connectedRef.current = false;
      asleepRef.current = false;
      setHasFrame(false);
      setPageState("unknown");
      setAiHasControl(true);
      setControlHolder("ai");
      setAgentWorking(false);
      return;
    }

    const target = canvasRef.current;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    connectedRef.current = false;
    asleepRef.current = false;

    const markUnavailable = () => {
      connectedRef.current = false;
      asleepRef.current = true;
      setHasFrame(false);
      setPageState("unknown");
      setAiHasControl(true);
      setControlHolder("ai");
      if (liveToolActiveRef.current && liveRetriesRef.current < LIVE_TOOL_MAX_RETRIES && !retryTimer) {
        liveRetriesRef.current += 1;
        retryTimer = setTimeout(() => {
          retryTimer = null;
          setPeekNonce((value) => value + 1);
        }, LIVE_TOOL_RETRY_MS);
      }
    };

    const painter = createPreviewFramePainter(target, () => {
      connectedRef.current = true;
      asleepRef.current = false;
      liveRetriesRef.current = 0;
      const paintedAt = Date.now();
      lastPaintedAtRef.current = paintedAt;
      lastPaintedUrlRef.current = activeUrlRef.current;
      recordBrowserLiveCanvas(snapshotKey, target, paintedAt, activeUrlRef.current || undefined, agentWorkingRef.current || liveToolActiveRef.current);
      setHasFrame(true);
    });

    const events = {
      onFrame: (jpeg: ArrayBuffer) => painter.paint(jpeg),
      onViewport: () => {},
      onConnectedChange: (connected: boolean) => {
        connectedRef.current = connected;
      },
      onControl: (next: { controller: string; owned?: boolean } | null) => {
        if (!next) return;
        const holder: ScreenBrowserControlHolder = next.controller === "you" || next.owned === true
          ? "you"
          : next.controller === "another-viewer"
            ? "elsewhere"
            : "ai";
        setControlHolder(holder);
        setAiHasControl(holder === "ai");
        agentWorkingRef.current = next.controller === "agent";
        setAgentWorking(next.controller === "agent");
      },
      onUnauthorized: markUnavailable,
      onGone: markUnavailable,
      onMessage: (message: Readonly<Record<string, unknown>>) => {
        if (message.type === "asleep") {
          clearBrowserPaneSnapshot(snapshotKey);
          markUnavailable();
          return;
        }
        if ((message.type === "url" || message.type === "nav") && typeof message.url === "string") {
          activeUrlRef.current = message.url;
          const real = isRealBrowserPageUrl(message.url);
          if (!real) clearBrowserPaneSnapshot(snapshotKey);
          setPageState(real ? "real" : "blank");
          return;
        }
        if (message.type === "tabs" && Array.isArray(message.tabs)) {
          const tabs = message.tabs as Array<{ url?: unknown; active?: unknown }>;
          if (tabs.length === 0) {
            activeUrlRef.current = "";
            clearBrowserPaneSnapshot(snapshotKey);
            setPageState("blank");
            return;
          }
          const activeTab = tabs.find((tab) => tab.active === true) ?? tabs[0];
          const activeUrl = typeof activeTab?.url === "string" ? activeTab.url : "";
          activeUrlRef.current = activeUrl;
          const real = isRealBrowserPageUrl(activeUrl);
          if (!real) clearBrowserPaneSnapshot(snapshotKey);
          setPageState(real ? "real" : "blank");
        }
      },
    };

    const peekScope: Record<string, string> = { peek: "1", ...(scopedThread ? { threadId: scopedThread } : {}) };
    const actionQuery = scopedThread ? `?threadId=${encodeURIComponent(scopedThread)}` : "";
    const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 2);
    const client = streams
      ? createPreviewStreamClient(
          { access: browserStreamAccess(botId, window.location, peekScope), maxWidth: Math.round(1280 * dpr), maxHeight: Math.round(800 * dpr), interactive: false, covered: !visibleRef.current },
          events,
        )
      : createLiveStreamClient(
          botId,
          events,
          (body, viewerId) => api(`/api/bots/${encodeURIComponent(botId)}/browser/action${actionQuery}`, {
            method: "POST",
            body: JSON.stringify({ ...body, viewerId }),
            timeoutMs: 120_000,
          }),
          { viewer: "" },
          peekScope,
          null,
        );
    clientRef.current = client;

    return () => {
      detachBrowserLiveCanvas(snapshotKey, target);
      if (retryTimer) clearTimeout(retryTimer);
      connectedRef.current = false;
      if (clientRef.current === client) clientRef.current = null;
      client.stop();
      painter.stop();
    };
  }, [botId, scopedThread, snapshotKey, shouldConnect, streams, liveV1, peekNonce]);

  useLayoutEffect(() => {
    if (!streams || !visible || pageState === "blank" || !canvasRef.current) return;
    const applySnapshot = (canvas: HTMLCanvasElement, updatedAt: number, snapshotUrl?: string) => {
      if (!canvasRef.current || canvas === canvasRef.current) return;
      // Keep the crisp 1x Screen frame intact when returning on the same URL instead of temporarily downgrading
      // to Browser's zoomed-down pre-hide snapshot (which causes a blur/aspect double-swap before pushStill arrives).
      const urlChanged = Boolean(activeUrlRef.current && lastPaintedUrlRef.current && activeUrlRef.current !== lastPaintedUrlRef.current);
      if (hasFrame && !urlChanged) return;
      if (urlChanged && snapshotUrl && snapshotUrl !== activeUrlRef.current) return;
      if (hasFrame && updatedAt <= lastPaintedAtRef.current) return;
      const rect = canvasRef.current.getBoundingClientRect();
      const targetBox = rect.width >= 1 && rect.height >= 1 ? rect : null;
      if (paintBrowserPoster(canvasRef.current, canvas, targetBox)) {
        lastPaintedAtRef.current = Math.max(lastPaintedAtRef.current, updatedAt);
        lastPaintedUrlRef.current = snapshotUrl || activeUrlRef.current;
        setHasFrame(true);
      }
    };
    const cached = getBrowserPaneSnapshotRecord(snapshotKey);
    if (cached) applySnapshot(cached.canvas, cached.updatedAt, cached.url);
    return subscribeBrowserPaneSnapshot(snapshotKey, applySnapshot);
  }, [streams, visible, hasFrame, pageState, snapshotKey]);

  useEffect(() => {
    if (!streams) return;
    clientRef.current?.send({ type: "covered", covered: !visible });
  }, [streams, visible]);

  return {
    canvasRef,
    visible: shouldConnect && hasFrame && pageState !== "blank",
    aiHasControl,
    agentWorking,
    controlHolder,
  };
}

export function ScreenBrowserControlBanner({
  botId,
  threadId,
  botName,
  holder,
  onOpenBrowser,
}: {
  botId: string;
  threadId?: string;
  botName: string;
  holder: Exclude<ScreenBrowserControlHolder, "ai">;
  onOpenBrowser: () => void;
}) {
  const [handingBack, setHandingBack] = useState(false);
  const [error, setError] = useState("");
  const handBack = async () => {
    setHandingBack(true);
    setError("");
    try {
      await handBackBrowserControl(botId, threadId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("browser.control.handBackFailed"));
    } finally {
      setHandingBack(false);
    }
  };
  return (
    <div data-screen-browser-held={holder} className="mt-3 rounded-xl border border-warning/35 bg-warning/10 p-3.5">
      <div className="text-[13px] leading-relaxed text-ink">
        {holder === "you"
          ? t("browser.control.screenHeldHint", { name: botName })
          : t("browser.control.screenElsewhereHint", { name: botName })}
      </div>
      {error && <p className="mt-1.5 text-[12px] text-danger">{error}</p>}
      <button
        type="button"
        data-screen-browser-handback={holder}
        onClick={holder === "you" ? () => void handBack() : onOpenBrowser}
        disabled={handingBack}
        className="mt-2.5 inline-flex h-[34px] w-full items-center justify-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-medium text-bg transition-opacity hover:opacity-90 disabled:opacity-50"
      >
        {handingBack ? <Loader2 size={14} className="animate-spin" /> : holder === "you" ? <Hand size={14} /> : <Maximize2 size={14} />}
        {holder === "you" ? t("browser.control.handBack") : t("computer.openBrowserTab")}
      </button>
    </div>
  );
}

export function ScreenBrowserPreview({
  canvasRef,
  visible,
  botName,
  aiControlling = false,
  onOpen,
}: {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  visible: boolean;
  botName: string;
  aiControlling?: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      data-screen-browser-preview={visible ? "live" : "idle"}
      onClick={onOpen}
      aria-label={t("computer.openBrowserTab")}
      title={t("computer.openBrowserTab")}
      tabIndex={visible ? 0 : -1}
      aria-hidden={!visible || undefined}
      className={visible
        ? "group absolute inset-0 flex h-full w-full cursor-pointer items-center justify-center bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        : "hidden"}
    >
      <canvas
        ref={canvasRef}
        aria-label={t("browser.panel.pageLabel", { name: botName })}
        className="block h-full w-full object-contain object-top transition group-hover:brightness-95 group-focus-visible:brightness-95"
      />
      {aiControlling && visible ? <ParticleWave contained /> : null}
      <span className="pointer-events-none absolute right-2 top-2 z-20 flex items-center gap-1 rounded-md bg-black/70 px-2 py-1 text-[11px] font-medium text-white opacity-85 shadow-sm transition group-hover:opacity-100 group-focus-visible:opacity-100">
        <Maximize2 size={12} aria-hidden="true" />
        {t("computer.openBrowserTab")}
      </span>
    </button>
  );
}
