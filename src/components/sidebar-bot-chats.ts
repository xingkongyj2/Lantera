import { useEffect, useState, type Dispatch } from "react";
import { intlLocale, t } from "@/lib/i18n";
import { roomThreadAttention, roomThreadWorking } from "@/lib/room-threads";
import { api, currentTaskBot, visibleMessages, type Action, type AppState, type Bot, type Group, type GroupTask, type Message, type Task } from "@/state/store";
import { isArchived, isWorking, stampClock, threadRecency, threadUpdatedLabel } from "./SidebarThreadRow";

export type BotChatTask = Task & {
  queued?: boolean;
};

export interface BotChatGroups {
  open: BotChatTask[];
  ended: BotChatTask[];
  archived: BotChatTask[];
  totalOpen: number;
}

export interface GroupChatGroups {
  open: GroupTask[];
  archived: GroupTask[];
  totalOpen: number;
}

const UNTITLED_TITLES = new Set(["", "New thread", "New task"]);
const PREVIEW_LIMIT = 8;
const MAX_PREVIEW_CACHE = 200;

const chatRecency = (task: { lastThreadOrderAt?: number; updatedAt?: number; createdAt?: number }): number =>
  Math.max(task.lastThreadOrderAt ?? 0, task.updatedAt ?? 0, task.createdAt ?? 0);

function sortChatsRecentFirst<T extends { pinned?: boolean; lastThreadOrderAt?: number; updatedAt?: number; createdAt?: number }>(
  tasks: readonly T[],
): T[] {
  return [...tasks].sort(
    (a, b) =>
      Number(b.pinned === true) - Number(a.pinned === true) ||
      chatRecency(b) - chatRecency(a),
  );
}

type MessagesPage = { messages?: Message[]; activeLeafId?: string | null };
const previewCache = new Map<string, Message[]>();
const previewPending = new Set<string>();

const previewKey = (task: { threadId: string; updatedAt?: number; createdAt?: number }) =>
  `${task.threadId}@${threadRecency(task)}`;

const isRealChatMessage = (message: Pick<Message, "helperIntro" | "helperFollowup">): boolean =>
  !message.helperIntro && !message.helperFollowup;

export function hasConversationContent(
  task: Pick<Task, "threadId" | "title" | "createdAt" | "updatedAt" | "lastThreadOrderAt" | "busy" | "activity" | "unread" | "archivedAt" | "pinned"> & {
    closedBy?: unknown;
    waitingForTeammates?: boolean;
    queued?: boolean;
  },
  loaded?: { isCurrent: boolean; messagesLength: number; loading?: boolean },
  ignoreTitle = false,
): boolean {
  if (task.lastThreadOrderAt !== undefined) return true;
  if (
    isWorking(task) ||
    task.activity === "waiting-on-you" ||
    task.waitingForTeammates === true ||
    task.unread === true ||
    task.queued === true
  ) {
    return true;
  }
  if (task.closedBy || isArchived(task) || task.pinned === true) return true;
  const hasCustomTitle = !ignoreTitle && !UNTITLED_TITLES.has(task.title.trim());
  if (hasCustomTitle) return true;
  if (loaded?.isCurrent) {
    return loaded.loading
      ? loaded.messagesLength > 0 || (task.updatedAt !== undefined && task.updatedAt > task.createdAt)
      : loaded.messagesLength > 0;
  }
  return false;
}

export function botChatGroups(
  bot: Bot,
  pendingQueued: AppState["pendingQueued"],
): BotChatGroups {
  const currentMessages = visibleMessages(bot).filter(isRealChatMessage);
  const raw = bot.tasks?.length
    ? bot.tasks
    : [{ threadId: bot.threadId, title: t("task.newShort"), createdAt: 0, busy: bot.busy, activity: bot.activity } as Task];
  const hasSyntheticOnly = !bot.tasks?.length;
  const tasks: BotChatTask[] = raw
    .filter((task) => !task.routineRunId)
    .map((task) => {
      const thread = currentTaskBot(bot, task.threadId);
      return {
        ...task,
        busy: thread.busy,
        activity: thread.activity,
        waitingForTeammates: thread.waitingForTeammates,
        turnStartedAt: thread.turnStartedAt ?? undefined,
        queued: Boolean(pendingQueued[task.threadId]?.length),
      };
    })
    .filter((task) =>
      hasConversationContent(
        task,
        {
          isCurrent: task.threadId === bot.threadId,
          loading: Boolean(bot.awaitingThreadSnapshot || bot.switchingTo),
          messagesLength: currentMessages.length,
        },
        hasSyntheticOnly,
      ),
    );
  const activeId = bot.switchingTo ?? bot.threadId;
  const keepInOpen = (task: BotChatTask) => task.threadId === activeId || !isArchived(task);
  const open = sortChatsRecentFirst(tasks.filter(keepInOpen));
  const archived = sortChatsRecentFirst(tasks.filter((task) => !keepInOpen(task)));
  return { open, ended: [], archived, totalOpen: open.length };
}

export function groupChatGroups(group: Group, bots: readonly Bot[]): GroupChatGroups {
  const hasRealTasks = Boolean(group.tasks?.length);
  const rawTasks: GroupTask[] = hasRealTasks
    ? group.tasks!
    : [{ threadId: group.threadId, title: group.name, createdAt: group.createdAt ?? 0 }];
  const visibleTasks = rawTasks.filter((task) => {
    const { waiting, unread } = roomThreadAttention(group, task, bots);
    const activeEmpty = task.threadId === group.threadId && group.messages.length === 0;
    return hasConversationContent(
      {
        ...task,
        busy: roomThreadWorking(group, task.threadId),
        activity: waiting ? "waiting-on-you" : undefined,
        unread: activeEmpty ? Boolean(task.unread) : unread,
      },
      {
        isCurrent: task.threadId === group.threadId,
        messagesLength: group.messages.filter(isRealChatMessage).length,
      },
      !hasRealTasks,
    );
  });
  const keepInOpen = (task: GroupTask) => task.threadId === group.threadId || !isArchived(task);
  const open = sortChatsRecentFirst(visibleTasks.filter(keepInOpen));
  const archived = sortChatsRecentFirst(visibleTasks.filter((task) => !keepInOpen(task)));
  return { open, archived, totalOpen: open.length };
}

export function selectBotDefaultChat(
  dispatch: Dispatch<Action>,
  bot: Bot,
  pendingQueued: AppState["pendingQueued"],
  drafting = false,
): void {
  const firstChat = botChatGroups(bot, pendingQueued).open[0];
  dispatch({ type: "select", id: bot.id });
  const activeId = !drafting ? (bot.switchingTo ?? bot.threadId) : "";
  if (firstChat && firstChat.threadId !== activeId) {
    dispatch({ type: "switchTask", botId: bot.id, threadId: firstChat.threadId });
  }
}

export function selectGroupDefaultChat(
  dispatch: Dispatch<Action>,
  group: Group,
  bots: readonly Bot[],
): void {
  const firstChat = groupChatGroups(group, bots).open[0];
  dispatch({ type: "select", id: group.id });
  if (firstChat && firstChat.threadId !== group.threadId) {
    dispatch({ type: "switchGroupTask", groupId: group.id, threadId: firstChat.threadId });
  }
}

export function openBotChatCount(
  bot: Pick<Bot, "tasks" | "threadId" | "mainThreadId" | "messages" | "activeLeafId" | "awaitingThreadSnapshot" | "switchingTo" | "busy" | "activity" | "unread">,
): number {
  const currentMessages = visibleMessages(bot).filter(isRealChatMessage);
  const raw = bot.tasks?.filter((task) => !task.routineRunId) ?? [];
  if (raw.length === 0) {
    return currentMessages.length > 0 || bot.busy || bot.activity === "working" || bot.activity === "waiting-on-you" || bot.unread
      ? 1
      : 0;
  }
  return raw.filter(
    (task) =>
      !isArchived(task) &&
      hasConversationContent(task, {
        isCurrent: task.threadId === bot.threadId,
        loading: Boolean(bot.awaitingThreadSnapshot || bot.switchingTo),
        messagesLength: currentMessages.length,
      }),
  ).length;
}

export function shortChatTime(at: number, now: number): string {
  if (!Number.isFinite(at) || at <= 0) return "";
  if (stampClock(at, now) !== undefined) return threadUpdatedLabel(at, now);
  return new Date(at).toLocaleDateString(intlLocale(), { month: "numeric", day: "numeric" });
}

export function useBotChatPreviews(
  bot: Bot,
  threads: readonly Pick<Task, "threadId" | "updatedAt" | "createdAt">[],
): (threadId: string) => Message[] | undefined {
  const [, bump] = useState(0);
  const missing = threads
    .filter((task) => task.threadId !== bot.threadId)
    .map(previewKey)
    .filter((key) => !previewCache.has(key) && !previewPending.has(key))
    .join(",");

  useEffect(() => {
    if (!missing) return;
    for (const key of missing.split(",")) {
      previewPending.add(key);
      const threadId = key.slice(0, key.lastIndexOf("@"));
      void api<MessagesPage>(`/api/threads/${encodeURIComponent(threadId)}/messages?limit=${PREVIEW_LIMIT}`, { background: true })
        .then((page) => {
          previewCache.set(key, visibleMessages({ messages: page.messages ?? [], activeLeafId: page.activeLeafId ?? undefined }));
          if (previewCache.size > MAX_PREVIEW_CACHE) previewCache.delete(previewCache.keys().next().value!);
          bump((n) => n + 1);
        })
        .catch(() => {})
        .finally(() => previewPending.delete(key));
    }
  }, [missing]);

  const currentMessages = visibleMessages(bot);
  const keyById = new Map(threads.map((task) => [task.threadId, previewKey(task)]));
  return (threadId) => (threadId === bot.threadId ? currentMessages : previewCache.get(keyById.get(threadId) ?? ""));
}
