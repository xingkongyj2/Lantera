import { Archive, ArchiveRestore, MoreHorizontal, Pencil, Pin, PinOff, Star, Trash2 } from "lucide-react";
import { useState, type Dispatch } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { localizedTaskTitle } from "@/lib/task-title";
import type { Action } from "@/state/store";
import { ConfirmDialog } from "./ConfirmDialog";
import { SidebarPopoverMenu, type SidebarMenuItem } from "./SidebarPopoverMenu";
import { isArchived, isWorking, threadRowActions } from "./SidebarThreadRow";
import type { BotChatTask } from "./sidebar-bot-chats";

export function SidebarChatItemActions({
  botId,
  task,
  main,
  dispatch,
  onStartRename,
  className,
}: {
  botId: string;
  task: BotChatTask;
  main: boolean;
  dispatch: Dispatch<Action>;
  onStartRename: () => void;
  className?: string;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const remoteClient = typeof window !== "undefined" && window.ogb?.remoteClient?.active === true;
  const actions = threadRowActions(botId, dispatch);
  const archived = isArchived(task);
  const working = isWorking(task);
  const title = localizedTaskTitle(task.title || t("task.newShort"));

  const items: SidebarMenuItem[] = [
    ...(!task.sharedChat
      ? [{
          key: "rename",
          label: t("task.renameAria"),
          icon: <Pencil size={15} />,
          onSelect: onStartRename,
        }]
      : []),
    {
      key: "pin",
      label: task.pinned === true ? t("sidebar.bot.unpin") : t("sidebar.bot.pin"),
      icon: task.pinned === true ? <PinOff size={15} /> : <Pin size={15} />,
      onSelect: () => actions.onPin(task, task.pinned !== true),
    },
    ...(!remoteClient && !task.routineRunId && !task.private && !archived
      ? [{
          key: "set-main",
          label: t("sidebar.bot.simple.setMainThread"),
          icon: <Star size={15} />,
          disabled: main,
          title: main ? t("sidebar.bot.simple.isMainThread") : undefined,
          onSelect: () => actions.onSetMain(task),
        }]
      : []),
    {
      key: "archive",
      label: archived ? t("task.unarchive") : t("task.archive"),
      icon: archived ? <ArchiveRestore size={15} /> : <Archive size={15} />,
      disabled: working,
      onSelect: () => actions.onArchive(task, archived ? null : Date.now()),
    },
    ...(!task.sharedChat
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
        triggerClassName={cn(
          "flex size-6 shrink-0 items-center justify-center rounded-md text-ink-tertiary transition-opacity hover:bg-ink/[0.06] hover:text-ink focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-focus",
          className,
        )}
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
          if (!working) actions.onDelete(task);
          setConfirmDelete(false);
        }}
      />
    </div>
  );
}
