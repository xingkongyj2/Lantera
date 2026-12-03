import { CircleAlert, RefreshCw } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { CHAT_CARD_BTN_WARNING, CHAT_CARD_WIDTH, chatCardIconBadge } from "./chat-card";

/** A turn whose reply came back but a step it ran failed or wasn't allowed: done in part, not broken. The step's
 * own row still shows its error; the cause stays one click away. */
export function PartlyDoneRow({ cause, onRetry }: { cause: string; onRetry?: () => void }) {
  return (
    <div className="flex w-full justify-start">
      <div data-chat-card="alert" className={cn(CHAT_CARD_WIDTH, "rounded-[16px] bg-warning/10 px-4 py-3 text-[13px] text-warning ring-1 ring-inset ring-warning/25")}>
        <div className="flex items-start gap-3">
          <span aria-hidden="true" className={chatCardIconBadge("warning", "size-7 rounded-[8px]")}>
            <CircleAlert size={14} />
          </span>
          <div className="min-w-0 flex-1">
            <span className="block pt-0.5 font-medium leading-5 break-words">{t("chat.error.partial")}</span>
            <details className="mt-2 rounded-[10px] bg-ink/[0.04] px-3 py-1.5 text-[12px] text-ink-secondary">
              <summary className="cursor-pointer select-none font-medium">{t("chat.error.details")}</summary>
              <p className="mt-1 break-words leading-relaxed">{cause}</p>
            </details>
            {onRetry && (
              <div className="mt-2.5 flex justify-end">
                <button type="button" onClick={onRetry} className={CHAT_CARD_BTN_WARNING}>
                  <RefreshCw size={12} aria-hidden="true" /> {t("chat.retry")}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
