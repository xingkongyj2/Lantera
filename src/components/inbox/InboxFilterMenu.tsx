import { useRef, useState } from "react";
import { Check, SlidersHorizontal } from "lucide-react";
import { usePopoverDismiss } from "@/hooks/use-popover-dismiss";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import type { WorkbenchReadFilter } from "./inbox-workbench";

const READ_OPTIONS: ReadonlyArray<{ id: WorkbenchReadFilter; labelKey: LocaleKey }> = [
  { id: "all", labelKey: "inbox.filter.readAll" },
  { id: "unread", labelKey: "inbox.filter.unreadOnly" },
  { id: "read", labelKey: "inbox.filter.readOnly" },
];

export interface InboxFilterMenuProps {
  readFilter: WorkbenchReadFilter;
  unreadCount: number;
  onReadFilterChange: (next: WorkbenchReadFilter) => void;
  onReset: () => void;
}

/** Right-aligned popover for Inbox message filters so extra dimensions can be stacked cleanly. */
export function InboxFilterMenu({
  readFilter,
  unreadCount,
  onReadFilterChange,
  onReset,
}: InboxFilterMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  usePopoverDismiss(open, rootRef, () => setOpen(false));

  const activeCount = readFilter === "all" ? 0 : 1;

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        data-inbox-filter-trigger
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t("inbox.filter.button")}
        onClick={() => setOpen((current) => !current)}
        className={cn(
          "flex h-9 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-[12.5px] font-medium transition-all",
          activeCount > 0
            ? "bg-ink text-app shadow-xs hover:opacity-90"
            : open
              ? "bg-composer text-ink shadow-(--shadow-float)"
              : "bg-ink/[0.045] text-ink-secondary hover:bg-ink/[0.08] hover:text-ink",
        )}
      >
        <SlidersHorizontal size={14} aria-hidden="true" className="shrink-0" />
        <span>{t("inbox.filter.button")}</span>
        {activeCount > 0 && (
          <span
            data-inbox-filter-active-count
            className="rounded-full bg-app/20 px-1.5 py-px text-[11px] tabular-nums"
          >
            {activeCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t("inbox.filter.button")}
          data-inbox-filter-popover
          className="animate-pop-in motion-reduce:animate-none absolute start-0 top-full z-40 mt-2 w-60 max-w-[calc(100vw-2rem)] origin-top-left rounded-2xl bg-menu p-3 shadow-(--shadow-float) ring-[0.5px] ring-ink/[0.08] sm:start-auto sm:end-0 sm:origin-top-right"
        >
          <div className="mb-2.5 flex items-center justify-between gap-2 px-1">
            <span className="text-[12.5px] font-semibold text-ink">{t("inbox.filter.button")}</span>
            {activeCount > 0 && (
              <button
                type="button"
                data-inbox-filter-reset
                onClick={onReset}
                className="cursor-pointer rounded-md px-1.5 py-0.5 text-[11.5px] font-medium text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink"
              >
                {t("inbox.filter.reset")}
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="px-1 text-[11.5px] font-medium text-ink-tertiary">
              {t("inbox.filter.readState")}
            </div>
            <div role="radiogroup" aria-label={t("inbox.filter.readState")} className="space-y-0.5">
              {READ_OPTIONS.map((option) => {
                const selected = readFilter === option.id;
                const badgeCount = option.id === "unread" ? unreadCount : 0;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    data-workbench-read={option.id}
                    onClick={() => onReadFilterChange(option.id)}
                    className={cn(
                      "flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-start text-[13px] transition-colors",
                      selected
                        ? "bg-ink/[0.07] font-medium text-ink"
                        : "text-ink-secondary hover:bg-ink/[0.04] hover:text-ink",
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate">{t(option.labelKey)}</span>
                      {badgeCount > 0 && (
                        <span
                          data-workbench-unread-count
                          className="rounded-full bg-ink/[0.07] px-1.5 py-px text-[11px] tabular-nums text-ink-secondary"
                        >
                          {badgeCount}
                        </span>
                      )}
                    </span>
                    {selected && <Check size={14} aria-hidden="true" className="shrink-0 text-ink" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
