import { useContext, useMemo, useRef, useSyncExternalStore } from "react";

import { t } from "@/lib/i18n";
import { roomThreadAttention, roomThreadWorking } from "@/lib/room-threads";
import { closeInbox } from "@/state/inbox";
import { isNewChatThread } from "@/state/new-chat";
import {
  currentTaskBot,
  visibleMessages,
  type AppState,
  type Bot,
  type Group,
  type Message,
} from "@/state/store";
import { StoreContext, StoreSourceContext, type StoreActions } from "@/state/store-context";
import { BotAvatar } from "./Avatar";
import { isArchived } from "./SidebarThreadRow";
import { WorkspaceAvatar } from "./WorkspaceAvatar";
import { hasConversationContent, realChatMessageCount } from "./sidebar-bot-chats";

export const MAX_HOME_RECENT_TARGETS = 3;

export interface HomeRecentTarget {
  kind: "bot" | "room";
  id: string;
  name: string;
  lastUsedAt: number;
  order: number;
  bot?: Bot;
  members?: readonly Bot[];
}

type RecentStoreSlice = Pick<AppState, "bots" | "groups" | "pendingQueued">;

const NOOP_SUBSCRIBE = () => () => {};

const isRealMessage = (message: Pick<Message, "helperIntro" | "helperFollowup">): boolean =>
  !message.helperIntro && !message.helperFollowup;

const recencyOf = (task: { lastThreadOrderAt?: number; updatedAt?: number; createdAt?: number }): number =>
  Math.max(task.lastThreadOrderAt ?? 0, task.updatedAt ?? 0, task.createdAt ?? 0);

function botLastUsedAt(bot: Bot, pendingQueued: AppState["pendingQueued"]): number {
  const visible = visibleMessages(bot);
  const hasTasks = Boolean(bot.tasks?.length);
  const rawTasks = hasTasks
    ? bot.tasks!
    : [{ threadId: bot.threadId, title: "", createdAt: 0, busy: bot.busy, activity: bot.activity }];
  const currentTask = rawTasks.find((task) => task.threadId === bot.threadId);
  const currentRealCount = realChatMessageCount(visible, currentTask?.createdAt);
  let latest = currentRealCount > 0
    ? visible.filter(isRealMessage).reduce((max, message) => Math.max(max, message.at || 0), 0)
    : 0;

  for (const task of rawTasks) {
    if (task.routineRunId || isArchived(task) || isNewChatThread(task.threadId)) continue;
    const thread = currentTaskBot(bot, task.threadId);
    const queued = Boolean(pendingQueued[task.threadId]?.length);
    if (
      !hasConversationContent(
        {
          ...task,
          busy: thread.busy,
          activity: thread.activity,
          waitingForTeammates: thread.waitingForTeammates,
          queued,
        },
        {
          isCurrent: task.threadId === bot.threadId,
          loading: Boolean(bot.awaitingThreadSnapshot || bot.switchingTo),
          messagesLength: task.threadId === bot.threadId ? currentRealCount : 0,
        },
        !hasTasks,
      )
    ) {
      continue;
    }
    latest = Math.max(latest, recencyOf(task));
  }
  return latest;
}

function groupLastUsedAt(group: Group, bots: readonly Bot[]): number {
  const groupMessages = group.messages ?? [];
  const realMessages = groupMessages.filter(isRealMessage);
  let latest = realMessages.reduce((max, message) => Math.max(max, message.at || 0), 0);
  const hasRealTasks = Boolean(group.tasks?.length);
  const rawTasks = hasRealTasks
    ? group.tasks!
    : [{ threadId: group.threadId, title: group.name, createdAt: group.createdAt ?? 0 }];

  for (const task of rawTasks) {
    if (isArchived(task)) continue;
    const working = roomThreadWorking(group, task.threadId);
    const { waiting, unread } = roomThreadAttention(group, task, bots);
    const activeEmpty = task.threadId === group.threadId && groupMessages.length === 0;
    if (
      !hasConversationContent(
        {
          ...task,
          busy: working,
          activity: waiting ? "waiting-on-you" : undefined,
          unread: Boolean(activeEmpty ? task.unread : unread),
        },
        {
          isCurrent: task.threadId === group.threadId,
          messagesLength: realMessages.length,
        },
        !hasRealTasks,
      )
    ) {
      continue;
    }
    latest = Math.max(latest, recencyOf(task));
  }
  return latest;
}

export function collectHomeRecentTargets(
  state: RecentStoreSlice,
  options?: {
    excludeBotId?: string;
    limit?: number;
  },
): HomeRecentTarget[] {
  const excludeBotId = options?.excludeBotId;
  const limit = options?.limit ?? MAX_HOME_RECENT_TARGETS;
  const botById = new Map(state.bots.map((candidate) => [candidate.id, candidate]));
  const targets: HomeRecentTarget[] = [];
  let order = 0;

  for (const bot of state.bots) {
    if (bot.hidden) continue;
    if (excludeBotId && bot.id === excludeBotId) continue;
    targets.push({
      kind: "bot",
      id: bot.id,
      name: bot.name,
      lastUsedAt: botLastUsedAt(bot, state.pendingQueued),
      order: order++,
      bot,
    });
  }

  for (const group of state.groups) {
    if (group.dm) continue;
    const members = group.memberIds
      .map((id) => botById.get(id))
      .filter((member): member is Bot => Boolean(member));
    targets.push({
      kind: "room",
      id: group.id,
      name: group.name,
      lastUsedAt: groupLastUsedAt(group, state.bots),
      order: order++,
      members,
    });
  }

  targets.sort((a, b) => b.lastUsedAt - a.lastUsedAt || a.order - b.order);
  return targets.slice(0, limit);
}

function useOptionalRecentStore(): {
  slice: RecentStoreSlice | null;
  dispatch: StoreActions["dispatch"] | null;
} {
  const source = useContext(StoreSourceContext);
  const scoped = useContext(StoreContext);
  const cachedRef = useRef<RecentStoreSlice | null>(null);

  const readSlice = (): RecentStoreSlice | null => {
    const state = source ? source.getState() : scoped?.state ?? null;
    if (!state) return null;
    const prev = cachedRef.current;
    if (
      prev &&
      prev.bots === state.bots &&
      prev.groups === state.groups &&
      prev.pendingQueued === state.pendingQueued
    ) {
      return prev;
    }
    const next: RecentStoreSlice = {
      bots: state.bots,
      groups: state.groups,
      pendingQueued: state.pendingQueued,
    };
    cachedRef.current = next;
    return next;
  };

  const slice = useSyncExternalStore(
    source ? source.subscribe : NOOP_SUBSCRIBE,
    readSlice,
    readSlice,
  );
  return { slice, dispatch: source?.dispatch ?? scoped?.dispatch ?? null };
}

export function HomeRecentSessions({
  excludeBotId,
}: {
  excludeBotId?: string;
}) {
  const { slice, dispatch } = useOptionalRecentStore();

  const targets = useMemo(
    () => (slice ? collectHomeRecentTargets(slice, { excludeBotId }) : []),
    [slice, excludeBotId],
  );

  if (targets.length === 0) return null;

  const startNewChat = (target: HomeRecentTarget) => {
    if (!dispatch) return;
    closeInbox();
    if (target.kind === "bot") {
      dispatch({ type: "newTask", botId: target.id });
    } else {
      dispatch({ type: "select", id: target.id });
      dispatch({ type: "newGroupTask", groupId: target.id });
    }
  };

  return (
    <div
      data-home-recent=""
      role="list"
      aria-label={t("home.recent.title")}
      className="animate-fade-in mt-4 flex flex-wrap items-center justify-center gap-2 motion-reduce:animate-none"
    >
      {targets.map((target) => {
        const label = target.kind === "room"
          ? t("home.recent.newSpaceChatAria", { name: target.name })
          : t("home.recent.newBotChatAria", { name: target.name });

        return (
          <div key={`${target.kind}:${target.id}`} role="listitem">
            <button
              type="button"
              data-home-recent-target={target.id}
              data-home-recent-kind={target.kind}
              onClick={() => startNewChat(target)}
              title={label}
              aria-label={label}
              className="home-recent-pill group inline-flex h-8 max-w-[180px] cursor-pointer items-center gap-1.5 rounded-full ps-1.5 pe-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              <span className="relative flex size-5 shrink-0 items-center justify-center">
                {target.kind === "bot" && target.bot ? (
                  <BotAvatar
                    bot={target.bot}
                    state="idle"
                    size={20}
                    motion="none"
                    motionKey={0}
                    animated={false}
                  />
                ) : (
                  <WorkspaceAvatar members={target.members ?? []} size="xs" />
                )}
              </span>

              <span
                dir="auto"
                className="min-w-0 truncate text-[12.5px] font-medium leading-4 text-ink-secondary transition-colors duration-[120ms] group-hover:text-ink motion-reduce:transition-none"
              >
                {target.name}
              </span>
            </button>
          </div>
        );
      })}
    </div>
  );
}
