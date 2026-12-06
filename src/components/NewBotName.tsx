import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "@/lib/i18n";
import { setNewBotNameAsker } from "@/lib/new-bot";
import { imeComposing } from "@/lib/send-key";
import { BOT_PROFILE_LIMITS } from "../../shared/bot-profile";

/** New bot on a team: the bot's name, asked before it is made. */
export function NewBotNameHost() {
  const [answer, setAnswer] = useState<((name: string | null) => void) | null>(null);
  const [name, setName] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setNewBotNameAsker(() => new Promise((resolve) => { setName(""); setAnswer(() => resolve); }));
    return () => setNewBotNameAsker(null);
  }, []);
  const open = answer !== null;
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    input.current?.focus();
    return () => { if (opener?.isConnected) opener.focus(); };
  }, [open]);
  if (!answer) return null;
  const done = (value: string | null) => { setAnswer(null); answer(value); };
  const create = () => { if (name.trim()) done(name.trim()); };
  return createPortal(
    <div className="ui-scrim fixed inset-0 z-50 flex items-center justify-center p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) done(null); }}>
      <form data-new-bot-name role="dialog" aria-modal="true" aria-labelledby="new-bot-name-title"
        className="ui-modal w-full max-w-[400px] p-5 text-ink"
        onSubmit={(event) => { event.preventDefault(); create(); }}
        onKeyDown={(event) => {
          if (imeComposing(event.nativeEvent)) { event.stopPropagation(); return; }
          if (event.key === "Escape") { event.stopPropagation(); done(null); }
          if (event.key !== "Tab") return;
          const controls = [...event.currentTarget.querySelectorAll<HTMLElement>("input, button:enabled")];
          const first = controls[0], last = controls.at(-1);
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }}>
        <h2 id="new-bot-name-title" className="mb-3 text-[17px] font-semibold">{t("sidebar.newBotSimple")}</h2>
        <label className="block text-[13px] text-ink-secondary">{t("botSettings.simple.name")}
          <input ref={input} value={name} maxLength={BOT_PROFILE_LIMITS.name} onChange={(event) => setName(event.target.value)}
            className="mt-1.5 w-full rounded-xl bg-ink/[0.04] px-3 py-2 text-[14px] text-ink outline-none ring-1 ring-inset ring-ink/[0.08] focus:bg-composer focus:ring-ink/25" />
        </label>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={() => done(null)} className="rounded-xl px-3.5 py-2 text-[13px] text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink">{t("common.cancel")}</button>
          <button type="submit" disabled={!name.trim()} className="ui-button ui-button-primary rounded-xl px-4 py-2 text-[13px] font-medium">{t("newBot.create")}</button>
        </div>
      </form>
    </div>, document.body,
  );
}
