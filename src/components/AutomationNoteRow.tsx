import { useId, useState } from "react";
import { ChevronRight, Clock3 } from "lucide-react";
import { automationNote, automationNoteTitle, knownWaits, resumedText, type AutomationNote } from "@/lib/automation-note";
import { cn } from "@/lib/cn";
import { intlLocale, t } from "@/lib/i18n";
import type { Message } from "@/state/store";
import { CHAT_CARD_BTN_COMPACT, CHAT_CARD_QUIET_SURFACE } from "./chat-card";

/** The note for a line an automation started a turn with, or null for every other line. `transcript` holds the wait's own card. */
export function automationNoteRow(message: Message, transcript: readonly Message[]) {
  const note = automationNote(message, knownWaits(transcript));
  return note ? <AutomationNoteRow message={message} note={note} /> : null;
}

/** The line an automation started a turn with, in the app's words; what it told the bot stays behind a disclosure. */
export function AutomationNoteRow({ message, note }: { message: Message; note: AutomationNote }) {
  const [open, setOpen] = useState(false);
  const instructionsId = useId();
  const resumed = resumedText(note);
  return (
    <div data-look="automation-note" data-testid="automation-note" className="flex w-full justify-start" title={new Date(message.at).toLocaleString(intlLocale())}>
      <div data-chat-card="note" className={cn(CHAT_CARD_QUIET_SURFACE, "px-3.5 py-2.5 text-[13px] leading-[18px] text-ink-secondary")}>
        <div className="flex min-w-0 items-start gap-2.5">
          <span aria-hidden="true" className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-ink/[0.06] text-ink-secondary">
            <Clock3 size={13} />
          </span>
          <div className="min-w-0 flex-1 pt-0.5">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
              <span dir="auto" className="min-w-0 flex-1 font-medium text-ink [overflow-wrap:anywhere]">{automationNoteTitle(note)}</span>
              {note.instructions && (
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={instructionsId}
                  onClick={() => setOpen((shown) => !shown)}
                  className={CHAT_CARD_BTN_COMPACT}
                >
                  <ChevronRight size={12} aria-hidden="true" className={cn("shrink-0 transition-transform duration-[120ms] motion-reduce:transition-none", open ? "rotate-90" : "rtl:-scale-x-100")} />
                  {t(open ? "chat.automationNote.hide" : "chat.automationNote.show")}
                </button>
              )}
            </div>
            {(note.wait !== undefined || note.unnamed) && resumed && <p className="mt-1 text-[12px] leading-4 text-ink-tertiary">{resumed}</p>}
          </div>
        </div>
        {note.instructions && (
          <div id={instructionsId} hidden={!open} dir="auto" className="mt-2.5 rounded-[12px] bg-ink/[0.035] px-3 py-2 text-[12px] leading-[18px] whitespace-pre-wrap text-ink-secondary [overflow-wrap:anywhere]">
            {note.instructions}
          </div>
        )}
      </div>
    </div>
  );
}
