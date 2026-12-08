import { useState } from "react";
import { Check, CircleAlert, Hand, Loader2, RefreshCw } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { isBrowserControlFailure, localizeTurnError } from "@/lib/localized-turn-error";
import { plainErrorLine } from "@/lib/plain-error";
import type { Message } from "@/state/store";
import { CHAT_CARD_BTN_PRIMARY, CHAT_CARD_BTN_SECONDARY, CHAT_CARD_WIDTH } from "./chat-card";
import { handBackBrowserControl } from "./ScreenBrowserPreview";

export function BrowserControlHandBackAction({ botId, threadId }: { botId: string; threadId?: string }) {
  const [status, setStatus] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState("");
  const handBack = async () => {
    setStatus("busy");
    setError("");
    try {
      await handBackBrowserControl(botId, threadId);
      setStatus("done");
    } catch (cause) {
      setStatus("idle");
      setError(cause instanceof Error ? cause.message : t("browser.control.handBackFailed"));
    }
  };
  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        data-browser-control-handback
        onClick={() => void handBack()}
        disabled={status !== "idle"}
        className={status === "done" ? CHAT_CARD_BTN_SECONDARY : CHAT_CARD_BTN_PRIMARY}
      >
        {status === "busy" ? <Loader2 size={13} aria-hidden="true" className="animate-spin" />
          : status === "done" ? <Check size={13} aria-hidden="true" />
            : <Hand size={13} aria-hidden="true" />}
        {t(status === "done" ? "browser.control.handedBack" : "browser.control.handBack")}
      </button>
      {error && <span className="text-[11.5px] text-danger">{error}</span>}
    </div>
  );
}

/** A turn whose reply came back but a step it ran failed or wasn't allowed: done in part, not broken. The step's
 * own row still shows its error; the cause stays one click away. */
export function PartlyDoneRow({
  cause,
  onRetry,
  tool,
  botId,
  threadId,
}: {
  cause: string;
  onRetry?: () => void;
  tool?: Message["tool"];
  botId?: string;
  threadId?: string;
}) {
  const localizedCause = localizeTurnError(cause) ?? plainErrorLine(cause) ?? cause;
  const browserHeld = isBrowserControlFailure(tool, cause);
  return (
    <div className="flex w-full justify-start">
      <div data-chat-card="alert" data-card-tone="warning" className={cn(CHAT_CARD_WIDTH, "rounded-[16px] bg-panel px-5 py-3.5 text-[13px] text-ink ring-1 ring-inset ring-ink/[0.08]")}>
        <div className="flex items-start gap-2.5">
          <CircleAlert size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-warning" />
          <div className="min-w-0 flex-1">
            <span className="block font-medium leading-5 break-words">
              {t(browserHeld ? "chat.error.partialBrowserHeld" : "chat.error.partial")}
            </span>
            <details className="mt-2 border-t border-ink/[0.07] pt-2 text-[12px] text-ink-secondary">
              <summary className="cursor-pointer select-none font-medium">{t("chat.error.details")}</summary>
              <p className="mt-1 break-words leading-relaxed">{localizedCause}</p>
            </details>
            {((browserHeld && botId) || onRetry) && (
              <div className="mt-3 flex flex-wrap justify-end gap-2">
                {browserHeld && botId && <BrowserControlHandBackAction botId={botId} threadId={threadId} />}
                {onRetry && (
                  <button type="button" onClick={onRetry} className={CHAT_CARD_BTN_SECONDARY}>
                    <RefreshCw size={12} aria-hidden="true" /> {t("chat.retry")}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
