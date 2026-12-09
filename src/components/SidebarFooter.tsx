import { Settings } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { SidebarDensity } from "@/lib/sidebar-preferences";
import { useStore } from "@/state/store";

import { useWorkspacePlace, type WorkspacePlace } from "./DesktopWorkspaceSwitcher";
import { SettingsModal } from "./lazy-screens";
import { SidebarFooterNav } from "./SidebarFooterNav";
import { phoneSettingsAction, SidebarPhoneButton } from "./SidebarPhoneButton";
import { SidebarProfileMenu, useSimpleAccount, type ArchivedBots } from "./SidebarProfileMenu";
import { SidebarUpdateButton } from "./SidebarUpdateButton";

export function useSimplePlace(): WorkspacePlace {
  return useWorkspacePlace();
}

export function SidebarPlaceStatus({ place, className }: { place: WorkspacePlace; className?: string }) {
  if (place.error) return <p role="alert" className={cn("text-[12px] text-danger", className)}>{place.error}</p>;
  return null;
}

export function SidebarSettingsButton({ variant = "simple" }: { variant?: "simple" | "rail" | "compact" | "icons" }) {
  const { state, dispatch } = useStore();
  const label = t("sidebar.menu.settings");
  const focus = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
  const warmSettings = () => {
    void SettingsModal.preload().catch(() => {});
  };
  return (
    <button
      type="button"
      data-sidebar-settings
      aria-label={label}
      title={label}
      aria-pressed={state.appSettingsOpen}
      onPointerEnter={warmSettings}
      onFocus={warmSettings}
      onClick={() => dispatch({ type: "toggleAppSettings", open: true })}
      className={
        variant === "simple"
          ? cn(
            "flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 text-[13px] font-medium leading-[18px] transition-colors",
            state.appSettingsOpen ? "bg-ink/[0.08] text-ink" : "text-ink-secondary hover:bg-ink/[0.05] hover:text-ink",
            focus,
          )
          : variant === "rail"
            ? cn("flex size-9 shrink-0 items-center justify-center rounded-xl text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink", state.appSettingsOpen && "bg-ink/[0.08] text-ink", focus)
            : variant === "icons"
              ? cn("flex size-[46px] shrink-0 items-center justify-center rounded-xl text-ink-secondary transition-colors hover:bg-raised/50 hover:text-ink", state.appSettingsOpen && "bg-raised text-ink", focus)
              : cn("flex size-9 shrink-0 items-center justify-center rounded-xl text-ink-secondary transition-colors hover:bg-ink/[0.05] hover:text-ink", state.appSettingsOpen && "bg-ink/[0.08] text-ink", focus)
      }
    >
      <Settings size={variant === "icons" ? 20 : 15} aria-hidden="true" />
      {variant === "simple" && <span>{label}</span>}
    </button>
  );
}

function SimpleSidebarFooter({ archived }: { archived?: ArchivedBots }) {
  const place = useSimplePlace();
  const account = useSimpleAccount(place, archived);
  return (
    <div data-sidebar-footer="simple" className="px-3 pb-3 pt-2">
      <SidebarPlaceStatus place={place} className="mb-2 px-1" />
      <div
        data-sidebar-footer-dock=""
        className="flex items-center gap-1 rounded-2xl bg-card p-1 ring-[0.5px] ring-ink/[0.08] not-first:mt-2"
      >
        <div className="min-w-0 flex-1">
          <SidebarProfileMenu simple={account} />
        </div>
        <SidebarUpdateButton variant="simple" />
        <SidebarSettingsButton variant="simple" />
      </div>
    </div>
  );
}

export function SidebarFooter({ density, simple = false, archived, toolsCollapsed, onToggleTools }: {
  density: SidebarDensity;
  simple?: boolean;
  archived?: ArchivedBots;
  toolsCollapsed: boolean;
  onToggleTools?: () => void;
}) {
  const { dispatch } = useStore();
  if (simple) return <SimpleSidebarFooter archived={archived} />;
  return (
    <div className={cn("pb-3 pt-2", density === "icons" ? "flex flex-col items-center gap-1.5 px-1.5" : "px-3")}>
      <SidebarFooterNav density={density} collapsed={toolsCollapsed} onToggleCollapsed={onToggleTools} />
      {density === "icons" ? (
        <>
          <SidebarPhoneButton density={density} onOpen={() => dispatch(phoneSettingsAction())} />
          <div data-sidebar-footer-dock="" className="flex flex-col items-center gap-1 rounded-2xl bg-card p-1 ring-[0.5px] ring-ink/[0.08]">
            <SidebarUpdateButton variant="rail" />
            <SidebarSettingsButton variant="rail" />
            <SidebarProfileMenu iconOnly rail />
          </div>
        </>
      ) : (
        <div
          data-sidebar-footer-dock=""
          className="flex items-center gap-1 rounded-2xl bg-card p-1 ring-[0.5px] ring-ink/[0.08] not-first:mt-2"
        >
          <div className="min-w-0 flex-1">
            <SidebarProfileMenu />
          </div>
          <SidebarUpdateButton variant="simple" />
          <SidebarSettingsButton variant="simple" />
        </div>
      )}
    </div>
  );
}
