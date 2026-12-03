import { ArrowRight, Loader2, Zap } from "lucide-react";

import { cn } from "@/lib/cn";
import { routineDateTime } from "@/lib/routine-display";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { useShowThreads } from "@/lib/thread-preferences";
import { liveCardKind } from "../../shared/live-approval";
import type { AutomationLine, RoutineRunCardData } from "../../shared/routine-run";
import { formatTime, openThread, useStore, type Message } from "@/state/store";
import {
  CHAT_CARD_BTN_SECONDARY,
  CHAT_CARD_BTN_WARNING,
  CHAT_CARD_SURFACE,
  CHAT_CARD_TRAY,
  CHAT_CARD_WIDTH,
  chatCardStatusDot,
  chatCardStatusText,
  type ChatCardTone,
} from "./chat-card";

const DETAIL_LIMIT = 280;

const COPY = {
  queued: { label: "routines.status.queued", tone: "neutral" },
  running: { label: "routines.status.running", tone: "accent" },
  waiting: { label: "routines.status.waiting", tone: "warning" },
  completed: { label: "routines.status.completed", tone: "success" },
  failed: { label: "routines.status.failed", tone: "danger" },
  cancelled: { label: "routines.status.cancelled", tone: "neutral" },
  missed: { label: "routines.status.missed", tone: "danger" },
} satisfies Record<
  RoutineRunCardData["status"],
  { label: LocaleKey; tone: ChatCardTone }
>;

const GOAL_COPY = {
  completed: COPY.completed,
  "needs-input": { label: "routines.goal.needs-input", tone: "warning" },
  blocked: { label: "routines.goal.blocked", tone: "danger" },
  "limit-reached": { label: "routines.goal.limit-reached", tone: "warning" },
  paused: { label: "routines.goal.paused", tone: "warning" },
  stopped: { label: "routines.goal.stopped", tone: "neutral" },
  failed: COPY.failed,
} satisfies Record<
  NonNullable<RoutineRunCardData["goalStatus"]>,
  { label: LocaleKey; tone: ChatCardTone }
>;

function compactDetail(value: string | undefined): string {
  const clean = value?.replace(/\s+/g, " ").trim() ?? "";
  return clean.length > DETAIL_LIMIT ? `${clean.slice(0, DETAIL_LIMIT - 1).trimEnd()}…` : clean;
}

export function hasRoutineExecutionTask(
  tasks: ReadonlyArray<{ threadId: string }> | undefined,
  executionThreadId: string | undefined,
): executionThreadId is string {
  return Boolean(
    executionThreadId && tasks?.some((task) => task.threadId === executionThreadId),
  );
}

export function RoutineRunCard({
  message,
  onOpen,
}: {
  message: Message;
  onOpen?: () => void;
}) {
  const run = message.routineRun;
  if (!run) {
    const fallback = compactDetail(message.text);
    return fallback ? (
      <div data-chat-card="execution" data-card-tone="neutral" className={cn(CHAT_CARD_SURFACE, "px-5 py-3.5 text-[14px] leading-relaxed text-ink")}>
        {fallback}
      </div>
    ) : null;
  }

  const copy = run.goalStatus
    ? GOAL_COPY[run.goalStatus]
    : run.status === "queued" && run.deferredAt != null
      ? { label: "routines.status.deferred" as const, tone: "warning" as const }
      : COPY[run.status];
  const detail = compactDetail(
    run.status === "failed" || run.status === "missed"
      ? (run.error ?? run.summary)
      : (run.summary ?? run.error),
  );
  const actionLabel = t(run.goalStatus === "needs-input" ? "routines.run.review" : "routines.run.open");
  const hasLongReport = run.status === "completed" && Boolean(run.summary && run.summary.length > DETAIL_LIMIT);
  const hasAction = Boolean(onOpen && run.executionThreadId);

  return (
    <section
      data-chat-card="execution"
      data-card-tone={copy.tone}
      aria-label={t("routines.run.cardLabel", { name: run.routineName, status: t(copy.label) })}
      className={cn(CHAT_CARD_SURFACE, "overflow-hidden")}
    >
      <div className="px-5 pb-3.5 pt-4">
        <div className="flex items-baseline justify-between gap-3">
          <h3 dir="auto" className="min-w-0 truncate text-[15px] font-medium leading-[22px] tracking-[-0.01em] text-ink">
            {run.routineName}
          </h3>
          <time dateTime={new Date(run.scheduledFor ?? message.at).toISOString()} className="shrink-0 text-[12px] leading-4 tabular-nums text-ink-tertiary">
            {routineDateTime(run.scheduledFor ?? message.at)}
          </time>
        </div>

        <div className="mt-1 flex items-center gap-2">
          <span aria-live="polite" className={chatCardStatusText(copy.tone)}>
            {run.status === "running" && !run.goalStatus
              ? <Loader2 aria-hidden="true" className="size-3 animate-spin motion-reduce:animate-none" />
              : <span aria-hidden="true" className={chatCardStatusDot(copy.tone)} />}
            {t(copy.label)}
          </span>
        </div>

        {detail && <p dir="auto" className="mt-2.5 text-[13px] leading-[20px] text-ink-secondary [overflow-wrap:anywhere]">{detail}</p>}

        {hasLongReport && (
          <details className="mt-3 border-t border-ink/[0.06] pt-2.5 text-[12px] text-ink-secondary">
            <summary className="cursor-pointer select-none font-medium text-ink hover:text-accent-text">{t("routines.results.showReport")}</summary>
            <p dir="auto" className="mt-2 whitespace-pre-wrap leading-relaxed text-ink-secondary">{run.summary}</p>
          </details>
        )}
      </div>

      {hasAction && (
        <div className={cn(CHAT_CARD_TRAY, "justify-end")}>
          <button
            type="button"
            onClick={onOpen}
            aria-label={t("routines.run.actionFor", { action: actionLabel, name: run.routineName })}
            className={run.goalStatus === "needs-input" ? CHAT_CARD_BTN_WARNING : CHAT_CARD_BTN_SECONDARY}
          >
            {actionLabel}
            <ArrowRight aria-hidden="true" size={13} className="rtl:-scale-x-100" />
          </button>
        </div>
      )}
    </section>
  );
}

export function RoutineRunRow({ message, botId }: { message: Message; botId: string }) {
  const { state, dispatch } = useStore();
  const showThreads = useShowThreads();
  const executionThreadId = message.routineRun?.executionThreadId;
  const canOpen = executionThreadId && state.bots.some((candidate) =>
    candidate.threadId === executionThreadId || hasRoutineExecutionTask(candidate.tasks, executionThreadId)
  );
  return (
    <RoutineRunCard
      message={message}
      onOpen={canOpen && executionThreadId
        ? () => openThread(dispatch, { botId, threadId: executionThreadId }, state, showThreads)
        : undefined}
    />
  );
}

/** Above a line an automation run wrote in a chat: which automation, when, and the way to its full run. */
export function AutomationCaption({ message, line, botId }: { message: Message; line: AutomationLine; botId: string }) {
  const { state, dispatch } = useStore();
  const showThreads = useShowThreads();
  const canOpen = state.bots.some((bot) => bot.threadId === line.executionThreadId || hasRoutineExecutionTask(bot.tasks, line.executionThreadId));
  const asking = line.needsYou === true && (message.card ? liveCardKind(message.card) !== null : line.copyOf !== undefined ||
    !state.bots.find((bot) => bot.id === botId)?.messages.some((later) => later.role === "user" && later.at > message.at));
  const tone = line.partial ? "text-warning" : line.failed ? "text-danger" : asking ? "text-warning" : "text-accent";
  return (
    <div data-automation-caption={line.runId} className={cn(CHAT_CARD_WIDTH, "-mb-2 flex min-w-0 flex-wrap items-center gap-1.5 text-[12px] text-ink-tertiary")}>
      <Zap aria-hidden="true" size={12} className={cn("shrink-0", tone)} />
      <span className="truncate font-medium text-ink-secondary">{line.name}</span>
      <time className="shrink-0 tabular-nums" dateTime={new Date(line.scheduledFor).toISOString()}>· {formatTime(line.scheduledFor)}</time>
      {(line.failed || asking) && <span className={cn("shrink-0 font-medium", tone)}>· {t(line.partial ? "chat.automation.partial" : line.failed ? "chat.automation.failed" : "chat.automation.needsYou")}</span>}
      {canOpen && (
        <button
          type="button"
          onClick={() => openThread(dispatch, { botId, threadId: line.executionThreadId }, state, showThreads)}
          aria-label={t("chat.automation.openRunFor", { name: line.name })}
          className="ms-1 inline-flex h-6 shrink-0 items-center rounded-full bg-ink/[0.06] px-2.5 text-[11px] font-medium text-ink-secondary transition-colors duration-[120ms] hover:bg-ink/[0.11] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus motion-reduce:transition-none"
        >
          {t("chat.automation.openRun")}
        </button>
      )}
    </div>
  );
}
