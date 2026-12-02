import { ArrowLeft, ArrowRight, Inbox, Square, Users } from "lucide-react";
import { useEffect } from "react";

import { sayFrameDrawn } from "@/lib/chrome-rail";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useNavigationHistoryControls } from "@/lib/navigation-history";
import { useActiveLocale } from "@/lib/use-active-locale";
import { effectivePlace } from "@/lib/place";
import { closeRoomPanel, openRoomPanel } from "@/lib/room-panel";
import { setSidebarDensity, useSidebarDensity } from "@/lib/sidebar-preferences";
import { localizedTaskTitle } from "@/lib/task-title";
import { isNewChatThread } from "@/state/new-chat";
import { visibleMessages, type Bot, type Group } from "@/state/store";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { rememberComputerPanelOpen } from "@/lib/computer-panel-focus";
import { BotAvatar } from "./Avatar";
import { ChromeRailToggle } from "./ChromeRailToggle";
import { captionChrome, useDesktopCapabilities, windowFrameable, windowFramed } from "./DesktopCapabilities";
import { NotificationBell } from "./NotificationsPanel";
import { SidePanelIcon, SidebarModeIcon } from "./SidePanelIcon";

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

const UNTITLED_TASK = "New thread";

function botConversationTitle(bot: Bot): string {
  if (isNewChatThread(bot.threadId)) return t("task.newShort");
  const title = bot.tasks?.find((task) => task.threadId === bot.threadId)?.title?.trim();
  if (title && title !== UNTITLED_TASK) return localizedTaskTitle(title);
  return visibleMessages(bot).length === 0 ? t("task.newShort") : t("task.untitledChat");
}

function groupConversationTitle(group: Group): string | null {
  const title = group.tasks?.find((task) => task.threadId === group.threadId)?.title?.trim();
  if (title && title !== UNTITLED_TASK) return localizedTaskTitle(title);
  return group.messages.length === 0 ? t("task.newShort") : null;
}

export function AppTopBar({
  bot,
  group,
  activeView,
  inboxOpen = false,
  collapseToIcons,
  roomPanelOpen,
  notifications = false,
}: {
  bot?: Bot;
  group?: Group;
  activeView: string;
  inboxOpen?: boolean;
  collapseToIcons: boolean;
  roomPanelOpen: boolean;
  notifications?: boolean;
}) {
  useActiveLocale();
  const dispatch = useStoreDispatch();
  const computerOpen = useStoreSelector((s) => s.computerOpen);
  const settingsOpen = useStoreSelector((s) => s.settingsOpen);
  const storedDensity = useSidebarDensity();
  const density = collapseToIcons ? "icons" : storedDensity;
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
  const studioOpen = split && !collapseToIcons && !inboxOpen && activeView === "chat" && Boolean(bot || group);
  const macRailOnly = macInset && split && !studioOpen;

  const toggleSidebarMode = () => {
    setSidebarDensity(split ? "comfortable" : "icons");
  };

  const currentTask = bot?.tasks?.find((task) => task.threadId === bot.threadId);
  const place = bot ? effectivePlace(bot, currentTask) : "off";
  const botBusy = Boolean(bot?.busy);
  const botThreadTitle = bot ? botConversationTitle(bot) : null;
  const groupThreadTitle = group ? groupConversationTitle(group) : null;

  const viewTitle =
    activeView === "routines" ? t("sidebar.nav.automations")
      : activeView === "team-map" ? t("sidebar.nav.teamMap")
        : activeView === "published-apps" ? t("sidebar.nav.publishedApps")
          : null;

  return (
    <header
      data-app-top-bar=""
      {...dragProps}
      className="flex h-[38px] shrink-0 select-none items-center bg-panel"
    >
      <div
        data-top-bar-left=""
        style={{
          width: macRailOnly ? "max(var(--app-sidebar-width, 68px), 112px)" : "var(--app-sidebar-width, 280px)",
          ...noDragStyle,
        }}
        className={cn(
          "flex h-full shrink-0 items-center transition-[width] duration-200 motion-reduce:transition-none",
          macRailOnly ? "justify-start pl-[76px] pr-2" : "justify-center px-3",
          split ? "gap-0.5" : "gap-1.5",
        )}
      >
        <ChromeRailToggle bar={TOP_BAR_ICON_BUTTON} />
        {(!split || studioOpen) && <NavHistoryButtons />}
        {!collapseToIcons && (
          <button
            type="button"
            data-sidebar-mode-toggle={split ? "split" : "single"}
            onClick={toggleSidebarMode}
            aria-label={t(split ? "sidebar.expandToList" : "sidebar.collapseToRail")}
            title={t(split ? "sidebar.expandToList" : "sidebar.collapseToRail")}
            aria-pressed={split}
            className={TOP_BAR_ICON_BUTTON}
          >
            <SidebarModeIcon size={16} split={split} />
          </button>
        )}
      </div>

      <div
        data-top-bar-right=""
        className={cn(
          "grid h-full min-w-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(0,auto)_minmax(0,1fr)] items-center gap-2 pl-2",
          win ? "pr-[140px]" : "pr-3",
        )}
      >
        {split && !studioOpen && (
          <div className="col-start-1 flex items-center justify-self-start" style={noDragStyle}>
            <NavHistoryButtons />
          </div>
        )}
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
            <button
              type="button"
              data-top-bar-title=""
              onClick={() => (roomPanelOpen ? closeRoomPanel() : openRoomPanel(group.id))}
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
          ) : viewTitle ? (
            <span data-top-bar-title="" className="truncate px-2 text-[13.5px] font-medium leading-5 text-ink">
              {viewTitle}
            </span>
          ) : null}
        </div>

        <div className="col-start-3 flex shrink-0 items-center gap-1 justify-self-end" style={noDragStyle}>
          {notifications && <NotificationBell bar={TOP_BAR_ICON_BUTTON} />}
          {!inboxOpen && activeView === "chat" && bot && (botBusy || bot.waitingForTeammates) && (
            <button
              type="button"
              onClick={() => dispatch({ type: "interrupt", botId: bot.id, threadId: bot.threadId })}
              title={t("chat.stopTurn")}
              aria-label={t("chat.stopTurn")}
              className={TOP_BAR_ICON_BUTTON}
            >
              <Square size={11} className="fill-current" aria-hidden="true" />
            </button>
          )}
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
              aria-label={botBusy && place === "browser" ? `${t("chat.computer")}, ${t("place.live")}` : t("chat.computer")}
            >
              <SidePanelIcon size={17} open={computerOpen} />
              {botBusy && place === "browser" && (
                <span aria-hidden="true" className="absolute right-1 top-1 size-1.5 animate-pulse rounded-full bg-success" data-testid="computer-button-live" />
              )}
            </button>
          )}
          {!inboxOpen && activeView === "chat" && group && !group.dm && (
            <button
              type="button"
              data-top-bar-panel=""
              aria-pressed={roomPanelOpen}
              onClick={() => (roomPanelOpen ? closeRoomPanel() : openRoomPanel(group.id))}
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
