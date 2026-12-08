import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, ArrowUp } from "lucide-react";
import { useAutoUpdater } from "@/hooks/use-auto-updater";
import { productName } from "@/lib/brand";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { TuanziMascot } from "./tuanzi";

function ProgressRing({ percent, size = 14 }: { percent: number; size?: number }) {
  const stroke = 1.75;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(4, Math.min(100, percent));
  const dashOffset = circumference * (1 - clamped / 100);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90 shrink-0" aria-hidden="true">
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeOpacity={0.16}
        strokeWidth={stroke}
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={dashOffset}
        className="transition-[stroke-dashoffset] duration-300 ease-out"
      />
      <circle cx={size / 2} cy={size / 2} r={1.6} fill="#22B573" />
    </svg>
  );
}

function formatMegabytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface PopoverPlacement {
  left: number;
  bottom: number;
  width: number;
}

export function SidebarUpdateButton({ variant = "simple" }: { variant?: "simple" | "rail" }) {
  const { bridge, state } = useAutoUpdater();
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [placement, setPlacement] = useState<PopoverPlacement | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!popoverOpen) return;
    const measure = () => {
      const anchor = rootRef.current?.closest<HTMLElement>("[data-sidebar-footer-dock]") ?? rootRef.current;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      const vw = window.innerWidth || 1024;
      const vh = window.innerHeight || 768;
      if (variant === "rail") {
        const width = 264;
        setPlacement({
          left: Math.min(rect.right + 10, Math.max(12, vw - width - 12)),
          bottom: Math.max(12, vh - rect.bottom),
          width,
        });
      } else {
        const width = Math.min(Math.max(rect.width, 256), Math.max(220, vw - 24));
        const left = Math.max(12, Math.min(rect.left, vw - width - 12));
        setPlacement({
          left,
          bottom: Math.max(12, vh - rect.top + 8),
          width,
        });
      }
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [popoverOpen, variant]);

  useEffect(() => {
    if (!popoverOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setPopoverOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPopoverOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [popoverOpen]);

  if (!bridge || !state || !state.supported) return null;

  const isReady = state.status === "ready";
  const isDownloading = state.status === "downloading" || state.status === "verifying";
  if (!isReady && !isDownloading) return null;

  const currentTag = `v${state.currentVersion}`;
  const versionTag = state.latestVersion ? `v${state.latestVersion}` : "";
  const app = productName();
  const displayPercent = state.status === "verifying" ? 99 : Math.max(0, Math.min(99, state.percent ?? 0));
  const transferredText = formatMegabytes(state.transferred);
  const totalText = formatMegabytes(state.total);

  const tooltip = isReady
    ? t("settings.updates.sidebarReadyTooltip", { version: versionTag })
    : state.status === "verifying"
      ? t("settings.updates.verifying")
      : state.percent !== null
        ? t("settings.updates.downloading", { percent: state.percent })
        : t("settings.updates.startingDownload");

  const focus = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

  const popover = popoverOpen && placement && typeof document !== "undefined" ? createPortal(
    <div
      ref={popoverRef}
      role="dialog"
      aria-label={t("settings.updates.title")}
      data-sidebar-update-popover=""
      style={{ left: placement.left, bottom: placement.bottom, width: placement.width }}
      className="animate-pop-in motion-reduce:animate-none fixed z-50 overflow-hidden rounded-[20px] bg-menu text-left shadow-[0_4px_14px_rgb(28_24_20/0.06),0_20px_42px_-12px_rgb(28_24_20/0.18),0_0_0_0.5px_rgb(20_20_22/0.06)]"
    >
      {isReady ? (
        <>
          <div className="flex items-center gap-3 bg-ink/[0.025] px-4 py-3.5">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-menu shadow-[0_2px_8px_rgb(28_24_20/0.07)]">
              <TuanziMascot variant="blob" mood="happy" size={38} animated shadow={false} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-ink/[0.06] px-2 py-0.5 font-mono text-[10.5px] font-medium text-ink">
                <span className="text-ink-secondary">{currentTag}</span>
                <ArrowRight size={10} aria-hidden="true" className="update-arrow-glide text-ink-secondary" />
                <span>{versionTag}</span>
              </div>
              <p className="mt-1 truncate text-[13px] font-semibold leading-5 text-ink">
                {t("settings.updates.confirmTitle", { app, version: "" }).replace(/\s+/g, " ").trim()}
              </p>
            </div>
          </div>

          <div className="px-4 pb-4 pt-3">
            <p className="text-[12.5px] leading-[19px] text-ink-secondary">
              {state.notes || t("settings.updates.confirmBody")}
            </p>
            <div className="mt-3.5 flex items-center gap-1.5">
              <button
                type="button"
                data-confirm-update-restart=""
                className="update-pill-sheen flex h-8 flex-1 cursor-pointer items-center justify-center rounded-full bg-ink px-3.5 text-[12.5px] font-medium text-app transition-opacity hover:opacity-90 active:scale-[0.99]"
                onClick={() => {
                  setPopoverOpen(false);
                  void bridge.install().catch(() => {});
                }}
              >
                {t("settings.updates.confirmAction")}
              </button>
              <button
                type="button"
                className="flex h-8 shrink-0 cursor-pointer items-center justify-center rounded-full px-3 text-[12.5px] font-medium text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink"
                onClick={() => setPopoverOpen(false)}
              >
                {t("settings.updates.later")}
              </button>
            </div>
          </div>
        </>
      ) : (
        <div className="p-4">
          <div className="flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-ink/[0.04]">
              <TuanziMascot variant="blob" mood="working" size={34} animated shadow={false} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <p className="truncate text-[12.5px] font-semibold leading-5 text-ink">
                  {state.status === "verifying" ? t("settings.updates.verifying") : t("settings.updates.downloadingTitle")}
                </p>
                <span className="font-mono text-[12px] font-semibold tabular-nums text-ink">
                  {`${displayPercent}%`}
                </span>
              </div>
              <div className="mt-0.5 flex items-center justify-between text-[11px] text-ink-secondary">
                <span className="font-mono">{versionTag || currentTag}</span>
                {transferredText && totalText && (
                  <span className="tabular-nums">{`${transferredText} / ${totalText}`}</span>
                )}
              </div>
            </div>
          </div>
          <div className="relative mt-3 h-1.5 w-full overflow-hidden rounded-full bg-ink/[0.07]">
            <div
              className="update-liquid-shimmer relative h-full overflow-hidden rounded-full bg-ink transition-[width] duration-300 ease-out"
              style={{ width: `${Math.max(6, displayPercent)}%` }}
            />
          </div>
          <p className="mt-2.5 text-[11.5px] leading-[17px] text-ink-secondary">
            {t("settings.updates.autoDownloadSubtitle")}
          </p>
        </div>
      )}
    </div>,
    document.body,
  ) : null;

  return (
    <div ref={rootRef} className="relative flex shrink-0 items-center">
      <button
        type="button"
        data-sidebar-update={state.status}
        aria-label={tooltip}
        title={tooltip}
        aria-expanded={popoverOpen}
        onClick={() => setPopoverOpen((open) => !open)}
        className={cn(
          "group relative flex shrink-0 cursor-pointer items-center justify-center overflow-hidden transition-all",
          focus,
          variant === "rail"
            ? cn(
                "size-8 rounded-full",
                isReady
                  ? "update-pill-sheen bg-ink text-app shadow-[0_1px_3px_rgb(0_0_0/0.16)] hover:opacity-90"
                  : "bg-ink/[0.045] text-ink hover:bg-ink/[0.075]",
              )
            : isReady
              ? "update-pill-sheen h-7 gap-1.5 whitespace-nowrap rounded-full bg-ink px-2.5 text-[12px] font-medium leading-none tracking-[-0.01em] text-app shadow-[0_1px_3px_rgb(0_0_0/0.16)] hover:opacity-90 active:scale-[0.98]"
              : "h-7 gap-1.5 whitespace-nowrap rounded-full bg-ink/[0.04] px-2.5 text-[11.5px] font-medium leading-none tracking-[-0.01em] tabular-nums text-ink hover:bg-ink/[0.07]",
        )}
      >
        {/* Liquid-fill progress backdrop during downloading */}
        {isDownloading && variant === "simple" && (
          <span
            aria-hidden="true"
            className="update-liquid-shimmer pointer-events-none absolute inset-y-0 left-0 bg-ink/[0.07] transition-[width] duration-300 ease-out"
            style={{ width: `${Math.max(10, displayPercent)}%` }}
          />
        )}

        {isReady ? (
          <>
            <span className="relative flex size-1.5 shrink-0 items-center justify-center" aria-hidden="true">
              <span className="update-pulse-ring absolute inset-0 rounded-full bg-[#22B573]" />
              <span className="relative size-1.5 rounded-full bg-[#22B573]" />
            </span>
            {variant === "simple" && <span className="relative">{t("settings.updates.sidebarButtonReady")}</span>}
            <ArrowUp
              size={12}
              strokeWidth={2.25}
              aria-hidden="true"
              className="relative shrink-0 transition-transform duration-200 group-hover:-translate-y-0.5"
            />
          </>
        ) : (
          <>
            <span className="relative flex items-center">
              <ProgressRing percent={displayPercent} size={variant === "rail" ? 16 : 14} />
            </span>
            {variant === "simple" && <span className="relative">{`${displayPercent}%`}</span>}
          </>
        )}
      </button>
      {popover}
    </div>
  );
}
