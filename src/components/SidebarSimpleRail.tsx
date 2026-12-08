import { Crown, Search, SquarePlus } from "lucide-react";
import { memo, type CSSProperties, type ReactNode } from "react";

import { brandStatus, productName } from "@/lib/brand";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { stateForBot } from "@/lib/mascot";
import { useActiveLocale } from "@/lib/use-active-locale";
import { type Bot, type Group } from "@/state/store";
import { BotAvatar } from "./Avatar";
import { ChromeRailToggle } from "./ChromeRailToggle";
import { useMotionBeat } from "./mascot-beat";
import { openBotContextMenu, useVisibleMessages, type BotRowProps } from "./Sidebar";
import { sidebarBotStatus } from "./SidebarBotActivity";
import { SidebarPlaceStatus, SidebarSettingsButton, useSimplePlace } from "./SidebarFooter";
import { SidebarUpdateButton } from "./SidebarUpdateButton";
import { SidebarInboxRow } from "./SidebarInboxRow";
import { SidebarProfileMenu, useSimpleAccount, type ArchivedBots } from "./SidebarProfileMenu";
import { WorkspaceAvatar } from "./SidebarSimpleGroupCard";
import { LanteraMark, SIMPLE_ROW_FOCUS, SidebarModeToggle, shortcutPrefix } from "./SidebarSimpleTop";
import { openBotChatCount, selectBotDefaultChat } from "./sidebar-bot-chats";
import { useBotUnread } from "./unread-notice";

export function SidebarRailSeparator() {
  return <div aria-hidden="true" data-sidebar-rail-separator="" className="mx-auto my-1.5 h-px w-7 shrink-0 bg-hairline/60" />;
}

export const SidebarRailBotItem = memo(function SidebarRailBotItem(props: BotRowProps) {
  const { bot, selected, drafting = false, deleting, mascotMotion, pendingQueued, dispatch, onMenu } = props;
  const visible = useVisibleMessages(bot);
  const { waiting, working, failed, teammateWait, queued } = sidebarBotStatus(bot, pendingQueued, visible);
  const { unread, noticing } = useBotUnread(bot);
  const beat = useMotionBeat(mascotMotion?.kind, mascotMotion?.nonce ?? 0);
  const count = openBotChatCount(bot);
  const title = count > 0 ? `${bot.name} · ${t("sidebar.chatCount", { count })}` : bot.name;

  return (
    <div className="relative flex w-full items-center justify-center py-0.5">
      {selected && (
        <span
          data-sidebar-rail-indicator=""
          aria-hidden="true"
          className="absolute start-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-e-full bg-ink"
        />
      )}
      <button
        type="button"
        data-sidebar-bot-row={bot.id}
        data-sidebar-rail-bot={bot.id}
        data-look="sidebar-bot"
        aria-label={title}
        title={title}
        aria-current={selected ? "page" : undefined}
        aria-busy={deleting || undefined}
        onClick={() => selectBotDefaultChat(dispatch, bot, pendingQueued, drafting)}
        onContextMenu={(event) => openBotContextMenu(onMenu, bot.id, event)}
        className={cn(
          "relative flex size-10 shrink-0 items-center justify-center rounded-[13px] transition-colors duration-150",
          SIMPLE_ROW_FOCUS,
          selected ? "bg-composer shadow-(--shadow-float)" : "hover:bg-ink/[0.05]",
        )}
      >
        <span className="relative flex">
          <BotAvatar
            bot={bot}
            state={stateForBot({ ...bot, messages: visible })}
            size={30}
            motion={(beat && mascotMotion?.kind) || "none"}
            motionKey={mascotMotion?.nonce ?? 0}
            animated={beat || working || noticing}
          />
          {bot.chiefOfStaff && (
            <span
              data-testid="chief-badge"
              className="absolute -bottom-0.5 -right-0.5 flex size-4 items-center justify-center rounded-full bg-[#E8993A] text-white ring-[1.5px] ring-panel"
            >
              <Crown size={9} strokeWidth={2} fill="currentColor" aria-hidden="true" />
            </span>
          )}
          {waiting ? (
            <span aria-hidden="true" className="absolute -right-1 -top-1 flex size-3.5 items-center justify-center rounded-full bg-warning text-[9px] font-black text-panel ring-[1.5px] ring-panel">!</span>
          ) : working ? (
            <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-success ring-[1.5px] ring-panel" />
          ) : failed ? (
            <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-danger ring-[1.5px] ring-panel" />
          ) : (unread || teammateWait || queued) ? (
            <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-accent ring-[1.5px] ring-panel" />
          ) : null}
        </span>
      </button>
    </div>
  );
});

export const SidebarRailGroupItem = memo(function SidebarRailGroupItem({
  group,
  members = [],
  selected,
  onSelect,
  onMenu,
}: {
  group: Group;
  members?: readonly Bot[];
  selected: boolean;
  onSelect: () => void;
  onMenu: (menu: { groupId: string; x: number; y: number }) => void;
}) {
  return (
    <div className="relative flex w-full items-center justify-center py-0.5">
      {selected && (
        <span
          data-sidebar-rail-indicator=""
          aria-hidden="true"
          className="absolute start-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-e-full bg-ink"
        />
      )}
      <button
        type="button"
        data-sidebar-group-row={group.id}
        aria-label={group.name}
        title={group.name}
        aria-current={selected ? "page" : undefined}
        onClick={onSelect}
        onContextMenu={(event) => {
          event.preventDefault();
          onMenu({ groupId: group.id, x: event.clientX, y: event.clientY });
        }}
        className={cn(
          "relative flex size-10 shrink-0 items-center justify-center rounded-[13px] text-ink-secondary transition-colors duration-150",
          SIMPLE_ROW_FOCUS,
          selected ? "bg-composer text-ink shadow-(--shadow-float)" : "hover:bg-ink/[0.05] hover:text-ink",
        )}
      >
        <span className="relative flex">
          <WorkspaceAvatar members={members} size="rail" />
          {group.unread && <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-accent ring-[1.5px] ring-panel" />}
        </span>
      </button>
    </div>
  );
});

export function SimpleRailFooter({ archived }: {
  archived?: ArchivedBots;
}) {
  const place = useSimplePlace();
  const account = useSimpleAccount(place, archived);
  return (
    <div data-sidebar-rail-footer="" className="relative flex flex-col items-center gap-2 px-1.5 pb-3 pt-2">
      <div data-sidebar-footer-dock="" className="flex flex-col items-center gap-1 rounded-2xl bg-card p-1 ring-[0.5px] ring-ink/[0.08]">
        <SidebarUpdateButton variant="rail" />
        <SidebarSettingsButton variant="rail" />
        <SidebarProfileMenu iconOnly rail simple={account} />
      </div>
      <SidebarPlaceStatus place={place} className="absolute bottom-3 left-full z-40 ml-2 w-56 rounded-md bg-menu px-2 py-1 text-[12px] leading-4 shadow-lg" />
    </div>
  );
}

export function SidebarRailTopBar({
  lights,
  phone,
  framed,
  topBar = false,
  searchOpen = false,
  createOpen = false,
  inboxRunning,
  onToggleMode,
  onSearch,
  onCreate,
  windowDragStyle,
  windowNoDragStyle,
}: {
  lights: boolean;
  phone: boolean;
  framed: boolean;
  topBar?: boolean;
  searchOpen?: boolean;
  createOpen?: boolean;
  inboxRunning: boolean;
  onToggleMode?: () => void;
  onSearch: () => void;
  onCreate?: () => void;
  windowDragStyle?: CSSProperties;
  windowNoDragStyle?: CSSProperties;
}) {
  const mod = shortcutPrefix();
  useActiveLocale();
  const appTitle = productName();
  return (
    <>
      <div
        data-sidebar-top-row="rail"
        className={cn(
          "flex w-full shrink-0 flex-col items-center px-1.5",
          topBar ? "pb-1 pt-0.5" : cn("gap-1 pb-2", lights ? "pt-10" : "pt-3.5"),
        )}
        style={topBar ? undefined : windowDragStyle}
      >
        {!topBar && !phone && !framed && <ChromeRailToggle advanced={false} icons style={windowNoDragStyle} />}
        <div
          data-sidebar-rail-top
          className={cn("flex flex-col items-center", topBar ? "gap-0.5" : "gap-1")}
          style={topBar ? undefined : windowNoDragStyle}
        >
          <div
            data-sidebar-brand-mark=""
            title={appTitle}
            aria-label={appTitle}
            className="flex size-9 shrink-0 items-center justify-center"
          >
            {brandStatus().source === "file" ? (
              <img src="/app-icon.svg" alt="" width={24} height={24} className="size-6 rounded-[7px]" />
            ) : (
              <LanteraMark className="size-[22px]" />
            )}
          </div>
          {!topBar && onToggleMode && <SidebarModeToggle split rail onToggle={onToggleMode} />}
          <button
            type="button"
            data-sidebar-search-item=""
            aria-haspopup={topBar ? "dialog" : undefined}
            aria-expanded={topBar ? searchOpen : undefined}
            onClick={onSearch}
            aria-label={t("sidebar.searchAria")}
            title={topBar ? `${t("sidebar.search")} (${mod}K)` : t("sidebar.searchAria")}
            className={cn(
              "flex size-9 shrink-0 items-center justify-center rounded-xl transition-[background-color,box-shadow,color] duration-150",
              SIMPLE_ROW_FOCUS,
              topBar && searchOpen ? "bg-composer text-ink shadow-(--shadow-float)" : "text-ink-secondary hover:bg-ink/[0.045] hover:text-ink",
            )}
          >
            <Search size={17} strokeWidth={2} aria-hidden="true" />
          </button>
          {topBar && onCreate && (
            <button
              type="button"
              data-sidebar-new-item=""
              aria-haspopup="dialog"
              aria-expanded={createOpen}
              onClick={onCreate}
              aria-label={t("sidebar.newAction")}
              title={`${t("sidebar.newAction")} (${mod}N)`}
              className={cn(
                "flex size-9 shrink-0 items-center justify-center rounded-xl transition-[background-color,box-shadow,color] duration-150",
                SIMPLE_ROW_FOCUS,
                createOpen ? "bg-composer text-ink shadow-(--shadow-float)" : "text-ink-secondary hover:bg-ink/[0.045] hover:text-ink",
              )}
            >
              <SquarePlus size={17} strokeWidth={2} aria-hidden="true" />
            </button>
          )}
          <SidebarInboxRow icons={false} large={false} rail running={inboxRunning} />
        </div>
      </div>
      {topBar && <SidebarRailSeparator />}
    </>
  );
}

export function SidebarStudioRail({
  lights,
  phone,
  framed,
  topBar = false,
  searchOpen = false,
  createOpen = false,
  inboxRunning,
  bots,
  groups,
  memberLookupBots,
  selectedId,
  activeView,
  botRow,
  onToggleMode,
  onSearch,
  onCreate,
  onSelectGroup,
  onRoomMenu,
  plusControl,
  archived,
  windowDragStyle,
  windowNoDragStyle,
}: {
  lights: boolean;
  phone: boolean;
  framed: boolean;
  topBar?: boolean;
  searchOpen?: boolean;
  createOpen?: boolean;
  inboxRunning: boolean;
  bots: Bot[];
  groups: Group[];
  memberLookupBots?: readonly Bot[];
  selectedId: string | null;
  activeView: string;
  botRow: (bot: Bot) => BotRowProps;
  onToggleMode: () => void;
  onSearch: () => void;
  onCreate?: () => void;
  onSelectGroup: (groupId: string) => void;
  onRoomMenu: (menu: { groupId: string; x: number; y: number }) => void;
  plusControl: ReactNode;
  archived?: ArchivedBots;
  windowDragStyle?: CSSProperties;
  windowNoDragStyle?: CSSProperties;
}) {
  useActiveLocale();
  const lookup = memberLookupBots ?? bots;
  return (
    <div data-sidebar-rail="" className="flex h-full w-[56px] shrink-0 flex-col items-center">
      <SidebarRailTopBar
        lights={lights}
        phone={phone}
        framed={framed}
        topBar={topBar}
        searchOpen={searchOpen}
        createOpen={createOpen}
        inboxRunning={inboxRunning}
        onToggleMode={onToggleMode}
        onSearch={onSearch}
        onCreate={onCreate}
        windowDragStyle={windowDragStyle}
        windowNoDragStyle={windowNoDragStyle}
      />
      <div className={cn("min-h-0 w-full flex-1 overflow-y-auto py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden", !topBar && "mt-1")}>
        <div className="flex flex-col items-center gap-1">
          {bots.map((bot) => (
            <SidebarRailBotItem key={bot.id} {...botRow(bot)} />
          ))}
          {groups.length > 0 && (
            <div className="mt-2 flex w-full flex-col items-center gap-1">
              {groups.map((group) => (
                <SidebarRailGroupItem
                  key={group.id}
                  group={group}
                  members={group.memberIds.map((id) => lookup.find((bot) => bot.id === id)).filter((bot): bot is Bot => Boolean(bot))}
                  selected={activeView === "chat" && selectedId === group.id}
                  onSelect={() => onSelectGroup(group.id)}
                  onMenu={onRoomMenu}
                />
              ))}
            </div>
          )}
        </div>
      </div>
      {!topBar && (
        <div data-sidebar-rail-plus="" className="relative flex shrink-0 justify-center py-1.5" style={windowNoDragStyle}>
          {plusControl}
        </div>
      )}
      <SimpleRailFooter archived={archived} />
    </div>
  );
}
