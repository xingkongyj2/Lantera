import { Archive, ArchiveRestore, ChevronRight, Loader2, MoreHorizontal, Pencil, Pin, PinOff, Plus, Trash2, Users } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { nextRename } from "@/lib/rename";
import { roomThreadAttention, roomThreadWorking } from "@/lib/room-threads";
import { localizedTaskTitle } from "@/lib/task-title";
import { useInboxPanel } from "@/state/inbox";
import { type Bot, type Group, type GroupTask } from "@/state/store";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { BotAvatar } from "./Avatar";
import { ConfirmDialog } from "./ConfirmDialog";
import { SidebarPopoverMenu, type SidebarMenuItem } from "./SidebarPopoverMenu";
import { SIMPLE_ROW_FOCUS } from "./SidebarSimpleTop";
import { isArchived, threadRecency, useRelativeNow } from "./SidebarThreadRow";
import { groupChatGroups, selectGroupDefaultChat, shortChatTime } from "./sidebar-bot-chats";

export function WorkspaceAvatar({ members, size = "sm" }: { members: readonly Bot[]; size?: "sm" | "rail" }) {
  const box = size === "rail" ? "size-8" : "size-7";
  const emptyRadius = size === "rail" ? "rounded-[10px]" : "rounded-[9px]";
  const single = size === "rail" ? 30 : 26;
  const paired = size === "rail" ? 21 : 19;
  const usersIcon = size === "rail" ? 16 : 15;
  if (members.length === 0) {
    return (
      <span className={cn("flex shrink-0 items-center justify-center bg-ink/[0.06] text-ink-secondary", box, emptyRadius)}>
        <Users size={usersIcon} aria-hidden="true" />
      </span>
    );
  }
  if (members.length === 1) {
    return (
      <span className={cn("relative flex shrink-0 items-center justify-center", box)}>
        <BotAvatar bot={members[0]!} state="idle" size={single} motion="none" motionKey={0} animated={false} />
      </span>
    );
  }
  return (
    <span className={cn("relative flex shrink-0 items-center justify-center", box)}>
      <span className="absolute start-0 top-0">
        <BotAvatar bot={members[0]!} state="idle" size={paired} motion="none" motionKey={0} animated={false} />
      </span>
      <span className="absolute bottom-0 end-0 drop-shadow-[0_1px_1.5px_rgb(0_0_0_/_0.14)]">
        <BotAvatar bot={members[1]!} state="idle" size={paired} motion="none" motionKey={0} animated={false} />
      </span>
    </span>
  );
}

function WorkspaceChatActions({
  groupId,
  task,
  canDelete,
  working,
  onStartRename,
}: {
  groupId: string;
  task: GroupTask;
  canDelete: boolean;
  working: boolean;
  onStartRename: () => void;
}) {
  const dispatch = useStoreDispatch();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const archived = isArchived(task);
  const title = localizedTaskTitle(task.title || t("task.newShort"));

  const items: SidebarMenuItem[] = [
    {
      key: "rename",
      label: t("task.renameAria"),
      icon: <Pencil size={15} />,
      onSelect: onStartRename,
    },
    {
      key: "pin",
      label: task.pinned === true ? t("sidebar.bot.unpin") : t("sidebar.bot.pin"),
      icon: task.pinned === true ? <PinOff size={15} /> : <Pin size={15} />,
      onSelect: () => dispatch({ type: "pinGroupTask", groupId, threadId: task.threadId, pinned: task.pinned !== true, title: task.title }),
    },
    {
      key: "archive",
      label: archived ? t("task.unarchive") : t("task.archive"),
      icon: archived ? <ArchiveRestore size={15} /> : <Archive size={15} />,
      disabled: working,
      onSelect: () => dispatch({ type: "archiveGroupTask", groupId, threadId: task.threadId, archivedAt: archived ? null : Date.now() }),
    },
    ...(canDelete
      ? [{
          key: "delete",
          label: t("task.deleteAria"),
          icon: <Trash2 size={15} className="text-danger" />,
          separatorBefore: true,
          disabled: working,
          onSelect: () => setConfirmDelete(true),
        }]
      : []),
  ];

  return (
    <div onClick={(event) => event.stopPropagation()} className="flex shrink-0 items-center">
      <SidebarPopoverMenu
        ariaLabel={t("task.actions", { title })}
        triggerLabel={t("task.actions", { title })}
        triggerTitle={t("task.actions", { title })}
        triggerClassName="flex size-6 shrink-0 items-center justify-center rounded-md text-ink-tertiary transition-opacity hover:bg-ink/[0.06] hover:text-ink focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-focus"
        items={items}
        align="end"
        renderTrigger={({ open }) => (
          <span
            className={cn(
              "flex items-center justify-center transition-opacity",
              open
                ? "opacity-100"
                : "opacity-0 group-hover/chat:opacity-100 group-focus-within/chat:opacity-100 touch:opacity-70",
            )}
          >
            <MoreHorizontal size={14} aria-hidden="true" />
          </span>
        )}
      />
      <ConfirmDialog
        open={confirmDelete}
        title={t("task.deleteConfirm")}
        body={t("task.deleteBody", { title })}
        confirmLabel={t("task.deleteAria")}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          if (!working) dispatch({ type: "deleteGroupTask", groupId, threadId: task.threadId });
          setConfirmDelete(false);
        }}
      />
    </div>
  );
}

export const SidebarSimpleGroupCard = memo(function SidebarSimpleGroupCard({
  group,
  onMenu,
}: {
  group: Group;
  onMenu: (menu: { groupId: string; x: number; y: number }) => void;
}) {
  const dispatch = useStoreDispatch();
  const inboxOpen = useInboxPanel().open;
  const selected = useStoreSelector((s) => s.activeView === "chat" && s.selectedId === group.id) && !inboxOpen;
  const bots = useStoreSelector((s) => s.bots);
  const now = useRelativeNow();
  const [collapsedManually, setCollapsedManually] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [renamingThreadId, setRenamingThreadId] = useState<string | null>(null);
  const [threadDraft, setThreadDraft] = useState("");
  const finishingRename = useRef(false);

  useEffect(() => {
    if (selected) {
      setCollapsedManually(false);
    } else {
      setShowArchived(false);
      setRenamingThreadId(null);
    }
  }, [selected]);

  const members = useMemo(
    () => group.memberIds.map((id) => bots.find((b) => b.id === id)).filter((b): b is Bot => Boolean(b)),
    [group.memberIds, bots],
  );

  const sortedTasks = useMemo(() => groupChatGroups(group, bots), [group, bots]);
  const hasSubRows = sortedTasks.open.length > 0 || sortedTasks.archived.length > 0;
  const expanded = selected && !collapsedManually;
  const openCount = sortedTasks.open.length;
  const workingAny = Boolean(
    group.busyBotId || group.working || (group.tasks ?? []).some((task) => roomThreadWorking(group, task.threadId)),
  );

  const selectGroup = () => {
    if (selected) {
      if (hasSubRows) setCollapsedManually((prev) => !prev);
      return;
    }
    selectGroupDefaultChat(dispatch, group, bots);
  };

  const openTask = (task: GroupTask) => {
    if (renamingThreadId === task.threadId) return;
    if (task.threadId !== group.threadId) {
      dispatch({ type: "switchGroupTask", groupId: group.id, threadId: task.threadId });
    } else {
      dispatch({ type: "select", id: group.id });
    }
  };

  const startRename = (task: GroupTask) => {
    finishingRename.current = false;
    setThreadDraft(task.title);
    setRenamingThreadId(task.threadId);
  };

  const finishRename = (task: GroupTask, save: boolean) => {
    if (finishingRename.current) return;
    finishingRename.current = true;
    const next = save ? nextRename(task.title, threadDraft) : null;
    setRenamingThreadId(null);
    if (next) dispatch({ type: "renameGroupTask", groupId: group.id, threadId: task.threadId, title: next });
  };

  const renderChatRow = (task: GroupTask) => {
    const isCurrent = selected && task.threadId === group.threadId;
    const displayTitle = localizedTaskTitle(task.title || t("task.newShort"));
    const stamp = shortChatTime(threadRecency(task), now);
    const working = roomThreadWorking(group, task.threadId);
    const { waiting, unread } = roomThreadAttention(group, task, bots);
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
            className="-ms-1 h-6 min-w-0 flex-1 rounded-md border border-focus bg-composer px-1.5 text-[12.5px] font-normal text-ink outline-none"
          />
        ) : (
          <>
            <button
              type="button"
              onClick={() => openTask(task)}
              onDoubleClick={(event) => {
                event.stopPropagation();
                startRename(task);
              }}
              title={displayTitle}
              className={cn("flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-[7px] text-left", SIMPLE_ROW_FOCUS)}
            >
              {task.pinned && <Pin size={10} aria-label={t("task.pinned")} className="shrink-0 text-ink-tertiary" />}
              <span dir="auto" className="min-w-0 flex-1 truncate text-[12.5px] leading-[18px]">
                {displayTitle}
              </span>
              {waiting ? (
                <span className="size-1.5 shrink-0 rounded-full bg-warning" aria-label={t("task.waiting")} />
              ) : working ? (
                <Loader2 size={12} className="shrink-0 animate-spin text-success motion-reduce:animate-none" aria-label={t("chat.activity.working")} />
              ) : unread ? (
                <span className="size-1.5 shrink-0 rounded-full bg-accent" aria-label={t("task.unread")} />
              ) : null}
              {stamp && (
                <span className="shrink-0 pe-1 text-[10.5px] tabular-nums text-ink-tertiary/80 transition-opacity group-hover/chat:hidden group-focus-within/chat:hidden">
                  {stamp}
                </span>
              )}
            </button>
            <div className="hidden shrink-0 group-hover/chat:flex group-focus-within/chat:flex touch:flex">
              <WorkspaceChatActions
                groupId={group.id}
                task={task}
                canDelete={(group.tasks?.length ?? 1) > 1 && !group.dm}
                working={working}
                onStartRename={() => startRename(task)}
              />
            </div>
          </>
        )}
      </div>
    );
  };

  if (expanded) {
    const isAnyListedCurrent = sortedTasks.open.some((task) => task.threadId === group.threadId)
      || sortedTasks.archived.some((task) => task.threadId === group.threadId);
    const headerSelfActive = hasSubRows && !isAnyListedCurrent;

    return (
      <div
        data-sidebar-focused-card={group.id}
        className="relative my-1 rounded-[14px] bg-composer p-1.5 shadow-(--shadow-float) transition-shadow"
      >
        <div
          data-sidebar-group-row={group.id}
          data-group-self-active={headerSelfActive ? "" : undefined}
          aria-current="page"
          onContextMenu={(event) => {
            event.preventDefault();
            onMenu({ groupId: group.id, x: event.clientX, y: event.clientY });
          }}
          className={cn(
            "group flex h-9 w-full items-center gap-1 rounded-[10px] px-1.5 transition-colors",
            headerSelfActive ? "bg-ink/[0.06]" : "hover:bg-ink/[0.03]",
          )}
        >
          <button
            type="button"
            aria-expanded={hasSubRows ? "true" : undefined}
            title={group.name}
            onClick={selectGroup}
            className={cn("flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-[8px] text-left", SIMPLE_ROW_FOCUS)}
          >
            <WorkspaceAvatar members={members} />
            <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold leading-5 text-ink">
              {group.name}
            </span>
          </button>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              data-group-actions={group.id}
              aria-label={t("sidebar.bot.actions", { name: group.name })}
              title={t("sidebar.bot.actions", { name: group.name })}
              aria-haspopup="menu"
              onClick={(event) => {
                event.stopPropagation();
                const rect = event.currentTarget.getBoundingClientRect();
                onMenu({ groupId: group.id, x: rect.left, y: rect.bottom });
              }}
              className="flex size-6 items-center justify-center rounded-lg text-ink-tertiary opacity-0 transition-opacity hover:bg-ink/[0.06] hover:text-ink group-hover:opacity-100 group-focus-within:opacity-100 touch:opacity-70"
            >
              <MoreHorizontal size={15} aria-hidden="true" />
            </button>
            {!group.dm && (
              <button
                type="button"
                data-group-new-thread={group.id}
                aria-label={t("task.newShort")}
                title={t("task.newShort")}
                onClick={(event) => {
                  event.stopPropagation();
                  dispatch({ type: "newGroupTask", groupId: group.id });
                }}
                className="flex size-6 items-center justify-center rounded-lg bg-ink/[0.06] text-ink-secondary transition-colors hover:bg-ink hover:text-app"
              >
                <Plus size={14} strokeWidth={2} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {hasSubRows && (
          <div
            role="list"
            aria-label={t("task.namedList", { name: group.name })}
            className="mt-1 flex flex-col gap-0.5 ps-2 pe-0.5 pb-0.5"
          >
            {sortedTasks.open.map(renderChatRow)}
            {sortedTasks.archived.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => setShowArchived((prev) => !prev)}
                  className="flex h-7 items-center gap-1 rounded-lg px-2.5 text-left text-[11.5px] text-ink-tertiary transition-colors hover:bg-ink/[0.04] hover:text-ink-secondary"
                >
                  <ChevronRight size={11} className={cn("transition-transform", showArchived && "rotate-90")} aria-hidden="true" />
                  {t("task.archivedList", { count: sortedTasks.archived.length })}
                </button>
                {showArchived && sortedTasks.archived.map(renderChatRow)}
              </>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      data-sidebar-group-row={group.id}
      aria-current={selected ? "page" : undefined}
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu({ groupId: group.id, x: event.clientX, y: event.clientY });
      }}
      className={cn(
        "group flex h-[42px] w-full items-center gap-1 rounded-xl px-2.5 text-left transition-colors duration-150 hover:bg-ink/[0.045]",
        selected && "bg-composer shadow-(--shadow-float)",
      )}
    >
      <button
        type="button"
        aria-expanded="false"
        title={group.name}
        onClick={selectGroup}
        className={cn("flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-lg text-left", SIMPLE_ROW_FOCUS)}
      >
        <WorkspaceAvatar members={members} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[13.5px] font-medium leading-5 text-ink">
              {group.name}
            </span>
            {group.unread && <span className="size-1.5 shrink-0 rounded-full bg-accent" aria-label={t("task.unread")} />}
          </div>
          {workingAny && (
            <p className="truncate text-[11.5px] leading-4 text-ink-tertiary">
              {t("sidebar.preview.teamWorking")}
            </p>
          )}
        </div>
      </button>
      <div className="flex shrink-0 items-center">
        {openCount > 1 && (
          <span className="pe-1 text-[11px] tabular-nums text-ink-tertiary/75 group-hover:hidden group-focus-within:hidden">
            {openCount}
          </span>
        )}
        <button
          type="button"
          data-group-actions={group.id}
          aria-label={t("sidebar.bot.actions", { name: group.name })}
          title={t("sidebar.bot.actions", { name: group.name })}
          aria-haspopup="menu"
          onClick={(event) => {
            event.stopPropagation();
            const rect = event.currentTarget.getBoundingClientRect();
            onMenu({ groupId: group.id, x: rect.left, y: rect.bottom });
          }}
          className="hidden size-6 items-center justify-center rounded-lg text-ink-tertiary hover:bg-ink/[0.06] hover:text-ink group-hover:flex group-focus-within:flex touch:flex"
        >
          <MoreHorizontal size={15} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
});
