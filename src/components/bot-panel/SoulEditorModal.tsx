import { useRef, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

import { t } from "@/lib/i18n";
import { imeComposing } from "@/lib/send-key";
import type { Bot } from "@/state/store";
import { SoulField } from "../SoulField";
import { SoulChanges } from "./SoulChanges";

export function SoulEditorModal({
  bot,
  title,
  onPatch,
  onClose,
}: {
  bot: Bot;
  title: string;
  onPatch: (patch: { soul?: string; description?: string }) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (imeComposing(event.nativeEvent)) {
      event.stopPropagation();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key === "Tab") {
      const dialog = dialogRef.current;
      if (!dialog) return;
      const controls = [
        ...dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ];
      if (!controls.length) return;
      const first = controls[0]!;
      const last = controls[controls.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  };

  const modal = (
    <div
      data-panel-scrim="soul"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/28 p-5 backdrop-blur-[4px] sm:p-8 [:root[data-skin=midnight]_&]:bg-black/60"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="bot-soul-dialog-title"
        data-panel-dialog="soul"
        data-panel-row="soul"
        onKeyDown={onKeyDown}
        className="flex h-[min(68vh,540px)] w-full max-w-[660px] flex-col overflow-hidden rounded-[20px] bg-composer shadow-[0_24px_64px_-16px_rgb(0_0_0/0.22),0_2px_8px_rgb(0_0_0/0.06)]"
      >
        <div className="flex shrink-0 items-center justify-between gap-3 px-6 pb-2 pt-5">
          <div className="flex min-w-0 items-baseline gap-2.5">
            <h2 id="bot-soul-dialog-title" className="shrink-0 text-[16px] font-semibold tracking-[-0.015em] text-ink">
              {title}
            </h2>
            <span dir="auto" className="truncate text-[13px] text-ink-tertiary">
              {bot.name}
            </span>
          </div>
          <button
            type="button"
            data-panel-close="soul"
            onClick={onClose}
            aria-label={t("botSettings.simple.close")}
            className="flex size-8 shrink-0 items-center justify-center rounded-full text-ink-tertiary transition-colors hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-2 focus-visible:outline-focus"
          >
            <X size={16} className="pointer-events-none" />
          </button>
        </div>

        <SoulField
          bot={bot}
          onPatch={onPatch}
          simple={{
            label: title,
            placeholder: t("botSettings.simple.instructionsPlaceholder", { name: bot.name }),
            variant: "modal",
            onDone: onClose,
          }}
        />
        <div className="shrink-0 px-6 empty:hidden">
          <SoulChanges bot={bot} />
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 px-6 pb-5 pt-2">
          <button
            type="button"
            data-panel-done="soul"
            onClick={onClose}
            className="inline-flex h-8 items-center justify-center rounded-full bg-ink px-4 text-[13px] font-medium text-app transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {t("botSettings.simple.done")}
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modal, document.body) : modal;
}
