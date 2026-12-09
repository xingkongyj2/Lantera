import type { ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { desktopAppVersion } from "@/lib/app-links";
import { versionLine, type SettingsPlace } from "./settings-context";
import type { SettingsContext, SettingsPage } from "./settings-index";
import type { SettingsSub } from "./settings-shell";
import { pageLabel } from "./SettingsNav";
import { AdvancedSettingTag } from "./AdvancedSection";

export function overviewStatus(place: SettingsPlace): string {
  if (place.kind === "computer") return versionLine(desktopAppVersion());
  return `${t("settings.place.running")} · ${versionLine()}`;
}

export function ScopeLine({ page, place }: { page: SettingsPage; place: SettingsPlace }) {
  if (page.id === "overview" && place.kind !== "computer") {
    return (
      <p data-settings-scope="" className="flex items-center gap-1.5 text-[13px] leading-[18px] text-ink-secondary">
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-success" />
        {t("settings.place.running")}
      </p>
    );
  }
  return null;
}

export function SettingsPageHeader({ page, ctx, place, narrow, missing, peek = false, sub = null, action = null }: {
  page: SettingsPage; ctx: SettingsContext; place: SettingsPlace; narrow: boolean; missing?: string;
  /** a page only Advanced lists, opened whole from Simple */
  peek?: boolean;
  /** A step inside the page: its title in the page's place, with the way back above it. */
  sub?: SettingsSub | null;
  /** The page's one action: on the title's line, or below the window's own narrow header. */
  action?: ReactNode;
}) {
  const title = pageLabel(page, place, ctx.desktop);
  const shownAction = action && !sub ? <span data-settings-header-action="" className={cn("ms-auto flex shrink-0 items-center", !narrow && "pe-4")}>{action}</span> : null;
  return (
    <header data-settings-header="" className={cn("flex flex-col gap-1 pb-5", narrow ? "px-8 pt-1" : "pl-4 pt-4")}>
      {!narrow && sub && (
        <button type="button" data-settings-sub-back="" onClick={sub.onBack}
          className="-ms-1.5 -mt-1 mb-0.5 inline-flex h-7 w-fit cursor-pointer items-center gap-0.5 rounded-full pe-2 ps-1 text-[13px] font-medium leading-5 text-ink-secondary hover:bg-ink/[0.05] hover:text-ink">
          <ChevronLeft size={16} aria-hidden="true" className="rtl:-scale-x-100" />{sub.back}
        </button>
      )}
      {!narrow && (
        <div className="flex h-6 min-w-0 items-center gap-2">
          <h2 id="settings-page-title" className="min-w-0 truncate text-[17px] font-semibold leading-6 tracking-[-0.01em] text-ink">{sub?.title ?? title}</h2>
          {peek && <AdvancedSettingTag />}
          {shownAction}
        </div>
      )}
      {narrow && peek && <div className="flex"><AdvancedSettingTag /></div>}
      {narrow && shownAction
        ? <div className="flex min-w-0 items-center gap-3"><ScopeLine page={page} place={place} />{shownAction}</div>
        : <ScopeLine page={page} place={place} />}
      {missing && <p role="status" className="text-[13px] leading-[18px] text-ink-secondary">{t("settings.missingHere", { page: missing, place: place.name })}</p>}
    </header>
  );
}
