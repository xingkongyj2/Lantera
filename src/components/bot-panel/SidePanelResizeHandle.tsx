import { useEffect, useRef, useState, type RefObject } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import {
  BOT_PANEL_DEFAULT_WIDTH,
  BOT_PANEL_MAX_WIDTH,
  BOT_PANEL_MIN_WIDTH,
  clampBotPanelWidth,
  loadBotPanelWidth,
  saveBotPanelWidth,
} from "./side-panel";

function holdResizeCursor(active: boolean) {
  if (typeof document === "undefined") return;
  document.body.style.cursor = active ? "col-resize" : "";
  document.body.style.userSelect = active ? "none" : "";
}

export function useBotPanelWidth(panelRef: RefObject<HTMLElement | null>) {
  const viewportWidth = () => (typeof window !== "undefined" ? window.innerWidth : 1280);
  const [width, setWidth] = useState<number>(() => {
    const saved = loadBotPanelWidth();
    return clampBotPanelWidth(saved ?? BOT_PANEL_DEFAULT_WIDTH, viewportWidth());
  });
  const widthRef = useRef(width);
  widthRef.current = width;

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onResize = () => {
      const clamped = clampBotPanelWidth(widthRef.current, window.innerWidth);
      if (clamped !== widthRef.current) {
        widthRef.current = clamped;
        panelRef.current?.style.setProperty("--side-panel-w", `${clamped}px`);
        setWidth(clamped);
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [panelRef]);

  const preview = (wanted: number) => {
    const next = clampBotPanelWidth(wanted, viewportWidth());
    if (next === widthRef.current) return next;
    widthRef.current = next;
    panelRef.current?.style.setProperty("--side-panel-w", `${next}px`);
    return next;
  };

  const commit = (next: number) => {
    const clamped = clampBotPanelWidth(next, viewportWidth());
    widthRef.current = clamped;
    panelRef.current?.style.setProperty("--side-panel-w", `${clamped}px`);
    setWidth(clamped);
    saveBotPanelWidth(clamped === BOT_PANEL_DEFAULT_WIDTH ? null : clamped);
  };

  return {
    width,
    minWidth: BOT_PANEL_MIN_WIDTH,
    maxWidth: Math.min(BOT_PANEL_MAX_WIDTH, Math.max(BOT_PANEL_DEFAULT_WIDTH, Math.round(viewportWidth() - 360))),
    preview,
    commit,
    step: (delta: number) => commit(widthRef.current + delta),
    reset: () => commit(BOT_PANEL_DEFAULT_WIDTH),
  };
}

export type BotPanelSizing = ReturnType<typeof useBotPanelWidth>;

export function SidePanelResizeHandle({
  sizing,
  panelRef,
}: {
  sizing: BotPanelSizing;
  panelRef: RefObject<HTMLElement | null>;
}) {
  const [dragging, setDragging] = useState(false);
  const draggingRef = useRef(false);
  const lastRef = useRef(sizing.width);

  useEffect(() => () => holdResizeCursor(false), []);

  const finish = () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setDragging(false);
    holdResizeCursor(false);
    sizing.commit(lastRef.current);
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t("sidebar.resize")}
      aria-valuemin={sizing.minWidth}
      aria-valuemax={sizing.maxWidth}
      aria-valuenow={sizing.width}
      tabIndex={0}
      data-bot-panel-resize=""
      onDoubleClick={() => sizing.reset()}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        draggingRef.current = true;
        lastRef.current = sizing.width;
        setDragging(true);
        holdResizeCursor(true);
      }}
      onPointerMove={(event) => {
        if (!draggingRef.current) return;
        const rect = panelRef.current?.getBoundingClientRect();
        if (!rect) return;
        const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
        const wanted = rtl ? event.clientX - rect.left : rect.right - event.clientX;
        lastRef.current = sizing.preview(wanted);
      }}
      onPointerUp={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
        finish();
      }}
      onPointerCancel={finish}
      onKeyDown={(event) => {
        const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
        const widen = rtl ? "ArrowRight" : "ArrowLeft";
        const narrow = rtl ? "ArrowLeft" : "ArrowRight";
        if (event.key === widen) {
          event.preventDefault();
          sizing.step(20);
        } else if (event.key === narrow) {
          event.preventDefault();
          sizing.step(-20);
        } else if (event.key === "Home") {
          event.preventDefault();
          sizing.reset();
        }
      }}
      className="group/resize absolute inset-y-2 start-0 z-30 hidden w-2.5 cursor-col-resize select-none items-center justify-start ps-[2px] outline-none [-webkit-app-region:no-drag] focus-visible:outline-none md:flex"
    >
      <span
        aria-hidden="true"
        className={cn(
          "h-12 w-[3px] rounded-full transition-colors duration-150",
          dragging
            ? "bg-ink/45"
            : "bg-transparent group-hover/resize:bg-ink/25 group-focus-visible/resize:bg-focus",
        )}
      />
    </div>
  );
}
