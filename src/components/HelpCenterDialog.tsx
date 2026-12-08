import { useEffect, useRef } from "react";

import { t } from "@/lib/i18n";
import { Layer, useIsTopLayer } from "./Layer";
import { TuanziMascot } from "./tuanzi";

const FOCUSABLE = 'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

export function HelpCenterDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return (
    <Layer modal>
      <HelpCenterDialogModal onClose={onClose} />
    </Layer>
  );
}

function HelpCenterDialogModal({ onClose }: { onClose: () => void }) {
  const isTop = useIsTopLayer();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const closeAction = useRef(onClose);
  closeAction.current = onClose;

  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (!isTop() || event.defaultPrevented || event.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        closeAction.current();
        return;
      }
      if (event.key !== "Tab") return;
      const box = dialogRef.current;
      if (!box) return;
      const controls = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((control) => control.getClientRects().length);
      if (!controls.length) return;
      event.preventDefault();
      const at = controls.indexOf(document.activeElement as HTMLElement);
      const next = at < 0 ? (event.shiftKey ? -1 : 0) : at + (event.shiftKey ? -1 : 1);
      controls.at(next % controls.length)!.focus();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      if (before?.isConnected) before.focus();
    };
  }, [isTop]);

  return (
    <div
      className="ui-scrim fixed inset-0 z-50 flex items-center justify-center p-6"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-center-dialog-title"
        className="ui-modal animate-pop-in motion-reduce:animate-none w-full max-w-[360px] p-6 text-center outline-none"
      >
        <div className="mx-auto flex justify-center" aria-hidden="true">
          <TuanziMascot variant="blob" size={64} animated={false} trackPointer={false} />
        </div>
        <h2 id="help-center-dialog-title" className="mt-3 text-[17px] font-semibold tracking-[-0.01em] text-ink">
          {t("sidebar.menu.help")}
        </h2>
        <p className="mt-2 text-balance text-[13px] leading-[20px] text-ink-secondary">
          {t("helpCenter.underConstruction")}
        </p>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          className="ui-button ui-button-primary ui-button-lg mt-5 w-full rounded-full"
        >
          {t("common.close")}
        </button>
      </div>
    </div>
  );
}
