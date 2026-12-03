// The proactive bot's one suggestion to add a helper-model key (server/host/helper-suggestion.ts), in the person's own
// language. A suggestion, not an approval: Add key opens Settings on this device, Not now is kept and ends it. Labelled as
// the app's own tip, with what the key and Jev are, so it never reads as an unattributed message from a stranger.
import { useState } from "react";
import { Lightbulb, Loader2 } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { api, useStore, type Message } from "@/state/store";
import { CHAT_CARD_BTN_PRIMARY, CHAT_CARD_BTN_SECONDARY, CHAT_CARD_QUIET_SURFACE, chatCardIconBadge } from "./chat-card";

export function HelperKeySuggestion({ threadId, message }: { threadId?: string; message: Message }) {
  const { dispatch } = useStore();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const declined = message.setupSuggestion?.answer === "notNow";

  const notNow = async () => {
    if (saving || !threadId) return;
    setSaving(true);
    setError(null);
    try {
      await api("/api/helpers/suggestion/not-now", { method: "POST", body: JSON.stringify({ threadId, messageId: message.id }) });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div data-setup-suggestion="helperKey" data-chat-card="tip" className={cn(CHAT_CARD_QUIET_SURFACE, "px-4 py-3.5 text-[14px] leading-[20px] text-ink")}>
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className={chatCardIconBadge("accent", "size-7 rounded-[8px]")}>
          <Lightbulb size={14} />
        </span>
        <div className="min-w-0 flex-1">
          <p data-testid="helper-suggestion-from" dir="auto" className="text-[12px] font-medium leading-4 text-ink-secondary">
            {t("chat.helperSuggestion.from")}
          </p>
          <p dir="auto" className="mt-1 font-medium text-ink">{t("chat.helperSuggestion.text")}</p>
          <p dir="auto" className="mt-1 text-[13px] leading-[18px] text-ink-secondary">{t("chat.helperSuggestion.about")}</p>
          {declined ? (
            <p dir="auto" className="mt-2 text-[12px] text-ink-tertiary">{t("chat.helperSuggestion.declined")}</p>
          ) : (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="helper-suggestion-add"
                onClick={() => dispatch({ type: "toggleAppSettings", open: true, section: "decisionModel" })}
                className={CHAT_CARD_BTN_PRIMARY}
              >
                {t("chat.helperSuggestion.addKey")}
              </button>
              <button type="button" data-testid="helper-suggestion-not-now" onClick={() => void notNow()} disabled={saving} className={CHAT_CARD_BTN_SECONDARY}>
                {saving ? <Loader2 size={14} className="animate-spin motion-reduce:animate-none" /> : t("chat.helperSuggestion.notNow")}
              </button>
            </div>
          )}
          {error && <p role="alert" className="mt-2 text-[12px] text-danger">{error}</p>}
        </div>
      </div>
    </div>
  );
}
