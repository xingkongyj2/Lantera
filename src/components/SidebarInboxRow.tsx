import { Inbox } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { closeInbox, openInbox, readInboxLine, useInboxPanel, useInboxSupport, useInboxView } from "@/state/inbox";
import { useStore } from "@/state/store";
import { activityUnread, forYouCount } from "./inbox/inbox-view";
import { inboxAttentionEntries, unreadConversations } from "./inbox/InboxActive";

export function SidebarInboxRow({ icons, large, compact = false, rail = false, running, onOpened }: {
  icons: boolean;
  large: boolean;
  compact?: boolean;
  rail?: boolean;
  running: boolean;
  onOpened?: () => void;
}) {
  const support = useInboxSupport();
  const view = useInboxView();
  const { state } = useStore();
  const { open, reading } = useInboxPanel();
  if (support === "no") return null;
  const count = forYouCount(view);
  const activity = count === 0 && (activityUnread(view) || unreadConversations(inboxAttentionEntries(state, view), view) > 0);
  const shown = count > 9 ? "9+" : String(count);
  const label = count > 0 ? t("inbox.row.count", { count }) : activity ? t("inbox.row.activity") : t("inbox.panel.title");
  const toggle = () => {
    if (open) {
      if (reading) readInboxLine(null);
      else closeInbox();
    } else {
      openInbox();
      onOpened?.();
    }
  };
  const dot = running && (
    <span
      data-inbox-running=""
      aria-hidden="true"
      className={cn(
        "absolute -bottom-0.5 -right-0.5 rounded-full border-2 border-panel bg-success",
        icons ? "size-3" : "size-2.5",
      )}
    />
  );

  if (rail) {
    return (
      <button
        type="button"
        data-sidebar-inbox={count}
        data-inbox-activity={activity ? "" : undefined}
        aria-label={label}
        title={label}
        aria-pressed={open}
        aria-current={open ? "page" : undefined}
        onClick={toggle}
        className={cn(
          "relative flex size-9 shrink-0 items-center justify-center rounded-xl transition-[background-color,box-shadow,color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
          open ? "bg-composer text-ink shadow-(--shadow-float)" : "text-ink-secondary hover:bg-ink/[0.045] hover:text-ink",
        )}
      >
        <Inbox size={17} strokeWidth={2} aria-hidden="true" />
        {(count > 0 || activity) && (
          <span
            aria-hidden="true"
            data-inbox-count={count > 0 ? "" : undefined}
            className={cn(
              "absolute right-1.5 top-1.5 size-1.5 rounded-full",
              count > 0 ? "bg-ink" : "bg-accent",
            )}
          />
        )}
        {dot}
      </button>
    );
  }

  if (icons) {
    return (
      <button
        type="button"
        data-sidebar-inbox={count}
        data-inbox-activity={activity ? "" : undefined}
        aria-label={label}
        title={label}
        aria-pressed={open}
        aria-current={open ? "page" : undefined}
        onClick={toggle}
        className={cn(
          "relative mx-auto mb-1 flex size-[46px] shrink-0 items-center justify-center rounded-xl text-ink-secondary hover:bg-raised hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
          open && "bg-raised text-ink",
        )}
      >
        <Inbox size={20} aria-hidden="true" />
        {count > 0 && (
          <span
            aria-hidden="true"
            data-inbox-count
            className="absolute -right-0.5 -top-0.5 flex min-w-4 items-center justify-center rounded-full bg-warning px-0.5 text-[10px] font-semibold leading-4 text-panel"
          >
            {shown}
          </span>
        )}
        {activity && <span aria-hidden="true" className="absolute right-1 top-1 size-2 rounded-full bg-accent" />}
        {dot}
      </button>
    );
  }

  if (compact) {
    return (
      <div className="px-3 pb-1">
        <button
          type="button"
          data-sidebar-inbox={count}
          data-sidebar-inbox-row=""
          data-inbox-activity={activity ? "" : undefined}
          aria-label={label}
          title={label}
          aria-pressed={open}
          aria-current={open ? "page" : undefined}
          onClick={toggle}
          className={cn(
            "flex h-9 w-full min-w-0 items-center gap-2.5 rounded-xl px-3 text-left outline-none transition-[background-color,box-shadow,color] duration-150 focus-visible:ring-2 focus-visible:ring-focus",
            open ? "bg-composer text-ink shadow-(--shadow-float)" : "text-ink hover:bg-ink/[0.045]",
          )}
        >
          <span className="relative flex size-5 shrink-0 items-center justify-center text-ink-secondary">
            <Inbox size={17} strokeWidth={2} aria-hidden="true" />
            {running && <span data-inbox-running="" aria-hidden="true" className="absolute -bottom-0.5 -right-0.5 size-2 rounded-full border border-panel bg-success" />}
          </span>
          <span className={cn("min-w-0 flex-1 truncate text-[13.5px] leading-5 text-ink", activity ? "font-semibold" : "font-medium")}>
            {t("inbox.panel.title")}
          </span>
          {count > 0 && (
            <span
              aria-hidden="true"
              data-inbox-count
              className="flex h-[18px] min-w-[20px] shrink-0 items-center justify-center rounded-full bg-inset px-1.5 text-[11px] font-semibold tabular-nums text-ink-secondary"
            >
              {shown}
            </span>
          )}
          {activity && count === 0 && <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-accent" />}
        </button>
      </div>
    );
  }

  return (
    <div className="px-3 pb-1">
      <button
        type="button"
        data-sidebar-inbox={count}
        data-sidebar-inbox-row=""
        data-inbox-activity={activity ? "" : undefined}
        aria-label={label}
        title={label}
        aria-pressed={open}
        aria-current={open ? "page" : undefined}
        onClick={toggle}
        className={cn(
          "flex h-9 w-full min-w-0 items-center gap-2.5 rounded-xl px-3 text-left outline-none transition-[background-color,box-shadow,color] duration-150 focus-visible:ring-2 focus-visible:ring-focus",
          open ? "bg-composer text-ink shadow-(--shadow-float)" : "text-ink hover:bg-ink/[0.045]",
        )}
      >
        <span className="relative flex size-5 shrink-0 items-center justify-center text-ink-secondary">
          <Inbox size={large ? 17 : 16} strokeWidth={2} aria-hidden="true" />
          {running && <span data-inbox-running="" aria-hidden="true" className="absolute -bottom-0.5 -right-0.5 size-2 rounded-full border border-panel bg-success" />}
        </span>
        <span className={cn("min-w-0 flex-1 truncate text-[13.5px] leading-5 text-ink", activity ? "font-semibold" : "font-medium")}>{t("inbox.panel.title")}</span>
        {count > 0 && (
          <span
            aria-hidden="true"
            data-inbox-count
            className="flex h-[18px] min-w-[20px] shrink-0 items-center justify-center rounded-full bg-inset px-1.5 text-[11px] font-semibold tabular-nums text-ink-secondary"
          >
            {shown}
          </span>
        )}
        {activity && count === 0 && <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-accent" />}
      </button>
    </div>
  );
}
