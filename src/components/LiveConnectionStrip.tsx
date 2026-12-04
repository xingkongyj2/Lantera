import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { retryLiveEvents } from "@/lib/live-events";
import { noteRefusedRequest } from "@/lib/session-ended";
import { OfflineSignalIcon } from "./PlaceIcons";

export const RECONNECTING_AFTER_MS = 4_000;
export const CONNECTION_HELP_AFTER_MS = 20_000;

interface OverlayBounds {
  left: number;
  top: number;
  width: number;
}

const MAIN_TOP_INSET = 12;

function useMainOverlayBounds(active: boolean) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [bounds, setBounds] = useState<OverlayBounds | null>(null);
  useLayoutEffect(() => {
    if (!active) {
      setBounds(null);
      return;
    }
    const host = hostRef.current;
    const row = host?.parentElement;
    if (!host || !row) return;
    let observedMain: HTMLElement | null = null;
    const measure = () => {
      const anchor = host.offsetParent instanceof HTMLElement ? host.offsetParent : row;
      const main = row.querySelector<HTMLElement>(":scope > main") ?? row.querySelector<HTMLElement>("main");
      if (main !== observedMain) {
        if (observedMain) resizes?.unobserve(observedMain);
        if (main) resizes?.observe(main);
        observedMain = main;
      }
      if (!main) {
        setBounds(null);
        return;
      }
      const anchorRect = anchor.getBoundingClientRect();
      const mainRect = main.getBoundingClientRect();
      if (mainRect.width <= 0 || anchorRect.width <= 0) {
        setBounds(null);
        return;
      }
      const next: OverlayBounds = {
        left: Math.max(0, Math.round(mainRect.left - anchorRect.left)),
        top: Math.max(0, Math.round(mainRect.top - anchorRect.top)) + MAIN_TOP_INSET,
        width: Math.round(mainRect.width),
      };
      setBounds((prev) =>
        prev && prev.left === next.left && prev.top === next.top && prev.width === next.width ? prev : next,
      );
    };
    const resizes = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    if (host.offsetParent instanceof HTMLElement) resizes?.observe(host.offsetParent);
    const swaps = typeof MutationObserver === "function" ? new MutationObserver(measure) : null;
    swaps?.observe(row, { childList: true });
    window.addEventListener("resize", measure);
    measure();
    return () => {
      resizes?.disconnect();
      swaps?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [active]);
  return { hostRef, bounds };
}

/** The live stream is down: replies wait until it is back. A blip shorter than a few seconds says nothing. */
export function LiveConnectionStrip({ connected, hydrated }: { connected: boolean; hydrated: boolean }) {
  const [late, setLate] = useState(false);
  const [help, setHelp] = useState(false);
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine !== false);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  useEffect(() => {
    setLate(false);
    setHelp(false);
    if (connected || !online) return;
    const probe = setTimeout(() => noteRefusedRequest(), RECONNECTING_AFTER_MS);
    const timer = setTimeout(() => setLate(true), RECONNECTING_AFTER_MS);
    const helpTimer = setTimeout(() => { setHelp(true); noteRefusedRequest(); }, CONNECTION_HELP_AFTER_MS);
    return () => { clearTimeout(probe); clearTimeout(timer); clearTimeout(helpTimer); };
  }, [connected, online]);
  const notice = !online ? "offline" : !connected && late && (hydrated || help) ? "reconnecting" : null;
  const { hostRef, bounds } = useMainOverlayBounds(notice !== null);
  if (!notice) return null;
  const showHelp = notice === "reconnecting" && help;
  return (
    <div
      ref={hostRef}
      style={bounds ? { left: bounds.left, top: bounds.top, width: bounds.width } : undefined}
      className={cn(
        "pointer-events-none absolute z-[35] flex justify-center px-14 md:px-4",
        !bounds && "inset-x-0 top-3",
      )}
    >
      <div
        role="status"
        data-live-connection={notice}
        className={cn(
          "live-connection-pill pointer-events-auto flex max-w-full items-center gap-2 text-[13px] leading-[18px] text-ink",
          showHelp
            ? "max-w-[540px] flex-wrap rounded-2xl py-2 ps-2.5 pe-2.5 sm:flex-nowrap"
            : "rounded-full py-1.5 ps-2 pe-3.5",
        )}
      >
        <span
          aria-hidden="true"
          data-live-connection-badge={notice === "offline" || showHelp ? "warn" : "sync"}
          className="live-connection-badge flex size-[22px] shrink-0 items-center justify-center rounded-full"
        >
          {notice === "offline" ? (
            <OfflineSignalIcon size={13} />
          ) : (
            <Loader2 size={13} className="motion-safe:animate-spin" />
          )}
        </span>
        <span className="min-w-0 leading-[18px]">
          {t(notice === "offline" ? "liveConnection.offline" : showHelp ? "liveConnection.help" : "liveConnection.reconnecting")}
        </span>
        {showHelp && (
          <button
            type="button"
            onClick={retryLiveEvents}
            className="live-connection-retry shrink-0 rounded-full px-3 py-1 text-[12px] font-medium leading-4 transition-[background-color,transform] duration-[120ms] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {t("liveConnection.retry")}
          </button>
        )}
      </div>
    </div>
  );
}
