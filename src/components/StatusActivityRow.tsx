import { Brain, Info, RefreshCw } from "lucide-react";
import { statusActivity } from "@/lib/activity-runs";
import { isSavedToThreadLine } from "@/lib/activity-text";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useStore, type Message } from "@/state/store";
import { CancelledTurnRow } from "./CancelledTurnRow";
import { FirstReplyRescueRow } from "./FirstReplyRescueRow";
import { CHAT_CARD_BTN_SECONDARY, CHAT_CARD_QUIET_SURFACE } from "./chat-card";

export function StatusActivityRow({ message }: { message: Message }) {
  const { dispatch } = useStore();
  const status = statusActivity(message);
  if (!status) return null;
  if (status.kind === "stopped") return <CancelledTurnRow name={message.tool?.name} stoppedBy={message.stoppedBy} />;
  if (isSavedToThreadLine(message)) {
    return <div role="status" data-saved-to-thread="" className="flex w-fit items-center gap-1.5 px-1 text-[12px] leading-4 text-ink-tertiary"><Brain size={14} aria-hidden="true" />{status.text}</div>;
  }
  if (message.tool?.rescue) return <FirstReplyRescueRow rescue={message.tool.rescue} text={status.text} at={message.at} />;
  const Icon = status.kind === "recovery" ? RefreshCw : Info;
  if (status.kind === "notice" && message.tool?.setup === true) {
    return (
      <div role="status" data-chat-card="notice" className={cn(CHAT_CARD_QUIET_SURFACE, "flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3.5 py-2.5 text-[13px] text-ink-secondary")}>
        <span className="flex min-w-0 flex-1 items-start gap-2.5">
          <span aria-hidden="true" className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-ink/[0.06] text-ink-secondary">
            <Icon size={13} />
          </span>
          <span className="min-w-0 flex-1 pt-0.5 break-words">{status.text}</span>
        </span>
        <button type="button" className={CHAT_CARD_BTN_SECONDARY} title={t("chat.notice.signInHint")}
          onClick={() => dispatch({ type: "toggleAppSettings", open: true, section: "engines" })}>
          {t("chat.notice.signIn")}
        </button>
      </div>
    );
  }
  return (
    <div role="status" data-chat-card="notice" className={cn(CHAT_CARD_QUIET_SURFACE, "flex items-start gap-2.5 px-3.5 py-2.5 text-[13px] text-ink-secondary")}>
      <span aria-hidden="true" className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-ink/[0.06] text-ink-secondary">
        <Icon size={13} />
      </span>
      <span className="min-w-0 flex-1 pt-0.5 break-words">{status.text}</span>
    </div>
  );
}
