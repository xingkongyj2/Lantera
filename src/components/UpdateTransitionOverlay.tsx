import { ArrowRight, Check } from "lucide-react";
import { useAutoUpdater } from "@/hooks/use-auto-updater";
import { productName } from "@/lib/brand";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { TuanziLoader } from "./tuanzi";
import { WindowOverlayChrome } from "./WindowCaptionButtons";
import type { AutoUpdaterInstallStage } from "../../electron/auto-updater.mjs";

const STAGE_ORDER: AutoUpdaterInstallStage[] = ["extracting", "closing", "relaunching"];

export function UpdateTransitionOverlay() {
  const { state } = useAutoUpdater();
  if (!state || state.status !== "installing") return null;

  const app = productName();
  const currentTag = `v${state.currentVersion}`;
  const nextTag = state.latestVersion ? `v${state.latestVersion}` : "";
  const activeIndex = Math.max(0, STAGE_ORDER.indexOf(state.installStage ?? "extracting"));

  const steps: Array<{ id: AutoUpdaterInstallStage; label: string }> = [
    { id: "extracting", label: t("settings.updates.stepExtracting") },
    { id: "closing", label: t("settings.updates.stepClosing") },
    { id: "relaunching", label: t("settings.updates.stepRelaunching", { app }) },
  ];

  return (
    <div
      role="status"
      aria-live="polite"
      data-update-transition-overlay=""
      className="update-overlay-in fixed inset-0 z-[100] flex items-center justify-center bg-app/92 backdrop-blur-xl select-none"
    >
      <WindowOverlayChrome />
      <div className="relative flex w-full max-w-[360px] flex-col items-center px-6 text-center">
        {/* Concentric Lantera orbital rings framing the bouncing 小团子 mascot */}
        <div className="relative flex size-[156px] items-center justify-center">
          <svg
            width="156"
            height="156"
            viewBox="0 0 156 156"
            fill="none"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 text-ink"
          >
            <circle
              cx="78"
              cy="78"
              r="72"
              stroke="currentColor"
              strokeOpacity="0.09"
              strokeWidth="1"
              strokeDasharray="4 7"
              className="update-orbit-cw"
            />
            <circle
              cx="78"
              cy="78"
              r="56"
              stroke="currentColor"
              strokeOpacity="0.14"
              strokeWidth="1.2"
              strokeDasharray="24 14"
              strokeLinecap="round"
              className="update-orbit-ccw"
            />
            <circle cx="78" cy="6" r="2.5" fill="#22B573" className="update-orbit-cw" />
          </svg>
          <div className="relative z-10 translate-y-1">
            <TuanziLoader size="lg" />
          </div>
        </div>

        {/* Version transition pill */}
        <div className="mt-2 inline-flex items-center gap-2 rounded-full bg-ink/[0.05] px-3 py-1 font-mono text-[11.5px] font-medium text-ink">
          <span className="text-ink-secondary">{currentTag}</span>
          <ArrowRight size={12} aria-hidden="true" className="update-arrow-glide text-ink-secondary" />
          <span className="text-ink">{nextTag || currentTag}</span>
        </div>

        <h2 className="mt-4 text-[18px] font-semibold tracking-[-0.015em] text-ink">
          {t("settings.updates.stageTitle", { app })}
        </h2>
        <p className="mt-1.5 text-[13px] leading-[19px] text-ink-secondary">
          {t("settings.updates.stageSubtitle", { app })}
        </p>

        {/* Live 3-step install progress */}
        <ol className="mt-6 flex w-full flex-col gap-2.5 rounded-[18px] bg-menu p-4 text-left shadow-[0_2px_10px_rgb(28_24_20/0.05),0_12px_28px_-10px_rgb(28_24_20/0.09),0_0_0_0.5px_rgb(20_20_22/0.06)]">
          {steps.map((step, index) => {
            const done = index < activeIndex;
            const active = index === activeIndex;
            return (
              <li key={step.id} data-update-step={step.id} data-step-state={done ? "done" : active ? "active" : "pending"} className="flex items-center gap-2.5">
                <span
                  className={cn(
                    "relative flex size-5 shrink-0 items-center justify-center rounded-full transition-colors duration-300",
                    done
                      ? "bg-[#22B573] text-white"
                      : active
                        ? "bg-ink text-app"
                        : "bg-ink/[0.07] text-ink-tertiary",
                  )}
                >
                  {done ? (
                    <Check size={11} strokeWidth={2.8} aria-hidden="true" />
                  ) : active ? (
                    <>
                      <span aria-hidden="true" className="update-pulse-ring absolute inset-0 rounded-full bg-ink/40" />
                      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                    </>
                  ) : (
                    <span aria-hidden="true" className="size-1.5 rounded-full bg-current opacity-40" />
                  )}
                </span>
                <span
                  className={cn(
                    "text-[12.5px] leading-5 transition-colors duration-200",
                    done ? "text-ink-secondary" : active ? "font-medium text-ink" : "text-ink-tertiary",
                  )}
                >
                  {step.label}
                </span>
              </li>
            );
          })}
        </ol>

        {/* Silky shimmer progress rail */}
        <div className="mt-5 h-[3px] w-40 overflow-hidden rounded-full bg-ink/[0.08]">
          <div className="update-rail-shimmer h-full w-2/5 rounded-full opacity-75" />
        </div>
      </div>
    </div>
  );
}
