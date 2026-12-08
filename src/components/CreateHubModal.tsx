import { Archive, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { useModalDialog } from "@/hooks/use-modal-dialog";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { closeInbox } from "@/state/inbox";
import {
  CreateBotIcon,
  CreateConversationIcon,
  CreateDepartmentIcon,
  CreateWorkspaceIcon,
  ImportBotIcon,
} from "./CreateActionIcons";

const OPEN_CREATE_HUB_EVENT = "omb:open-create-hub";

export function openCreateHub() {
  window.dispatchEvent(new Event(OPEN_CREATE_HUB_EVENT));
}

export function useCreateHubEvent(onOpen: () => void, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    window.addEventListener(OPEN_CREATE_HUB_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_CREATE_HUB_EVENT, onOpen);
  }, [enabled, onOpen]);
}

export interface CreateHubAction {
  key: string;
  title: string;
  icon: ReactNode;
  badge?: string;
  disabled?: boolean;
  onSelect: () => void;
}

export function CreateHubModal({
  open,
  onClose,
  primary,
  secondary,
}: {
  open: boolean;
  onClose: () => void;
  primary: CreateHubAction[];
  secondary: CreateHubAction[];
}) {
  const [cursor, setCursor] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const all = [...primary, ...secondary];

  useEffect(() => {
    if (open) setCursor(0);
  }, [open]);

  useModalDialog(dialogRef, onClose);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if (event.key === "ArrowDown" || event.key === "ArrowRight") {
        event.preventDefault();
        setCursor((prev) => (all.length ? (prev + 1) % all.length : 0));
        return;
      }
      if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
        event.preventDefault();
        setCursor((prev) => (all.length ? (prev - 1 + all.length) % all.length : 0));
        return;
      }
      if (event.key === "Home") {
        event.preventDefault();
        setCursor(0);
        return;
      }
      if (event.key === "End") {
        event.preventDefault();
        setCursor(all.length ? all.length - 1 : 0);
        return;
      }
      if (event.key === "Enter" && event.target === dialogRef.current) {
        event.preventDefault();
        const item = all[cursor];
        if (item && !item.disabled) {
          onClose();
          item.onSelect();
        }
        return;
      }
      if (!event.metaKey && !event.ctrlKey && !event.altKey && /^[1-9]$/.test(event.key)) {
        const index = Number(event.key) - 1;
        const item = all[index];
        if (item && !item.disabled) {
          event.preventDefault();
          onClose();
          item.onSelect();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, all, cursor, onClose]);

  if (!open) return null;

  const pick = (item: CreateHubAction) => {
    if (item.disabled) return;
    onClose();
    item.onSelect();
  };

  const renderItem = (item: CreateHubAction, index: number) => {
    const active = cursor === index;
    return (
      <button
        key={item.key}
        type="button"
        data-create-hub-item={item.key}
        disabled={item.disabled}
        title={item.title}
        onMouseMove={() => setCursor(index)}
        onFocus={() => setCursor(index)}
        onClick={() => pick(item)}
        className={cn(
          "group flex h-11 w-full items-center gap-3 rounded-[12px] px-3 text-left transition-colors duration-[120ms] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-45",
          active ? "bg-ink/[0.06]" : "hover:bg-ink/[0.045]",
        )}
      >
        <span
          className={cn(
            "flex size-5 shrink-0 items-center justify-center transition-colors",
            active ? "text-ink" : "text-ink-secondary group-hover:text-ink",
          )}
        >
          {item.icon}
        </span>
        <span className="min-w-0 flex-1 truncate text-[14px] font-medium leading-5 text-ink">
          {item.title}
        </span>
        {item.badge && (
          <span className="shrink-0 rounded-full bg-inset px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-ink-secondary">
            {item.badge}
          </span>
        )}
      </button>
    );
  };

  return createPortal(
    <div
      data-create-hub-backdrop=""
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[6px] sm:p-8 [:root[data-skin=midnight]_&]:bg-black/60"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        data-look="dialog"
        data-create-hub-modal=""
        aria-modal="true"
        aria-label={t("createHub.title")}
        className="popover-surface flex w-full max-w-[360px] flex-col overflow-hidden rounded-[20px] bg-composer p-2 shadow-[0_24px_70px_-14px_rgba(20,18,15,0.24),0_2px_10px_rgba(20,18,15,0.06)] ring-[0.5px] ring-ink/10 outline-none"
      >
        <div className="flex items-center justify-between gap-2 px-3 pb-1.5 pt-2">
          <h2 className="text-[16px] font-semibold leading-6 tracking-[-0.01em] text-ink">
            {t("createHub.title")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            className="flex size-7 shrink-0 items-center justify-center rounded-full text-ink-tertiary transition-colors hover:bg-ink/[0.06] hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-col gap-0.5">
          {primary.map((item, index) => renderItem(item, index))}
        </div>

        {secondary.length > 0 && (
          <>
            <div role="separator" className="mx-2 my-1.5 h-px bg-hairline/35" />
            <div className="flex flex-col gap-0.5">
              {secondary.map((item, i) => renderItem(item, primary.length + i))}
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

export function buildCreateHubActions({
  newConversation,
  onNewChat,
  onNewBot,
  onNewRoom,
  onNewTeam,
  onImport,
  archived,
}: {
  newConversation?: { title: string; disabled?: boolean; onSelect: () => void };
  onNewChat?: () => void;
  onNewBot: () => void;
  onNewRoom: () => void;
  onNewTeam?: () => void;
  onImport?: () => void;
  archived?: { count: number; open: () => void };
}): { primary: CreateHubAction[]; secondary: CreateHubAction[] } {
  const primary: CreateHubAction[] = [
    ...(onNewChat
      ? [{
          key: "new-chat",
          title: t("sidebar.newChat.title"),
          icon: <CreateConversationIcon size={18} />,
          onSelect: onNewChat,
        }]
      : []),
    ...(newConversation
      ? [{
          key: "new-conversation",
          title: newConversation.title,
          icon: <CreateConversationIcon size={18} />,
          disabled: newConversation.disabled,
          onSelect: newConversation.onSelect,
        }]
      : []),
    {
      key: "new-bot",
      title: t("createHub.newBotTitle"),
      icon: <CreateBotIcon size={18} />,
      onSelect: onNewBot,
    },
    {
      key: "new-space",
      title: t("sidebar.newChannel.title"),
      icon: <CreateWorkspaceIcon size={18} />,
      onSelect: onNewRoom,
    },
    ...(onNewTeam
      ? [{
          key: "new-department",
          title: t("sidebar.addDepartment"),
          icon: <CreateDepartmentIcon size={18} />,
          onSelect: onNewTeam,
        }]
      : []),
  ];

  const secondary: CreateHubAction[] = [
    ...(onImport
      ? [{
          key: "import",
          title: t("sidebar.import"),
          icon: <ImportBotIcon size={18} />,
          onSelect: onImport,
        }]
      : []),
    ...(archived && archived.count > 0
      ? [{
          key: "archived",
          title: t("sidebar.archived.title"),
          icon: <Archive size={18} aria-hidden="true" />,
          badge: String(archived.count),
          onSelect: archived.open,
        }]
      : []),
  ];

  return { primary, secondary };
}

export function SidebarCreateHub({
  open,
  onClose,
  plusBot,
  plusRoom,
  plusRoomBusy,
  remoteClient,
  onNewChat,
  onNewBotTask,
  onNewRoomTask,
  onNewBot,
  onNewRoom,
  onNewTeam,
  onImport,
  archived,
}: {
  open: boolean;
  onClose: () => void;
  plusBot?: { id: string; name: string };
  plusRoom?: { id: string; name: string };
  plusRoomBusy: boolean;
  remoteClient: boolean;
  onNewChat?: () => void;
  onNewBotTask: (botId: string) => void;
  onNewRoomTask: (groupId: string) => void;
  onNewBot: () => void;
  onNewRoom: () => void;
  onNewTeam: () => void;
  onImport: () => void;
  archived?: { count: number; open: () => void };
}) {
  if (!open) return null;
  const actions = buildCreateHubActions({
    onNewChat: onNewChat ? () => { closeInbox(); onNewChat(); } : undefined,
    newConversation: plusBot
      ? { title: t("sidebar.newConversationWith", { name: plusBot.name }), onSelect: () => { closeInbox(); onNewBotTask(plusBot.id); } }
      : plusRoom
        ? { title: t("sidebar.newThreadIn", { name: plusRoom.name }), disabled: plusRoomBusy, onSelect: () => { closeInbox(); onNewRoomTask(plusRoom.id); } }
        : undefined,
    onNewBot: () => { closeInbox(); onNewBot(); },
    onNewRoom: () => { closeInbox(); onNewRoom(); },
    onNewTeam: remoteClient ? undefined : onNewTeam,
    onImport: remoteClient ? undefined : onImport,
    archived: remoteClient ? undefined : archived,
  });
  return <CreateHubModal open={open} onClose={onClose} {...actions} />;
}
