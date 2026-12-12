import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";

import type { Surface } from "../../shared/wire";
import { browserPaneSnapshotKey, getBrowserPaneSnapshot, subscribeBrowserPaneSnapshot } from "@/lib/browser-pane-snapshot";
import { browserStreamAccess, createPreviewFramePainter, createPreviewStreamClient } from "@/lib/browser-stream-client";
import { createLiveStreamClient } from "@/lib/browser-stream-v1";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { listenLiveFrames } from "@/lib/live-events";
import { usePageVisible } from "@/lib/page-visible";
import { api } from "@/state/store";
import { useStoreSelector } from "@/state/store-select";
import { BrowserWindowIcon, CloudDesktopIcon, HandoffTakeOverIcon, LocalMacIcon } from "./PlaceIcons";

/** What the card shows of the place while it waits: the live page, the newest frame, or that it is connecting. */
export type PreviewPhase = "connecting" | "live" | "frame" | "none";

function aspectFromSize(width: number, height: number): string | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  const ratio = width / height;
  if (ratio < 0.5 || ratio > 2.5) return `${Math.min(2.5, Math.max(0.5, ratio))} / 1`;
  return `${width} / ${height}`;
}

/**
 * The place a handoff names, live at the card's width: the bot's browser as a watch-only stream (it neither sizes the
 * page nor takes control), else the newest screen frame the bot's work sent. The whole picture is the Take over button.
 */
export function HandoffPreview({ botId, threadId, resourceThread, place, label, onOpen, disabled = false, still }: {
  botId: string;
  threadId: string;
  /** The bot's own conversation where its browser works, for a card asked in a room: the page streams from there. */
  resourceThread?: string;
  place: Surface;
  /** The button's name for screen readers: what pressing it does. */
  label: string;
  onOpen: () => void;
  disabled?: boolean;
  /** A fixed picture instead of a live one (previews of the card itself). */
  still?: string | null;
}) {
  const visible = usePageVisible();
  const browserEngine = useStoreSelector((state) => state.config?.browserEngine);
  const featuresBrowser = useStoreSelector((state) => state.config?.features?.browser === true);
  const botProfile = useStoreSelector((state) => state.bots.find((bot) => bot.id === botId)?.browserProfile ?? null);
  const externalMode = browserEngine?.mode === "external";
  const streams = !externalMode && browserEngine?.engine === "chrome";
  const liveV1 = !externalMode && !streams && browserEngine?.kind !== "unavailable" && (browserEngine?.kind === "engine" || browserEngine?.engine === "agent-browser" || (!browserEngine && featuresBrowser));
  const canvas = useRef<HTMLCanvasElement>(null);
  const livePaintedRef = useRef(false);
  const [phase, setPhase] = useState<PreviewPhase>(still ? "frame" : (externalMode && place === "browser") ? "none" : "connecting");
  const [frame, setFrame] = useState<string | null>(still ?? null);
  const [aspect, setAspect] = useState<string | null>(null);
  const updateAspect = (width: number, height: number) => {
    const next = aspectFromSize(width, height);
    if (next) setAspect(next);
  };
  const live = still === undefined && place === "browser" && (streams || liveV1);
  const browserThread = resourceThread ?? threadId;
  const snapshotKey = browserPaneSnapshotKey(botId, browserThread || null, botProfile);
  const streaming = live && visible;

  useLayoutEffect(() => {
    livePaintedRef.current = false;
    if (!streams || still !== undefined || place !== "browser" || !canvas.current) return;
    const paintSnapshot = (source: HTMLCanvasElement) => {
      const target = canvas.current;
      if (!target || livePaintedRef.current || source.width < 1 || source.height < 1) return;
      if (target.width !== source.width || target.height !== source.height) {
        target.width = source.width;
        target.height = source.height;
      }
      const ctx = target.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, target.width, target.height);
      ctx.drawImage(source, 0, 0, target.width, target.height);
      updateAspect(source.width, source.height);
      setPhase("live");
    };
    const cached = getBrowserPaneSnapshot(snapshotKey);
    if (cached) paintSnapshot(cached);
    return subscribeBrowserPaneSnapshot(snapshotKey, (next) => paintSnapshot(next));
  }, [streams, still, place, snapshotKey]);

  useEffect(() => {
    if (!streaming || !canvas.current) return;
    const target = canvas.current;
    let hasViewport = false;
    const painter = createPreviewFramePainter(target, () => {
      livePaintedRef.current = true;
      setPhase("live");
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
      onConnectedChange: () => undefined,
      onUnauthorized: () => setPhase((now) => (now === "live" ? now : "none")),
      onGone: () => setPhase((now) => (now === "live" ? now : "none")),
      onMessage: (message: Readonly<Record<string, unknown>>) => {
        if (message.type === "asleep") setPhase((now) => (now === "live" ? now : "none"));
      },
    };
    // Match ScreenBrowserPreview's Retina cap so PaneEndpoint's shared screencast never downgrades Screen sharpness.
    const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 2);
    const client = streams
      ? createPreviewStreamClient(
          { access: browserStreamAccess(botId, window.location, { threadId: browserThread }), maxWidth: Math.round(1280 * dpr), maxHeight: Math.round(800 * dpr), interactive: false },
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
          { peek: "1", threadId: browserThread },
          null,
        );
    const settle = setTimeout(() => setPhase((now) => (now === "connecting" ? "none" : now)), 12_000);
    return () => { clearTimeout(settle); client.stop(); painter.stop(); };
  }, [streaming, streams, botId, browserThread]);

  const seen = useStoreSelector((state) => {
    const row = state.bots.find((bot) => bot.id === botId)?.messages.findLast((one) => one.kind === "screen" && one.png);
    return row?.png ? `data:${row.mime ?? "image/png"};base64,${row.png}` : null;
  });
  useEffect(() => {
    if (still !== undefined || !seen) return;
    setFrame((now) => now ?? seen);
    if (!live) setPhase((now) => (now === "connecting" || now === "none" ? "frame" : now));
  }, [live, still, seen]);
  useEffect(() => {
    if (live || still !== undefined || place !== "cloud") return;
    const controller = new AbortController();
    api(`/api/bots/${encodeURIComponent(botId)}/computer/screenshot?threadId=${encodeURIComponent(threadId)}`, { method: "POST", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]) })
      .then(({ png, format }: { png?: unknown; format?: unknown }) => {
        if (typeof png !== "string" || !png) return;
        setFrame(`data:${format === "jpeg" ? "image/jpeg" : "image/png"};base64,${png}`);
        setPhase("frame");
      }, () => undefined);
    return () => controller.abort();
  }, [live, still, place, botId, threadId]);

  useEffect(() => {
    if (still !== undefined) return;
    const surface = place === "browser" ? "browser" : "computer";
    const stop = listenLiveFrames({ screens: true, onFrame: (next) => {
      if (next.kind !== "screen" || next.botId !== botId || next.threadId !== threadId || (next.surface && next.surface !== surface)) return;
      setFrame(`data:${next.mime ?? "image/png"};base64,${next.png}`);
      setPhase((now) => (now === "live" ? now : "frame"));
    } });
    if (live) return () => { stop(); };
    const settle = setTimeout(() => setPhase((now) => (now === "connecting" ? "none" : now)), 8_000);
    return () => { stop(); clearTimeout(settle); };
  }, [live, still, place, botId, threadId]);

  const emptyIcon = place === "browser"
    ? <BrowserWindowIcon size={22} />
    : place === "cloud"
      ? <CloudDesktopIcon size={22} />
      : <LocalMacIcon size={22} />;

  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={disabled}
      aria-label={label}
      data-preview-phase={phase}
      style={{ aspectRatio: aspect ?? "16 / 9" }}
      className="group relative block w-full overflow-hidden border-y border-ink/[0.06] bg-ink/[0.035] text-ink-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus disabled:cursor-wait"
    >
      {frame && phase !== "live" && (
        <img
          src={frame}
          alt=""
          onLoad={(event) => updateAspect(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)}
          className="absolute inset-0 h-full w-full object-contain"
        />
      )}
      {live && <canvas ref={canvas} aria-hidden="true" className={cn("absolute inset-0 h-full w-full object-contain", phase !== "live" && "opacity-0")} />}
      {(phase === "connecting" || phase === "none") && !frame && (
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-[13px] text-ink-secondary transition-opacity duration-[120ms] group-hover:opacity-0 group-focus-within:opacity-0 touch:opacity-0 motion-reduce:transition-none">
          {phase === "connecting" && (!live || streaming)
            ? <><Loader2 size={18} aria-hidden="true" className="motion-safe:animate-spin" />{t("handoff.connecting")}</>
            : <>{emptyIcon}{t("handoff.noPicture")}</>}
        </span>
      )}
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition-[opacity,background-color] duration-[120ms] ease-out group-hover:bg-ink/10 group-hover:opacity-100 group-focus-within:bg-ink/10 group-focus-within:opacity-100 touch:opacity-100 motion-reduce:transition-none">
        <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-black/75 px-3 text-[13px] font-medium text-white shadow-sm">
          <HandoffTakeOverIcon size={15} />{t("handoff.takeOver")}
        </span>
      </span>
    </button>
  );
}
