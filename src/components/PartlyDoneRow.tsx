import { CircleAlert, RefreshCw } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { CHAT_CARD_BTN_SECONDARY, CHAT_CARD_WIDTH } from "./chat-card";

/** A turn whose reply came back but a step it ran failed or wasn't allowed: done in part, not broken. The step's
 * own row still shows its error; the cause stays one click away. */
export function PartlyDoneRow({ cause, onRetry }: { cause: string; onRetry?: () => void }) {
  return (
    <div className="flex w-full justify-start">
      <div data-chat-card="alert" data-card-tone="warning" className={cn(CHAT_CARD_WIDTH, "rounded-[16px] bg-panel px-5 py-3.5 text-[13px] text-ink ring-1 ring-inset ring-ink/[0.08]")}>
        <div className="flex items-start gap-2.5">
          <CircleAlert size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-warning" />
          <div className="min-w-0 flex-1">
            <span className="block font-medium leading-5 break-words">{t("chat.error.partial")}</span>
            <details className="mt-2 border-t border-ink/[0.07] pt-2 text-[12px] text-ink-secondary">
              <summary className="cursor-pointer select-none font-medium">{t("chat.error.details")}</summary>
              <p className="mt-1 break-words leading-relaxed">{cause}</p>
            </details>
            {onRetry && (
              <div className="mt-3 flex justify-end">
                <button type="button" onClick={onRetry} className={CHAT_CARD_BTN_SECONDARY}>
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
