import { notificationTrayPinned } from "@/lib/notification-preferences";
import { roomThreadOfSpeaker } from "@/lib/room-threads";
import type { Action, AppState } from "./store";
import { openFeedThread, roomFeedShows, type FeedRoom } from "@/lib/room-feed";

interface NotificationThreadOwner extends Partial<FeedRoom> {
  id: string;
  threadId: string;
  mainThreadId?: string;
  busyBotId?: string | null;
  tasks?: Array<RowThread>;
}

type RowThread = { threadId: string; activity?: string; unread?: boolean; busy?: boolean; routineRunId?: unknown; archivedAt?: unknown; updatedAt?: number; createdAt?: number; busyBotId?: string | null };

interface NotificationRoutingState {
  bots: NotificationThreadOwner[];
  groups: NotificationThreadOwner[];
}

export function visibleNotificationThread(
  state: NotificationRoutingState & Pick<AppState, "activeView" | "selectedId" | "forkPanel"> & Partial<Pick<AppState, "config">>,
  threadId?: string,
): string | null {
  if (threadId && state.forkPanel?.threadId === threadId) return threadId;
  if (state.activeView !== "chat") return null;
  const room = state.groups.find((candidate) => candidate.id === state.selectedId);
  if (room && roomFeedShows(state.config, room)) return null;
  return state.bots.find((candidate) => candidate.id === state.selectedId)?.threadId ?? room?.threadId ?? null;
}

/** The bot's own main conversation, while it still has one: what a thread the person drifted into is away from. */
export function mainThreadOf(bot: Pick<NotificationThreadOwner, "mainThreadId" | "tasks">): string | undefined {
  const main = bot.mainThreadId;
  return main && bot.tasks?.some((task) => task.threadId === main) ? main : undefined;
}

export function awayFromMainThread(bot: Pick<NotificationThreadOwner, "threadId" | "mainThreadId" | "tasks">, threadsShown: boolean): boolean {
  const main = mainThreadOf(bot);
  return !threadsShown && main !== undefined && bot.threadId !== main;
}

/** A bot's row opens the conversation it was last on: switching away and back leaves the person where they left them. */
export function openBot(dispatch: (action: Action) => void, bot: Pick<NotificationThreadOwner, "id">) {
  dispatch({ type: "select", id: bot.id });
}

const markRank = (task: RowThread): number | null => {
  if (task.routineRunId) return null;
  if (task.activity === "waiting-on-you") return 0;
  if (task.archivedAt !== undefined) return null;
  if (task.unread) return 1;
  return task.busy || task.activity === "working" ? 2 : null;
};

/** The thread a bot's row or tile is marked for: what waits on the person, then an unread reply, then work under way. The
 * thread the row calls its own wins a tie, then the newest. Null when the row has no mark. */
export function markedThread(bot: Pick<NotificationThreadOwner, "threadId" | "mainThreadId" | "tasks">, threadsShown: boolean): string | null {
  const home = threadsShown ? bot.threadId : mainThreadOf(bot) ?? bot.threadId;
  const stamp = (task: RowThread) => task.updatedAt ?? task.createdAt ?? 0;
  const marked = (bot.tasks ?? []).flatMap((task) => { const rank = markRank(task); return rank === null ? [] : [{ task, rank }]; })
    .sort((a, b) => a.rank - b.rank || Number(b.task.threadId === home) - Number(a.task.threadId === home) || stamp(b.task) - stamp(a.task));
  return marked[0]?.task.threadId ?? null;
}

/** A bot has a conversation of its own: a task that is neither a routine run nor archived. */
export function hasOwnThreads(bot: Pick<NotificationThreadOwner, "tasks">): boolean {
  return (bot.tasks ?? []).some((task) => !task.routineRunId && task.archivedAt === undefined);
}

/** A bot's row opens what its dot is about, then a conversation of its own; the room threads a bot speaks in show on the
 * rooms' own rows, so only a bot with no conversation of its own opens the room thread it works in. */
export function openBotRow(
  dispatch: (action: Action) => void,
  bot: Pick<NotificationThreadOwner, "id" | "threadId" | "mainThreadId" | "tasks">,
  threadsShown: boolean,
  groups: readonly NotificationThreadOwner[] = [],
) {
  const marked = markedThread(bot, threadsShown);
  if (marked && marked !== bot.threadId) return openBotThread(dispatch, bot, marked, threadsShown);
  const room = marked || hasOwnThreads(bot) ? null : roomThreadOfSpeaker(groups, bot.id);
  if (room) openRoomThread(dispatch, room, groups);
  else openBot(dispatch, bot);
}

/** With threads hidden the switch alone selects the bot, so the thread left behind keeps its unread mark. */
export function openBotThread(
  dispatch: (action: Action) => void,
  bot: Pick<NotificationThreadOwner, "id" | "threadId">,
  threadId: string,
  threadsShown: boolean,
) {
  if (threadsShown || threadId === bot.threadId) dispatch({ type: "select", id: bot.id });
  dispatch({ type: "switchTask", botId: bot.id, threadId });
}

/** A hand-off's chip for work in a room: the thread it names while the room still has it, else the room. */
export function openRoomThread(dispatch: (action: Action) => void, comm: { groupId: string; threadId?: string }, groups: readonly NotificationThreadOwner[]) {
  dispatch({ type: "select", id: comm.groupId });
  const room = groups.find((candidate) => candidate.id === comm.groupId);
  if (comm.threadId && room?.tasks?.some((task) => task.threadId === comm.threadId)) dispatch({ type: "switchGroupTask", groupId: comm.groupId, threadId: comm.threadId });
}

export interface ThreadTarget {
  botId: string;
  threadId: string;
}

interface ThreadOpeningState extends NotificationRoutingState, Partial<Pick<AppState, "config">> {
  bots: Array<NotificationThreadOwner & { name: string }>;
}

/** The one way a click on a bot's message reaches its thread, wherever the thread is and whoever started it: a room's, or
 * any bot's own. A thread that is gone says so on its bot, never silently on some other chat. */
export function openThread(
  dispatch: (action: Action) => void,
  target: ThreadTarget,
  state: ThreadOpeningState,
  threadsShown: boolean,
): boolean {
  const owns = (owner: NotificationThreadOwner) =>
    owner.threadId === target.threadId || (owner.tasks ?? []).some((task) => task.threadId === target.threadId);
  // A room notification carries the asker bot with the room's thread id; switching the bot to it would 404.
  const group = state.groups.find(owns), owner = group ? undefined : state.bots.find(owns);
  const named = state.bots.find((candidate) => candidate.id === target.botId);
  if (group) {
    dispatch({ type: "select", id: group.id });
    if (roomFeedShows(state.config, group)) dispatch(openFeedThread(group.id, target.threadId));
    else if (group.threadId !== target.threadId) dispatch({ type: "switchGroupTask", groupId: group.id, threadId: target.threadId });
  } else if (owner) openBotThread(dispatch, owner, target.threadId, threadsShown);
  else if (named) openBot(dispatch, named);
  dispatch({ type: "revealThread", threadId: target.threadId });
  if (group || owner) return true;
  dispatch({ type: "notice", notice: { kind: "thread-gone", botName: named?.name ?? null } });
  return false;
}

type NotificationTray = Pick<AppState, "notificationsOpen" | "notificationsPinned">;

export function closeUnpinnedTray<T extends NotificationTray>(state: T): T {
  return state.notificationsOpen && !state.notificationsPinned ? { ...state, notificationsOpen: false } : state;
}

/** Opening the chat already on screen is not leaving it. */
export function closeTrayUnlessShown(state: AppState, id: string, threadId: string): AppState {
  const chat = [...state.bots, ...state.groups].find((candidate) => candidate.id === id);
  const shownThreadId = chat && "switchingTo" in chat ? chat.switchingTo ?? chat.threadId : chat?.threadId;
  const shown = state.activeView === "chat" && id === state.selectedId && shownThreadId === threadId;
  return shown ? state : closeUnpinnedTray(state);
}

export function withRememberedTrayPin<T extends NotificationTray>(state: T): T {
  return notificationTrayPinned() ? { ...state, notificationsPinned: true } : state;
}
