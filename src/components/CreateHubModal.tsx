import { Bot as BotIcon, FolderInput, FolderPlus, SquarePen, Users, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { closeInbox } from "@/state/inbox";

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
  description: string;
  icon: ReactNode;
  accent: string;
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
  const all = [...primary, ...secondary];

  useEffect(() => {
    if (open) setCursor(0);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key === "ArrowRight" || event.key === "ArrowDown") {
        event.preventDefault();
        setCursor((prev) => (all.length ? (prev + 1) % all.length : 0));
        return;
      }
      if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
        event.preventDefault();
        setCursor((prev) => (all.length ? (prev - 1 + all.length) % all.length : 0));
        return;
      }
      if (event.key === "Enter") {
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

  return createPortal(
    <div
      data-create-hub-backdrop=""
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-5 backdrop-blur-[6px] sm:p-10 [:root[data-skin=midnight]_&]:bg-black/60"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div
        role="dialog"
        data-look="dialog"
        data-create-hub-modal=""
        aria-modal="true"
        aria-label={t("createHub.title")}
        className="popover-surface flex w-full max-w-[660px] flex-col overflow-hidden rounded-[24px] bg-composer shadow-[0_24px_70px_-14px_rgba(20,18,15,0.24),0_2px_10px_rgba(20,18,15,0.06)] ring-[0.5px] ring-ink/10"
      >
        <div className="flex items-start justify-between gap-4 border-b border-hairline/30 px-6 py-5">
          <div>
            <h2 className="text-[18px] font-semibold leading-6 tracking-[-0.015em] text-ink">
              {t("createHub.title")}
            </h2>
            <p className="mt-1 text-[13px] leading-5 text-ink-secondary">
              {t("createHub.subtitle")}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            className="flex size-8 shrink-0 items-center justify-center rounded-full text-ink-tertiary transition-colors hover:bg-ink/[0.06] hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="p-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {primary.map((item, index) => {
              const active = cursor === index;
              return (
                <button
                  key={item.key}
                  type="button"
                  data-create-hub-item={item.key}
                  disabled={item.disabled}
                  onMouseMove={() => setCursor(index)}
                  onClick={() => pick(item)}
                  className={cn(
                    "group flex items-start gap-3.5 rounded-[18px] p-4 text-left transition-all duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-45",
                    active
                      ? "bg-ink/[0.055] ring-1 ring-ink/[0.1]"
                      : "bg-ink/[0.025] hover:bg-ink/[0.05]",
                  )}
                >
                  <span
                    className={cn(
                      "flex size-10 shrink-0 items-center justify-center rounded-[13px] shadow-xs",
                      item.accent,
                    )}
                  >
                    {item.icon}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[14.5px] font-semibold leading-5 text-ink">
                        {item.title}
                      </span>
                      <kbd className="shrink-0 rounded-md border border-ink/[0.08] px-1.5 font-sans text-[10.5px] leading-4 text-ink-tertiary">
                        {index + 1}
                      </kbd>
                    </div>
                    <p className="mt-1 line-clamp-2 text-[12.5px] leading-[18px] text-ink-secondary">
                      {item.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {secondary.length > 0 && (
            <div className="mt-3 flex flex-col gap-1 border-t border-hairline/25 pt-3">
              {secondary.map((item, i) => {
                const index = primary.length + i;
                const active = cursor === index;
                return (
                  <button
                    key={item.key}
                    type="button"
                    data-create-hub-item={item.key}
                    disabled={item.disabled}
                    onMouseMove={() => setCursor(index)}
                    onClick={() => pick(item)}
                    className={cn(
                      "flex items-center gap-3 rounded-[14px] px-3.5 py-2.5 text-left transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-45",
                      active ? "bg-ink/[0.055]" : "hover:bg-ink/[0.035]",
                    )}
                  >
                    <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-[10px]", item.accent)}>
                      {item.icon}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13.5px] font-medium text-ink">{item.title}</div>
                      <div className="truncate text-[12px] text-ink-tertiary">{item.description}</div>
                    </div>
                    <kbd className="shrink-0 rounded-md border border-ink/[0.08] px-1.5 font-sans text-[10.5px] leading-4 text-ink-tertiary">
                      {index + 1}
                    </kbd>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-hairline/25 px-6 py-3 text-[11.5px] text-ink-tertiary">
          <span>{t("createHub.hint")}</span>
          <kbd className="rounded-md border border-ink/[0.08] px-1.5 py-0.5 font-sans text-[10.5px] text-ink-tertiary">
            ESC
          </kbd>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function buildCreateHubActions({
  newConversation,
  onNewBot,
  onNewRoom,
  onNewTeam,
  onImport,
}: {
  newConversation?: { title: string; disabled?: boolean; onSelect: () => void };
  onNewBot: () => void;
  onNewRoom: () => void;
  onNewTeam?: () => void;
  onImport?: () => void;
}): { primary: CreateHubAction[]; secondary: CreateHubAction[] } {
  const primary: CreateHubAction[] = [
    ...(newConversation
      ? [{
          key: "new-conversation",
          title: newConversation.title,
          description: t("createHub.newConversationDesc"),
          icon: <SquarePen size={18} strokeWidth={2} aria-hidden="true" />,
          accent: "bg-ink text-app",
          disabled: newConversation.disabled,
          onSelect: newConversation.onSelect,
        }]
      : []),
    {
      key: "new-bot",
      title: t("createHub.newBotTitle"),
      description: t("createHub.newBotDesc"),
      icon: <BotIcon size={18} strokeWidth={2} aria-hidden="true" />,
      accent: "bg-[#f29b72]/18 text-[#c75d2c] [:root[data-skin=midnight]_&]:text-[#f5a782]",
      onSelect: onNewBot,
    },
    {
      key: "new-space",
      title: t("sidebar.newChannel.title"),
      description: t("createHub.newSpaceDesc"),
      icon: <Users size={18} strokeWidth={2} aria-hidden="true" />,
      accent: "bg-[#5b86e5]/15 text-[#3762c2] [:root[data-skin=midnight]_&]:text-[#8ab0ff]",
      onSelect: onNewRoom,
    },
    ...(onNewTeam
      ? [{
          key: "new-department",
          title: t("sidebar.addDepartment"),
          description: t("createHub.newDepartmentDesc"),
          icon: <FolderPlus size={18} strokeWidth={2} aria-hidden="true" />,
          accent: "bg-[#6cb89c]/18 text-[#2b7a5d] [:root[data-skin=midnight]_&]:text-[#88d4b7]",
          onSelect: onNewTeam,
        }]
      : []),
  ];

  const secondary: CreateHubAction[] = onImport
    ? [{
        key: "import",
        title: t("sidebar.import"),
        description: t("createHub.importDesc"),
        icon: <FolderInput size={16} strokeWidth={2} aria-hidden="true" />,
        accent: "bg-ink/[0.06] text-ink-secondary",
        onSelect: onImport,
      }]
    : [];

  return { primary, secondary };
}

export function SidebarCreateHub({
  open,
  onClose,
  plusBot,
  plusRoom,
  plusRoomBusy,
  remoteClient,
  onNewBotTask,
  onNewRoomTask,
  onNewBot,
  onNewRoom,
  onNewTeam,
  onImport,
}: {
  open: boolean;
  onClose: () => void;
  plusBot?: { id: string; name: string };
  plusRoom?: { id: string; name: string };
  plusRoomBusy: boolean;
  remoteClient: boolean;
  onNewBotTask: (botId: string) => void;
  onNewRoomTask: (groupId: string) => void;
  onNewBot: () => void;
  onNewRoom: () => void;
  onNewTeam: () => void;
  onImport: () => void;
}) {
  if (!open) return null;
  const actions = buildCreateHubActions({
    newConversation: plusBot
      ? { title: t("sidebar.newConversationWith", { name: plusBot.name }), onSelect: () => { closeInbox(); onNewBotTask(plusBot.id); } }
      : plusRoom
        ? { title: t("sidebar.newThreadIn", { name: plusRoom.name }), disabled: plusRoomBusy, onSelect: () => { closeInbox(); onNewRoomTask(plusRoom.id); } }
        : undefined,
    onNewBot: () => { closeInbox(); onNewBot(); },
    onNewRoom: () => { closeInbox(); onNewRoom(); },
    onNewTeam: remoteClient ? undefined : onNewTeam,
    onImport: remoteClient ? undefined : onImport,
  });
  return <CreateHubModal open={open} onClose={onClose} {...actions} />;
}
