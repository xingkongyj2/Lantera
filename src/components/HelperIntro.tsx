import { X } from "lucide-react";

import { cn } from "@/lib/cn";
import { DEFAULT_BOT_NAME } from "@/lib/default-bot";
import { t } from "@/lib/i18n";
import { useAdvancedMode } from "@/lib/interface-mode";
import type { LocaleKey } from "@/locales";
import { useStore, type Message } from "@/state/store";
import { HelperSetup } from "./HelperSetup";
import { SimpleHelperIntro } from "./SimpleHelperIntro";
import { SIMPLE_BOT_BUBBLE, SIMPLE_BUBBLE_MAX } from "./chat-bubble";
import { CHAT_REPLY_BOX } from "./chat-card";

export const HELPER_ASK_KEYS: readonly LocaleKey[] = [
  "helperIntro.ask.overview", "helperIntro.ask.inbox", "helperIntro.ask.routine", "helperIntro.ask.howto",
];

interface IntroProps {
  botId: string;
  threadId: string;
  message: Message;
  /** The person wrote after it, or dismissed it: its asks and setup go. */
  answered: boolean;
  /** Its follow-up after the look around (helperFollowup), drawn under it in Simple mode. */
  followup?: Message;
}

/** MausBot's first message: Simple mode's few short bubbles and follow-up, or Advanced mode's one bubble with asks. */
export function HelperIntro(props: IntroProps) {
  return useAdvancedMode() ? <AdvancedHelperIntro {...props} /> : <SimpleHelperIntro {...props} />;
}

/** Advanced mode's intro, in the viewer's language. Its asks go once one is tapped, it is dismissed, or the person writes
 * anything after it. */
function AdvancedHelperIntro({ botId, threadId, message, answered }: IntroProps) {
  const { state, dispatch } = useStore();
  const bot = state.bots.find((candidate) => candidate.id === botId);
  const name = bot?.name ?? DEFAULT_BOT_NAME;
  const ask = (key: LocaleKey) => dispatch({ type: "answerCard", botId, threadId, messageId: message.id, answer: t(key) });
  return (
    <div data-helper-intro={message.id} className={`${CHAT_REPLY_BOX} flex w-full flex-col items-start gap-2.5`}>
      <div className={cn("w-fit", SIMPLE_BUBBLE_MAX, SIMPLE_BOT_BUBBLE)}>
        <p className="font-medium">{t("helperIntro.title", { name })}</p>
        <p className="mt-1">{t("helperIntro.body")}</p>
        {bot?.chiefOfStaff ? <p className="mt-1">{t("helperIntro.chief")}</p> : bot?.defaultBot && !bot.defaultBot.person && <p className="mt-1">{t("helperIntro.watch")}</p>}
        {!answered && <p className="mt-1 text-ink-secondary">{t("helperIntro.try")}</p>}
      </div>
      {!answered && <HelperSetup />}
      {!answered && (
        <div role="group" aria-label={t("helperIntro.asks")} className="flex max-w-full flex-wrap items-center gap-1.5">
          {HELPER_ASK_KEYS.map((key) => (
            <button
              key={key}
              type="button"
              data-helper-ask={key}
              onClick={() => ask(key)}
              className="rounded-full bg-composer px-3 py-1.5 text-[13px] font-medium text-ink shadow-(--shadow-float) ring-1 ring-inset ring-ink/[0.08] transition-colors hover:bg-ink/[0.04]"
            >
              {t(key)}
            </button>
          ))}
          <button
            type="button"
            data-helper-dismiss=""
            onClick={() => dispatch({ type: "dismissCard", botId, threadId, messageId: message.id })}
            aria-label={t("helperIntro.dismiss")}
            title={t("helperIntro.dismiss")}
            className="flex size-7 items-center justify-center rounded-full text-ink-tertiary transition-colors hover:bg-ink/[0.06] hover:text-ink"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
