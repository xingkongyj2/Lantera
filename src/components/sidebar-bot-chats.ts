import { useEffect, useState } from "react";
import { intlLocale, t } from "@/lib/i18n";
import { api, currentTaskBot, visibleMessages, type AppState, type Bot, type Message, type Task } from "@/state/store";
import { isArchived, mainThreadFirst, orderedThreadList, stampClock, threadRecency, threadUpdatedLabel } from "./SidebarThreadRow";

export type BotChatTask = Task & {
  queued?: boolean;
};

export interface BotChatGroups {
  open: BotChatTask[];
  ended: BotChatTask[];
  archived: BotChatTask[];
  totalOpen: number;
}

const PREVIEW_LIMIT = 8;
const MAX_PREVIEW_CACHE = 200;

type MessagesPage = { messages?: Message[]; activeLeafId?: string | null };
const previewCache = new Map<string, Message[]>();
const previewPending = new Set<string>();

const previewKey = (task: { threadId: string; updatedAt?: number; createdAt?: number }) =>
  `${task.threadId}@${threadRecency(task)}`;

export function botChatGroups(
  bot: Bot,
  pendingQueued: AppState["pendingQueued"],
): BotChatGroups {
  const raw = bot.tasks?.length
    ? bot.tasks
    : [{ threadId: bot.threadId, title: t("task.newShort"), createdAt: 0, busy: bot.busy, activity: bot.activity } as Task];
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
    });
  const activeId = bot.switchingTo ?? bot.threadId;
  const keepOpen = (task: BotChatTask) => task.threadId === activeId || task.threadId === bot.mainThreadId;
  const open = mainThreadFirst(
    orderedThreadList(tasks.filter((task) => keepOpen(task) || (!isArchived(task) && !task.closedBy))),
    bot.mainThreadId,
  );
  const ended = orderedThreadList(tasks.filter((task) => !keepOpen(task) && !isArchived(task) && Boolean(task.closedBy)));
  const archived = orderedThreadList(tasks.filter((task) => isArchived(task) && !keepOpen(task)));
  return { open, ended, archived, totalOpen: open.length };
}

export function openBotChatCount(bot: Pick<Bot, "tasks" | "threadId" | "mainThreadId">): number {
  const raw = bot.tasks?.filter((task) => !task.routineRunId) ?? [];
  if (raw.length === 0) return 1;
  const open = raw.filter((task) => task.threadId === bot.threadId || task.threadId === bot.mainThreadId || (!isArchived(task) && !task.closedBy));
  return Math.max(1, open.length);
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
