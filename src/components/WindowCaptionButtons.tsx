import { useEffect, useState, type CSSProperties } from "react";
import { Minus, Square, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useDesktopCapabilities, WindowDragStrip } from "./DesktopCapabilities";

function RestoreIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 11 11" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
      <path d="M3.2 3.2V1.6h6.2v6.2H7.8" />
      <rect x="1.6" y="3.2" width="6.2" height="6.2" rx="0.5" />
    </svg>
  );
}

/** Drawn by the renderer because the WCO overlay API cannot style hover. They fill the right end of the window frame's
 * top bar (AppTopBar or WindowFrameBar), which keeps their width clear. */
export function WindowCaptionButtons({ visible, tall = false, className }: { visible: boolean; tall?: boolean; className?: string }) {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    const controls = window.ogb?.windowControls;
    if (!controls) return;
    let alive = true;
    void controls.state().then(({ maximized }) => {
      if (alive) setMaximized(maximized);
    });
    const unsubscribe = controls.onMaximizedChanged((value) => setMaximized(value));
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  if (!visible) return null;
  const controls = window.ogb?.windowControls;

  // SAFETY: Electron's -webkit-app-region is not in React's CSSProperties type; the renderer accepts it as an inline
  // style.
  const noDrag = { WebkitAppRegion: "no-drag" } as CSSProperties;
  const captionButton = cn(
    "flex w-11 items-center justify-center text-ink-secondary transition-colors",
    tall ? "h-[38px]" : "h-7",
    "hover:bg-raised hover:text-ink active:bg-raised/60",
  );

  return (
    <div
      data-window-caption-buttons=""
      style={noDrag}
      // z-40: above docked panels (z-20/z-40, earlier in the DOM); portaled centre-screen modals (z-50) still paint over.
      className={cn("absolute right-0 top-0 z-40 flex items-stretch", className)}
    >
      <button
        type="button"
        aria-label={t("window.minimize")}
        title={t("window.minimize")}
        className={captionButton}
        onClick={() => void controls?.minimize()}
      >
        <Minus size={14} aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label={maximized ? t("window.restore") : t("window.maximize")}
        title={maximized ? t("window.restore") : t("window.maximize")}
        className={captionButton}
        onClick={() => void controls?.toggleMaximize()}
      >
        {maximized ? <RestoreIcon /> : <Square size={11} aria-hidden="true" />}
      </button>
      <button
        type="button"
        aria-label={t("window.close")}
        title={t("window.close")}
        className={cn(captionButton, "hover:bg-danger hover:text-danger-ink active:bg-danger/85")}
        onClick={() => void controls?.close()}
      >
        <X size={15} aria-hidden="true" />
      </button>
    </div>
  );
}

/** Drag strip + Windows caption buttons for standalone full-screen views outside Shell (onboarding, recovery, pairing, updates). */
export function WindowOverlayChrome({ className }: { className?: string }) {
  const { capabilities } = useDesktopCapabilities();
  const visible = capabilities.windowChrome === "win-caption" && Boolean(typeof window !== "undefined" && window.ogb?.windowControls);
  return (
    <>
      <WindowDragStrip className="fixed left-[var(--rail-beside,0px)] right-0 top-0 z-[105] h-[38px]" />
      <WindowCaptionButtons visible={visible} tall className={cn("fixed right-0 top-0 z-[110]", className)} />
    </>
  );
}
