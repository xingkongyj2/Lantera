import { useCallback, useMemo, useState, useSyncExternalStore, type CSSProperties } from "react";
import { ChevronDown, ExternalLink, List } from "lucide-react";
import { cn } from "@/lib/cn";
import { Switch } from "./SettingsPrimitives";
import { t } from "@/lib/i18n";
import type { Message } from "@/state/store";
import { useStoreDispatch } from "@/state/store-select";

/** Advanced mode's "Chat activity": whether routine updates and finished tool entries show in the chat, kept on this device. */
export interface ChatActivity {
  routines: boolean;
  tools: boolean;
  toggleRoutines(): void;
  toggleTools(): void;
}

const visibilityListeners = new Map<string, Set<() => void>>();

function readVisibility(key: string): boolean {
  try {
    return typeof localStorage !== "undefined" ? localStorage.getItem(key) !== "hide" : true;
  } catch {
    return true;
  }
}

function subscribeVisibility(key: string, listener: () => void): () => void {
  let set = visibilityListeners.get(key);
  if (!set) {
    set = new Set();
    visibilityListeners.set(key, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
    if (set?.size === 0) visibilityListeners.delete(key);
  };
}

function toggleVisibilityKey(key: string): void {
  const next = !readVisibility(key);
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(key, next ? "show" : "hide");
  } catch {
    // Keep going when storage is unavailable.
  }
  const set = visibilityListeners.get(key);
  if (set) for (const listener of set) listener();
}

function useVisibility(key: string) {
  const subscribe = useCallback((listener: () => void) => subscribeVisibility(key, listener), [key]);
  const snapshot = useCallback(() => readVisibility(key), [key]);
  const visible = useSyncExternalStore(subscribe, snapshot, () => true);
  const toggle = useCallback(() => toggleVisibilityKey(key), [key]);
  return [visible, toggle] as const;
}

export function useChatActivity(): ChatActivity {
  const [routines, toggleRoutines] = useVisibility("omb-advanced-chat-automation");
  const [tools, toggleTools] = useVisibility("omb-advanced-chat-tools");
  return useMemo(() => ({ routines, tools, toggleRoutines, toggleTools }), [routines, tools, toggleRoutines, toggleTools]);
}

/** The messages the chat draws: everything outside Advanced mode; there, without what the person hid. Anything that
 * still needs the person (a pending approval, a waiting or failed run) always stays. */
export function chatActivityMessages(messages: Message[], advanced: boolean, activity: ChatActivity, pinnedMessageId?: string): Message[] {
  if (!advanced || (activity.routines && activity.tools)) return messages;
  return messages.filter((message) => {
    if (message.role !== "bot" || message.id === pinnedMessageId) return true;
    const approval = message.kind === "options" && message.card?.requestId && message.card.tool ? message.card : undefined;
    if (approval && !approval.answered && !approval.dismissed && !approval.expired) return true;
    if (approval && !activity.tools) return false;
    if (activity.routines) return true;
    if (message.kind === "routine.run") return message.routineRun?.status === "waiting" || message.routineRun?.status === "failed";
    return !message.automation || Boolean(message.automation.needsYou || message.automation.failed || message.automation.partial || message.automation.copyOf);
  });
}

/** Right-side bot detail panel card for Advanced mode's Chat activity controls. */
export function ChatActivityPanelSection({ botId }: { botId: string }) {
  const dispatch = useStoreDispatch();
  const activity = useChatActivity();
  const [open, setOpen] = useState(false);
  return (
    <div data-bot-settings-activity="" className="shrink-0">
      <button
        type="button"
        onClick={() => setOpen((was) => !was)}
        aria-expanded={open}
        className={cn(
          "group flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13.5px] transition-all duration-150",
          open
            ? "computer-surface-card font-semibold text-ink"
            : "font-medium text-ink-secondary hover:bg-ink/[0.045] hover:text-ink",
        )}
      >
        <span
          className={cn(
            "flex size-6 shrink-0 items-center justify-center rounded-lg transition-colors",
            open ? "bg-ink text-app" : "bg-ink/[0.05] text-ink-secondary group-hover:text-ink",
          )}
        >
          <List size={13.5} aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 truncate">{t("chat.automation.activity")}</span>
        <ChevronDown
          size={14}
          className={cn("shrink-0 text-ink-tertiary transition-transform duration-150", open && "rotate-180 text-ink")}
          aria-hidden="true"
        />
      </button>
      {open && (
        <div className="pb-2 pt-2.5">
          <div className="computer-surface-card flex flex-col gap-2 rounded-[14px] p-3">
            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-[13px] text-ink transition-colors hover:bg-ink/[0.035]">
              <span className="min-w-0 truncate">{t("chat.automation.showInChat")}</span>
              <Switch compact aria-label={t("chat.automation.showInChat")} checked={activity.routines} onClick={activity.toggleRoutines} />
            </label>
            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-[13px] text-ink transition-colors hover:bg-ink/[0.035]">
              <span className="min-w-0 truncate">{t("chat.automation.showTools")}</span>
              <Switch compact aria-label={t("chat.automation.showTools")} checked={activity.tools} onClick={activity.toggleTools} />
            </label>
            <button
              type="button"
              onClick={() => dispatch({ type: "showRoutines", section: "logs", botId })}
              className="computer-action-btn mt-0.5 flex h-8 w-full items-center justify-center gap-1.5 rounded-xl px-3 text-[12.5px] font-medium transition-[background-color,box-shadow,transform] duration-150"
            >
              <ExternalLink size={13} aria-hidden="true" />
              {t("chat.automation.openLogs")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** The chat header's Chat activity button and, once opened, its two switches and the way to the bot's run history. */
export function ChatActivityControls({ activity, botId, style }: { activity: ChatActivity; botId: string; style?: CSSProperties }) {
  const dispatch = useStoreDispatch();
  const [open, setOpen] = useState(false);
  return (
    <section aria-label={t("chat.automation.activity")} className="flex min-w-0 flex-wrap items-center gap-1.5" style={style}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
        className="ui-pill shrink-0"
      ><List size={14} aria-hidden="true" />{t("chat.automation.activity")}</button>
      {open && (
        <section className="chat-run-log-actions flex min-w-0 flex-wrap items-center gap-1.5">
          <label className="ui-pill shrink-0">
            {t("chat.automation.showInChat")}
            <Switch compact aria-label={t("chat.automation.showInChat")} checked={activity.routines} onClick={activity.toggleRoutines} />
          </label>
          <label className="ui-pill shrink-0">
            {t("chat.automation.showTools")}
            <Switch compact aria-label={t("chat.automation.showTools")} checked={activity.tools} onClick={activity.toggleTools} />
          </label>
          <button type="button" className="ui-pill" onClick={() => dispatch({ type: "showRoutines", section: "logs", botId })}>
            {t("chat.automation.openLogs")}
          </button>
        </section>
      )}
    </section>
  );
}
