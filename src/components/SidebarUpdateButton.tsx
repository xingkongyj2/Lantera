import { useEffect, useRef, useState } from "react";
import { ArrowUpCircle, Loader2, RefreshCw } from "lucide-react";
import { useAutoUpdater } from "@/hooks/use-auto-updater";
import { productName } from "@/lib/brand";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";

export function SidebarUpdateButton({ variant = "simple" }: { variant?: "simple" | "rail" }) {
  const { bridge, state } = useAutoUpdater();
  const [popoverOpen, setPopoverOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!popoverOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setPopoverOpen(false);
      }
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
  const isChecking = state.status === "checking";
  const isInstalling = state.status === "installing";
  const versionTag = state.latestVersion ? `v${state.latestVersion}` : "";
  const app = productName();

  const tooltip = isReady
    ? t("settings.updates.sidebarReadyTooltip", { version: versionTag })
    : isDownloading
      ? (state.percent !== null ? t("settings.updates.downloading", { percent: state.percent }) : t("settings.updates.startingDownload"))
      : isChecking
        ? t("settings.updates.checking")
        : isInstalling
          ? t("settings.updates.restartingShort")
          : t("settings.updates.sidebarCheckTooltip");

  const handleClick = () => {
    if (isInstalling) return;
    if (isReady) {
      setPopoverOpen((open) => !open);
      return;
    }
    setPopoverOpen(true);
    if (!isChecking && !isDownloading) {
      void bridge.check().catch(() => {});
    }
  };

  const focus = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        data-sidebar-update={state.status}
        aria-label={tooltip}
        title={tooltip}
        aria-expanded={popoverOpen}
        onClick={handleClick}
        className={cn(
          "relative flex shrink-0 items-center justify-center rounded-xl text-[13px] font-medium leading-[18px] transition-colors",
          focus,
          variant === "rail"
            ? cn(
                "size-9",
                isReady ? "bg-accent text-white hover:brightness-110" : "text-ink-secondary hover:bg-ink/[0.06] hover:text-ink",
              )
            : isReady
              ? "h-9 gap-1 whitespace-nowrap bg-accent px-2.5 text-white hover:brightness-110"
              : isDownloading
                ? "h-9 gap-1 whitespace-nowrap bg-ink/[0.06] px-2 text-[12px] tabular-nums text-ink"
                : "size-9 text-ink-secondary hover:bg-ink/[0.05] hover:text-ink",
        )}
      >
        {isInstalling || isChecking ? (
          <Loader2 size={15} className="animate-spin" aria-hidden="true" />
        ) : isReady ? (
          <>
            <ArrowUpCircle size={15} aria-hidden="true" />
            {variant === "simple" && <span>{t("settings.updates.sidebarButtonReady")}</span>}
          </>
        ) : isDownloading ? (
          <>
            <Loader2 size={14} className="animate-spin" aria-hidden="true" />
            {variant === "simple" && <span>{state.percent !== null ? `${state.percent}%` : "…"}</span>}
          </>
        ) : (
          <RefreshCw size={15} aria-hidden="true" />
        )}
        {isReady && variant === "rail" && (
          <span aria-hidden="true" className="absolute right-1.5 top-1.5 size-2 rounded-full bg-success" />
        )}
      </button>

      {popoverOpen && (
        <div
          role="dialog"
          aria-label={t("settings.updates.title")}
          data-sidebar-update-popover=""
          className={cn(
            "absolute z-50 w-[264px] rounded-[16px] bg-menu p-3.5 text-left shadow-(--shadow-float)",
            variant === "rail" ? "bottom-0 left-full ml-2" : "bottom-full right-0 mb-2",
          )}
        >
          {isReady ? (
            <>
              <p className="text-[13px] font-semibold leading-5 text-ink">
                {t("settings.updates.confirmTitle", { app, version: versionTag })}
              </p>
              <p className="mt-1 text-[12px] leading-4 text-ink-secondary">
                {state.notes || t("settings.updates.confirmBody")}
              </p>
              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  data-confirm-update-restart=""
                  className="ui-button ui-button-primary flex-1"
                  onClick={() => {
                    setPopoverOpen(false);
                    void bridge.install().catch(() => {});
                  }}
                >
                  {t("settings.updates.confirmAction")}
                </button>
                <button
                  type="button"
                  className="ui-button"
                  onClick={() => setPopoverOpen(false)}
                >
                  {t("settings.updates.later")}
                </button>
              </div>
            </>
          ) : isDownloading ? (
            <>
              <p className="text-[13px] font-medium leading-5 text-ink">
                {state.status === "verifying"
                  ? t("settings.updates.verifying")
                  : state.percent !== null
                    ? t("settings.updates.downloading", { percent: state.percent })
                    : t("settings.updates.startingDownload")}
              </p>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-ink/[0.08]">
                <div
                  className="h-full rounded-full bg-accent transition-[width] duration-200"
                  style={{ width: `${Math.max(5, state.percent ?? 0)}%` }}
                />
              </div>
              <p className="mt-2 text-[12px] leading-4 text-ink-secondary">
                {t("settings.updates.autoDownloadSubtitle")}
              </p>
            </>
          ) : isChecking ? (
            <p className="text-[13px] leading-5 text-ink-secondary">{t("settings.updates.checking")}</p>
          ) : state.status === "up-to-date" ? (
            <div className="flex flex-col gap-1">
              <p className="text-[13px] font-medium leading-5 text-ink">{`${app} v${state.currentVersion}`}</p>
              <p className="text-[12px] leading-4 text-ink-secondary">{t("settings.updates.latest")}</p>
            </div>
          ) : state.status === "error" ? (
            <div className="flex flex-col gap-2">
              <p role="alert" className="text-[12px] leading-4 text-danger">
                {t("settings.updates.failed", { message: state.error || t("settings.updates.unknownError") })}
              </p>
              <button
                type="button"
                className="ui-button self-start"
                onClick={() => void bridge.check().catch(() => {})}
              >
                {t("settings.updates.check")}
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <p className="text-[13px] font-medium leading-5 text-ink">{`${app} v${state.currentVersion}`}</p>
              <p className="text-[12px] leading-4 text-ink-secondary">
                {!state.packaged ? t("settings.updates.devOnly") : t("settings.updates.noFeed")}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
