import { useEffect } from "react";
import { Check, RefreshCw, X } from "lucide-react";
import { useAutoUpdater } from "@/hooks/use-auto-updater";
import { productName } from "@/lib/brand";
import { t } from "@/lib/i18n";
import { TuanziMascot } from "./tuanzi";

export function AutoUpdateBanner() {
  const { bridge, state, remainingSeconds } = useAutoUpdater();

  const justUpdatedFrom = state?.justUpdatedFrom ?? null;
  useEffect(() => {
    if (!justUpdatedFrom || !bridge) return;
    const timer = window.setTimeout(() => {
      void bridge.dismissJustUpdated().catch(() => {});
    }, 5_500);
    return () => window.clearTimeout(timer);
  }, [justUpdatedFrom, bridge]);

  if (!bridge || !state) return null;

  const app = productName();

  // Post-update welcome-back celebration pill
  if (justUpdatedFrom && state.status !== "installing") {
    const version = `v${state.currentVersion}`;
    return (
      <aside
        role="status"
        aria-live="polite"
        data-just-updated-banner=""
        className="animate-pop-in motion-reduce:animate-none fixed right-5 bottom-5 z-50 flex w-[320px] max-w-[calc(100vw-2rem)] items-center gap-3 rounded-[18px] bg-menu p-3.5 shadow-[0_4px_14px_rgb(28_24_20/0.06),0_18px_36px_-10px_rgb(28_24_20/0.16),0_0_0_0.5px_rgb(20_20_22/0.06)]"
      >
        <div className="relative flex size-10 shrink-0 items-center justify-center rounded-2xl bg-ink/[0.04]">
          <TuanziMascot variant="blob" mood="happy" size={34} animated shadow={false} />
          <span
            aria-hidden="true"
            className="absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full bg-[#22B573] text-white shadow-sm"
          >
            <Check size={10} strokeWidth={3} />
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold leading-5 text-ink">
            {t("settings.updates.justUpdatedTitle", { app, version })}
          </p>
          <p className="mt-0.5 text-[12px] leading-4 text-ink-secondary">
            {t("settings.updates.justUpdatedSubtitle")}
          </p>
        </div>
        <button
          type="button"
          aria-label={t("common.close")}
          onClick={() => void bridge.dismissJustUpdated().catch(() => {})}
          className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-tertiary transition-colors hover:bg-ink/[0.06] hover:text-ink"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </aside>
    );
  }

  // Optional opt-in auto-restart countdown card
  const showCountdown = state.status === "ready" && state.autoRestartAt !== null && !state.autoRestartCancelled;
  if (!showCountdown) return null;

  const version = state.latestVersion ? `v${state.latestVersion}` : "";

  return (
    <aside
      role="status"
      aria-live="polite"
      data-auto-update-banner=""
      className="animate-pop-in motion-reduce:animate-none fixed right-5 bottom-5 z-50 w-[340px] max-w-[calc(100vw-2rem)] rounded-[18px] bg-menu p-4 shadow-[0_4px_14px_rgb(28_24_20/0.06),0_18px_36px_-10px_rgb(28_24_20/0.16),0_0_0_0.5px_rgb(20_20_22/0.06)]"
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-ink/[0.06] text-ink">
          <RefreshCw size={15} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium leading-5 text-ink">
            {t("settings.updates.countdown", { app, version, seconds: remainingSeconds ?? 1 })}
          </p>
          {state.notes && (
            <p className="mt-1 line-clamp-2 text-[12px] leading-4 text-ink-secondary">{state.notes}</p>
          )}
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              className="flex h-8 cursor-pointer items-center justify-center rounded-full bg-ink px-3.5 text-[12.5px] font-medium text-app transition-opacity hover:opacity-90"
              onClick={() => void bridge.install().catch(() => {})}
            >
              {t("settings.updates.restartNow")}
            </button>
            <button
              type="button"
              className="flex h-8 cursor-pointer items-center justify-center rounded-full px-3 text-[12.5px] font-medium text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink"
              onClick={() => void bridge.cancelRestart().catch(() => {})}
            >
              {t("settings.updates.later")}
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
