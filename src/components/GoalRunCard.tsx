import { routineLineText } from "@/lib/activity-text";
import { Loader2 } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useStore, type Message } from "@/state/store";
import type { GroupGoalRunCardData } from "../../shared/group-goal-run";
import type { LocaleKey } from "@/locales";
import {
  CHAT_CARD_BTN_DANGER,
  CHAT_CARD_SURFACE,
  CHAT_CARD_TRAY,
  chatCardStatusDot,
  chatCardStatusText,
  type ChatCardTone,
} from "./chat-card";

const DETAIL_LIMIT = 280;

const COPY = {
  working: { label: "routines.goal.working", tone: "accent", bar: "bg-accent" },
  completed: { label: "routines.goal.completed", tone: "success", bar: "bg-success" },
  "needs-input": { label: "routines.goal.needs-input", tone: "warning", bar: "bg-warning" },
  blocked: { label: "routines.goal.blocked", tone: "warning", bar: "bg-warning" },
  "limit-reached": { label: "routines.goal.limit-reached", tone: "warning", bar: "bg-warning" },
  paused: { label: "routines.goal.paused", tone: "warning", bar: "bg-warning" },
  stopped: { label: "routines.goal.stopped", tone: "neutral", bar: "bg-ink/35" },
  failed: { label: "routines.goal.failed", tone: "danger", bar: "bg-danger" },
} satisfies Record<
  GroupGoalRunCardData["status"],
  { label: LocaleKey; tone: ChatCardTone; bar: string }
>;

function compact(value: string | undefined, limit: number): string {
  const clean = value?.replace(/\s+/g, " ").trim() ?? "";
  return clean.length > limit ? `${clean.slice(0, limit - 1).trimEnd()}…` : clean;
}

/** `solo` is a one-on-one chat's run, where the bot works alone; `onStop` ends a working run from the card. */
export function GoalRunCard({ message, solo = false, onStop }: { message: Message; solo?: boolean; onStop?: () => void }) {
  const run = message.goalRun;
  if (!run) {
    const fallback = compact(message.text, DETAIL_LIMIT);
    return fallback ? (
      <div data-chat-card="goal" className={cn(CHAT_CARD_SURFACE, "px-5 py-3.5 text-[14px] leading-relaxed text-ink")}>
        {fallback}
      </div>
    ) : null;
  }

  const copy = COPY[run.status];
  const goal = compact(run.goal, 180);
  const detail = compact(routineLineText(run.detailCode, run.detail ?? "", run.detailParams), DETAIL_LIMIT);
  const currentTurn = run.status === "working" ? Math.min(run.turnCount + 1, run.maxTurns) : run.turnCount;
  const turns = run.status === "working"
    ? t("routines.goal.turnOf", { turn: currentTurn, max: run.maxTurns })
    : run.turnCount === 1 ? t("routines.goal.turnsOne") : t("routines.goal.turnsMany", { count: run.turnCount });
  const progressPct = run.maxTurns > 0
    ? Math.max(4, Math.min(100, Math.round((currentTurn / run.maxTurns) * 100)))
    : 0;
  const canStop = Boolean(onStop && run.status === "working");

  return (
    <section
      data-chat-card="goal"
      aria-label={t("routines.goal.runLabel", { status: t(copy.label) })}
      className={cn(CHAT_CARD_SURFACE, "overflow-hidden")}
    >
      <div className="px-5 pb-3.5 pt-4">
        <div className="flex items-baseline justify-between gap-3">
          <h3 dir="auto" className="min-w-0 flex-1 truncate text-[15px] font-medium leading-[22px] tracking-[-0.01em] text-ink">
            {goal || t("routines.goal.groupGoal")}
          </h3>
          <span aria-live="polite" className={chatCardStatusText(copy.tone)}>
            {run.status === "working"
              ? <Loader2 aria-hidden="true" className="size-3 animate-spin motion-reduce:animate-none" />
              : <span aria-hidden="true" className={chatCardStatusDot(copy.tone)} />}
            {t(copy.label)}
          </span>
        </div>

        {detail && <p dir="auto" className="mt-1.5 line-clamp-2 text-[13px] leading-[20px] text-ink-secondary">{detail}</p>}

        {run.maxTurns > 0 && (
          <div aria-hidden="true" className="mt-3.5 h-1 w-full overflow-hidden rounded-full bg-ink/[0.08]">
            <div
              className={cn("h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none", copy.bar)}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}

        {!canStop && (
          <p className="mt-2.5 text-[12px] leading-4 tabular-nums text-ink-tertiary">
            {solo ? `${run.coordinatorName} · ${turns}` : t("routines.goal.coordinating", { name: run.coordinatorName, turns })}
          </p>
        )}
      </div>

      {canStop && (
        <div className={cn(CHAT_CARD_TRAY, "justify-between")}>
          <p className="text-[12px] leading-4 tabular-nums text-ink-tertiary">
            {solo ? `${run.coordinatorName} · ${turns}` : t("routines.goal.coordinating", { name: run.coordinatorName, turns })}
          </p>
          <button type="button" onClick={onStop} className={CHAT_CARD_BTN_DANGER}>
            {t("chat.stop")}
          </button>
        </div>
      )}
    </section>
  );
}

export function GoalRunRow({ botId, threadId, message }: { botId: string; threadId?: string; message: Message }) {
  const { dispatch } = useStore();
  return (
    <div className="flex w-full justify-start">
      <GoalRunCard message={message} solo onStop={() => dispatch({ type: "interrupt", botId, threadId })} />
    </div>
  );
}
