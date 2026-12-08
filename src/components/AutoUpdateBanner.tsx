import { Loader2, RefreshCw } from "lucide-react";
import { useAutoUpdater } from "@/hooks/use-auto-updater";
import { productName } from "@/lib/brand";
import { t } from "@/lib/i18n";

export function AutoUpdateBanner() {
  const { bridge, state, remainingSeconds } = useAutoUpdater();
  if (!bridge || !state) return null;

  const showCountdown = state.status === "ready" && state.autoRestartAt !== null && !state.autoRestartCancelled;
  const showInstalling = state.status === "installing";
  if (!showCountdown && !showInstalling) return null;

  const app = productName();
  const version = state.latestVersion ? `v${state.latestVersion}` : "";

  return (
    <aside
      role="status"
      aria-live="polite"
      data-auto-update-banner=""
      className="fixed right-5 bottom-5 z-50 w-[340px] max-w-[calc(100vw-2rem)] rounded-[16px] bg-menu p-4 shadow-(--shadow-float)"
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-ink/[0.06] text-ink">
          {showInstalling ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={16} aria-hidden="true" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium leading-5 text-ink">
            {showInstalling
              ? t("settings.updates.restarting")
              : t("settings.updates.countdown", { app, version, seconds: remainingSeconds ?? 1 })}
          </p>
          {showCountdown && state.notes && (
            <p className="mt-1 line-clamp-2 text-[12px] leading-4 text-ink-secondary">{state.notes}</p>
          )}
          {showCountdown && (
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                className="ui-button ui-button-primary"
                onClick={() => void bridge.install().catch(() => {})}
              >
                {t("settings.updates.restartNow")}
              </button>
              <button
                type="button"
                className="ui-button"
                onClick={() => void bridge.cancelRestart().catch(() => {})}
              >
                {t("settings.updates.later")}
              </button>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
