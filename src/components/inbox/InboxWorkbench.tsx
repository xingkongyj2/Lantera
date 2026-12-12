import { useMemo, useState, type KeyboardEvent } from "react";
import { ArrowUpRight, Check, CheckCircle2, Layers, Pin, PinOff, Search, Users } from "lucide-react";
import type { InboxRow } from "../../../shared/inbox";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { localizedTaskTitle } from "@/lib/task-title";
import type { LocaleKey } from "@/locales";
import type { QuickAction } from "./inbox-view";
import { InboxReading } from "./InboxReading";
import { InboxRowItem } from "./InboxRow";
import { setAttentionPinned, useAttentionPinned } from "./attention-pinned";
import { threadOwnerKey, threadStatus, type ThreadFilter } from "./thread-filter";
import { InboxFilterMenu } from "./InboxFilterMenu";
import {
  matchesInboxRowFilter,
  matchesThreadQuery,
  splitWorkbenchThreads,
  type WorkbenchReadFilter,
  type WorkbenchScope,
} from "./inbox-workbench";
import { Select } from "../Select";
import { BotAvatar } from "../Avatar";
import { WorkspaceAvatar } from "../WorkspaceAvatar";
import { InboxStatusEmblem, TuanziEmptyScene, type InboxEmblemKind } from "../tuanzi";
import { formatUpdatedAt, threadRecency, threadUpdatedLabel } from "../SidebarThreadRow";
import {
  attentionOwnerName,
  attentionRowStatus,
  groupMemberFaces,
  isOpenThread,
  type AttentionThread,
  type BotFace,
  type OpenThread,
} from "../SidebarBotActivity";

const INITIAL_FINISHED_SHOWN = 12;

interface SourceBucket {
  key: string;
  name: string;
  kind: "bot" | "group";
  botId?: string;
  groupId?: string;
  memberIds?: readonly string[];
  count: number;
}

function buildSourceBuckets(threads: readonly AttentionThread[], rows: readonly InboxRow[]): SourceBucket[] {
  const map = new Map<string, SourceBucket>();
  for (const entry of threads) {
    const key = threadOwnerKey(entry);
    const existing = map.get(key);
    if (existing) {
      existing.count += 1;
      if (entry.kind === "group" && !existing.memberIds?.length && entry.memberIds?.length) {
        existing.memberIds = entry.memberIds;
      }
    } else {
      map.set(key, {
        key,
        name: attentionOwnerName(entry),
        kind: entry.kind,
        ...(entry.kind === "bot"
          ? { botId: entry.botId }
          : { groupId: entry.groupId, memberIds: entry.memberIds }),
        count: 1,
      });
    }
  }
  for (const row of rows) {
    if (!row.origin?.botId) continue;
    const key = `bot:${row.origin.botId}`;
    const existing = map.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      map.set(key, {
        key,
        name: row.from.name,
        kind: "bot",
        botId: row.origin.botId,
        count: 1,
      });
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

function EntryAvatar({ entry, faces }: { entry: AttentionThread; faces: readonly BotFace[] }) {
  const bot = entry.kind === "bot" ? faces.find((face) => face.id === entry.botId) : undefined;
  const groupMembers = entry.kind === "group" ? groupMemberFaces(entry.memberIds, faces) : [];
  const { Icon, colorClass } = attentionRowStatus(entry.task);
  const finished = threadStatus(entry.task) === "finished" && !entry.task.unread;
  return (
    <span
      data-workbench-avatar={entry.kind}
      className="relative flex size-8 shrink-0 items-center justify-center rounded-xl bg-ink/[0.04]"
    >
      {entry.kind === "bot" ? (
        <BotAvatar bot={bot ?? { name: entry.botName, color: "blue" }} state="happy" size={24} motion="none" motionKey={0} animated={false} />
      ) : groupMembers.length > 0 ? (
        <WorkspaceAvatar members={groupMembers} size="sm" state="happy" />
      ) : (
        <Users size={15} aria-hidden="true" className="text-ink-secondary" />
      )}
      {!finished && (
        <span className="absolute -bottom-0.5 -end-0.5 z-10 flex size-4 items-center justify-center rounded-full bg-menu shadow-xs">
          <Icon size={10} aria-hidden="true" className={colorClass} />
        </span>
      )}
    </span>
  );
}

function WorkbenchThreadRow({
  entry,
  faces,
  now,
  open,
  onOpen,
  finishedRow = false,
}: {
  entry: AttentionThread;
  faces: readonly BotFace[];
  now: number;
  open: boolean;
  onOpen: () => void;
  finishedRow?: boolean;
}) {
  const ownerName = attentionOwnerName(entry);
  const title = localizedTaskTitle(entry.task.title);
  const at = threadRecency(entry.task);
  const status = attentionRowStatus(entry.task);
  const threadCategory = threadStatus(entry.task);
  const statusLabel = finishedRow && !entry.task.unread ? t("inbox.settled.read") : status.label;
  const badgeTone = threadCategory === "waiting"
    ? "bg-warning/15 text-warning"
    : threadCategory === "working"
      ? "bg-success/15 text-success"
      : entry.task.unread
        ? "bg-ink text-app"
        : "bg-ink/[0.06] text-ink-secondary";

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={open ? "page" : undefined}
      data-open-thread={open || undefined}
      data-workbench-thread={entry.task.threadId}
      className={cn(
        "group flex w-full cursor-pointer items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-ink/[0.03] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus",
        open && "bg-raised",
      )}
    >
      <EntryAvatar entry={entry} faces={faces} />
      <div className="min-w-0 flex-1">
        <div className="line-clamp-2 text-[14px] font-medium leading-5 text-ink">{title}</div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] leading-4 text-ink-secondary">
          <span className="font-medium text-ink-secondary">{ownerName}</span>
          <span aria-hidden="true" className="text-ink-tertiary">·</span>
          <span className={cn("inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium leading-none", badgeTone)}>
            {statusLabel}
          </span>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5 pt-0.5 text-[12px] tabular-nums text-ink-tertiary">
        <time
          data-finished-when={finishedRow ? "" : undefined}
          dateTime={new Date(at).toISOString()}
          title={formatUpdatedAt(at)}
        >
          {threadUpdatedLabel(at, now)}
        </time>
        <ArrowUpRight
          size={13}
          aria-hidden="true"
          className="text-ink-tertiary opacity-0 transition-opacity group-hover:opacity-100"
        />
      </div>
    </button>
  );
}

type SummaryTone = "warning" | "success" | "accent";

const SUMMARY_TONE_STYLES: Record<
  SummaryTone,
  { glowVar: string; activeRing: string; emblem: InboxEmblemKind }
> = {
  warning: {
    glowVar: "var(--identity-orange)",
    activeRing: "ring-warning/45",
    emblem: "waiting",
  },
  success: {
    glowVar: "var(--identity-green)",
    activeRing: "ring-success/45",
    emblem: "working",
  },
  accent: {
    glowVar: "var(--identity-blue)",
    activeRing: "ring-accent/45",
    emblem: "finished",
  },
};

function SummaryCard({
  active,
  count,
  label,
  hint,
  tone,
  onClick,
  testAttr,
}: {
  active: boolean;
  count: number;
  label: string;
  hint: string;
  tone: SummaryTone;
  onClick: () => void;
  testAttr: string;
}) {
  const toneStyle = SUMMARY_TONE_STYLES[tone];
  const peak = active ? "18%" : "12%";
  const mid = active ? "6.5%" : "4%";

  return (
    <button
      type="button"
      data-workbench-metric={testAttr}
      aria-pressed={active}
      onClick={onClick}
      style={{
        backgroundImage: `radial-gradient(85% 135% at 0% 0%, color-mix(in srgb, ${toneStyle.glowVar} ${peak}, transparent) 0%, color-mix(in srgb, ${toneStyle.glowVar} ${mid}, transparent) 42%, transparent 78%)`,
      }}
      className={cn(
        "group relative flex cursor-pointer items-center gap-3 rounded-2xl bg-menu px-4 py-3.5 text-left shadow-(--shadow-float) ring-1 transition-all duration-150 hover:-translate-y-px hover:shadow-(--shadow-composer) motion-reduce:hover:translate-y-0 focus-visible:outline-2 focus-visible:outline-focus sm:px-4.5",
        active ? toneStyle.activeRing : "ring-ink/[0.04] hover:ring-ink/[0.09]",
      )}
    >
      <InboxStatusEmblem kind={toneStyle.emblem} count={count} active={active} size={46} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[17px] font-semibold leading-6 tracking-[-0.01em] text-ink">
          {label}
        </div>
        <span className="mt-0.5 block truncate text-[12px] leading-4 text-ink-tertiary">{hint}</span>
      </div>
      <span
        className={cn(
          "shrink-0 text-[26px] font-semibold leading-none tracking-[-0.02em] tabular-nums",
          count > 0 || active ? "text-ink" : "text-ink-secondary",
        )}
      >
        {count}
      </span>
    </button>
  );
}

export interface InboxWorkbenchProps {
  view: Parameters<typeof InboxReading>[0]["view"] | null;
  reading: InboxRow | undefined;
  readPosition: { index: number; count: number } | null;
  onStep: (by: -1 | 1) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  now: number;
  held: string | null;
  marked: string | null;
  onUndo: () => void;
  hasUnread: boolean;
  markingAll: boolean;
  onMarkAllRead: () => void;
  forYouCount: number;
  inboxRows: InboxRow[];
  doneRows: InboxRow[];
  pinnedRows: AttentionThread[];
  activeEntries: AttentionThread[];
  finishedEntries: AttentionThread[];
  faces: BotFace[];
  openThread: OpenThread | undefined;
  onOpenRow: (row: InboxRow) => void;
  onActionRow: (row: InboxRow, action: QuickAction) => void;
  onJumpThread: (entry: AttentionThread) => void;
  onUnpinThread: (entry: AttentionThread) => void;
}

const SCOPE_TABS: ReadonlyArray<{ id: WorkbenchScope; labelKey: LocaleKey }> = [
  { id: "all", labelKey: "inbox.workbench.all" },
  { id: "waiting", labelKey: "inbox.workbench.waiting" },
  { id: "working", labelKey: "inbox.workbench.working" },
  { id: "finished", labelKey: "inbox.workbench.finished" },
];

export function InboxWorkbench({
  view,
  reading,
  readPosition,
  onStep,
  onKeyDown,
  now,
  held,
  marked,
  onUndo,
  hasUnread,
  markingAll,
  onMarkAllRead,
  forYouCount: waitingHeaderCount,
  inboxRows,
  doneRows,
  pinnedRows,
  activeEntries,
  finishedEntries,
  faces,
  openThread,
  onOpenRow,
  onActionRow,
  onJumpThread,
  onUnpinThread,
}: InboxWorkbenchProps) {
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<WorkbenchScope>("all");
  const [readFilter, setReadFilter] = useState<WorkbenchReadFilter>("all");
  const [filter, setFilter] = useState<ThreadFilter>({});
  const [showAllFinished, setShowAllFinished] = useState(false);
  const [showDoneRows, setShowDoneRows] = useState(false);
  const pinnedActive = useAttentionPinned();

  const activeWaitingCount = activeEntries.filter((entry) => threadStatus(entry.task) === "waiting").length;
  const activeWorkingCount = activeEntries.filter((entry) => threadStatus(entry.task) === "working").length;
  const activeFinishedCount = activeEntries.filter((entry) => threadStatus(entry.task) === "finished").length;

  const totalWaiting = inboxRows.length + activeWaitingCount;
  const totalWorking = activeWorkingCount;
  const totalFinished = activeFinishedCount + finishedEntries.length + doneRows.length;
  const totalUnread =
    inboxRows.filter((row) => row.unread).length
    + doneRows.filter((row) => row.unread).length
    + activeEntries.filter((entry) => Boolean(entry.task.unread)).length;
  const hasAnyContent = inboxRows.length > 0 || activeEntries.length > 0 || finishedEntries.length > 0 || pinnedRows.length > 0 || doneRows.length > 0;

  const ownerBuckets = useMemo(
    () => buildSourceBuckets([...pinnedRows, ...activeEntries, ...finishedEntries], inboxRows),
    [pinnedRows, activeEntries, finishedEntries, inboxRows],
  );
  const totalSourceCount = useMemo(
    () => ownerBuckets.reduce((sum, bucket) => sum + bucket.count, 0),
    [ownerBuckets],
  );

  const visibleInboxRows = useMemo(() => {
    if (scope !== "all" && scope !== "waiting") return [];
    return inboxRows.filter((row) => matchesInboxRowFilter(row, filter, query, readFilter));
  }, [inboxRows, scope, filter, query, readFilter]);

  const visibleDoneRows = useMemo(() => {
    if (scope !== "all" && scope !== "finished") return [];
    return doneRows.filter((row) => matchesInboxRowFilter(row, filter, query, readFilter));
  }, [doneRows, scope, filter, query, readFilter]);

  const { waitingThreads, workingThreads, finishedThreads: visibleFinishedThreads } = useMemo(
    () => splitWorkbenchThreads(activeEntries, finishedEntries, filter, scope, query, readFilter),
    [activeEntries, finishedEntries, filter, scope, query, readFilter],
  );

  const visibleActiveThreads = useMemo(
    () => [...waitingThreads, ...workingThreads],
    [waitingThreads, workingThreads],
  );

  const visiblePinnedThreads = useMemo(
    () => pinnedRows.filter((entry) => (!filter.owner || threadOwnerKey(entry) === filter.owner.key) && matchesThreadQuery(entry, query)),
    [pinnedRows, filter.owner, query],
  );

  const displayedFinished = showAllFinished ? visibleFinishedThreads : visibleFinishedThreads.slice(0, INITIAL_FINISHED_SHOWN);
  const anyVisibleStream =
    visibleInboxRows.length > 0
    || visibleActiveThreads.length > 0
    || visibleFinishedThreads.length > 0
    || visibleDoneRows.length > 0;
  const hasSideRail = ownerBuckets.length > 0 || visiblePinnedThreads.length > 0;

  const clearFilters = () => {
    setFilter({});
    setScope("all");
    setReadFilter("all");
    setQuery("");
  };

  return (
    <main
      aria-label={t("inbox.panel.title")}
      data-inbox-panel="page"
      data-look="inbox"
      onKeyDown={onKeyDown}
      className="flex h-full min-w-0 flex-1 flex-col overflow-hidden bg-app"
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {reading && view ? (
          <div className="mx-auto flex min-h-0 w-full max-w-[780px] flex-1 flex-col px-4 py-3 sm:px-8">
            <InboxReading view={view} row={reading} now={now} position={readPosition} onStep={onStep} closeOnOpen />
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-scroll">
            <div className="mx-auto flex min-h-full w-full max-w-[1040px] flex-col px-6 pb-12 pt-6 sm:px-10">
              {!hasAnyContent && !query.trim() ? (
                <div data-inbox-empty className="my-auto flex flex-col items-center py-12 text-center">
                  <TuanziEmptyScene kind="outputs" />
                  <p className="mt-4 text-[16px] font-semibold text-ink">{t("inbox.empty")}</p>
                  <p className="mt-1.5 max-w-[22rem] text-[13px] leading-5 text-ink-tertiary">{t("inbox.emptyHint")}</p>
                </div>
              ) : (
                <div className="flex flex-col gap-5">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <SummaryCard
                      testAttr="waiting"
                      active={scope === "waiting"}
                      count={totalWaiting}
                      label={t("inbox.workbench.waiting")}
                      hint={t(totalWaiting > 0 ? "inbox.workbench.waitingHint" : "inbox.workbench.clearHint")}
                      tone="warning"
                      onClick={() => setScope((current) => (current === "waiting" ? "all" : "waiting"))}
                    />
                    <SummaryCard
                      testAttr="working"
                      active={scope === "working"}
                      count={totalWorking}
                      label={t("inbox.workbench.working")}
                      hint={t(totalWorking > 0 ? "inbox.workbench.workingHint" : "inbox.workbench.idleHint")}
                      tone="success"
                      onClick={() => setScope((current) => (current === "working" ? "all" : "working"))}
                    />
                    <SummaryCard
                      testAttr="finished"
                      active={scope === "finished"}
                      count={totalFinished}
                      label={t("inbox.workbench.finished")}
                      hint={t("inbox.workbench.finishedHint")}
                      tone="accent"
                      onClick={() => setScope((current) => (current === "finished" ? "all" : "finished"))}
                    />
                  </div>

                  <div
                    className={cn(
                      "flex flex-wrap items-center justify-between gap-2",
                      hasSideRail && "lg:grid lg:grid-cols-[minmax(0,1fr)_240px] lg:items-center lg:gap-6",
                    )}
                  >
                    <div className="flex grow flex-wrap items-center justify-between gap-2">
                      <div role="tablist" aria-label={t("inbox.filter.status")} className="inline-flex items-center gap-1 rounded-xl bg-ink/[0.045] p-1">
                        {SCOPE_TABS.map((tab) => {
                          const active = scope === tab.id;
                          const badgeCount = tab.id === "waiting"
                            ? totalWaiting
                            : tab.id === "working"
                              ? totalWorking
                              : 0;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              role="tab"
                              data-workbench-scope={tab.id}
                              aria-selected={active}
                              onClick={() => setScope(tab.id)}
                              className={cn(
                                "inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors",
                                active ? "bg-menu text-ink shadow-xs" : "text-ink-secondary hover:text-ink",
                              )}
                            >
                              <span>{t(tab.labelKey)}</span>
                              {badgeCount > 0 && (
                                <span
                                  data-inbox-tab-count={tab.id === "waiting" && waitingHeaderCount > 0 ? "" : undefined}
                                  className="rounded-full bg-ink/[0.07] px-1.5 py-px text-[11px] tabular-nums text-ink-secondary"
                                >
                                  {badgeCount}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {ownerBuckets.length > 0 && (
                          <div className="lg:hidden">
                            <Select
                              variant="quiet"
                              size="sm"
                              data-inbox-filter-owner
                              aria-label={t("inbox.filter.owner")}
                              value={filter.owner?.key ?? ""}
                              onChange={(event) => {
                                const picked = ownerBuckets.find((bucket) => bucket.key === event.target.value);
                                setFilter({ owner: picked ? { key: picked.key, name: picked.name } : undefined });
                              }}
                            >
                              <option value="">{t("inbox.filter.allOwners")}</option>
                              {ownerBuckets.map((bucket) => (
                                <option key={bucket.key} value={bucket.key}>{bucket.name}</option>
                              ))}
                            </Select>
                          </div>
                        )}
                        {hasUnread && (
                          <button
                            type="button"
                            data-inbox-mark-all
                            onClick={onMarkAllRead}
                            disabled={markingAll}
                            className="shrink-0 cursor-pointer rounded-full bg-ink/[0.06] px-3.5 py-2 text-[12.5px] font-medium text-ink transition-colors hover:bg-ink/[0.1] disabled:opacity-50"
                          >
                            {t("inbox.markAllRead")}
                          </button>
                        )}
                        <InboxFilterMenu
                          readFilter={readFilter}
                          unreadCount={totalUnread}
                          onReadFilterChange={setReadFilter}
                          onReset={() => setReadFilter("all")}
                        />
                      </div>
                    </div>

                    <label
                      className={cn(
                        "flex h-9 w-full items-center gap-2 rounded-xl bg-ink/[0.045] px-3 text-ink-secondary transition-colors focus-within:bg-composer focus-within:shadow-(--shadow-float) sm:w-64",
                        hasSideRail && "lg:w-full",
                      )}
                    >
                      <Search size={14} aria-hidden="true" className="shrink-0 text-ink-tertiary" />
                      <input
                        type="search"
                        data-workbench-search
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder={t("inbox.search")}
                        aria-label={t("inbox.search")}
                        className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-tertiary [&::-webkit-search-cancel-button]:hidden"
                      />
                    </label>
                  </div>

                  <div className={cn("grid grid-cols-1 gap-6", hasSideRail && "lg:grid-cols-[minmax(0,1fr)_240px] lg:items-start")}>
                    <div className="flex min-w-0 flex-col gap-5">
                      {visibleInboxRows.length > 0 && (
                        <section data-inbox-list className="overflow-hidden rounded-2xl bg-menu shadow-(--shadow-float)">
                          <header className="flex items-center justify-between gap-2 border-b border-ink/[0.05] px-4 py-3">
                            <h2 className="text-[13px] font-semibold text-ink">{t("inbox.workbench.waiting")}</h2>
                            <span className="text-[12px] tabular-nums text-ink-tertiary">{visibleInboxRows.length}</span>
                          </header>
                          <div className="divide-y divide-ink/[0.05] p-1.5">
                            {visibleInboxRows.map((row) => (
                              <InboxRowItem
                                key={row.id}
                                row={row}
                                now={now}
                                current={row.id === held}
                                onOpen={onOpenRow}
                                onAction={onActionRow}
                              />
                            ))}
                          </div>
                        </section>
                      )}

                      {(visibleActiveThreads.length > 0 || pinnedActive) && (scope === "all" || scope === "waiting" || scope === "working") && (
                        <section data-inbox-active className="overflow-hidden rounded-2xl bg-menu shadow-(--shadow-float)">
                          <header className="flex items-center justify-between gap-2 border-b border-ink/[0.05] px-4 py-3">
                            <div className="flex items-center gap-2">
                              <h2 className="text-[13px] font-semibold text-ink">{t("attention.title")}</h2>
                              <span className="text-[12px] tabular-nums text-ink-tertiary">{visibleActiveThreads.length}</span>
                            </div>
                            <button
                              type="button"
                              data-inbox-pin
                              onClick={() => setAttentionPinned(!pinnedActive)}
                              aria-label={t(pinnedActive ? "attention.unpin" : "attention.pin")}
                              title={t(pinnedActive ? "attention.unpin" : "attention.pin")}
                              className="flex size-7 items-center justify-center rounded-lg text-ink-secondary hover:bg-raised hover:text-ink"
                            >
                              {pinnedActive ? <PinOff size={14} aria-hidden="true" /> : <Pin size={14} aria-hidden="true" />}
                            </button>
                          </header>
                          {visibleActiveThreads.length > 0 && (
                            <div className="divide-y divide-ink/[0.05]">
                              {visibleActiveThreads.map((entry) => (
                                <WorkbenchThreadRow
                                  key={`${entry.kind}-${entry.kind === "bot" ? entry.botId : entry.groupId}-${entry.task.threadId}`}
                                  entry={entry}
                                  faces={faces}
                                  now={now}
                                  open={isOpenThread(entry, openThread)}
                                  onOpen={() => onJumpThread(entry)}
                                />
                              ))}
                            </div>
                          )}
                        </section>
                      )}

                      {(visibleFinishedThreads.length > 0 || visibleDoneRows.length > 0) && (
                        <section data-inbox-finished className="overflow-hidden rounded-2xl bg-menu shadow-(--shadow-float)">
                          <header className="flex items-center justify-between gap-2 border-b border-ink/[0.05] px-4 py-3">
                            <h2 className="text-[13px] font-semibold text-ink">{t("inbox.settled.title")}</h2>
                            <span className="text-[12px] tabular-nums text-ink-tertiary">
                              {visibleFinishedThreads.length + visibleDoneRows.length}
                            </span>
                          </header>
                          {displayedFinished.length > 0 && (
                            <div className="divide-y divide-ink/[0.05]">
                              {displayedFinished.map((entry) => (
                                <WorkbenchThreadRow
                                  key={`${entry.kind}-${entry.kind === "bot" ? entry.botId : entry.groupId}-${entry.task.threadId}`}
                                  entry={entry}
                                  faces={faces}
                                  now={now}
                                  open={isOpenThread(entry, openThread)}
                                  onOpen={() => onJumpThread(entry)}
                                  finishedRow
                                />
                              ))}
                            </div>
                          )}
                          {visibleFinishedThreads.length > INITIAL_FINISHED_SHOWN && (
                            <div className="border-t border-ink/[0.05] px-4 py-2.5 text-center">
                              <button
                                type="button"
                                onClick={() => setShowAllFinished((value) => !value)}
                                className="cursor-pointer text-[12.5px] font-medium text-ink-secondary hover:text-ink"
                              >
                                {showAllFinished
                                  ? t("inbox.workbench.showLess")
                                  : t("inbox.workbench.showAllFinished", { count: visibleFinishedThreads.length })}
                              </button>
                            </div>
                          )}
                          {visibleDoneRows.length > 0 && (
                            <div data-inbox-done className="border-t border-ink/[0.05] px-2 py-2">
                              <button
                                type="button"
                                data-inbox-done-toggle
                                aria-expanded={showDoneRows}
                                onClick={() => setShowDoneRows((value) => !value)}
                                className="flex w-full cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1.5 text-[12px] text-ink-secondary hover:bg-raised/70 hover:text-ink"
                              >
                                <Check size={13} aria-hidden="true" className="shrink-0" />
                                <span className="font-medium">{t("common.done")}</span>
                                <span className="tabular-nums text-ink-tertiary">{visibleDoneRows.length}</span>
                              </button>
                              {showDoneRows && (
                                <div className="mt-1 space-y-0.5">
                                  {visibleDoneRows.map((row) => (
                                    <InboxRowItem key={row.id} row={row} now={now} onOpen={onOpenRow} onAction={onActionRow} />
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </section>
                      )}

                      {!anyVisibleStream && (
                        <div data-inbox-filter-empty className="flex flex-col items-center gap-2 rounded-2xl bg-menu px-6 py-10 text-center shadow-(--shadow-float)">
                          <CheckCircle2 size={22} aria-hidden="true" className="text-ink-tertiary" />
                          <p className="text-[13.5px] font-medium text-ink">
                            {query.trim() ? t("inbox.noMatch") : t("inbox.filter.noMatch")}
                          </p>
                          {(query.trim() || filter.owner || scope !== "all" || readFilter !== "all") && (
                            <button
                              type="button"
                              onClick={clearFilters}
                              className="mt-1 cursor-pointer rounded-full bg-ink/[0.06] px-3 py-1 text-[12px] font-medium text-ink hover:bg-ink/[0.1]"
                            >
                              {t("inbox.filter.clear")}
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {hasSideRail && (
                      <div role="complementary" aria-label={t("inbox.workbench.bySource")} className="flex flex-col gap-4 lg:sticky lg:top-6">
                        {visiblePinnedThreads.length > 0 && (
                          <section data-inbox-pinned aria-label={t("sidebar.pinnedThreads.title")} className="overflow-hidden rounded-2xl bg-menu p-2 shadow-(--shadow-float)">
                            <div className="flex items-center gap-1.5 px-2.5 py-2 text-[12px] font-semibold text-ink-secondary">
                              <Pin size={12} aria-hidden="true" />
                              <span>{t("sidebar.pinnedThreads.title")}</span>
                            </div>
                            <div className="space-y-0.5">
                              {visiblePinnedThreads.map((entry) => {
                                const open = isOpenThread(entry, openThread);
                                return (
                                  <div key={`${entry.kind}-${entry.kind === "bot" ? entry.botId : entry.groupId}-${entry.task.threadId}`} className="group/pinned flex items-center gap-1">
                                    <button
                                      type="button"
                                      data-pinned-row
                                      aria-current={open ? "page" : undefined}
                                      data-open-thread={open || undefined}
                                      onClick={() => onJumpThread(entry)}
                                      className={cn(
                                        "flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[13px] text-ink hover:bg-menu-hover",
                                        open && "bg-raised",
                                      )}
                                    >
                                      <span data-pinned-title className="min-w-0 flex-1 truncate font-medium">
                                        {localizedTaskTitle(entry.task.title)}
                                      </span>
                                    </button>
                                    <button
                                      type="button"
                                      data-inbox-unpin
                                      aria-label={t("sidebar.bot.unpin")}
                                      title={t("sidebar.bot.unpin")}
                                      onClick={() => onUnpinThread(entry)}
                                      className="mr-1 flex size-6 shrink-0 items-center justify-center rounded-lg text-ink-tertiary opacity-0 hover:bg-raised hover:text-ink focus-visible:opacity-100 group-hover/pinned:opacity-100"
                                    >
                                      <PinOff size={12} aria-hidden="true" />
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          </section>
                        )}

                        {ownerBuckets.length > 0 && (
                          <section data-inbox-source-rail aria-label={t("inbox.workbench.bySource")} className="hidden overflow-hidden rounded-2xl bg-menu p-2 shadow-(--shadow-float) lg:block">
                            <div className="px-2.5 py-2 text-[12px] font-semibold text-ink-secondary">
                              {t("inbox.workbench.bySource")}
                            </div>
                            <div className="space-y-0.5">
                              <button
                                type="button"
                                data-workbench-source=""
                                onClick={() => setFilter({})}
                                className={cn(
                                  "flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] transition-colors",
                                  !filter.owner ? "bg-ink/[0.08] font-semibold text-ink" : "text-ink-secondary hover:bg-ink/[0.04] hover:text-ink",
                                )}
                              >
                                <span className="flex size-5 shrink-0 items-center justify-center">
                                  <Layers size={14} aria-hidden="true" />
                                </span>
                                <span className="min-w-0 flex-1 truncate">{t("inbox.workbench.allSources")}</span>
                                <span className={cn("text-[11px] tabular-nums", !filter.owner ? "font-semibold text-ink" : "text-ink-tertiary")}>
                                  {totalSourceCount}
                                </span>
                              </button>
                              {ownerBuckets.map((bucket) => {
                                const selected = filter.owner?.key === bucket.key;
                                const face = bucket.botId ? faces.find((item) => item.id === bucket.botId) : undefined;
                                const groupMembers = bucket.kind === "group" ? groupMemberFaces(bucket.memberIds, faces) : [];
                                return (
                                  <button
                                    key={bucket.key}
                                    type="button"
                                    data-workbench-source={bucket.key}
                                    onClick={() => setFilter({ owner: selected ? undefined : { key: bucket.key, name: bucket.name } })}
                                    className={cn(
                                      "flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] transition-colors",
                                      selected ? "bg-ink/[0.08] font-semibold text-ink" : "text-ink-secondary hover:bg-ink/[0.04] hover:text-ink",
                                    )}
                                  >
                                    {bucket.kind === "bot" ? (
                                      <span className="flex size-5 shrink-0 items-center justify-center">
                                        <BotAvatar
                                          bot={face ?? { name: bucket.name, color: "blue" }}
                                          state="happy"
                                          size={18}
                                          motion="none"
                                          motionKey={0}
                                          animated={false}
                                        />
                                      </span>
                                    ) : groupMembers.length > 0 ? (
                                      <WorkspaceAvatar members={groupMembers} size="xs" state="happy" />
                                    ) : (
                                      <span className="flex size-5 shrink-0 items-center justify-center">
                                        <Users size={14} aria-hidden="true" />
                                      </span>
                                    )}
                                    <span className="min-w-0 flex-1 truncate">{bucket.name}</span>
                                    <span className={cn("text-[11px] tabular-nums", selected ? "font-semibold text-ink" : "text-ink-tertiary")}>
                                      {bucket.count}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </section>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
        {marked && (
          <p role="status" data-inbox-marked className="flex shrink-0 items-center justify-center gap-1.5 border-t border-ink/[0.06] px-3 py-2.5 text-[12.5px] text-ink-tertiary">
            {t("inbox.markedRead")}<span aria-hidden="true">·</span>
            <button type="button" data-inbox-undo onClick={onUndo} className="font-medium text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
              {t("common.undo")}
            </button>
          </p>
        )}
      </div>
    </main>
  );
}
