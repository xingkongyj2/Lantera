import { CalendarClock, ChevronRight, FileText, Plus } from "lucide-react";
import { useState } from "react";
import { type Bot } from "@/state/store";
import type { Routine, RoutineRun, RoutineRunOn } from "@/lib/routines";
import { t } from "@/lib/i18n";
import { RoutineEditor } from "../RoutinesPage";
import { RoutineList } from "../routines/RoutineList";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";

export function RoutinesSection({ bot, routines, runs, defaultRunOn }: { bot: Bot; routines: Routine[]; runs: RoutineRun[]; defaultRunOn?: RoutineRunOn }) {
  const state = useStoreSelector((s) => ({ config: s.config, routinesLoadState: s.routinesLoadState }), sameFields), dispatch = useStoreDispatch();
  const [editing, setEditing] = useState<Routine | "new" | null>(null);
  return <div className="flex flex-col gap-4 pt-1">
    <div className="computer-surface-card rounded-xl p-3.5">
      <div className="flex items-center gap-2"><CalendarClock size={16} className="text-ink-secondary" /><h2 className="min-w-0 flex-1 text-[13.5px] font-semibold text-ink">{t("computer.tab.routines")}</h2><span className="text-[11.5px] tabular-nums text-ink-tertiary">{routines.length}</span></div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => setEditing("new")} className="computer-action-primary flex flex-1 items-center justify-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-medium"><Plus size={14} />{t("computer.routines.create")}</button>
        <button type="button" onClick={() => dispatch({ type: "showRoutines", section: "logs", botId: bot.id })} className="computer-screen-cta flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-medium"><FileText size={13} />{t("routines.logs")}</button>
      </div>
    </div>
    <RoutineList routines={routines} runs={runs} heldBots={state.config?.heldBots} loading={state.routinesLoadState === "loading" && routines.length === 0} error={state.routinesLoadState === "error"} unreadable={state.config?.routinesUnreadable} onOpen={setEditing} onLogs={(routine) => dispatch({ type: "showRoutines", section: "logs", botId: bot.id, routineId: routine.id })} onToggle={(routine) => dispatch({ type: "updateRoutine", routineId: routine.id, patch: { enabled: !routine.enabled } })} />
    <button type="button" onClick={() => dispatch({ type: "showRoutines", section: "schedule", view: "list", botId: bot.id })} className="self-start text-[12px] font-medium text-ink-secondary transition-colors hover:text-ink">{t("computer.routines.openTitle")} <ChevronRight size={14} aria-hidden="true" className="inline align-[-2px] rtl:-scale-x-100" /></button>
    {editing && <RoutineEditor key={bot.id} routine={editing === "new" ? undefined : editing} bots={[bot]} lockedBotId={bot.id} defaultRunOn={defaultRunOn} onClose={() => setEditing(null)} />}
  </div>;
}
