import { useEffect, useRef, useState, type RefObject } from "react";
import { Maximize2 } from "lucide-react";

import { browserStreamAccess, createPreviewFramePainter, createPreviewStreamClient } from "@/lib/browser-stream-client";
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

export interface ScreenBrowserPreviewState {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  visible: boolean;
  aiHasControl: boolean;
  agentWorking: boolean;
}

/** Passively peeks at a bot's running built-in browser or restores its saved conversation pages without stealing control. */
export function useScreenBrowserPreview({
  botId,
  threadId,
  active,
  activityKey,
}: {
  botId: string;
  threadId?: string;
  active: boolean;
  activityKey: string;
}): ScreenBrowserPreviewState {
  const pageVisible = usePageVisible();
  const browserEngine = useStoreSelector((state) => state.config?.browserEngine);
  const featuresBrowser = useStoreSelector((state) => state.config?.features?.browser === true);
  const streams = browserEngine?.engine === "chrome";
  const liveV1 = !streams && browserEngine?.kind !== "unavailable"
    && (browserEngine?.kind === "engine" || browserEngine?.engine === "agent-browser" || (!browserEngine && featuresBrowser));

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const connectedRef = useRef(false);
  const asleepRef = useRef(false);
  const liveRetriesRef = useRef(0);
  const prevActivityRef = useRef(activityKey);
  const liveToolActiveRef = useRef(false);
  liveToolActiveRef.current = activityKey.includes(":live:");

  const [hasFrame, setHasFrame] = useState(false);
  const [pageState, setPageState] = useState<PageState>("unknown");
  const [aiHasControl, setAiHasControl] = useState(true);
  const [agentWorking, setAgentWorking] = useState(false);
  const [peekNonce, setPeekNonce] = useState(0);

  const scopedThread = threadId?.trim() || undefined;
  const shouldConnect = active && pageVisible && (streams || liveV1);

  useEffect(() => {
    liveRetriesRef.current = 0;
    setHasFrame(false);
    setPageState("unknown");
    setAiHasControl(true);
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
        const userControlled = next.controller === "you" || next.controller === "another-viewer" || next.owned === true;
        setAiHasControl(!userControlled);
        setAgentWorking(next.controller === "agent");
      },
      onUnauthorized: markUnavailable,
      onGone: markUnavailable,
      onMessage: (message: Readonly<Record<string, unknown>>) => {
        if (message.type === "asleep") {
          markUnavailable();
          return;
        }
        if ((message.type === "url" || message.type === "nav") && typeof message.url === "string") {
          setPageState(isRealBrowserPageUrl(message.url) ? "real" : "blank");
          return;
        }
        if (message.type === "tabs" && Array.isArray(message.tabs)) {
          const tabs = message.tabs as Array<{ url?: unknown; active?: unknown }>;
          if (tabs.length === 0) {
            setPageState("blank");
            return;
          }
          const activeTab = tabs.find((tab) => tab.active === true) ?? tabs[0];
          const activeUrl = typeof activeTab?.url === "string" ? activeTab.url : "";
          setPageState(isRealBrowserPageUrl(activeUrl) ? "real" : "blank");
        }
      },
    };

    const peekScope: Record<string, string> = { peek: "1", ...(scopedThread ? { threadId: scopedThread } : {}) };
    const actionQuery = scopedThread ? `?threadId=${encodeURIComponent(scopedThread)}` : "";
    const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 2);
    const client = streams
      ? createPreviewStreamClient(
          { access: browserStreamAccess(botId, window.location, peekScope), maxWidth: Math.round(1280 * dpr), maxHeight: Math.round(800 * dpr), interactive: false },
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

    return () => {
      if (retryTimer) clearTimeout(retryTimer);
      connectedRef.current = false;
      client.stop();
      painter.stop();
    };
  }, [botId, scopedThread, shouldConnect, streams, liveV1, peekNonce]);

  return {
    canvasRef,
    visible: shouldConnect && hasFrame && pageState !== "blank",
    aiHasControl,
    agentWorking,
  };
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
        className="block h-full w-full object-cover object-top transition group-hover:brightness-95 group-focus-visible:brightness-95"
      />
      {aiControlling && visible ? <ParticleWave contained /> : null}
      <span className="pointer-events-none absolute right-2 top-2 z-20 flex items-center gap-1 rounded-md bg-black/70 px-2 py-1 text-[11px] font-medium text-white opacity-85 shadow-sm transition group-hover:opacity-100 group-focus-visible:opacity-100">
        <Maximize2 size={12} aria-hidden="true" />
        {t("computer.openBrowserTab")}
      </span>
    </button>
  );
}
