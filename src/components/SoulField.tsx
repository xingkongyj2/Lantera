import { useEffect, useRef, useState } from "react";

import { BOT_PROFILE_LIMITS } from "../../shared/bot-profile";
import { cn } from "@/lib/cn";
import { firstSentence, soulPatchFor, utf8Bytes } from "@/lib/soul";
import { useStore, type Bot } from "@/state/store";
import { useBotEditor } from "./bot-settings/BotEditorContext";
import { inputCls, settingsCardCls, settingsLinkBtnCls } from "./bot-settings/field";
import { intlLocale, t } from "@/lib/i18n";

type SoulRead = { soul: string; revision: string; bytes: number; limit: number; file: string; drift: boolean; fileText?: string };

export function SoulField({
  bot,
  onPatch,
  simple,
}: {
  bot: Bot;
  onPatch: (patch: { soul?: string; description?: string }) => void;
  simple?: { label: string; placeholder: string; variant?: "modal"; onDone?: () => void };
}) {
  const { dispatch, flushBotPatches } = useStore();
  const { request: api } = useBotEditor();
  const limit = BOT_PROFILE_LIMITS.soul;
  const [draft, setDraft] = useState(bot.soul ?? "");
  const [info, setInfo] = useState<SoulRead | null>(null);
  const [resolving, setResolving] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const modal = simple?.variant === "modal";

  useEffect(() => {
    setDraft(bot.soul ?? "");
  }, [bot.id, bot.soul]);

  useEffect(() => {
    if (!modal) return;
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.focus();
    const end = textarea.value.length;
    textarea.setSelectionRange(end, end);
  }, [modal]);

  // Must not key off bot.soul: onPatch updates it on every keystroke, which would refetch per keystroke.
  const refresh = () => {
    return flushBotPatches(bot.id)
      .then(() => api(`/api/bots/${bot.id}/soul`))
      .then((read: SoulRead) => setInfo(read))
      .catch(() => setInfo(null));
  };
  useEffect(() => { void refresh(); }, [bot.id, bot.soulDrift, flushBotPatches]);

  const bytes = utf8Bytes(draft);
  const over = bytes > limit;
  const change = (value: string) => {
    setDraft(value);
    const patch = soulPatchFor(value, limit);
    if (patch) onPatch(patch);
  };
  const resolve = async (action: "apply-file" | "discard-file") => {
    if (resolving || !info?.revision || typeof info.fileText !== "string") return;
    setResolving(true);
    try {
      await flushBotPatches(bot.id);
      await api(`/api/bots/${bot.id}/soul/${action}`, {
        method: "POST",
        body: JSON.stringify({ fileText: info.fileText, expectedRevision: info.revision }),
      });
    } catch (error: unknown) {
      dispatch({ type: "error", message: error instanceof Error ? error.message : String(error) });
    } finally {
      await refresh();
      setResolving(false);
    }
  };
  const canMigrate = bot.description.length > 400 && !(bot.soul ?? "").trim();

  return (
    <div className={modal ? "flex min-h-0 flex-1 flex-col" : simple ? "block" : settingsCardCls}>
      {!modal && (
        <div className="mb-1.5 flex items-center justify-between gap-3">
          <label htmlFor={`bot-soul-${bot.id}`} className={simple ? "text-[12px] text-ink-secondary" : "text-[13px] text-ink-secondary"}>
            {simple ? simple.label : t("botIdentity.soul.label")}
          </label>
          {!simple && canMigrate && (
            <button
              type="button"
              disabled={resolving}
              onClick={() => onPatch({ soul: bot.description, description: firstSentence(bot.description) })}
              className={settingsLinkBtnCls}
            >
              {t("botIdentity.soul.moveToFile")}
            </button>
          )}
        </div>
      )}
      {info?.drift && (
        <div className={cn("mb-2 rounded-xl bg-panel p-3 text-[12px] text-ink ring-1 ring-inset ring-ink/[0.08]", modal && "mx-6 mt-1")}>
          <div className="flex items-center gap-1.5 font-medium">
            <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-warning" />
            <span>{t("botIdentity.soul.externalEdit")}</span>
          </div>
          <div className="mt-1 text-ink-secondary">
            {t("botIdentity.soul.externalEditHelp")} {t("botIdentity.soul.fileLabel")} <span className="break-all">{info.file}</span>
          </div>
          <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap rounded-lg bg-ink/[0.045] p-2 text-[12px]">{info.fileText}</pre>
          <div className="mt-2 flex gap-2">
            <button type="button" disabled={resolving} onClick={() => void resolve("apply-file")} className="rounded-full bg-ink px-3 py-1.5 text-[12px] font-medium text-app hover:opacity-90 disabled:opacity-50">
              {t("botIdentity.soul.useFile")}
            </button>
            <button type="button" disabled={resolving} onClick={() => void resolve("discard-file")} className="rounded-full bg-ink/[0.06] px-3 py-1.5 text-[12px] text-ink hover:bg-ink/[0.1] disabled:opacity-50">
              {t("botIdentity.soul.keepSaved")}
            </button>
          </div>
        </div>
      )}
      <textarea
        ref={textareaRef}
        id={`bot-soul-${bot.id}`}
        dir="auto"
        aria-label={modal ? simple?.label : undefined}
        className={cn(
          modal
            ? "min-h-0 w-full flex-1 resize-none bg-transparent px-6 py-3 text-[14.5px] leading-[1.8] text-ink outline-none placeholder:text-ink-tertiary"
            : simple
              ? "min-h-[140px] w-full resize-none rounded-xl bg-ink/[0.04] px-3 py-2.5 text-[14px] leading-relaxed text-ink placeholder:text-ink-tertiary outline-none transition-colors focus:bg-ink/[0.055]"
              : cn(inputCls, "min-h-[220px] resize-y font-mono leading-relaxed"),
          over && "ring-2 ring-red-500/60",
        )}
        placeholder={simple ? simple.placeholder : t("bot.soul.placeholder")}
        aria-invalid={over || undefined}
        disabled={resolving}
        value={draft}
        onChange={(e) => change(e.target.value)}
        onKeyDown={modal ? (event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            event.stopPropagation();
            simple?.onDone?.();
          }
        } : undefined}
      />
      {(!simple || over) && <div className={cn("mt-1.5 flex items-start justify-between gap-3 text-[11px] text-ink-secondary", modal && "px-6")}>
        <span>
          {!simple && <>{t("botIdentity.soul.contextHelp")}{info?.file ? <> {t("botIdentity.soul.mirroredTo")} <span className="break-all">{info.file}</span>.</> : null}</>}
        </span>
        <span className={cn("shrink-0 tabular-nums", over && "font-medium text-red-500")}>
          {t(over ? "botIdentity.soul.bytesOver" : "botIdentity.soul.bytes", { bytes: bytes.toLocaleString(intlLocale()), limit: limit.toLocaleString(intlLocale()) })}
        </span>
      </div>}
    </div>
  );
}
