import { Crown, Search, Users } from "lucide-react";
import { memo, type CSSProperties, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { stateForBot } from "@/lib/mascot";
import { openBotRow, type Bot, type Group } from "@/state/store";
import { BotAvatar } from "./Avatar";
import { ChromeRailToggle } from "./ChromeRailToggle";
import { useMotionBeat } from "./mascot-beat";
import { openBotContextMenu, useVisibleMessages, type BotRowProps } from "./Sidebar";
import { sidebarBotStatus } from "./SidebarBotActivity";
import { SidebarPlaceStatus, SidebarSettingsButton, useSimplePlace } from "./SidebarFooter";
import { SidebarInboxRow } from "./SidebarInboxRow";
import { SidebarProfileMenu, useSimpleAccount, type ArchivedBots } from "./SidebarProfileMenu";
import { SIMPLE_ROW_FOCUS, SidebarModeToggle } from "./SidebarSimpleTop";
import { openBotChatCount } from "./sidebar-bot-chats";
import { useBotUnread } from "./unread-notice";

export function SidebarRailSeparator() {
  return <div aria-hidden="true" data-sidebar-rail-separator="" className="mx-auto my-1.5 h-px w-7 shrink-0 bg-hairline/60" />;
}

export const SidebarRailBotItem = memo(function SidebarRailBotItem(props: BotRowProps) {
  const { bot, selected, deleting, mascotMotion, pendingQueued, dispatch, onMenu } = props;
  const visible = useVisibleMessages(bot);
  const { waiting, working, failed, teammateWait, queued } = sidebarBotStatus(bot, pendingQueued, visible);
  const { unread, noticing } = useBotUnread(bot);
  const beat = useMotionBeat(mascotMotion?.kind, mascotMotion?.nonce ?? 0);
  const count = openBotChatCount(bot);
  const title = `${bot.name} · ${t("sidebar.chatCount", { count })}`;

  return (
    <div className="relative flex w-full items-center justify-center py-0.5">
      {selected && (
        <span
          data-sidebar-rail-indicator=""
          aria-hidden="true"
          className="absolute start-0 top-1/2 h-6 w-[3.5px] -translate-y-1/2 rounded-e-full bg-ink"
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
        onClick={() => openBotRow(dispatch, bot, false, selected)}
        onContextMenu={(event) => openBotContextMenu(onMenu, bot.id, event)}
        className={cn(
          "relative flex size-11 shrink-0 items-center justify-center rounded-[14px] transition-colors duration-150",
          SIMPLE_ROW_FOCUS,
          selected ? "bg-composer shadow-(--shadow-float)" : "hover:bg-ink/[0.05]",
        )}
      >
        <span className="relative flex">
          <BotAvatar
            bot={bot}
            state={stateForBot({ ...bot, messages: visible })}
            size={32}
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
  selected,
  onSelect,
  onMenu,
}: {
  group: Group;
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
          className="absolute start-0 top-1/2 h-6 w-[3.5px] -translate-y-1/2 rounded-e-full bg-ink"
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
          "relative flex size-11 shrink-0 items-center justify-center rounded-[14px] text-ink-secondary transition-colors duration-150",
          SIMPLE_ROW_FOCUS,
          selected ? "bg-composer text-ink shadow-(--shadow-float)" : "bg-inset/70 hover:bg-ink/[0.08] hover:text-ink",
        )}
      >
        <Users size={17} aria-hidden="true" />
        {group.unread && <span aria-hidden="true" className="absolute right-1.5 top-1.5 size-2 rounded-full bg-accent ring-[1.5px] ring-panel" />}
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
    <div data-sidebar-rail-footer="" className="relative flex flex-col items-center gap-2 px-2 pb-3 pt-2">
      <div data-sidebar-footer-dock="" className="flex flex-col items-center gap-1 rounded-2xl bg-card p-1 ring-[0.5px] ring-ink/[0.08]">
        <SidebarSettingsButton variant="rail" />
        <span aria-hidden="true" className="h-px w-5 shrink-0 bg-ink/[0.08]" />
        <SidebarProfileMenu iconOnly rail simple={account} />
      </div>
      <SidebarPlaceStatus place={place} className="absolute bottom-3 left-full z-40 ml-2 w-56 rounded-md bg-menu px-2 py-1 text-[12px] leading-4 shadow-lg" />
    </div>
  );
}

export function SidebarStudioRail({
  lights,
  phone,
  framed,
  collapseToIcons,
  inboxRunning,
  bots,
  groups,
  selectedId,
  activeView,
  botRow,
  onToggleMode,
  onSearch,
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
  collapseToIcons: boolean;
  inboxRunning: boolean;
  bots: Bot[];
  groups: Group[];
  selectedId: string | null;
  activeView: string;
  botRow: (bot: Bot) => BotRowProps;
  onToggleMode: () => void;
  onSearch: () => void;
  onSelectGroup: (groupId: string) => void;
  onRoomMenu: (menu: { groupId: string; x: number; y: number }) => void;
  plusControl: ReactNode;
  archived?: ArchivedBots;
  windowDragStyle?: CSSProperties;
  windowNoDragStyle?: CSSProperties;
}) {
  return (
    <div data-sidebar-rail="" className="flex h-full w-[68px] shrink-0 flex-col items-center">
      <div
        data-sidebar-top-row="rail"
        className={cn("flex w-full shrink-0 flex-col items-center gap-1 px-2 pb-2", lights ? "pt-10" : "pt-3.5")}
        style={windowDragStyle}
      >
        {!phone && !framed && <ChromeRailToggle advanced={false} icons style={windowNoDragStyle} />}
        <div data-sidebar-rail-top className="flex flex-col items-center gap-1" style={windowNoDragStyle}>
          {!collapseToIcons && <SidebarModeToggle split rail onToggle={onToggleMode} />}
          <SidebarInboxRow icons={false} large={false} rail running={inboxRunning} />
          <button
            type="button"
            onClick={onSearch}
            aria-label={t("sidebar.searchAria")}
            title={t("sidebar.searchAria")}
            className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl text-ink-secondary transition-colors duration-[120ms] hover:bg-ink/[0.06] hover:text-ink", SIMPLE_ROW_FOCUS)}
          >
            <Search size={17} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="mt-1 min-h-0 w-full flex-1 overflow-y-auto py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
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
                  selected={activeView === "chat" && selectedId === group.id}
                  onSelect={() => onSelectGroup(group.id)}
                  onMenu={onRoomMenu}
                />
              ))}
            </div>
          )}
        </div>
      </div>
      <div data-sidebar-rail-plus="" className="relative flex shrink-0 justify-center py-1.5" style={windowNoDragStyle}>
        {plusControl}
      </div>
      <SimpleRailFooter archived={archived} />
    </div>
  );
}
