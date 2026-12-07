import { AppWindow, ChevronsUpDown, Globe, Rocket, UsersRound, Zap } from "lucide-react";
import { useMemo, type ReactNode } from "react";

import { automationsFrom, hasUnseenProblemRun } from "@/lib/automations";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useAdvancedMode } from "@/lib/interface-mode";
import { useWebPanels } from "@/lib/web-panel-preferences";
import { useSidebarToolsLayout, type SidebarDensity } from "@/lib/sidebar-preferences";
import { useStore } from "@/state/store";

import { ToolsMarkIcon } from "./PlaceIcons";
import { SidebarSectionHeader } from "./SidebarSectionHeader";

function NavRow({
  id,
  label,
  icon,
  active = false,
  attention = false,
  iconsOnly,
  rail = false,
  tourId,
  onClick,
}: {
  id: string;
  label: string;
  icon: (active: boolean) => ReactNode;
  active?: boolean;
  attention?: boolean;
  iconsOnly: boolean;
  rail?: boolean;
  tourId?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-tour={tourId}
      data-sidebar-nav={id}
      onClick={onClick}
      aria-label={iconsOnly ? label : undefined}
      title={iconsOnly ? label : undefined}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex items-center rounded-xl transition-[background-color,box-shadow,color] duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus",
        rail || iconsOnly ? "mx-auto size-9 shrink-0 justify-center" : "h-9 w-full gap-2.5 px-3 text-left",
        active ? "bg-composer text-ink shadow-(--shadow-float)" : "text-ink/85 hover:bg-ink/[0.045] hover:text-ink",
      )}
    >
      <span className="flex size-5 shrink-0 items-center justify-center">{icon(active)}</span>
      {!iconsOnly && <span className="flex-1 truncate text-[13.5px] font-medium leading-5">{label}</span>}
      {attention && (
        <span
          data-testid="routines-attention"
          className={cn("size-2 shrink-0 rounded-full bg-danger", iconsOnly && "absolute right-1.5 top-1.5")}
        />
      )}
    </button>
  );
}

export function useAutomationsNeedYou(): boolean {
  const { state } = useStore();
  const routinesOnly = typeof window !== "undefined" && window.ogb?.remoteClient?.active === true;
  return useMemo(() => hasUnseenProblemRun(automationsFrom({
    routines: state.routines,
    webhooks: routinesOnly ? [] : state.webhooks,
    runs: state.routineRuns,
    bots: state.bots,
  })), [state.routines, state.webhooks, state.routineRuns, state.bots, routinesOnly]);
}

export function SidebarFooterNav({
  density,
  rail = false,
  collapsed = false,
  onToggleCollapsed,
}: {
  density: SidebarDensity;
  rail?: boolean;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
}) {
  const { state, dispatch } = useStore();
  const advanced = useAdvancedMode();
  const webPanels = useWebPanels();
  const iconsOnly = density === "icons";
  const toolsLayout = useSidebarToolsLayout();
  const toolbar = advanced && !iconsOnly && toolsLayout === "toolbar";
  const iconSize = 17;
  const tone = (active: boolean) => (active ? "text-ink" : "text-ink-secondary");
  const automationsNeedYou = useAutomationsNeedYou();
  const automationsRow = <NavRow
    id="automations"
    label={t("sidebar.nav.automations")}
    tourId="nav-automations"
    iconsOnly={iconsOnly || toolbar}
    active={state.activeView === "routines"}
    attention={automationsNeedYou}
    icon={(active) => <Zap size={iconSize} className={tone(active)} />}
    onClick={() => dispatch({ type: "showRoutines", view: "list" })}
  />;
  if (!advanced && !iconsOnly) return null;
  if (rail) return null;

  const rows = (
    <>
      {automationsRow}
      {(advanced || iconsOnly) && (
        <NavRow
          id="team-map"
          label={t("sidebar.nav.teamMap")}
          tourId="team-tools"
          iconsOnly={iconsOnly || toolbar}
          active={state.activeView === "team-map"}
          icon={(active) => <UsersRound size={iconSize} className={tone(active)} />}
          onClick={() => dispatch({ type: "showTeamMap" })}
        />
      )}
      <NavRow
        id="published-apps"
        label={t("sidebar.nav.publishedApps")}
        iconsOnly={iconsOnly || toolbar}
        active={state.activeView === "published-apps"}
        icon={(active) => <Rocket size={iconSize} className={tone(active)} />}
        onClick={() => dispatch({ type: "showPublishedApps" })}
      />
      {advanced && webPanels.map((panel) => (
        <NavRow
          key={panel.id}
          id={`web-panel-${panel.id}`}
          label={panel.name}
          iconsOnly={iconsOnly || toolbar}
          active={state.activeView === "web-panel" && state.webPanelId === panel.id}
          icon={(active) => (panel.page ? <AppWindow size={iconSize} className={tone(active)} /> : <Globe size={iconSize} className={tone(active)} />)}
          onClick={() => dispatch({ type: "showWebPanel", id: panel.id })}
        />
      ))}
    </>
  );

  if (iconsOnly) {
    return <nav data-tour="tools" aria-label={t("sidebar.tools")} className="flex flex-col items-center gap-1">{rows}</nav>;
  }
  if (collapsed && onToggleCollapsed) {
    return (
      <div data-tour="tools" data-sidebar-tools-collapsed="">
        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-expanded={false}
          aria-label={t("sidebar.section.expand", { name: t("sidebar.tools") })}
          title={t("sidebar.section.expand", { name: t("sidebar.tools") })}
          className="group/tools flex h-9 w-full items-center gap-2 rounded-xl bg-composer/60 px-2.5 text-left ring-[0.5px] ring-ink/[0.06] transition-all duration-150 hover:bg-composer/90 hover:shadow-(--shadow-float) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
        >
          <ToolsMarkIcon size={16} className="text-ink-secondary transition-colors group-hover/tools:text-ink" />
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium leading-5 text-ink">
            {t("sidebar.tools")}
          </span>
          <span aria-hidden="true" className="flex shrink-0 items-center gap-1.5 text-ink-tertiary/75">
            <Zap size={12} />
            <UsersRound size={12} />
            <Rocket size={12} />
          </span>
          {automationsNeedYou && (
            <span data-testid="routines-attention" className="size-2 shrink-0 rounded-full bg-danger" />
          )}
          <span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-ink/[0.05] text-ink-secondary transition-colors group-hover/tools:bg-ink/[0.09] group-hover/tools:text-ink">
            <ChevronsUpDown size={13} aria-hidden="true" />
          </span>
        </button>
      </div>
    );
  }
  return (
    <div data-tour="tools">
      <SidebarSectionHeader
        name={t("sidebar.tools")}
        leadingIcon={<ToolsMarkIcon size={15} />}
        line
        collapsed={collapsed}
        alert={collapsed && automationsNeedYou}
        onToggle={onToggleCollapsed}
        reorderable={false}
        dragging={false}
      />
      {!collapsed && <nav aria-label={t("sidebar.tools")} className={toolbar ? "flex flex-row gap-1 pt-0.5" : "flex flex-col gap-0.5 pt-0.5"}>{rows}</nav>}
    </div>
  );
}
