import { CheckCircle2, ChevronDown, ChevronRight, CircleAlert, Layers, Loader2, Pencil, Play, RotateCw, Square, X, XCircle } from "lucide-react";
import { useEffect, useState } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { serverErrorText } from "@/lib/server-error";
import { api, ApiError, openThread, useStore } from "@/state/store";
import { useShowThreads } from "@/lib/thread-preferences";
import type { LocaleKey } from "@/locales";
import type { BurstCardData, BurstChildRow, BurstChildStatus, BurstView } from "../../shared/burst";
import {
  CHAT_CARD_BTN_DANGER,
  CHAT_CARD_BTN_PRIMARY,
  CHAT_CARD_BTN_SECONDARY,
  CHAT_CARD_SURFACE,
  chatCardIconBadge,
  type ChatCardTone,
} from "./chat-card";

const STATUS: Record<BurstChildStatus, LocaleKey> = {
  queued: "burst.status.queued", running: "burst.status.running", done: "burst.status.done", failed: "burst.status.failed", cancelled: "burst.status.cancelled",
};

function compact(value: string, limit: number): string {
  const clean = value.replace(/\s+/g, " ").trim();
  return clean.length > limit ? `${clean.slice(0, limit - 1).trimEnd()}…` : clean;
}

function StatusIcon({ status }: { status: BurstChildStatus }) {
  const className = "size-3.5 shrink-0";
  if (status === "running") return <Loader2 aria-hidden="true" className={cn(className, "animate-spin text-accent motion-reduce:animate-none")} />;
  if (status === "done") return <CheckCircle2 aria-hidden="true" className={cn(className, "text-success")} />;
  if (status === "failed") return <XCircle aria-hidden="true" className={cn(className, "text-danger")} />;
  if (status === "cancelled") return <Square aria-hidden="true" className={cn(className, "text-ink-tertiary")} />;
  return <CircleAlert aria-hidden="true" className={cn(className, "text-ink-tertiary")} />;
}

/** What a phase reads as, once a burst is past its preview. */
function headline(card: BurstCardData): string {
  if (card.phase === "merging") return t("burst.phase.merging");
  if (card.phase === "done") return `${t("burst.phase.done")} · ${t("burst.progress", { done: card.counts.done, total: card.total })}`;
  if (card.phase === "cancelled") return t("burst.phase.cancelled");
  return t("burst.progress", { done: card.counts.done, total: card.total });
}

export function BurstCounts({ card }: { card: BurstCardData }) {
  const parts = [
    card.counts.running > 0 && t("burst.running", { count: card.counts.running }),
    card.counts.queued > 0 && t("burst.waiting", { count: card.counts.queued }),
    card.counts.failed > 0 && t("burst.failed", { count: card.counts.failed }),
  ].filter(Boolean);
  return parts.length ? <p className="text-[12px] tabular-nums text-ink-secondary">{parts.join(" · ")}</p> : null;
}

/** The card a burst shows in its chat: a preview until the person presses Run, then one progress card. */
export function BurstCard({ card }: { card: BurstCardData }) {
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<BurstView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const moved = `${card.phase}:${card.counts.done}:${card.counts.running}:${card.counts.failed}:${card.counts.cancelled}`;
  const live = open || editing;

  useEffect(() => {
    if (!live) return;
    let current = true;
    void api<BurstView>(`/api/bursts/${card.burstId}`).then((next) => { if (current) setView(next); }).catch(() => {});
    return () => { current = false; };
  }, [live, moved, card.burstId]);

  async function press(action: "run" | "cancel" | "retry" | "edit", body?: unknown): Promise<boolean> {
    setBusy(true);
    setError(undefined);
    try {
      await api(`/api/bursts/${card.burstId}/${action}`, { method: "POST", ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return true;
    } catch (failure) {
      setError(serverErrorText(failure instanceof ApiError ? failure.body : undefined, t("burst.error.action")));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const preview = card.phase === "preview";
  const failedNames = card.failed?.map((one) => one.title).join(", ");
  const tone: ChatCardTone = card.phase === "running" || card.phase === "merging"
    ? "accent"
    : card.phase === "done"
      ? card.counts.failed > 0 ? "warning" : "success"
      : "neutral";
  const donePct = card.total > 0 ? (card.counts.done / card.total) * 100 : 0;
  const runningPct = card.total > 0 ? (card.counts.running / card.total) * 100 : 0;
  const failedPct = card.total > 0 ? (card.counts.failed / card.total) * 100 : 0;

  return (
    <section
      data-chat-card="burst"
      aria-label={t("burst.statusLabel", { status: headline(card) })}
      className={cn(CHAT_CARD_SURFACE, "px-4 py-3.5")}
    >
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className={chatCardIconBadge(tone)}>
          {card.phase === "running" || card.phase === "merging"
            ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
            : <Layers className="size-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <h3 dir="auto" className="truncate text-[14px] font-semibold leading-5 text-ink">
            {t("burst.title", { task: compact(card.task, 120) })}
          </h3>
          {preview ? (
            <p className="mt-1 text-[13px] leading-[18px] text-ink-secondary">
              {t("burst.plan", { count: card.total, model: card.modelName, parallel: card.parallel, minutes: card.estimateMinutes })}
            </p>
          ) : (
            <p aria-live="polite" className="mt-1 text-[13px] font-medium leading-[18px] text-ink-secondary">
              {headline(card)}
            </p>
          )}
        </div>
      </div>

      {preview ? (
        <div className="mt-3 space-y-1.5 rounded-[12px] bg-ink/[0.035] px-3 py-2 text-[12px] leading-[18px]">
          <p dir="auto" className="truncate text-ink-secondary">
            {card.sample.join(" · ")}{card.total > card.sample.length ? ` · ${t("burst.moreItems", { count: card.total - card.sample.length })}` : ""}
          </p>
          {card.taskLimit !== undefined && (
            <p className="text-ink-tertiary">
              {t("burst.limitCut", { total: card.total, requested: card.requested, limit: card.taskLimit })}{card.smallPlan ? ` ${t("burst.morePlan")}` : ""}
            </p>
          )}
        </div>
      ) : (
        <div className="mt-3 space-y-1.5">
          {card.total > 0 && (
            <div aria-hidden="true" className="flex h-1.5 w-full overflow-hidden rounded-full bg-ink/[0.07]">
              {donePct > 0 && <div className="h-full bg-success transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${donePct}%` }} />}
              {runningPct > 0 && <div className="h-full bg-accent transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${runningPct}%` }} />}
              {failedPct > 0 && <div className="h-full bg-danger transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${failedPct}%` }} />}
            </div>
          )}
          <BurstCounts card={card} />
          {failedNames && (
            <p className="line-clamp-2 text-[12px] leading-[18px] text-danger">
              {card.failedMore ? t("burst.notFinishedMore", { names: failedNames, count: card.failedMore }) : t("burst.notFinished", { names: failedNames })}
            </p>
          )}
        </div>
      )}

      {error && <p role="alert" className="mt-2 rounded-[10px] bg-danger/10 px-3 py-1.5 text-[12px] text-danger">{error}</p>}
      {editing && view && <BurstEditor view={view} busy={busy} onBack={() => setEditing(false)} onSave={(plan) => { void press("edit", plan).then((ok) => { if (ok) setEditing(false); }); }} />}

      {!editing && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-ink/[0.06] pt-2.5">
          {preview ? (
            <>
              <button type="button" disabled={busy} onClick={() => { void press("run"); }} className={CHAT_CARD_BTN_PRIMARY}>
                <Play size={13} aria-hidden="true" />{t("burst.run")}
              </button>
              <button type="button" disabled={busy} onClick={() => { setError(undefined); setEditing(true); }} className={CHAT_CARD_BTN_SECONDARY}>
                <Pencil size={13} aria-hidden="true" />{t("burst.edit")}
              </button>
              <button type="button" disabled={busy} onClick={() => { void press("cancel"); }} className={cn(CHAT_CARD_BTN_SECONDARY, "ms-auto")}>
                <X size={13} aria-hidden="true" />{t("burst.cancel")}
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => setOpen((value) => !value)} className={CHAT_CARD_BTN_SECONDARY}>
                {open ? <ChevronDown aria-hidden="true" className="size-3.5" /> : <ChevronRight aria-hidden="true" className="size-3.5 rtl:-scale-x-100" />}
                {t(open ? "burst.hideTasks" : "burst.showTasks")}
              </button>
              {card.counts.failed > 0 && (card.phase === "running" || card.phase === "done") && (
                <button type="button" disabled={busy} onClick={() => { void press("retry"); }} className={CHAT_CARD_BTN_SECONDARY}>
                  <RotateCw size={13} aria-hidden="true" />{t("burst.retryFailed")}
                </button>
              )}
              {(card.phase === "running" || card.phase === "merging") && (
                <button type="button" disabled={busy} onClick={() => { void press("cancel"); }} className={cn(CHAT_CARD_BTN_DANGER, "ms-auto")}>
                  <Square size={11} aria-hidden="true" className="fill-current" />{t("burst.cancelAll")}
                </button>
              )}
            </>
          )}
        </div>
      )}
      {open && view && !preview && <BurstRows botId={card.botId} rows={view.children} />}
    </section>
  );
}

function BurstEditor({ view, busy, onSave, onBack }: { view: BurstView; busy: boolean; onSave: (plan: { instructions: string; items: string[] }) => void; onBack: () => void }) {
  const [instructions, setInstructions] = useState(view.instructions);
  const [items, setItems] = useState(view.items.join("\n"));
  const lines = items.split("\n").map((line) => line.trim()).filter(Boolean);
  return (
    <div className="mt-3 space-y-2.5 border-t border-ink/[0.06] pt-3">
      <label className="block text-[12px] font-medium text-ink-secondary">
        {t("burst.editInstructions")}
        <textarea value={instructions} onChange={(event) => setInstructions(event.target.value)} rows={3}
          className="mt-1.5 w-full rounded-xl bg-ink/[0.04] px-3 py-2 text-[13px] text-ink outline-none ring-1 ring-inset ring-ink/[0.1] focus:ring-focus" />
      </label>
      <label className="block text-[12px] font-medium text-ink-secondary">
        {t("burst.editItems")}
        <textarea value={items} onChange={(event) => setItems(event.target.value)} rows={Math.min(10, Math.max(3, lines.length))}
          className="mt-1.5 w-full rounded-xl bg-ink/[0.04] px-3 py-2 text-[13px] text-ink outline-none ring-1 ring-inset ring-ink/[0.1] focus:ring-focus" />
      </label>
      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <button type="button" disabled={busy || lines.length < 2} onClick={() => onSave({ instructions, items: lines })} className={CHAT_CARD_BTN_PRIMARY}>{t("burst.save")}</button>
        <button type="button" disabled={busy} onClick={onBack} className={CHAT_CARD_BTN_SECONDARY}>{t("burst.back")}</button>
      </div>
    </div>
  );
}

/** The parts under the card, opened on demand; each started part opens its own thread. */
export function BurstRows({ botId, rows }: { botId: string; rows: BurstChildRow[] }) {
  const { state, dispatch } = useStore();
  const showThreads = useShowThreads();
  return (
    <ul className="mt-2.5 max-h-[280px] space-y-1 overflow-y-auto rounded-[12px] bg-ink/[0.025] p-1.5">
      {rows.map((row) => {
        const label = (
          <>
            <StatusIcon status={row.status} />
            <span className="min-w-0 flex-1 truncate">{row.title}</span>
            <span className="shrink-0 text-ink-tertiary">{t(STATUS[row.status])}</span>
          </>
        );
        return (
          <li key={row.seq}>
            {row.threadId ? (
              <button type="button" title={row.error ?? t("chat.openThread", { title: row.title })} onClick={() => openThread(dispatch, { botId, threadId: row.threadId! }, state, showThreads)}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start text-[12px] text-ink-secondary transition-colors duration-[120ms] hover:bg-ink/[0.06] hover:text-ink motion-reduce:transition-none">{label}</button>
            ) : (
              <div className="flex w-full items-center gap-2 px-2 py-1.5 text-[12px] text-ink-secondary">{label}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
