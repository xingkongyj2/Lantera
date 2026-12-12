import { t } from "@/lib/i18n";
import type { Bot, Group, GroupTask } from "@/state/store";
import type { RoomQueueEntry } from "../../shared/wire";

type RoomThreads = Pick<Group, "threadId" | "working" | "busyBotId" | "tasks">;
type RoomThread = Pick<GroupTask, "threadId" | "working" | "busyBotId">;

function reportsPerThread(task: RoomThread | undefined): task is RoomThread {
  return Boolean(task) && (typeof task!.working === "boolean" || task!.busyBotId !== undefined);
}

function taskOf(group: RoomThreads, threadId: string): RoomThread | undefined {
  return group.tasks?.find((task) => task.threadId === threadId);
}

export function roomThreadWorking(group: RoomThreads, threadId: string): boolean {
  const task = taskOf(group, threadId);
  if (reportsPerThread(task)) return Boolean(task.working || task.busyBotId);
  return threadId === group.threadId && Boolean(group.working || group.busyBotId);
}

export function roomThreadSpeakerId(group: RoomThreads, threadId: string): string | null {
  const task = taskOf(group, threadId);
  if (reportsPerThread(task)) return task.busyBotId ?? null;
  return threadId === group.threadId ? group.busyBotId ?? null : null;
}

/** Waiting when the thread, or the bot speaking in it, waits on the person. A server that marks no thread unread marks
 * the room, which stands for its current thread. */
export function roomThreadAttention(group: RoomThreads & Pick<Group, "unread">, task: Pick<GroupTask, "threadId" | "unread" | "activity">,
  bots: readonly Pick<Bot, "id" | "activity">[]): { waiting: boolean; unread: boolean | undefined } {
  const speakerId = roomThreadSpeakerId(group, task.threadId);
  const speakerWaits = Boolean(speakerId) && bots.find((bot) => bot.id === speakerId)?.activity === "waiting-on-you";
  const tracksPerThreadUnread = (group.tasks ?? []).some((candidate) => candidate.unread !== undefined);
  return {
    waiting: speakerWaits || task.activity === "waiting-on-you",
    unread: task.unread ?? (!tracksPerThreadUnread && task.threadId === group.threadId && group.unread),
  };
}

export function roomSpeakerIds(group: RoomThreads): string[] {
  const ids = [group.busyBotId, ...(group.tasks ?? []).map((task) => task.busyBotId)]
    .filter((id): id is string => typeof id === "string" && id.length > 0);
  return [...new Set(ids)];
}

type SpeakingTask = { threadId: string; busyBotId?: string | null; archivedAt?: unknown; updatedAt?: number; createdAt?: number };
type SpeakingRoom = { id: string; threadId: string; busyBotId?: string | null; tasks?: readonly SpeakingTask[] };

/** The room thread where a bot is the one speaking: where its work shows, when the bot's own threads show none of it. */
export function roomThreadOfSpeaker(groups: readonly SpeakingRoom[], botId: string): { groupId: string; threadId: string } | null {
  const newest = groups.flatMap((group) => {
    const speaking = (group.tasks ?? []).filter((task) => task.busyBotId === botId && task.archivedAt === undefined);
    if (speaking.length) return speaking.map((task) => ({ groupId: group.id, threadId: task.threadId, stamp: task.updatedAt ?? task.createdAt ?? 0 }));
    return group.busyBotId === botId ? [{ groupId: group.id, threadId: group.threadId, stamp: 0 }] : [];
  }).sort((a, b) => b.stamp - a.stamp);
  return newest[0] ? { groupId: newest[0].groupId, threadId: newest[0].threadId } : null;
}

export function roomThreadsWorkingElsewhere(group: RoomThreads): number {
  return (group.tasks ?? []).filter((task) => task.threadId !== group.threadId && roomThreadWorking(group, task.threadId)).length;
}

export function roomThreadQueue(group: Pick<Group, "queue">, threadId: string): RoomQueueEntry[] {
  return (group.queue ?? []).filter((entry) => entry.threadId === threadId && entry.state === "queued");
}

/** The room or thread a queued member is busy in, by the name this viewer knows it by; undefined when it can't see it. */
export function busyPlaceOf(groups: Pick<Group, "id" | "name">[], bots: Pick<Bot, "id" | "tasks">[]) {
  return ({ botId, busyIn }: RoomQueueEntry): string | undefined => {
    if (!busyIn) return undefined;
    const place = busyIn.groupId
      ? groups.find((group) => group.id === busyIn.groupId)?.name
      : bots.find((bot) => bot.id === botId)?.tasks?.find((task) => task.threadId === busyIn.threadId)?.title;
    return place?.trim() || undefined;
  };
}

export function roomQueueLabel(entry: RoomQueueEntry, nameOf: (botId: string) => string | undefined,
  placeOf?: (entry: RoomQueueEntry) => string | undefined): string {
  const name = entry.waitingForBotId ? nameOf(entry.waitingForBotId) : undefined;
  if (entry.busyIn) {
    const place = placeOf?.(entry);
    const slot = { position: entry.position, of: entry.of };
    if (entry.waitingForBotId) {
      const after = name ?? t("room.queue.aTeammate");
      return place ? t("room.queue.busyInAfter", { place, name: after, ...slot }) : t("room.queue.busyElsewhereAfter", { name: after, ...slot });
    }
    return place ? t("room.queue.busyIn", { place, ...slot }) : t("room.queue.busyElsewhere", slot);
  }
  return name
    ? t("room.queue.waitingFor", { name, position: entry.position, of: entry.of })
    : t("room.queue.waiting", { position: entry.position, of: entry.of });
}

const UNTITLED_GROUP_TITLES = new Set(["", "New thread", "New task"]);

export function reusableEmptyGroupTask(
  group: Pick<Group, "threadId" | "working" | "busyBotId" | "unread" | "tasks" | "messages">,
  bots: readonly Pick<Bot, "id" | "activity">[],
): { kind: "current" | "switch"; threadId: string } | null {
  const tasks = group.tasks ?? [];
  if (!tasks.length) return null;
  const hasRealCurrentMessages = (group.messages ?? []).some((m) => !m.helperIntro && !m.helperFollowup);
  const isReusableEmpty = (task: GroupTask): boolean => {
    if (task.archivedAt !== undefined || task.pinned === true || task.closedBy) return false;
    if (task.lastThreadOrderAt !== undefined || task.unread === true) return false;
    if (!UNTITLED_GROUP_TITLES.has((task.title ?? "").trim())) return false;
    if (roomThreadWorking(group, task.threadId)) return false;
    if (roomThreadAttention(group, task, bots).waiting) return false;
    if (task.threadId === group.threadId) {
      return !hasRealCurrentMessages && !group.working && !group.busyBotId;
    }
    return true;
  };
  const current = tasks.find((task) => task.threadId === group.threadId);
  if (current && isReusableEmpty(current)) {
    return { kind: "current", threadId: current.threadId };
  }
  const reusable = tasks
    .filter(isReusableEmpty)
    .sort((a, b) => (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0))[0];
  return reusable ? { kind: "switch", threadId: reusable.threadId } : null;
}

export function roomWorkingPreview(group: RoomThreads & Pick<Group, "queue">, nameOf: (botId: string) => string | undefined): string | undefined {
  const speakerId = group.busyBotId ?? roomSpeakerIds(group)[0];
  const queued = (group.queue ?? []).filter((entry) => entry.state === "queued");
  if (speakerId) {
    const name = nameOf(speakerId) ?? t("sidebar.preview.aBot");
    return queued.length ? t("sidebar.preview.botWorkingQueued", { name, count: queued.length }) : t("sidebar.preview.botWorking", { name });
  }
  if (queued[0]) return t("room.queue.member", { name: nameOf(queued[0].botId) ?? t("sidebar.preview.aBot"), status: roomQueueLabel(queued[0], nameOf) });
  return undefined;
}

type BrowserActiveBot = Pick<Bot, "id" | "threadId" | "busy" | "activity" | "tasks">;
type BrowserActiveGroup = Pick<Group, "id" | "threadId" | "working" | "busyBotId" | "tasks" | "queue">;

/** True while the conversation owning this browser is actively running a turn (including a room turn driving its resource lane). */
export function browserConversationActive(
  bot: BrowserActiveBot,
  groups: readonly BrowserActiveGroup[],
  bots: readonly Pick<Bot, "id" | "activity">[] = [],
): boolean {
  if (bot.busy === true && bot.activity !== "waiting-on-you") return true;
  const task = bot.tasks?.find((candidate) => candidate.threadId === bot.threadId);
  const opener = task?.openedBy;
  if (!opener?.roomLane || !opener.threadId || opener.botId !== bot.id) return false;
  const roomThreadId = opener.threadId;
  const room = groups.find(
    (candidate) => candidate.threadId === roomThreadId || candidate.tasks?.some((item) => item.threadId === roomThreadId),
  );
  if (!room) return false;
  const roomTask = room.tasks?.find((item) => item.threadId === roomThreadId);
  if (roomTask?.activity === "waiting-on-you") return false;
  const profileActivity = bots.find((candidate) => candidate.id === bot.id)?.activity;
  if (profileActivity === "waiting-on-you" && !(bot.tasks ?? []).some((item) => item.activity === "waiting-on-you")) {
    return false;
  }
  if (roomThreadSpeakerId(room, roomThreadId) === bot.id) return true;
  return Boolean(room.queue?.some((entry) => entry.threadId === roomThreadId && entry.botId === bot.id && entry.state === "running"));
}
