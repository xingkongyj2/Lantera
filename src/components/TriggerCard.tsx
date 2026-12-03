import { lazy, Suspense, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronRight, Copy, Pause, Pencil, Play, Radio, Undo2, Zap } from "lucide-react";

import { automationFor, automationSentence, automationStatus, capital, cardAutomation, firstRunLine, lastWhen, latestRun, nextWhen, runLine } from "@/lib/automations";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { saveWebhookCredential, webhookCredentialStore } from "@/lib/webhook-credentials";
import { api, ApiError, useStore, type OptionCardData } from "@/state/store";
import { useMinuteTick } from "@/lib/minute-tick";
import { useAutomationActions } from "./automations/actions";
import {
  CHAT_CARD_BTN_ACCENT,
  CHAT_CARD_BTN_SECONDARY,
  CHAT_CARD_QUIET_SURFACE,
  CHAT_CARD_SURFACE,
  chatCardIconBadge,
  type ChatCardTone,
} from "./chat-card";

// The editors live with the Automations page; a chat only loads one when Edit is pressed.
const RoutineEditor = lazy(async () => ({ default: (await import("./RoutinesPage")).RoutineEditor }));
const WebhookEditor = lazy(async () => ({ default: (await import("./WebhookTrigger")).WebhookEditor }));

/** What a chat-made automation leaves in the conversation: one sentence, what happens next or what happened last. */
export function TriggerCard({ card, threadId }: { card: OptionCardData; threadId?: string }) {
  const { state, dispatch } = useStore();
  const actions = useAutomationActions();
  useMinuteTick();
  const [editing, setEditing] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [error, setError] = useState<string>();
  const ref = cardAutomation(card);
  if (!ref) return null;
  const automation = automationFor(ref, { routines: state.routines, webhooks: state.webhooks, runs: state.routineRuns, bots: state.bots });
  const fallbackName = card.routineRequest?.undo?.name ?? card.webhookRequest?.undo?.name ?? card.title;

  if (card.undone || !automation) {
    if (!card.undone && ref.kind === "schedule" && state.routinesLoadState === "loading") return null;
    return (
      <div
        data-trigger-card={ref.id}
        data-chat-card="note"
        className={cn(CHAT_CARD_QUIET_SURFACE, "flex items-center gap-2.5 px-3.5 py-2.5 text-[13px] text-ink-tertiary")}
      >
        <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full bg-ink/[0.06] text-ink-tertiary">
          {card.undone ? <Undo2 size={13} /> : <Zap size={13} />}
        </span>
        <span className="min-w-0 flex-1 break-words">{card.undone ? t("automations.card.removed") : `${t("automations.card.gone")} · ${fallbackName}`}</span>
      </div>
    );
  }

  const botName = state.bots.find((bot) => bot.id === automation.botId)?.name ?? t("routines.unavailableBot");
  const sentence = automationSentence(automation, botName);
  const status = automationStatus(automation);
  const last = latestRun(automation);
  const next = automation.nextRunAt != null ? nextWhen(automation.nextRunAt) : null;
  const lastRan = last && `${t("automations.card.lastRan", { when: lastWhen(last.startedAt ?? last.scheduledFor) })} ${runLine(last).mark} ${runLine(last).text}`;
  let line: string;
  if (status.state === "paused") line = t("automations.status.paused");
  else if (status.state === "done") line = [t("automations.status.done"), lastRan].filter(Boolean).join(" · ");
  else if (status.state === "needs-you") line = t("automations.needsYou", { reason: status.reason ?? "" });
  else if (lastRan) line = [lastRan, next && t("automations.next", { when: next })].filter(Boolean).join(" · ");
  else line = firstRunLine(automation) ?? (next ? t("automations.card.next", { when: next }) : capital(t("automations.notRunYet")));

  const tone: ChatCardTone = status.state === "needs-you" ? "warning" : automation.enabled ? "accent" : "neutral";
  const railTone = status.state === "needs-you" ? "bg-warning/80" : automation.enabled ? "bg-accent/75" : "bg-ink/20";
  const dotTone = status.state === "needs-you" ? "bg-warning" : automation.enabled ? "bg-success" : "bg-ink/30";
  const incomingApp = automation.kind === "webhook";

  const undo = () => {
    if (!threadId || !card.requestId || undoing) return;
    setUndoing(true);
    setError(undefined);
    api(`/api/threads/${threadId}/undo`, { method: "POST", body: JSON.stringify({ requestId: card.requestId }) })
      .catch((failure: unknown) => setError(failure instanceof ApiError && failure.body?.code === "changed-since"
        ? t("automations.card.changedSince")
        : failure instanceof Error ? failure.message : String(failure)))
      .finally(() => setUndoing(false));
  };
  const visibleBots = state.bots.filter((bot) => !bot.hidden);

  return (
    <section
      data-trigger-card={automation.id}
      data-automation-status={status.state}
      data-chat-card="automation"
      aria-label={sentence}
      className={cn(CHAT_CARD_SURFACE, "relative overflow-hidden px-4 py-3.5 text-[13px]")}
    >
      <span aria-hidden="true" className={cn("pointer-events-none absolute inset-y-3 start-0 w-[3px] rounded-e-full", railTone)} />
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className={chatCardIconBadge(tone)}>
          {incomingApp ? <Radio size={15} /> : <Zap size={15} />}
        </span>
        <button
          type="button"
          onClick={() => dispatch({ type: "showRoutines", view: "list", routineId: automation.id })}
          className="group/title flex min-w-0 flex-1 items-start gap-2 rounded-lg text-start text-[14px] font-semibold leading-[21px] text-ink transition-colors duration-[120ms] hover:text-accent-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus motion-reduce:transition-none"
        >
          <span dir="auto" className="min-w-0 flex-1 [overflow-wrap:anywhere]">{t("automations.card.setUp", { sentence })}</span>
          <ChevronRight size={15} aria-hidden="true" className="mt-[3px] shrink-0 text-ink-tertiary transition-transform duration-[120ms] group-hover/title:translate-x-0.5 group-hover/title:text-accent-text rtl:-scale-x-100 motion-reduce:transition-none" />
        </button>
      </div>

      <div
        className={cn(
          "mt-3 flex items-start gap-2 rounded-[12px] px-3 py-2 text-[12px] leading-[18px]",
          status.state === "needs-you" ? "bg-warning/10 text-warning" : "bg-ink/[0.035] text-ink-secondary",
        )}
      >
        <span aria-hidden="true" className={cn("mt-[6px] size-1.5 shrink-0 rounded-full", dotTone)} />
        <span dir="auto" className="min-w-0 flex-1 break-words">{line}</span>
      </div>

      {(error || actions.error) && (
        <div role="alert" className="mt-2 rounded-[10px] bg-warning/10 px-3 py-1.5 text-[12px] leading-5 text-warning">
          {error ?? actions.error}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-ink/[0.06] pt-2.5">
        {status.state !== "done" && (
          <button
            type="button"
            disabled={Boolean(actions.busy)}
            onClick={() => void actions.toggle(automation)}
            className={automation.enabled ? CHAT_CARD_BTN_SECONDARY : CHAT_CARD_BTN_ACCENT}
          >
            {automation.enabled ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
            {automation.enabled ? t("automations.pause") : t("automations.resume")}
          </button>
        )}
        <button type="button" onClick={() => setEditing(true)} className={CHAT_CARD_BTN_SECONDARY}>
          <Pencil size={13} aria-hidden="true" />
          {t("automations.edit")}
        </button>
        {incomingApp && (
          <button type="button" disabled={Boolean(actions.busy)} onClick={() => void actions.copyAddress(automation.id)} className={CHAT_CARD_BTN_SECONDARY}>
            {actions.copied === automation.id ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
            {actions.copied === automation.id ? t("automations.address.copied") : t("automations.address.copy")}
          </button>
        )}
        {threadId && card.requestId && (
          <button type="button" onClick={undo} disabled={undoing} className={cn(CHAT_CARD_BTN_ACCENT, "ms-auto")}>
            <Undo2 size={13} aria-hidden="true" />
            {undoing ? t("automations.card.undoing") : t("automations.card.undo")}
          </button>
        )}
      </div>

      {/* On the page, not in the transcript: the transcript's scroller would clip it and the composer would cover Save. */}
      {editing && createPortal(
        <Suspense fallback={null}>
          {automation.kind === "schedule"
            ? <RoutineEditor routine={state.routines.find((routine) => routine.id === automation.id)} bots={visibleBots} plain onClose={() => setEditing(false)} />
            : <WebhookEditor webhook={state.webhooks.find((webhook) => webhook.id === automation.id)} bots={visibleBots} onClose={() => setEditing(false)} onCredential={(credential, id) => saveWebhookCredential(webhookCredentialStore(), id, credential)} />}
        </Suspense>,
        document.body,
      )}
    </section>
  );
}
