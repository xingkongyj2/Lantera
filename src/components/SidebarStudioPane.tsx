import { ChevronRight, Loader2, Pin, Plus, Search, X } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { nextRename } from "@/lib/rename";
import { localizedTaskTitle } from "@/lib/task-title";
import { currentTaskBot, openBotThread, type AppState, type Bot, type Group } from "@/state/store";
import { useStoreDispatch } from "@/state/store-select";
import { lastLine } from "./sidebar-preview";
import { SidebarChatItemActions } from "./SidebarChatItemActions";
import { SIMPLE_ROW_FOCUS } from "./SidebarSimpleTop";
import { isWorking, threadRecency, useRelativeNow } from "./SidebarThreadRow";
import { filterTasks } from "./TaskPicker";
import { botChatGroups, shortChatTime, useBotChatPreviews, type BotChatTask } from "./sidebar-bot-chats";

const STUDIO_PANE_CARD =
  "mb-2 me-2 flex h-[calc(100%-8px)] w-[252px] shrink-0 flex-col overflow-hidden rounded-[16px] bg-app shadow-[0_1px_3px_rgb(60_50_40_/_0.035),0_6px_20px_-4px_rgb(60_50_40_/_0.055)]";

function BotStudioPane({
  bot,
  drafting,
  pendingQueued,
  instances,
}: {
  bot: Bot;
  drafting: boolean;
  pendingQueued: AppState["pendingQueued"];
  instances: AppState["instances"];
}) {
  const dispatch = useStoreDispatch();
  const now = useRelativeNow();
  const [filter, setFilter] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const finishing = useRef(false);

  useEffect(() => {
    setFilter("");
    setShowArchived(false);
    setRenamingId(null);
  }, [bot.id]);

  const groups = useMemo(() => botChatGroups(bot, pendingQueued), [bot, pendingQueued]);
  const allToPreview = useMemo(
    () => [...groups.open, ...groups.ended, ...(showArchived ? groups.archived : [])],
    [groups.open, groups.ended, groups.archived, showArchived],
  );
  const recentMessages = useBotChatPreviews(bot, allToPreview);
  const previewOf = (threadId: string) => {
    const messages = recentMessages(threadId);
    return messages ? lastLine(currentTaskBot(bot, threadId), messages, instances, false) : undefined;
  };

  const needle = filter.trim();
  const searchable = useMemo(() => [...groups.open, ...groups.ended], [groups.open, groups.ended]);
  const shown = useMemo(() => {
    if (!needle) return groups.open;
    const byTitle = filterTasks(searchable, needle);
    const low = needle.toLowerCase();
    return [
      ...byTitle,
      ...searchable.filter((task) => !byTitle.includes(task) && previewOf(task.threadId)?.toLowerCase().includes(low)),
    ];
  }, [needle, groups.open, searchable, recentMessages, instances]);

  const activeThreadId = !drafting ? (bot.switchingTo ?? bot.threadId) : "";
  const subtitle = `${bot.title?.trim() || (bot.chiefOfStaff ? t("sidebar.bot.chiefOfStaff") : t("sidebar.section.myBots"))} · ${t("sidebar.chatCount", { count: groups.totalOpen })}`;

  const startRename = (task: BotChatTask) => {
    if (task.sharedChat) return;
    finishing.current = false;
    setDraft(task.title);
    setRenamingId(task.threadId);
  };

  const finishRename = (task: BotChatTask, save: boolean) => {
    if (finishing.current) return;
    finishing.current = true;
    const title = save ? nextRename(task.title, draft) : null;
    setRenamingId(null);
    if (title) dispatch({ type: "renameTask", botId: bot.id, threadId: task.threadId, title });
  };

  const renderCard = (task: BotChatTask) => {
    const current = !drafting && task.threadId === activeThreadId;
    const title = localizedTaskTitle(task.title || t("task.newShort"));
    const stamp = shortChatTime(threadRecency(task), now);
    const working = isWorking(task);
    const waiting = task.activity === "waiting-on-you";
    const preview = waiting
      ? t("sidebar.preview.waiting")
      : working
        ? t("sidebar.preview.working")
        : previewOf(task.threadId) || t("sidebar.preview.noMessages");
    const isRenaming = renamingId === task.threadId;

    return (
      <div
        key={task.threadId}
        data-studio-chat-row={task.threadId}
        data-active={current ? "" : undefined}
        className={cn(
          "group/chat relative flex w-full items-start gap-1 rounded-[13px] px-3 py-2.5 text-left transition-colors duration-[120ms]",
          current
            ? "bg-composer shadow-(--shadow-float)"
            : "hover:bg-ink/[0.04]",
        )}
      >
        {isRenaming ? (
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <input
              autoFocus
              dir="auto"
              value={draft}
              maxLength={80}
              aria-label={t("task.renameAria")}
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => setDraft(event.target.value)}
              onBlur={() => finishRename(task, true)}
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  finishRename(task, true);
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  finishRename(task, false);
                }
              }}
              className="-ms-1 h-6 min-w-0 flex-1 rounded-md border border-focus bg-composer px-1.5 text-[13px] text-ink outline-none"
            />
            <p dir="auto" className={cn("truncate text-[11.5px] leading-4", waiting ? "text-warning" : "text-ink-tertiary")}>
              {preview}
            </p>
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => openBotThread(dispatch, bot, task.threadId, false)}
              onDoubleClick={(event) => {
                event.stopPropagation();
                startRename(task);
              }}
              className={cn("flex min-w-0 flex-1 flex-col gap-1 rounded-[9px] text-left", SIMPLE_ROW_FOCUS)}
            >
              <div className="flex min-w-0 items-center gap-1.5">
                {task.pinned && <Pin size={11} aria-label={t("task.pinned")} className="shrink-0 text-ink" />}
                <span
                  dir="auto"
                  className={cn(
                    "min-w-0 flex-1 truncate text-[13px] leading-[18px]",
                    current ? "font-semibold text-ink" : "font-medium text-ink",
                  )}
                >
                  {title}
                </span>
                {working && <Loader2 size={12} className="shrink-0 animate-spin text-success motion-reduce:animate-none" />}
                {!working && task.unread && <span className="size-1.5 shrink-0 rounded-full bg-accent" />}
                {stamp && (
                  <span className="shrink-0 text-[10.5px] tabular-nums text-ink-tertiary group-hover/chat:hidden group-focus-within/chat:hidden">
                    {stamp}
                  </span>
                )}
              </div>
              <p
                dir="auto"
                className={cn(
                  "truncate text-[11.5px] leading-4",
                  waiting ? "text-warning" : "text-ink-tertiary",
                )}
              >
                {preview}
              </p>
            </button>
            <div className="hidden shrink-0 group-hover/chat:flex group-focus-within/chat:flex touch:flex">
              <SidebarChatItemActions
                botId={bot.id}
                task={task}
                main={task.threadId === bot.mainThreadId}
                dispatch={dispatch}
                onStartRename={() => startRename(task)}
              />
            </div>
          </>
        )}
      </div>
    );
  };

  return (
    <div
      data-sidebar-studio-pane="bot"
      className={STUDIO_PANE_CARD}
    >
      <div className="flex items-start justify-between gap-2 px-3.5 pb-2.5 pt-3.5">
        <button
          type="button"
          onClick={() => dispatch({ type: "toggleSettings", open: true })}
          title={t("chat.openBotPanel")}
          className="min-w-0 flex-1 rounded-lg text-left transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-focus"
        >
          <div className="truncate text-[16px] font-semibold leading-6 text-ink">{bot.name}</div>
          <div className="mt-0.5 truncate text-[11.5px] leading-4 text-ink-tertiary">{subtitle}</div>
        </button>
        <button
          type="button"
          data-studio-new-chat=""
          onClick={() => dispatch({ type: "newTask", botId: bot.id })}
          aria-label={t("task.newShort")}
          title={t("task.newShort")}
          className="flex size-[34px] shrink-0 items-center justify-center rounded-[11px] bg-ink text-app shadow-(--shadow-float) transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          <Plus size={16} strokeWidth={2.2} aria-hidden="true" />
        </button>
      </div>

      <div className="px-3.5 pb-2.5">
        <div className="flex h-[34px] items-center gap-2 rounded-[11px] bg-ink/[0.045] px-2.5 text-ink-secondary transition-colors focus-within:bg-composer focus-within:ring-1 focus-within:ring-focus">
          <Search size={14} aria-hidden="true" className="shrink-0 text-ink-tertiary" />
          <input
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setFilter("");
            }}
            placeholder={t("sidebar.filterChats", { name: bot.name })}
            aria-label={t("sidebar.filterChats", { name: bot.name })}
            className="min-w-0 flex-1 bg-transparent text-[12px] text-ink placeholder:text-ink-tertiary focus:outline-none"
          />
          {filter && (
            <button
              type="button"
              onClick={() => setFilter("")}
              aria-label={t("sidebar.searchClose")}
              className="flex size-4 items-center justify-center rounded-full text-ink-tertiary hover:text-ink"
            >
              <X size={12} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="px-4 pb-1.5 text-[11px] font-medium leading-4 text-ink-tertiary">
        {t("sidebar.allChats")}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        <div role="list" aria-label={t("task.namedList", { name: bot.name })} className="flex flex-col gap-1">
          {drafting && !needle && (
            <div
              data-studio-chat-draft=""
              data-active=""
              className="flex w-full flex-col gap-1 rounded-[13px] bg-composer px-3 py-2.5 text-left shadow-(--shadow-float)"
            >
              <span className="truncate text-[13px] font-semibold leading-[18px] text-ink">{t("task.newShort")}</span>
              <span className="truncate text-[11.5px] leading-4 text-ink-tertiary">{t("chat.emptyPrompt")}</span>
            </div>
          )}
          {shown.map(renderCard)}
          {needle && shown.length === 0 && (
            <p className="px-2 py-4 text-center text-[12px] text-ink-tertiary">
              {t("task.noMatch", { query: needle })}
            </p>
          )}
        </div>
        {!needle && groups.archived.length > 0 && (
          <div className="mt-2">
            <button
              type="button"
              onClick={() => setShowArchived((prev) => !prev)}
              className="flex h-7 items-center gap-1 rounded-lg px-2 text-[11.5px] text-ink-tertiary transition-colors hover:bg-ink/[0.04] hover:text-ink-secondary"
            >
              <ChevronRight size={11} className={cn("transition-transform", showArchived && "rotate-90")} aria-hidden="true" />
              {t("task.archivedList", { count: groups.archived.length })}
            </button>
            {showArchived && <div className="mt-1 flex flex-col gap-1">{groups.archived.map(renderCard)}</div>}
          </div>
        )}
      </div>
    </div>
  );
}

function GroupStudioPane({ group }: { group: Group }) {
  const dispatch = useStoreDispatch();
  const now = useRelativeNow();
  const tasks = group.tasks?.length
    ? group.tasks
    : [{ threadId: group.threadId, title: group.name, createdAt: 0 }];
  const subtitle = `${t("sidebar.workspace.membersCount", { count: group.memberIds.length })} · ${t("sidebar.chatCount", { count: tasks.length })}`;

  return (
    <div
      data-sidebar-studio-pane="group"
      className={STUDIO_PANE_CARD}
    >
      <div className="flex items-start justify-between gap-2 px-3.5 pb-2.5 pt-3.5">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[16px] font-semibold leading-6 text-ink">{group.name}</div>
          <div className="mt-0.5 truncate text-[11.5px] leading-4 text-ink-tertiary">
            {subtitle}
          </div>
        </div>
        {!group.dm && (
          <button
            type="button"
            data-studio-new-chat=""
            onClick={() => dispatch({ type: "newGroupTask", groupId: group.id })}
            aria-label={t("task.newShort")}
            title={t("task.newShort")}
            className="flex size-[34px] shrink-0 items-center justify-center rounded-[11px] bg-ink text-app shadow-(--shadow-float) transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            <Plus size={16} strokeWidth={2.2} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="px-4 pb-1.5 pt-1 text-[11px] font-medium leading-4 text-ink-tertiary">
        {t("sidebar.allChats")}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        <div className="flex flex-col gap-1">
          {tasks.map((task) => {
            const current = task.threadId === group.threadId;
            const title = localizedTaskTitle(task.title || t("task.newShort"));
            const stamp = shortChatTime(threadRecency(task), now);
            return (
              <button
                key={task.threadId}
                type="button"
                data-studio-chat-row={task.threadId}
                data-active={current ? "" : undefined}
                onClick={() => {
                  if (!current) dispatch({ type: "switchGroupTask", groupId: group.id, threadId: task.threadId });
                }}
                className={cn(
                  "flex w-full items-center justify-between gap-2 rounded-[12px] px-3 py-2.5 text-left transition-colors",
                  SIMPLE_ROW_FOCUS,
                  current ? "bg-composer font-semibold text-ink shadow-(--shadow-float)" : "text-ink-secondary hover:bg-ink/[0.04] hover:text-ink",
                )}
              >
                <span dir="auto" className="min-w-0 flex-1 truncate text-[13px] leading-[18px]">{title}</span>
                {stamp && <span className="shrink-0 text-[10.5px] tabular-nums text-ink-tertiary">{stamp}</span>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export const SidebarStudioPane = memo(function SidebarStudioPane({
  bot,
  group,
  drafting,
  pendingQueued,
  instances,
}: {
  bot?: Bot;
  group?: Group;
  drafting: boolean;
  pendingQueued: AppState["pendingQueued"];
  instances: AppState["instances"];
}) {
  if (bot) {
    return <BotStudioPane bot={bot} drafting={drafting} pendingQueued={pendingQueued} instances={instances} />;
  }
  if (group) {
    return <GroupStudioPane group={group} />;
  }
  return null;
});
