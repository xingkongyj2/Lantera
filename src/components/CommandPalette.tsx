import { t } from "@/lib/i18n";
import { memo, useEffect, useRef, useState } from "react";
import { CornerDownLeft, Loader2, MessageSquare, Search, X } from "lucide-react";
import { BotAvatar } from "./Avatar";
import { WorkspaceAvatar } from "./WorkspaceAvatar";
import { closeInbox } from "@/state/inbox";
import { api, currentTaskBot, openBot, openBotThread, openRoomThread, visibleMessages, type Bot } from "@/state/store";
import { useBotsApartFromTurns, useGroupsApartFromTurns, type BotApartFromTurns, type GroupApartFromTurns } from "@/state/apart-from-turns";
import { useStoreRef } from "@/state/store-ref";
import { useActiveLocale } from "@/lib/use-active-locale";
import { rankByName } from "@/lib/palette-rank";
import { roomThreadAttention, roomThreadWorking } from "@/lib/room-threads";
import { useShowThreads } from "@/lib/thread-preferences";
import { cn } from "@/lib/cn";
import type { SearchHit } from "@/lib/search-hit";
import { landOnSearchHit } from "@/lib/focus-message";
import { imeComposing } from "@/lib/send-key";
import { localizedTaskTitle } from "@/lib/task-title";
import { hasConversationContent, realChatMessageCount, shortChatTime } from "./sidebar-bot-chats";
import { Layer } from "./Layer";

type SearchTab = "all" | "bots" | "threads" | "rooms" | "messages";

interface ThreadHit {
  kind: "bot" | "room";
  ownerId: string;
  ownerName: string;
  bot?: Bot;
  members?: readonly Bot[];
  threadId: string;
  title: string;
  updatedAt: number;
}

type PaletteEntry =
  | { kind: "bot"; bot: BotApartFromTurns }
  | { kind: "thread"; thread: ThreadHit }
  | { kind: "room"; group: GroupApartFromTurns }
  | { kind: "message"; hit: SearchHit };

const OPEN_EVENT = "omb:open-command-palette";

export function openCommandPalette() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

function HighlightText({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>;
  const index = text.toLowerCase().indexOf(query);
  if (index === -1) return <>{text}</>;
  return (
    <>
      {text.slice(0, index)}
      <mark className="rounded-sm bg-accent/20 px-0.5 text-ink">{text.slice(index, index + query.length)}</mark>
      {text.slice(index + query.length)}
    </>
  );
}

export const CommandPalette = memo(function CommandPalette({ onOpenChange }: { onOpenChange?: (open: boolean) => void }) {
  const store = useStoreRef(), dispatch = store.dispatch, allBots = useBotsApartFromTurns(), groups = useGroupsApartFromTurns();
  useActiveLocale();
  const showThreads = useShowThreads();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<SearchTab>("all");
  const [messageHits, setMessageHits] = useState<SearchHit[]>([]);
  const [searchingMessages, setSearchingMessages] = useState(false);
  const [cursor, setCursor] = useState(0);
  const selectedRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setTab("all");
    setMessageHits([]);
    setSearchingMessages(false);
    setCursor(0);
  }, [open]);

  useEffect(() => {
    onOpenChange?.(open);
  }, [onOpenChange, open]);

  const q = query.trim().toLowerCase();

  useEffect(() => {
    if (!open || !q) {
      setMessageHits([]);
      setSearchingMessages(false);
      return;
    }
    setMessageHits([]);
    setSearchingMessages(true);
    let alive = true;
    const timer = setTimeout(() => {
      api(`/api/search?q=${encodeURIComponent(q)}&limit=20`)
        .then((result: { hits?: SearchHit[] }) => {
          if (!alive) return;
          setMessageHits(result.hits ?? []);
          setSearchingMessages(false);
        })
        .catch(() => {
          if (!alive) return;
          setMessageHits([]);
          setSearchingMessages(false);
        });
    }, 150);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [open, q]);

  useEffect(() => setCursor(0), [q, tab]);

  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: "nearest" });
  }, [cursor, messageHits, tab]);

  if (!open) return null;

  const now = Date.now();
  const stateSnapshot = store.state();
  const botById = new Map(stateSnapshot.bots.map((candidate) => [candidate.id, candidate]));
  const groupById = new Map(stateSnapshot.groups.map((candidate) => [candidate.id, candidate]));
  const groupMembers = (memberIds?: readonly string[]): Bot[] =>
    (memberIds ?? []).map((id) => botById.get(id)).filter((member): member is Bot => Boolean(member));
  const bots = rankByName(allBots.filter((b) => !b.hidden), q);
  const rooms = rankByName(groups, q);

  const threadHits: ThreadHit[] = [];
  for (const bot of stateSnapshot.bots) {
    if (bot.hidden) continue;
    const currentMessages = visibleMessages(bot);
    for (const task of bot.tasks ?? []) {
      if (task.archivedAt || task.routineRunId) continue;
      const thread = currentTaskBot(bot, task.threadId);
      if (
        !hasConversationContent(
          {
            ...task,
            busy: thread.busy,
            activity: thread.activity,
            waitingForTeammates: thread.waitingForTeammates,
            queued: Boolean(stateSnapshot.pendingQueued[task.threadId]?.length),
          },
          {
            isCurrent: task.threadId === bot.threadId,
            loading: Boolean(bot.awaitingThreadSnapshot || bot.switchingTo),
            messagesLength: task.threadId === bot.threadId ? realChatMessageCount(currentMessages, task.createdAt) : 0,
          },
        )
      ) {
        continue;
      }
      const title = localizedTaskTitle(task.title || t("task.newShort"));
      if (q && !title.toLowerCase().includes(q) && !bot.name.toLowerCase().includes(q)) continue;
      threadHits.push({
        kind: "bot",
        ownerId: bot.id,
        ownerName: bot.name,
        bot,
        threadId: task.threadId,
        title,
        updatedAt: task.updatedAt ?? task.createdAt ?? 0,
      });
    }
  }
  for (const group of stateSnapshot.groups) {
    const groupMessages = group.messages ?? [];
    const realMessages = groupMessages.filter((m) => !m.helperIntro && !m.helperFollowup).length;
    for (const task of group.tasks ?? []) {
      if (task.archivedAt) continue;
      const { waiting, unread } = roomThreadAttention(group, task, stateSnapshot.bots);
      const activeEmpty = task.threadId === group.threadId && groupMessages.length === 0;
      if (
        !hasConversationContent(
          {
            ...task,
            busy: roomThreadWorking(group, task.threadId),
            activity: waiting ? "waiting-on-you" : undefined,
            unread: activeEmpty ? Boolean(task.unread) : unread,
          },
          {
            isCurrent: task.threadId === group.threadId,
            messagesLength: realMessages,
          },
        )
      ) {
        continue;
      }
      const title = localizedTaskTitle(task.title || t("task.newShort"));
      if (q && !title.toLowerCase().includes(q) && !group.name.toLowerCase().includes(q)) continue;
      threadHits.push({
        kind: "room",
        ownerId: group.id,
        ownerName: group.name,
        members: groupMembers(group.memberIds),
        threadId: task.threadId,
        title,
        updatedAt: task.updatedAt ?? task.createdAt ?? 0,
      });
    }
  }
  threadHits.sort((a, b) => b.updatedAt - a.updatedAt);
  const visibleThreads = q ? threadHits.slice(0, 18) : threadHits.slice(0, 8);

  const shownBots = tab === "all" || tab === "bots" ? bots : [];
  const shownThreads = tab === "all" || tab === "threads" ? visibleThreads : [];
  const shownRooms = tab === "all" || tab === "rooms" ? rooms : [];
  const shownMessages = q && (tab === "all" || tab === "messages") ? messageHits : [];

  const entries: PaletteEntry[] = [
    ...shownBots.map((bot): PaletteEntry => ({ kind: "bot", bot })),
    ...shownThreads.map((thread): PaletteEntry => ({ kind: "thread", thread })),
    ...shownRooms.map((group): PaletteEntry => ({ kind: "room", group })),
    ...shownMessages.map((hit): PaletteEntry => ({ kind: "message", hit })),
  ];
  const selected = entries.length ? Math.min(cursor, entries.length - 1) : 0;

  const activate = async (entry: PaletteEntry) => {
    if (entry.kind === "message") {
      const hit = entry.hit;
      try {
        await landOnSearchHit(hit, store.state(), dispatch, showThreads);
      } catch (error) {
        dispatch({ type: "error", message: error instanceof Error ? error.message : String(error) });
      }
    } else if (entry.kind === "thread") {
      if (entry.thread.kind === "bot") {
        const bot = store.state().bots.find((candidate) => candidate.id === entry.thread.ownerId);
        if (bot) openBotThread(dispatch, bot, entry.thread.threadId, showThreads);
      } else {
        openRoomThread(dispatch, { groupId: entry.thread.ownerId, threadId: entry.thread.threadId }, store.state().groups);
      }
    } else if (entry.kind === "bot") {
      const bot = store.state().bots.find((candidate) => candidate.id === entry.bot.id);
      if (bot) openBot(dispatch, bot, showThreads);
    } else {
      dispatch({ type: "select", id: entry.group.id });
    }
    closeInbox();
    setOpen(false);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (imeComposing(e.nativeEvent)) { e.stopPropagation(); return; }
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setCursor(entries.length ? (selected + 1) % entries.length : 0);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setCursor(entries.length ? (selected - 1 + entries.length) % entries.length : 0);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const entry = entries[selected];
      if (entry) void activate(entry);
    }
  };

  const threadOffset = shownBots.length;
  const roomOffset = threadOffset + shownThreads.length;
  const messageOffset = roomOffset + shownRooms.length;

  const tabs: Array<{ id: SearchTab; label: string; count: number }> = [
    { id: "all", label: t("palette.all"), count: bots.length + visibleThreads.length + rooms.length + (q ? messageHits.length : 0) },
    { id: "bots", label: t("palette.bots"), count: bots.length },
    { id: "threads", label: t("palette.threads"), count: visibleThreads.length },
    ...(rooms.length > 0 ? [{ id: "rooms" as const, label: t("palette.groups"), count: rooms.length }] : []),
    ...(q ? [{ id: "messages" as const, label: t("palette.messages"), count: messageHits.length }] : []),
  ];

  const row = (key: string, index: number, onPick: () => void, children: React.ReactNode, twoLine = false) => {
    const active = index === selected;
    return (
      <button
        key={key}
        type="button"
        ref={active ? selectedRef : undefined}
        onClick={onPick}
        // mousemove, not mouseenter: rows shifting under a resting pointer must not steal the keyboard selection.
        onMouseMove={() => setCursor(index)}
        className={cn(
          "group flex min-h-11 w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors duration-100",
          twoLine && "flex-col items-stretch gap-1",
          active ? "bg-ink/[0.06]" : "hover:bg-ink/[0.035]",
        )}
      >
        {children}
      </button>
    );
  };

  return (
    <Layer modal>
    <div
      data-search-backdrop=""
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-5 backdrop-blur-[6px] sm:p-10 [:root[data-skin=midnight]_&]:bg-black/60"
      onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}
      onKeyDown={onKeyDown}
    >
      <div
        role="dialog"
        data-look="dialog"
        data-search-modal=""
        aria-modal="true"
        aria-label={t("palette.label")}
        className="popover-surface flex h-[min(640px,80vh)] w-full max-w-[760px] flex-col overflow-hidden rounded-[22px] bg-composer shadow-[0_24px_70px_-14px_rgba(20,18,15,0.24),0_2px_10px_rgba(20,18,15,0.06)] ring-[0.5px] ring-ink/10"
      >
        <div className="flex items-center gap-3.5 border-b border-hairline/35 px-6 py-4">
          <Search size={20} className="shrink-0 text-ink-tertiary" aria-hidden="true" />
          <input
            ref={inputRef}
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={t("commandPalette.searchLabel")}
            placeholder={t("commandPalette.searchPlaceholder")}
            className="min-w-0 flex-1 bg-transparent text-[17px] leading-6 text-ink placeholder:text-ink-tertiary focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
              aria-label={t("sidebar.searchClose")}
              className="flex size-7 shrink-0 items-center justify-center rounded-full text-ink-tertiary hover:bg-ink/[0.06] hover:text-ink"
            >
              <X size={15} aria-hidden="true" />
            </button>
          )}
          <kbd className="shrink-0 rounded-lg bg-ink/[0.05] px-2 py-1 text-[11px] font-medium text-ink-tertiary">
            ESC
          </kbd>
        </div>

        <div data-search-tabs="" className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-hairline/25 px-5 py-2.5">
          {tabs.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={cn(
                  "flex h-7 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium transition-colors",
                  active
                    ? "bg-ink text-app"
                    : "bg-ink/[0.045] text-ink-secondary hover:bg-ink/[0.08] hover:text-ink",
                )}
              >
                <span>{item.label}</span>
                <span className={cn("text-[11px] tabular-nums", active ? "text-app/75" : "text-ink-tertiary")}>
                  {item.count}
                </span>
              </button>
            );
          })}
          {searchingMessages && (
            <span className="ms-auto flex items-center gap-1.5 text-[12px] text-ink-tertiary">
              <Loader2 size={13} className="animate-spin" aria-hidden="true" />
              {t("palette.searching")}
            </span>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
          {entries.length === 0 && !searchingMessages && (
            <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-2 px-6 text-center">
              <Search size={28} className="text-ink-tertiary/45" aria-hidden="true" />
              <p className="text-[14px] text-ink-secondary">
                {q ? t("sidebar.noMatch", { query }) : t("palette.empty")}
              </p>
            </div>
          )}

          {shownBots.length > 0 && (
            <div className="mb-3">
              <div className="px-3.5 pb-1.5 pt-1 text-[12px] font-medium text-ink-tertiary">
                {t("palette.bots")}
              </div>
              <div className="flex flex-col gap-0.5">
                {shownBots.map((bot, i) =>
                  row(
                    `bot:${bot.id}`,
                    i,
                    () => void activate({ kind: "bot", bot }),
                    <>
                      <BotAvatar bot={bot} state="happy" size={28} animated={false} />
                      <div className="flex min-w-0 flex-1 items-baseline gap-2">
                        <span className="truncate text-[14px] font-medium text-ink">
                          <HighlightText text={bot.name} query={q} />
                        </span>
                        {bot.title && (
                          <span className="min-w-0 truncate text-[12.5px] text-ink-tertiary">{bot.title}</span>
                        )}
                      </div>
                      {i === selected && <CornerDownLeft size={14} className="shrink-0 text-ink-tertiary" aria-hidden="true" />}
                    </>,
                  ),
                )}
              </div>
            </div>
          )}

          {shownThreads.length > 0 && (
            <div className="mb-3">
              <div className="px-3.5 pb-1.5 pt-1 text-[12px] font-medium text-ink-tertiary">
                {t("palette.threads")}
              </div>
              <div className="flex flex-col gap-0.5">
                {shownThreads.map((thread, i) => {
                  const index = threadOffset + i;
                  const stamp = shortChatTime(thread.updatedAt, now);
                  return row(
                    `thread:${thread.kind}:${thread.ownerId}:${thread.threadId}`,
                    index,
                    () => void activate({ kind: "thread", thread }),
                    <>
                      {thread.bot ? (
                        <BotAvatar bot={thread.bot} state="idle" size={24} animated={false} />
                      ) : (
                        <WorkspaceAvatar members={thread.members ?? []} size="compact" />
                      )}
                      <div className="flex min-w-0 flex-1 items-baseline gap-2">
                        <span className="truncate text-[14px] text-ink">
                          <HighlightText text={thread.title} query={q} />
                        </span>
                        <span className="shrink-0 text-[12px] text-ink-tertiary">{thread.ownerName}</span>
                      </div>
                      {stamp && <span className="shrink-0 text-[11.5px] tabular-nums text-ink-tertiary">{stamp}</span>}
                    </>,
                  );
                })}
              </div>
            </div>
          )}

          {shownRooms.length > 0 && (
            <div className="mb-3">
              <div className="px-3.5 pb-1.5 pt-1 text-[12px] font-medium text-ink-tertiary">
                {t("palette.groups")}
              </div>
              <div className="flex flex-col gap-0.5">
                {shownRooms.map((group, i) => {
                  const index = roomOffset + i;
                  return row(
                    `room:${group.id}`,
                    index,
                    () => void activate({ kind: "room", group }),
                    <>
                      <WorkspaceAvatar members={groupMembers(group.memberIds)} size="sm" />
                      <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-ink">
                        <HighlightText text={group.name} query={q} />
                      </span>
                      {index === selected && <CornerDownLeft size={14} className="shrink-0 text-ink-tertiary" aria-hidden="true" />}
                    </>,
                  );
                })}
              </div>
            </div>
          )}

          {shownMessages.length > 0 && (
            <div className="mb-3">
              <div className="px-3.5 pb-1.5 pt-1 text-[12px] font-medium text-ink-tertiary">
                {t("palette.messages")}
              </div>
              <div className="flex flex-col gap-0.5">
                {shownMessages.map((hit, i) => {
                  const before = hit.snippet.slice(0, hit.matchStart);
                  const match = hit.snippet.slice(hit.matchStart, hit.matchStart + hit.matchLength);
                  const after = hit.snippet.slice(hit.matchStart + hit.matchLength);
                  const hitBot = hit.botId ? botById.get(hit.botId) : undefined;
                  const hitGroup = hit.groupId ? groupById.get(hit.groupId) : undefined;
                  return row(
                    `msg:${hit.threadId}:${hit.messageId}`,
                    messageOffset + i,
                    () => void activate({ kind: "message", hit }),
                    <>
                      <span className="flex items-center gap-2 truncate text-[13px] font-medium text-ink">
                        {hitBot ? (
                          <BotAvatar bot={hitBot} state="idle" size={18} animated={false} />
                        ) : hitGroup ? (
                          <WorkspaceAvatar members={groupMembers(hitGroup.memberIds)} size="xs" />
                        ) : (
                          <MessageSquare size={13} className="shrink-0 text-ink-tertiary" aria-hidden="true" />
                        )}
                        <span>{hit.name}</span>
                        {hit.task ? <span className="font-normal text-ink-tertiary">· {localizedTaskTitle(hit.task)}</span> : null}
                      </span>
                      <span className="line-clamp-2 text-[13px] leading-5 text-ink-secondary">
                        {before}<mark className="rounded-sm bg-accent/20 px-0.5 text-ink">{match}</mark>{after}
                      </span>
                    </>,
                    true,
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-between border-t border-hairline/25 px-6 py-2.5 text-[11.5px] text-ink-tertiary">
          <span>{t("palette.resultsCount", { count: entries.length })}</span>
          <span>{t("palette.navHint")}</span>
        </div>
      </div>
    </div>
    </Layer>
  );
});
