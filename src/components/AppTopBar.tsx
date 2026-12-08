import { ArrowLeft, ArrowRight, Inbox, Users } from "lucide-react";
import { useEffect, useMemo } from "react";

import { sayFrameDrawn } from "@/lib/chrome-rail";
import { cn } from "@/lib/cn";
import { useLiveToolIds } from "@/hooks/use-live-tool-ids";
import { t } from "@/lib/i18n";
import { useAdvancedMode } from "@/lib/interface-mode";
import { useNavigationHistoryControls } from "@/lib/navigation-history";
import { useWebPanels } from "@/lib/web-panel-preferences";
import { useActiveLocale } from "@/lib/use-active-locale";
import { effectivePlace, liveScreenSurface } from "@/lib/place";
import { closeRoomPanel, openRoomPanel } from "@/lib/room-panel";
import { setSidebarDensity, useSidebarDensity } from "@/lib/sidebar-preferences";
import { localizedTaskTitle } from "@/lib/task-title";
import { isNewChatThread } from "@/state/new-chat";
import { currentTaskBot, visibleMessages, type Bot, type Group } from "@/state/store";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { rememberComputerPanelOpen } from "@/lib/computer-panel-focus";
import { BotAvatar } from "./Avatar";
import { ChromeRailToggle } from "./ChromeRailToggle";
import { captionChrome, useDesktopCapabilities, windowFrameable, windowFramed } from "./DesktopCapabilities";
import { HeaderThreadTabs, useThreadTabsShown } from "./HeaderThreadTabs";
import { NotificationBell } from "./NotificationsPanel";
import { SidePanelIcon, SidebarModeIcon, type SidebarMode } from "./SidePanelIcon";

const TOP_BAR_ICON_BUTTON =
  "flex size-7 shrink-0 items-center justify-center rounded-lg text-ink-secondary transition-colors duration-[120ms] hover:bg-ink/[0.06] hover:text-ink active:bg-ink/[0.08] disabled:pointer-events-none disabled:opacity-35 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

function NavHistoryButtons() {
  const { canGoBack, canGoForward, goBack, goForward } = useNavigationHistoryControls();
  return (
    <div role="group" aria-label={t("browser.panel.navigation")} className="flex shrink-0 items-center gap-0.5">
      <button
        type="button"
        data-nav-back=""
        disabled={!canGoBack}
        onClick={goBack}
        aria-label={t("browser.panel.back")}
        title={t("browser.panel.back")}
        className={TOP_BAR_ICON_BUTTON}
      >
        <ArrowLeft size={15} aria-hidden="true" className="rtl:-scale-x-100" />
      </button>
      <button
        type="button"
        data-nav-forward=""
        disabled={!canGoForward}
        onClick={goForward}
        aria-label={t("browser.panel.forward")}
        title={t("browser.panel.forward")}
        className={TOP_BAR_ICON_BUTTON}
      >
        <ArrowRight size={15} aria-hidden="true" className="rtl:-scale-x-100" />
      </button>
    </div>
  );
}

const UNTITLED_TASKS = new Set(["New thread", "New task"]);

function botConversationTitle(bot: Bot): string {
  if (isNewChatThread(bot.threadId)) return t("task.newShort");
  const title = bot.tasks?.find((task) => task.threadId === bot.threadId)?.title?.trim();
  if (title && !UNTITLED_TASKS.has(title)) return localizedTaskTitle(title);
  return visibleMessages(bot).some((m) => !m.helperIntro && !m.helperFollowup) ? t("task.untitledChat") : t("task.newShort");
}

function groupConversationTitle(group: Group): string | null {
  const title = group.tasks?.find((task) => task.threadId === group.threadId)?.title?.trim();
  if (title && !UNTITLED_TASKS.has(title)) return localizedTaskTitle(title);
  return group.messages.length === 0 ? t("task.newShort") : null;
}

export function AppTopBar({
  bot,
  group,
  activeView,
  inboxOpen = false,
  roomPanelOpen,
  notifications = false,
}: {
  bot?: Bot;
  group?: Group;
  activeView: string;
  inboxOpen?: boolean;
  roomPanelOpen: boolean;
  notifications?: boolean;
}) {
  useActiveLocale();
  const dispatch = useStoreDispatch();
  const advanced = useAdvancedMode();
  const webPanels = useWebPanels();
  const webPanelId = useStoreSelector((s) => s.webPanelId);
  const computerOpen = useStoreSelector((s) => s.computerOpen);
  const settingsOpen = useStoreSelector((s) => s.settingsOpen);
  const density = useSidebarDensity();
  const split = density === "icons";

  const { capabilities } = useDesktopCapabilities();
  const frameable = windowFrameable(capabilities);
  const framed = windowFramed(capabilities);
  useEffect(() => {
    if (frameable) sayFrameDrawn(framed);
  }, [frameable, framed]);

  const mac = capabilities.windowChrome === "mac-inset";
  const macInset = mac && !framed;
  const win = capabilities.windowChrome === "win-caption";
  const { dragProps, noDragStyle } = captionChrome(capabilities.windowChrome);
  const threadTabs = useThreadTabsShown();
  const studioOpen = !advanced && split && !inboxOpen && activeView === "chat" && Boolean((bot && !threadTabs) || group);
  const railOnly = split && !studioOpen;
  const macRailOnly = macInset && railOnly;

  const sidebarMode: SidebarMode = split ? "split" : "single";
  const sidebarModeLabel = t(split ? "sidebar.expandToList" : "sidebar.collapseToRail");

  const toggleSidebarMode = () => {
    setSidebarDensity(split ? "comfortable" : "icons");
  };

  const sidebarModeButton = (
    <button
      type="button"
      data-sidebar-mode-toggle={sidebarMode}
      onClick={toggleSidebarMode}
      aria-label={sidebarModeLabel}
      title={sidebarModeLabel}
      aria-pressed={split}
      className={TOP_BAR_ICON_BUTTON}
    >
      <SidebarModeIcon size={16} mode={sidebarMode} />
    </button>
  );

  const taskBot = useMemo(() => (bot ? currentTaskBot(bot) : undefined), [bot]);
  const currentTask = bot?.tasks?.find((task) => task.threadId === bot.threadId);
  const place = bot ? effectivePlace(bot, currentTask) : "off";
  const botMessages = useMemo(() => (taskBot ? visibleMessages(taskBot) : []), [taskBot]);
  const liveTools = useLiveToolIds(botMessages, taskBot ?? {});
  const liveSurface = taskBot ? liveScreenSurface(botMessages, liveTools, place) : null;
  const botThreadTitle = bot ? botConversationTitle(bot) : null;
  const groupThreadTitle = group ? groupConversationTitle(group) : null;
  const showTopTabs = threadTabs && !inboxOpen && activeView === "chat" && Boolean(bot);

  const activeWebPanel = activeView === "web-panel" && webPanelId
    ? webPanels.find((panel) => panel.id === webPanelId)
    : undefined;
  const viewTitle =
    activeView === "routines" ? t("sidebar.nav.automations")
      : activeView === "team-map" ? t("sidebar.nav.teamMap")
        : activeView === "published-apps" ? t("sidebar.nav.publishedApps")
          : activeView === "skill-burgers" ? t("skillBurger.list.title")
            : activeWebPanel ? activeWebPanel.name
              : null;

  return (
    <header
      data-app-top-bar=""
      data-app-top-bar-tabs={showTopTabs ? "" : undefined}
      {...dragProps}
      className={cn(
        "flex h-[38px] shrink-0 select-none items-center",
        framed ? "bg-frame" : "bg-panel",
        showTopTabs && "relative z-[2]",
      )}
    >
      <div
        data-top-bar-left=""
        style={{
          width: macRailOnly
            ? "max(var(--app-sidebar-width, 56px), 76px)"
            : railOnly
              ? "var(--app-sidebar-width, 56px)"
              : "var(--app-sidebar-width, 280px)",
        }}
        className={cn(
          "flex h-full shrink-0 items-center transition-[width] duration-200 motion-reduce:transition-none",
          railOnly ? "justify-center px-1" : "justify-center px-3",
        )}
      >
        {!railOnly && (
          <div className={cn("flex items-center", split ? "gap-0.5" : "gap-1.5")} style={noDragStyle}>
            <ChromeRailToggle bar={TOP_BAR_ICON_BUTTON} />
            <NavHistoryButtons />
            {sidebarModeButton}
          </div>
        )}
      </div>

      <div
        data-top-bar-right=""
        className={cn(
          showTopTabs
            ? "flex h-full min-w-0 flex-1 items-end gap-2"
            : "grid h-full min-w-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(0,auto)_minmax(0,1fr)] items-center gap-2",
          macRailOnly ? "pl-3" : railOnly ? "pl-1" : "pl-2",
          win ? "pr-[140px]" : "pr-3",
        )}
      >
        {railOnly && (
          <div className={cn("flex shrink-0 items-center gap-1", showTopTabs ? "self-center" : "col-start-1 justify-self-start")} style={noDragStyle}>
            <ChromeRailToggle bar={TOP_BAR_ICON_BUTTON} />
            <NavHistoryButtons />
            {sidebarModeButton}
          </div>
        )}
        {showTopTabs && bot ? (
          <HeaderThreadTabs bot={bot} />
        ) : (
        <div className="col-start-2 flex min-w-0 max-w-full items-center justify-self-center" style={noDragStyle}>
          {inboxOpen ? (
            <span data-top-bar-title="" className="flex min-w-0 items-center gap-2 px-2 text-[13.5px] font-medium leading-5 text-ink">
              <Inbox size={15} strokeWidth={2} aria-hidden="true" className="shrink-0 text-ink-secondary" />
              <span className="truncate">{t("inbox.panel.title")}</span>
            </span>
          ) : activeView === "chat" && bot ? (
            <button
              type="button"
              data-top-bar-title=""
              onClick={() => dispatch({ type: "toggleSettings", open: !settingsOpen, botId: bot.id })}
              title={t("chat.openProfile")}
              aria-label={t("chat.openProfileAria", { name: bot.name })}
              className="flex min-w-0 max-w-full items-center gap-1.5 rounded-full px-2.5 py-0.5 text-ink transition-colors hover:bg-ink/[0.05] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
            >
              <BotAvatar bot={bot} size={20} animated={false} />
              <span dir="auto" className="shrink-0 truncate text-[13px] font-medium leading-5 text-ink">
                {bot.name}
              </span>
              {botThreadTitle && (
                <>
                  <span aria-hidden="true" className="shrink-0 text-[12px] text-ink-tertiary/60">·</span>
                  <span
                    data-top-bar-conversation=""
                    dir="auto"
                    className="min-w-0 max-w-[260px] truncate text-[12.5px] font-normal leading-5 text-ink-secondary"
                  >
                    {botThreadTitle}
                  </span>
                </>
              )}
            </button>
          ) : activeView === "chat" && group ? (
            advanced ? (
              <span data-top-bar-title="" className="flex min-w-0 max-w-full items-center gap-1.5 px-2.5 py-0.5 text-ink">
                <Users size={14} aria-hidden="true" className="shrink-0 text-ink-secondary" />
                <span dir="auto" className="shrink-0 truncate text-[13px] font-medium leading-5 text-ink">
                  {group.name}
                </span>
                {groupThreadTitle && (
                  <>
                    <span aria-hidden="true" className="shrink-0 text-[12px] text-ink-tertiary/60">·</span>
                    <span
                      data-top-bar-conversation=""
                      dir="auto"
                      className="min-w-0 max-w-[260px] truncate text-[12.5px] font-normal leading-5 text-ink-secondary"
                    >
                      {groupThreadTitle}
                    </span>
                  </>
                )}
              </span>
            ) : (
            <button
              type="button"
              data-top-bar-title=""
              onClick={() => {
                if (roomPanelOpen) {
                  closeRoomPanel();
                } else {
                  if (settingsOpen) dispatch({ type: "toggleSettings", open: false });
                  openRoomPanel(group.id);
                }
              }}
              title={group.name}
              className="flex min-w-0 max-w-full items-center gap-1.5 rounded-full px-2.5 py-0.5 text-ink transition-colors hover:bg-ink/[0.05] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
            >
              <Users size={14} aria-hidden="true" className="shrink-0 text-ink-secondary" />
              <span dir="auto" className="shrink-0 truncate text-[13px] font-medium leading-5 text-ink">
                {group.name}
              </span>
              {groupThreadTitle && (
                <>
                  <span aria-hidden="true" className="shrink-0 text-[12px] text-ink-tertiary/60">·</span>
                  <span
                    data-top-bar-conversation=""
                    dir="auto"
                    className="min-w-0 max-w-[260px] truncate text-[12.5px] font-normal leading-5 text-ink-secondary"
                  >
                    {groupThreadTitle}
                  </span>
                </>
              )}
            </button>
            )
          ) : viewTitle ? (
            <span data-top-bar-title="" className="truncate px-2 text-[13.5px] font-medium leading-5 text-ink">
              {viewTitle}
            </span>
          ) : null}
        </div>
        )}

        <div className={cn("flex shrink-0 items-center gap-1", showTopTabs ? "self-center" : "col-start-3 justify-self-end")} style={noDragStyle}>
          {notifications && <NotificationBell bar={TOP_BAR_ICON_BUTTON} />}
          {!inboxOpen && activeView === "chat" && bot && (
            <button
              type="button"
              data-tour="computer"
              data-top-bar-panel=""
              aria-pressed={computerOpen}
              onClick={(event) => {
                if (!computerOpen) {
                  rememberComputerPanelOpen({ botId: bot.id, opener: event.currentTarget, tabs: event.detail === 0 });
                }
                dispatch({ type: "toggleComputer" });
              }}
              className={cn(
                "relative",
                TOP_BAR_ICON_BUTTON,
                computerOpen && "bg-ink/[0.07] text-ink",
              )}
              title={t("chat.computer")}
              aria-label={liveSurface ? `${t("chat.computer")}, ${t("place.live")}` : t("chat.computer")}
            >
              <SidePanelIcon size={17} open={computerOpen} />
              {liveSurface && (
                <span aria-hidden="true" className="absolute right-1 top-1 size-1.5 animate-pulse rounded-full bg-success" data-testid="computer-button-live" />
              )}
            </button>
          )}
          {!advanced && !inboxOpen && activeView === "chat" && group && !group.dm && (
            <button
              type="button"
              data-top-bar-panel=""
              aria-pressed={roomPanelOpen}
              onClick={() => {
                if (roomPanelOpen) {
                  closeRoomPanel();
                } else {
                  if (settingsOpen) dispatch({ type: "toggleSettings", open: false });
                  openRoomPanel(group.id);
                }
              }}
              className={cn(
                TOP_BAR_ICON_BUTTON,
                roomPanelOpen && "bg-ink/[0.07] text-ink",
              )}
              title={t("room.panel.open")}
              aria-label={t("room.panel.openAria", { name: group.name })}
            >
              <SidePanelIcon size={17} open={roomPanelOpen} />
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
