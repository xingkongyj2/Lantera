import { useEffect, useRef, useState, type RefObject } from "react";
import { Maximize2 } from "lucide-react";

import { browserStreamAccess, createPreviewFramePainter, createPreviewStreamClient } from "@/lib/browser-stream-client";
import { createLiveStreamClient } from "@/lib/browser-stream-v1";
import { t } from "@/lib/i18n";
import { usePageVisible } from "@/lib/page-visible";
import { isRealBrowserPageUrl } from "@/lib/place";
import { api } from "@/state/store";
import { useStoreSelector } from "@/state/store-select";

type PageState = "unknown" | "real" | "blank";

const LIVE_TOOL_RETRY_MS = 1_500;
const LIVE_TOOL_MAX_RETRIES = 6;

function aspectFromSize(width: number, height: number): string | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  const ratio = width / height;
  if (ratio < 0.5 || ratio > 2.5) return `${Math.min(2.5, Math.max(0.5, ratio))} / 1`;
  return `${width} / ${height}`;
}

export interface ScreenBrowserPreviewState {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  visible: boolean;
  aspect: string | null;
}

/** Passively peeks at a bot's already-running built-in browser without cold-launching it or stealing control. */
export function useScreenBrowserPreview({
  botId,
  active,
  activityKey,
}: {
  botId: string;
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
  const [aspect, setAspect] = useState<string | null>(null);
  const [peekNonce, setPeekNonce] = useState(0);

  const shouldConnect = active && pageVisible && (streams || liveV1);

  useEffect(() => {
    liveRetriesRef.current = 0;
  }, [botId]);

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
      setAspect(null);
      return;
    }

    const target = canvasRef.current;
    let hasViewport = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    connectedRef.current = false;
    asleepRef.current = false;

    const updateAspect = (width: number, height: number) => {
      const next = aspectFromSize(width, height);
      if (next) setAspect(next);
    };

    const markUnavailable = () => {
      connectedRef.current = false;
      asleepRef.current = true;
      setHasFrame(false);
      setPageState("unknown");
      setAspect(null);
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
      if (!hasViewport || target.width !== 300 || target.height !== 150) {
        updateAspect(target.width, target.height);
      }
    });

    const events = {
      onFrame: (jpeg: ArrayBuffer) => painter.paint(jpeg),
      onViewport: (size: { width: number; height: number }) => {
        if (size.width > 0 && size.height > 0) hasViewport = true;
        updateAspect(size.width, size.height);
      },
      onConnectedChange: (connected: boolean) => {
        connectedRef.current = connected;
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

    const client = streams
      ? createPreviewStreamClient(
          { access: browserStreamAccess(botId, window.location, { peek: "1" }), maxWidth: 1120, maxHeight: 700, interactive: false },
          events,
        )
      : createLiveStreamClient(
          botId,
          events,
          (body, viewerId) => api(`/api/bots/${encodeURIComponent(botId)}/browser/action`, {
            method: "POST",
            body: JSON.stringify({ ...body, viewerId }),
            timeoutMs: 120_000,
          }),
          { viewer: "" },
          { peek: "1" },
          null,
        );

    return () => {
      if (retryTimer) clearTimeout(retryTimer);
      connectedRef.current = false;
      client.stop();
      painter.stop();
    };
  }, [botId, shouldConnect, streams, liveV1, peekNonce]);

  return {
    canvasRef,
    visible: shouldConnect && hasFrame && pageState !== "blank",
    aspect,
  };
}

export function ScreenBrowserPreview({
  canvasRef,
  visible,
  botName,
  onOpen,
}: {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  visible: boolean;
  botName: string;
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
        ? "group relative flex h-full w-full cursor-pointer items-center justify-center bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        : "hidden"}
    >
      <canvas
        ref={canvasRef}
        aria-label={t("browser.panel.pageLabel", { name: botName })}
        className="block h-full w-full object-contain transition group-hover:brightness-95 group-focus-visible:brightness-95"
      />
      <span className="pointer-events-none absolute right-2 top-2 flex items-center gap-1 rounded-md bg-black/70 px-2 py-1 text-[11px] font-medium text-white opacity-85 shadow-sm transition group-hover:opacity-100 group-focus-visible:opacity-100">
        <Maximize2 size={12} aria-hidden="true" />
        {t("computer.openBrowserTab")}
      </span>
    </button>
  );
}
