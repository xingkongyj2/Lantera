import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { CornerDownLeft, Search, X } from "lucide-react";
import { openBot, useStore, type Bot } from "@/state/store";
import { rankByName } from "@/lib/palette-rank";
import { imeComposing } from "@/lib/send-key";
import { useShowThreads } from "@/lib/thread-preferences";
import { usePopoverDismiss } from "@/hooks/use-popover-dismiss";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { BotAvatar } from "./Avatar";
import { CreateBotIcon, CreateWorkspaceIcon } from "./CreateActionIcons";
import { Layer } from "./Layer";

const MIN_BESIDE_WIDTH = 320;
const PANEL_WIDTH = 360;

const GAP = 8;
export const FLOATING_TOP = 56;
const MAX_HEIGHT = 480;

export function newChatPanelPlacement(
  sidebar: { left: number; right: number } | null,
  viewportWidth: number,
  rtl = false,
): { left: number; width: number; floating: boolean } {
  const sheet = { left: 0, width: viewportWidth, floating: false };
  if (!sidebar) return sheet;
  const room = rtl ? sidebar.left : viewportWidth - sidebar.right;
  if (room < MIN_BESIDE_WIDTH) return sheet;
  const width = Math.min(PANEL_WIDTH, room - 2 * GAP);
  return { left: rtl ? sidebar.left - GAP - width : sidebar.right + GAP, width, floating: true };
}

export function newChatPanelMaxHeight(viewportHeight: number): number {
  return Math.max(160, Math.min(MAX_HEIGHT, viewportHeight - FLOATING_TOP - 2 * GAP));
}

export function newChatSubtext(bot: Pick<Bot, "title" | "description">): string {
  return bot.title?.trim() || bot.description?.trim().split("\n")[0]?.trim() || "";
}

export function SidebarNewChatPanel({
  anchor: _anchor,
  onClose,
  onNewBot,
  onNewGroup,
  style,
}: {
  anchor: HTMLElement | null;
  onClose: () => void;
  /** Absent for someone who can't make a bot here. */
  onNewBot?: () => void;
  onNewGroup: () => void;
  style?: CSSProperties;
}) {
  const { state, dispatch } = useStore();
  const showThreads = useShowThreads();
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(onNewBot ? 2 : 1);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const selectedRef = useRef<HTMLButtonElement>(null);

  usePopoverDismiss(true, rootRef, onClose);

  useLayoutEffect(() => {
    selectedRef.current?.scrollIntoView({ block: "nearest" });
  }, [cursor]);

  const visibleBots = state.bots.filter((bot) => !bot.hidden);
  const rankedBots = rankByName(visibleBots, query);
  const bots = query.trim()
    ? rankedBots
    : [...rankedBots].sort((a, b) => Number(Boolean(b.chiefOfStaff || b.defaultBot)) - Number(Boolean(a.chiefOfStaff || a.defaultBot)));
  const actions = [
    ...(onNewBot ? [{ key: "bot", icon: <CreateBotIcon size={18} />, label: t("sidebar.newChat.createBot"), run: onNewBot }] : []),
    { key: "group", icon: <CreateWorkspaceIcon size={18} />, label: t("sidebar.newChat.createGroup"), run: onNewGroup },
  ];
  const count = actions.length + bots.length;
  const selected = cursor < actions.length ? cursor : bots.length ? Math.min(cursor, count - 1) : -1;
  const rowLabel = showThreads ? t("sidebar.newChat.start") : t("sidebar.newChat.open");

  const start = (bot: Bot) => {
    if (showThreads) dispatch({ type: "newTask", botId: bot.id });
    else openBot(dispatch, bot, false);
    onClose();
  };
  const activate = (index: number) => {
    if (index < actions.length) actions[index]?.run();
    else {
      const bot = bots[index - actions.length];
      if (bot) start(bot);
    }
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    // Enter and Escape that pick or cancel an input-method candidate belong to the IME, not to this list or the panel.
    if (imeComposing(event.nativeEvent)) { event.stopPropagation(); return; }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setCursor(selected < 0 ? 0 : (selected + 1) % count);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setCursor(selected < 0 ? actions.length - 1 : (selected - 1 + count) % count);
    } else if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
      event.preventDefault();
      if (selected >= 0) activate(selected);
    }
  };

  return (
    <Layer modal>
    <div
      data-new-chat-backdrop=""
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[6px] sm:p-8 [:root[data-skin=midnight]_&]:bg-black/60"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div
        ref={rootRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("sidebar.newChat.title")}
        data-look="dialog"
        data-new-chat-panel=""
        data-native-view-overlay=""
        onKeyDown={onKeyDown}
        style={style}
        className="popover-surface flex max-h-[min(560px,80vh)] w-full max-w-[430px] animate-panel-in flex-col overflow-hidden rounded-[22px] bg-composer shadow-[0_24px_70px_-14px_rgba(20,18,15,0.24),0_2px_10px_rgba(20,18,15,0.06)] ring-[0.5px] ring-ink/10 outline-none"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 px-5 pb-2.5 pt-4">
          <h2 className="text-[16px] font-semibold leading-6 tracking-[-0.01em] text-ink">
            {t("sidebar.newChat.title")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            title={t("common.close")}
            className="flex size-7 shrink-0 items-center justify-center rounded-full text-ink-tertiary outline-none transition-colors hover:bg-ink/[0.06] hover:text-ink focus-visible:bg-ink/[0.06]"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        <div className="shrink-0 px-4 pb-3">
          <div className="flex h-10 items-center gap-2 rounded-xl bg-ink/[0.045] px-3 ring-1 ring-inset ring-ink/[0.06] transition-[background-color,box-shadow] focus-within:bg-composer focus-within:shadow-(--shadow-float) focus-within:ring-ink/20">
            <Search size={15} className="shrink-0 text-ink-tertiary" aria-hidden="true" />
            <label htmlFor="new-chat-to" className="shrink-0 text-[13px] font-medium text-ink-tertiary">
              {t("sidebar.newChat.to")}
            </label>
            <input
              ref={inputRef}
              id="new-chat-to"
              autoFocus
              dir="auto"
              value={query}
              onChange={(event) => { setQuery(event.target.value); setCursor(actions.length); }}
              placeholder={t("sidebar.newChat.placeholder")}
              aria-label={t("sidebar.newChat.placeholder")}
              aria-controls="new-chat-bots"
              autoComplete="off"
              spellCheck={false}
              className="h-7 min-w-0 flex-1 bg-transparent text-[14px] text-ink placeholder:text-ink-tertiary focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setCursor(actions.length);
                  inputRef.current?.focus();
                }}
                aria-label={t("sidebar.searchClose")}
                className="flex size-6 shrink-0 items-center justify-center rounded-full text-ink-tertiary transition-colors hover:bg-ink/[0.06] hover:text-ink"
              >
                <X size={13} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div className={cn("grid shrink-0 gap-2 px-4 pb-3", actions.length > 1 ? "grid-cols-2" : "grid-cols-1")}>
          {actions.map((action, index) => {
            const active = index === selected;
            return (
              <button
                key={action.key}
                type="button"
                ref={active ? selectedRef : undefined}
                onClick={action.run}
                onMouseMove={() => setCursor(index)}
                className={cn(
                  "group flex h-10 items-center gap-2.5 rounded-xl px-3 text-start text-[13px] font-medium text-ink outline-none transition-all duration-150 focus-visible:outline-2 focus-visible:outline-focus",
                  active
                    ? "bg-ink/[0.08] ring-1 ring-inset ring-ink/15"
                    : "bg-ink/[0.04] hover:bg-ink/[0.07]",
                )}
              >
                <span aria-hidden="true" className="flex shrink-0 items-center justify-center text-ink-secondary transition-colors group-hover:text-ink">
                  {action.icon}
                </span>
                <span className="min-w-0 truncate">{action.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex shrink-0 items-center justify-between border-t border-hairline/25 px-5 pb-1 pt-2.5 text-[11.5px] font-medium text-ink-tertiary">
          <span>{t("sidebar.section.myBots")}</span>
          {bots.length > 0 && <span className="tabular-nums">{bots.length}</span>}
        </div>

        <div
          id="new-chat-bots"
          role="list"
          className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-2.5 pt-1"
        >
          {state.bots.every((bot) => bot.hidden) ? (
            <div className="px-3 py-8 text-center text-[13px] text-ink-secondary">{t("sidebar.newChannel.emptyHint")}</div>
          ) : bots.length === 0 ? (
            <div className="px-3 py-8 text-center text-[13px] text-ink-secondary">{t("sidebar.newChat.noMatch", { query: query.trim() })}</div>
          ) : bots.map((bot, i) => {
            const index = actions.length + i;
            const active = index === selected;
            const subtext = newChatSubtext(bot);
            return (
              <div role="listitem" key={bot.id}>
                <button
                  type="button"
                  ref={active ? selectedRef : undefined}
                  onClick={() => start(bot)}
                  // mousemove, not mouseenter: a list scrolling under a resting pointer must not steal the keyboard
                  // selection.
                  onMouseMove={() => setCursor(index)}
                  aria-label={`${bot.name}${subtext ? `, ${subtext}` : ""}. ${rowLabel}`}
                  title={subtext || undefined}
                  className={cn(
                    "flex h-12 w-full items-center gap-3 rounded-xl px-3 text-start text-[14px] text-ink outline-none transition-colors duration-100 focus-visible:bg-ink/[0.06]",
                    active ? "bg-ink/[0.06]" : "hover:bg-ink/[0.035]",
                  )}
                >
                  <BotAvatar bot={bot} state="happy" size={30} animated={false} />
                  <span dir="auto" className="min-w-0 flex-1 truncate font-medium text-ink">{bot.name}</span>
                  {bot.chiefOfStaff && (
                    <span className="shrink-0 rounded-full bg-ink/[0.055] px-2 py-0.5 text-[11px] font-medium text-ink-secondary">
                      {t("permissions.chief.title")}
                    </span>
                  )}
                  {active && <CornerDownLeft size={14} className="shrink-0 text-ink-tertiary" aria-hidden="true" />}
                </button>
              </div>
            );
          })}
        </div>

        <div className="flex shrink-0 items-center justify-between border-t border-hairline/25 px-5 py-2 text-[11.5px] text-ink-tertiary">
          <span>↑↓ · ↵ {rowLabel}</span>
          <kbd className="rounded-md bg-ink/[0.05] px-1.5 py-0.5 font-sans text-[10.5px] font-medium text-ink-tertiary">ESC</kbd>
        </div>
      </div>
    </div>
    </Layer>
  );
}
