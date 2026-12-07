import { ChevronRight, Crown, Loader2, MoreHorizontal, Pin, Plus } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { stateForBot } from "@/lib/mascot";
import { nextRename } from "@/lib/rename";
import { stepKey } from "@/lib/sidebar-bot-drop";
import { localizedTaskTitle } from "@/lib/task-title";
import { useFeature } from "@/lib/use-feature";
import { api, openBotThread } from "@/state/store";
import { BOT_PROFILE_LIMITS } from "../../shared/bot-profile";
import { BotAvatar } from "./Avatar";
import { botTooltip } from "./BotModelBadge";
import { useMotionBeat } from "./mascot-beat";
import { openBotContextMenu, useVisibleMessages, type BotRowProps } from "./Sidebar";
import { sidebarBotStatus } from "./SidebarBotActivity";
import { botRowDropClass, BotDropLine } from "./SidebarBotDrag";
import { SidebarChatItemActions } from "./SidebarChatItemActions";
import { AvatarActivityDot, heroRowSurface, heroUnselectedSurface, RowDot, rowSelectedSurface, rowSurface } from "./SidebarRowMarkers";
import { SIMPLE_ROW_FOCUS } from "./SidebarSimpleTop";
import { isWorking, threadRecency, useRelativeNow } from "./SidebarThreadRow";
import { botChatGroups, openBotChatCount, selectBotDefaultChat, shortChatTime, type BotChatTask } from "./sidebar-bot-chats";
import { useBotUnread } from "./unread-notice";

const ChatStatusDot = ({ task }: { task: BotChatTask }) => {
  if (task.activity === "waiting-on-you") {
    return <span className="size-1.5 shrink-0 rounded-full bg-warning" aria-label={t("task.waiting")} />;
  }
  if (isWorking(task)) {
    return <Loader2 size={12} className="shrink-0 animate-spin text-success motion-reduce:animate-none" aria-label={t("chat.activity.working")} />;
  }
  if (task.unread) {
    return <span className="size-1.5 shrink-0 rounded-full bg-accent" aria-label={t("task.unread")} />;
  }
  return null;
}

export const SidebarSimpleBotCard = memo(function SidebarSimpleBotCard({
  manager = false,
  ...props
}: BotRowProps & { manager?: boolean }) {
  const {
    bot,
    selected,
    drafting = false,
    deleting,
    mascotMotion,
    pendingQueued,
    instances,
    dispatch,
    onMenu,
    renameRequest,
    botDrag: drag,
    botDrop: drop,
    botDragging: dragging,
  } = props;
  const remoteClient = typeof window !== "undefined" && window.ogb?.remoteClient?.active === true;
  const threadTabs = useFeature("threadTabs");
  const [renamingBot, setRenamingBot] = useState(false);
  const [botDraft, setBotDraft] = useState(bot.name);
  const handledBotRename = useRef(renameRequest ?? 0);
  const finishingBotRename = useRef(false);
  const [collapsedManually, setCollapsedManually] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [renamingThreadId, setRenamingThreadId] = useState<string | null>(null);
  const [threadDraft, setThreadDraft] = useState("");
  const finishingRename = useRef(false);

  const focused = selected;

  useEffect(() => {
    if (!renamingBot) setBotDraft(bot.name);
  }, [bot.name, renamingBot]);

  useEffect(() => {
    const req = renameRequest ?? 0;
    if (req === handledBotRename.current) return;
    handledBotRename.current = req;
    if (req === 0) return;
    finishingBotRename.current = false;
    setBotDraft(bot.name);
    setRenamingBot(true);
  }, [renameRequest, bot.name]);

  useEffect(() => {
    if (!focused) {
      setCollapsedManually(false);
      setShowArchived(false);
      setRenamingThreadId(null);
    }
  }, [focused]);

  useEffect(() => {
    if (drafting && focused) setCollapsedManually(false);
  }, [drafting, focused]);

  const expanded = !threadTabs && focused && !collapsedManually;
  const visible = useVisibleMessages(bot);
  const { waiting, working, failed, teammateWait, queued } = sidebarBotStatus(bot, pendingQueued, visible);
  const { unread, noticing } = useBotUnread(bot);
  const beat = useMotionBeat(mascotMotion?.kind, mascotMotion?.nonce ?? 0);
  const tooltip = botTooltip(bot, instances);
  const now = useRelativeNow();

  const chatCount = openBotChatCount(bot);
  const groups = useMemo(
    () => (!threadTabs && focused ? botChatGroups(bot, pendingQueued) : null),
    [threadTabs, focused, bot, pendingQueued],
  );
  const hasSubRows = Boolean(groups && (groups.open.length > 0 || groups.archived.length > 0));
  const activeThreadId = !drafting ? (bot.switchingTo ?? bot.threadId) : "";

  const commitBotName = (name: string) => {
    if (remoteClient) {
      void api(`/api/bots/${bot.id}/profile`, { method: "PATCH", body: JSON.stringify({ name }) })
        .then(({ bot: updated }) => dispatch({ type: "botPatched", bot: updated }))
        .catch((cause) => dispatch({ type: "error", message: cause instanceof Error ? cause.message : String(cause) }));
    } else {
      dispatch({ type: "updateBot", botId: bot.id, patch: { name } });
    }
  };

  const finishBotRename = (save: boolean) => {
    if (finishingBotRename.current) return;
    finishingBotRename.current = true;
    const next = save ? nextRename(bot.name, botDraft) : null;
    setRenamingBot(false);
    if (next) commitBotName(next);
    else setBotDraft(bot.name);
  };

  const startBotRename = () => {
    finishingBotRename.current = false;
    setBotDraft(bot.name);
    setRenamingBot(true);
  };

  const selectBot = () => {
    if (renamingBot) return;
    if (focused) {
      if (!threadTabs && hasSubRows) setCollapsedManually((prev) => !prev);
      return;
    }
    selectBotDefaultChat(dispatch, bot, pendingQueued, drafting);
  };

  const startThreadRename = (task: BotChatTask) => {
    if (task.sharedChat) return;
    finishingRename.current = false;
    setThreadDraft(task.title);
    setRenamingThreadId(task.threadId);
  };

  const finishThreadRename = (task: BotChatTask, save: boolean) => {
    if (finishingRename.current) return;
    finishingRename.current = true;
    const next = save ? nextRename(task.title, threadDraft) : null;
    setRenamingThreadId(null);
    if (next) dispatch({ type: "renameTask", botId: bot.id, threadId: task.threadId, title: next });
  };

  const openChat = (task: BotChatTask) => {
    if (renamingThreadId === task.threadId) return;
    openBotThread(dispatch, bot, task.threadId, false);
  };

  const avatar = (size: number) => (
    <span className="relative flex shrink-0">
      <BotAvatar
        bot={bot}
        state={stateForBot({ ...bot, messages: visible })}
        size={size}
        motion={(beat && mascotMotion?.kind) || "none"}
        motionKey={mascotMotion?.nonce ?? 0}
        animated={beat || working || noticing}
      />
      {bot.chiefOfStaff && (
        <span
          data-testid="chief-badge"
          className="absolute -bottom-0.5 -right-0.5 flex size-4 items-center justify-center rounded-full bg-[#E8993A] text-white ring-[1.5px] ring-[var(--row)]"
        >
          <Crown size={9} strokeWidth={2} fill="currentColor" aria-hidden="true" />
        </span>
      )}
      {!bot.chiefOfStaff && (
        <AvatarActivityDot
          activity={working ? "working" : failed ? "failed" : teammateWait ? "teammate" : queued && !waiting ? "queued" : null}
        />
      )}
    </span>
  );

  const onHeaderKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (renamingBot) return;
    if (drag && stepKey(event)) {
      event.preventDefault();
      drag.step(bot.id, stepKey(event)!);
    }
  };

  const botNameInput = (
    <input
      autoFocus
      value={botDraft}
      maxLength={BOT_PROFILE_LIMITS.name}
      aria-label={t("rename.aria")}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setBotDraft(event.target.value)}
      onBlur={() => finishBotRename(true)}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          finishBotRename(true);
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          finishBotRename(false);
        }
      }}
      className="w-full min-w-0 rounded bg-inset px-1.5 py-0.5 text-[13.5px] font-semibold text-ink focus:outline-none"
    />
  );

  const renderChatRow = (task: BotChatTask) => {
    const isCurrent = focused && !drafting && task.threadId === activeThreadId;
    const displayTitle = localizedTaskTitle(task.title || t("task.newShort"));
    const stamp = shortChatTime(threadRecency(task), now);
    const isRenaming = renamingThreadId === task.threadId;

    return (
      <div
        key={task.threadId}
        role="listitem"
        data-sidebar-chat-row={task.threadId}
        data-active={isCurrent ? "" : undefined}
        className={cn(
          "group/chat relative flex h-[32px] min-w-0 items-center gap-1 rounded-[9px] ps-2.5 pe-1.5 text-left transition-colors duration-[120ms]",
          isCurrent
            ? "bg-ink/[0.06] font-medium text-ink"
            : "font-normal text-ink-secondary hover:bg-ink/[0.035] hover:text-ink",
        )}
      >
        {isRenaming ? (
          <input
            autoFocus
            dir="auto"
            value={threadDraft}
            maxLength={80}
            aria-label={t("task.renameAria")}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setThreadDraft(event.target.value)}
            onBlur={() => finishThreadRename(task, true)}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                finishThreadRename(task, true);
              } else if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                finishThreadRename(task, false);
              }
            }}
            className="-ms-1 h-6 min-w-0 flex-1 rounded-md border border-focus bg-composer px-1.5 text-[12.5px] font-normal text-ink outline-none"
          />
        ) : (
          <>
            <button
              type="button"
              onClick={() => openChat(task)}
              onDoubleClick={(event) => {
                event.stopPropagation();
                startThreadRename(task);
              }}
              title={displayTitle}
              className={cn(
                "flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-[7px] text-left",
                SIMPLE_ROW_FOCUS,
              )}
            >
              {task.pinned && <Pin size={10} aria-label={t("task.pinned")} className="shrink-0 text-ink-tertiary" />}
              <span dir="auto" className="min-w-0 flex-1 truncate text-[12.5px] leading-[18px]">
                {displayTitle}
              </span>
              <ChatStatusDot task={task} />
              {stamp && (
                <span className="shrink-0 pe-1 text-[10.5px] tabular-nums text-ink-tertiary/80 transition-opacity group-hover/chat:hidden group-focus-within/chat:hidden">
                  {stamp}
                </span>
              )}
            </button>
            <div className="hidden shrink-0 group-hover/chat:flex group-focus-within/chat:flex touch:flex">
              <SidebarChatItemActions
                botId={bot.id}
                task={task}
                main={task.threadId === bot.mainThreadId}
                dispatch={dispatch}
                onStartRename={() => startThreadRename(task)}
              />
            </div>
          </>
        )}
      </div>
    );
  };

  if (expanded && groups) {
    const isAnyListedCurrent = !drafting && (
      groups.open.some((task) => task.threadId === activeThreadId)
      || groups.archived.some((task) => task.threadId === activeThreadId)
    );
    const headerSelfActive = hasSubRows && !isAnyListedCurrent;

    return (
      <div
        data-sidebar-focused-card={bot.id}
        data-bot-drop={drop ?? undefined}
        {...(drag && !renamingBot ? drag.row(bot.id) : {})}
        className={cn(
          "relative my-1 rounded-[14px] bg-composer p-1.5 shadow-(--shadow-float) transition-shadow",
          botRowDropClass(drop, dragging),
        )}
      >
        <BotDropLine place={drop} />
        <div
          data-sidebar-bot-row={bot.id}
          data-bot-self-active={headerSelfActive ? "" : undefined}
          data-look="sidebar-bot"
          aria-current="page"
          onContextMenu={(event) => openBotContextMenu(onMenu, bot.id, event)}
          className={cn(
            "group flex w-full items-center gap-1 rounded-[10px] px-1.5 transition-colors [--row:var(--color-composer)]",
            manager ? "h-[46px]" : "h-9",
            headerSelfActive ? "bg-ink/[0.06]" : "hover:bg-ink/[0.03]",
          )}
        >
          {renamingBot ? (
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              {avatar(manager ? 32 : 28)}
              {botNameInput}
            </div>
          ) : (
            <button
              type="button"
              aria-expanded={hasSubRows ? "true" : undefined}
              title={tooltip}
              onClick={selectBot}
              onDoubleClick={(event) => {
                event.stopPropagation();
                startBotRename();
              }}
              onKeyDown={onHeaderKeyDown}
              className={cn(
                "flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-[8px] text-left",
                SIMPLE_ROW_FOCUS,
              )}
            >
              {avatar(manager ? 32 : 28)}
              <div className="min-w-0 flex-1">
                <span className={cn("block truncate font-semibold leading-5 text-ink", manager ? "text-[14px]" : "text-[13.5px]")}>
                  {bot.name}
                </span>
                {manager && (
                  <p className="truncate text-[11.5px] leading-4 text-ink-tertiary">
                    {t("sidebar.section.manager")}
                  </p>
                )}
              </div>
            </button>
          )}
          {!renamingBot && !deleting && (
            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                data-bot-actions={bot.id}
                aria-label={t("sidebar.bot.actions", { name: bot.name })}
                title={t("sidebar.bot.actions", { name: bot.name })}
                aria-haspopup="menu"
                onClick={(event) => {
                  event.stopPropagation();
                  const rect = event.currentTarget.getBoundingClientRect();
                  onMenu({ botId: bot.id, x: rect.left, y: rect.bottom });
                }}
                className="flex size-6 items-center justify-center rounded-lg text-ink-tertiary opacity-0 transition-opacity hover:bg-ink/[0.06] hover:text-ink group-hover:opacity-100 group-focus-within:opacity-100 touch:opacity-70"
              >
                <MoreHorizontal size={15} aria-hidden="true" />
              </button>
              <button
                type="button"
                data-bot-new-thread={bot.id}
                aria-label={t("task.newShort")}
                title={t("task.newShort")}
                onClick={(event) => {
                  event.stopPropagation();
                  dispatch({ type: "newTask", botId: bot.id });
                }}
                className="flex size-6 items-center justify-center rounded-lg bg-ink/[0.06] text-ink-secondary transition-colors hover:bg-ink hover:text-app"
              >
                <Plus size={14} strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        {hasSubRows && (
          <div
            role="list"
            aria-label={t("task.namedList", { name: bot.name })}
            className="mt-1 flex flex-col gap-0.5 ps-2 pe-0.5 pb-0.5"
          >
            {groups.open.map(renderChatRow)}
            {groups.archived.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => setShowArchived((prev) => !prev)}
                  className="flex h-7 items-center gap-1 rounded-lg px-2.5 text-left text-[11.5px] text-ink-tertiary transition-colors hover:bg-ink/[0.04] hover:text-ink-secondary"
                >
                  <ChevronRight size={11} className={cn("transition-transform", showArchived && "rotate-90")} aria-hidden="true" />
                  {t("task.archivedList", { count: groups.archived.length })}
                </button>
                {showArchived && groups.archived.map(renderChatRow)}
              </>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={cn("group relative", botRowDropClass(drop, dragging))}
      data-bot-drop={drop ?? undefined}
      {...(drag && !renamingBot ? drag.row(bot.id) : {})}
    >
      <BotDropLine place={drop} />
      <div
        aria-current={focused && !renamingBot ? "page" : undefined}
        aria-busy={deleting || undefined}
        data-sidebar-bot-row={bot.id}
        data-sidebar-manager={manager ? "" : undefined}
        data-look="sidebar-bot"
        onContextMenu={(event) => openBotContextMenu(onMenu, bot.id, event)}
        className={cn(
          "flex w-full items-center gap-1 px-2.5 text-left transition-all duration-150",
          manager ? "h-[52px] rounded-[14px]" : "h-[42px] rounded-xl",
          focused
            ? rowSelectedSurface
            : manager ? heroUnselectedSurface : "hover:bg-ink/[0.045]",
          manager ? heroRowSurface(focused) : rowSurface(focused),
        )}
      >
        {renamingBot ? (
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            {avatar(manager ? 32 : 28)}
            {botNameInput}
          </div>
        ) : (
          <button
            type="button"
            aria-expanded={threadTabs ? undefined : "false"}
            title={tooltip}
            onClick={selectBot}
            onDoubleClick={(event) => {
              event.stopPropagation();
              startBotRename();
            }}
            onKeyDown={onHeaderKeyDown}
            className={cn(
              "flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-lg text-left",
              SIMPLE_ROW_FOCUS,
            )}
          >
            {avatar(manager ? 32 : 28)}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className={cn("truncate leading-5 text-ink", manager ? "text-[14px] font-semibold" : focused ? "text-[13.5px] font-semibold" : "text-[13.5px] font-medium")}>
                  {bot.name}
                </span>
                {(unread || waiting) && <RowDot waiting={waiting} />}
              </div>
              {(working || waiting || deleting) ? (
                <p className={cn("truncate text-[11.5px] leading-4", waiting ? "text-warning" : "text-ink-tertiary")}>
                  {deleting ? t("sidebar.bot.deletingRow") : waiting ? t("sidebar.preview.waiting") : t("sidebar.preview.working")}
                </p>
              ) : manager ? (
                <p className="truncate text-[11.5px] leading-4 text-ink-tertiary">
                  {t("sidebar.section.manager")}
                </p>
              ) : null}
            </div>
          </button>
        )}
        {!renamingBot && !deleting && (
          <div className="flex shrink-0 items-center">
            {!threadTabs && !unread && !waiting && chatCount > 1 && (
              <span className="pe-1 text-[11px] tabular-nums text-ink-tertiary/75 group-hover:hidden group-focus-within:hidden">
                {chatCount}
              </span>
            )}
            <button
              type="button"
              data-bot-actions={bot.id}
              aria-label={t("sidebar.bot.actions", { name: bot.name })}
              title={t("sidebar.bot.actions", { name: bot.name })}
              aria-haspopup="menu"
              onClick={(event) => {
                event.stopPropagation();
                const rect = event.currentTarget.getBoundingClientRect();
                onMenu({ botId: bot.id, x: rect.left, y: rect.bottom });
              }}
              className="hidden size-6 items-center justify-center rounded-lg text-ink-tertiary hover:bg-ink/[0.06] hover:text-ink group-hover:flex group-focus-within:flex touch:flex"
            >
              <MoreHorizontal size={15} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
});
