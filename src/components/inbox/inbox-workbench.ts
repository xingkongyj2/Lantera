import type { InboxRow } from "../../../shared/inbox";
import { localizedTaskTitle } from "@/lib/task-title";
import { attentionOwnerName, type AttentionThread } from "../SidebarBotActivity";
import { matchesSearch } from "./inbox-answer";
import { matchesThreadFilter, threadOwnerKey, threadStatus, type ThreadFilter, type ThreadOwner } from "./thread-filter";

export type WorkbenchScope = "all" | "waiting" | "working" | "finished";
export type WorkbenchReadFilter = "all" | "unread" | "read";

/** Match an item against the Inbox read-state filter using its boolean unread flag. */
export function matchesReadFilter(unread: boolean, readFilter: WorkbenchReadFilter = "all"): boolean {
  if (readFilter === "unread") return unread;
  if (readFilter === "read") return !unread;
  return true;
}

export function matchesThreadQuery(row: AttentionThread, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const title = localizedTaskTitle(row.task.title).toLowerCase();
  const owner = attentionOwnerName(row).toLowerCase();
  return title.includes(needle) || owner.includes(needle);
}

export function matchesInboxRowFilter(
  row: InboxRow,
  filter: ThreadFilter,
  query: string,
  readFilter: WorkbenchReadFilter = "all",
): boolean {
  if (!matchesReadFilter(Boolean(row.unread), readFilter)) return false;
  if (!matchesSearch(row, query)) return false;
  if (!filter.owner) return true;
  if (filter.owner.key.startsWith("bot:") && row.origin?.botId) {
    return `bot:${row.origin.botId}` === filter.owner.key;
  }
  return row.from.name === filter.owner.name || row.origin?.title === filter.owner.name;
}

export function ownerFromAttention(row: AttentionThread): ThreadOwner {
  return { key: threadOwnerKey(row), name: attentionOwnerName(row) };
}

export function splitWorkbenchThreads(
  activeEntries: readonly AttentionThread[],
  finishedEntries: readonly AttentionThread[],
  filter: ThreadFilter,
  scope: WorkbenchScope,
  query: string,
  readFilter: WorkbenchReadFilter = "all",
): {
  waitingThreads: AttentionThread[];
  workingThreads: AttentionThread[];
  finishedThreads: AttentionThread[];
} {
  const scopeFilter: ThreadFilter = {
    owner: filter.owner,
    ...(scope === "waiting" || scope === "working" || scope === "finished" ? { status: scope } : {}),
  };
  const visibleActive = activeEntries.filter(
    (entry) =>
      matchesThreadFilter(entry, scopeFilter)
      && matchesThreadQuery(entry, query)
      && matchesReadFilter(Boolean(entry.task.unread), readFilter),
  );
  const waitingThreads = visibleActive.filter((entry) => threadStatus(entry.task) === "waiting");
  const workingThreads = visibleActive.filter((entry) => threadStatus(entry.task) === "working");
  const unreadActive = visibleActive.filter((entry) => threadStatus(entry.task) === "finished");
  const visibleFinished = scope === "waiting" || scope === "working" || readFilter === "unread"
    ? []
    : finishedEntries.filter(
        (entry) => matchesThreadFilter(entry, scopeFilter) && matchesThreadQuery(entry, query),
      );
  return {
    waitingThreads,
    workingThreads,
    finishedThreads: [...unreadActive, ...visibleFinished],
  };
}
