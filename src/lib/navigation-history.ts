import { useCallback, useEffect, useRef, useSyncExternalStore, type Dispatch } from "react";

import type { RoutineRunStatusFilter } from "@/lib/routines";
import { closeInbox, openInbox } from "@/state/inbox";
import type { Action, AppState } from "@/state/store";

export type NavEntry =
  | { kind: "inbox"; reading: string | null }
  | {
      kind: "routines";
      section?: "schedule" | "logs";
      view?: "calendar" | "list";
      botId?: string;
      routineId?: string;
      runStatus?: RoutineRunStatusFilter;
    }
  | { kind: "team-map" }
  | { kind: "published-apps" }
  | { kind: "skill-burgers" }
  | { kind: "web-panel"; webPanelId: string }
  | { kind: "local-vm"; botId: string }
  | { kind: "group"; groupId: string; threadId?: string }
  | { kind: "bot"; botId: string; threadId?: string; drafting?: boolean };

export interface NavSnapshot {
  key: string;
  entry: NavEntry;
}

export interface HistoryState {
  entries: NavSnapshot[];
  index: number;
}

export const MAX_NAV_HISTORY = 80;
export const EMPTY_HISTORY: HistoryState = { entries: [], index: -1 };

export type HistorySourceState = Pick<
  AppState,
  "hydrated" | "activeView" | "selectedId" | "bots" | "groups" | "newChat" | "routinesFocus" | "webPanelId"
>;

export function snapshotFromApp({
  state,
  inboxFullPage,
  inboxReading,
  localVmBotId,
}: {
  state: HistorySourceState;
  inboxFullPage: boolean;
  inboxReading: string | null;
  localVmBotId: string | null;
}): NavSnapshot | null {
  if (!state.hydrated) return null;

  if (inboxFullPage) {
    return {
      key: `inbox:${inboxReading ?? ""}`,
      entry: { kind: "inbox", reading: inboxReading },
    };
  }

  if (state.activeView === "routines") {
    const focus = state.routinesFocus;
    return {
      key: `routines:${focus.section ?? ""}:${focus.view ?? ""}:${focus.botId ?? ""}:${focus.routineId ?? ""}:${focus.runStatus ?? ""}`,
      entry: {
        kind: "routines",
        section: focus.section,
        view: focus.view,
        botId: focus.botId,
        routineId: focus.routineId,
        runStatus: focus.runStatus,
      },
    };
  }

  if (state.activeView === "team-map") {
    return { key: "team-map", entry: { kind: "team-map" } };
  }

  if (state.activeView === "published-apps") {
    return { key: "published-apps", entry: { kind: "published-apps" } };
  }

  if (state.activeView === "skill-burgers") {
    return { key: "skill-burgers", entry: { kind: "skill-burgers" } };
  }

  if (state.activeView === "web-panel") {
    if (!state.webPanelId) return null;
    return {
      key: `web-panel:${state.webPanelId}`,
      entry: { kind: "web-panel", webPanelId: state.webPanelId },
    };
  }

  if (localVmBotId) {
    return {
      key: `local-vm:${localVmBotId}`,
      entry: { kind: "local-vm", botId: localVmBotId },
    };
  }

  const group = state.groups.find((candidate) => candidate.id === state.selectedId);
  if (group) {
    return {
      key: `group:${group.id}:${group.threadId ?? ""}`,
      entry: { kind: "group", groupId: group.id, threadId: group.threadId },
    };
  }

  const bot = state.bots.find((candidate) => candidate.id === state.selectedId) ?? state.bots[0];
  if (!bot || bot.hidden) return null;

  const drafting = state.newChat?.botId === bot.id;
  if (drafting) {
    return {
      key: `bot:${bot.id}:draft`,
      entry: { kind: "bot", botId: bot.id, drafting: true },
    };
  }

  const threadId = bot.switchingTo ?? bot.threadId;
  return {
    key: `bot:${bot.id}:${threadId ?? ""}`,
    entry: { kind: "bot", botId: bot.id, threadId },
  };
}

export function isNavEntryValid(
  entry: NavEntry,
  state: Pick<AppState, "bots" | "groups">,
): boolean {
  if (entry.kind === "bot" || entry.kind === "local-vm") {
    return state.bots.some((candidate) => candidate.id === entry.botId && !candidate.hidden);
  }
  if (entry.kind === "group") {
    return state.groups.some((candidate) => candidate.id === entry.groupId);
  }
  return true;
}

export function recordHistory(history: HistoryState, next: NavSnapshot): HistoryState {
  const current = history.index >= 0 ? history.entries[history.index] : undefined;
  if (current?.key === next.key) return history;

  // When a blank draft conversation resolves to its persisted thread ID, update that entry in place.
  if (
    current &&
    current.entry.kind === "bot" &&
    current.entry.drafting &&
    next.entry.kind === "bot" &&
    !next.entry.drafting &&
    current.entry.botId === next.entry.botId
  ) {
    const updated = history.entries.slice(0, history.index + 1);
    updated[history.index] = next;
    return { entries: updated, index: history.index };
  }

  const truncated = history.entries.slice(0, history.index + 1);
  truncated.push(next);
  const overflow = truncated.length - MAX_NAV_HISTORY;
  const entries = overflow > 0 ? truncated.slice(overflow) : truncated;
  return { entries, index: entries.length - 1 };
}

export function stepHistory(
  history: HistoryState,
  delta: -1 | 1,
  isValid: (entry: NavEntry) => boolean,
): { nextHistory: HistoryState; target: NavSnapshot } | null {
  let cursor = history.index + delta;
  while (cursor >= 0 && cursor < history.entries.length) {
    const candidate = history.entries[cursor]!;
    if (isValid(candidate.entry)) {
      return {
        nextHistory: { entries: history.entries, index: cursor },
        target: candidate,
      };
    }
    cursor += delta;
  }
  return null;
}

export function applyNavEntry(
  target: NavEntry,
  {
    state,
    inboxOpen,
    dispatch,
    openInboxPage = openInbox,
    closeInboxPage = closeInbox,
    setLocalVmBotId,
  }: {
    state: Pick<AppState, "bots" | "groups">;
    inboxOpen: boolean;
    dispatch: Dispatch<Action>;
    openInboxPage?: (at?: { reading?: string }) => void;
    closeInboxPage?: () => void;
    setLocalVmBotId: (botId: string | null) => void;
  },
): void {
  if (target.kind === "inbox") {
    setLocalVmBotId(null);
    dispatch({ type: "showChat" });
    openInboxPage(target.reading ? { reading: target.reading } : {});
    return;
  }

  if (inboxOpen) closeInboxPage();

  if (target.kind === "routines") {
    setLocalVmBotId(null);
    dispatch({
      type: "showRoutines",
      section: target.section,
      view: target.view,
      botId: target.botId,
      routineId: target.routineId,
      runStatus: target.runStatus,
    });
    return;
  }

  if (target.kind === "team-map") {
    setLocalVmBotId(null);
    dispatch({ type: "showTeamMap" });
    return;
  }

  if (target.kind === "published-apps") {
    setLocalVmBotId(null);
    dispatch({ type: "showPublishedApps" });
    return;
  }

  if (target.kind === "skill-burgers") {
    setLocalVmBotId(null);
    dispatch({ type: "showSkillBurgers" });
    return;
  }

  if (target.kind === "web-panel") {
    setLocalVmBotId(null);
    dispatch({ type: "showWebPanel", id: target.webPanelId });
    return;
  }

  if (target.kind === "local-vm") {
    dispatch({ type: "select", id: target.botId });
    setLocalVmBotId(target.botId);
    return;
  }

  if (target.kind === "group") {
    setLocalVmBotId(null);
    dispatch({ type: "select", id: target.groupId });
    const group = state.groups.find((candidate) => candidate.id === target.groupId);
    if (
      target.threadId &&
      group &&
      group.threadId !== target.threadId &&
      group.tasks?.some((task) => task.threadId === target.threadId)
    ) {
      dispatch({ type: "switchGroupTask", groupId: target.groupId, threadId: target.threadId });
    }
    return;
  }

  setLocalVmBotId(null);
  if (target.drafting) {
    dispatch({ type: "newTask", botId: target.botId });
    return;
  }

  dispatch({ type: "select", id: target.botId });
  const bot = state.bots.find((candidate) => candidate.id === target.botId);
  const currentThread = bot ? (bot.switchingTo ?? bot.threadId) : undefined;
  if (
    target.threadId &&
    bot &&
    currentThread !== target.threadId &&
    (bot.tasks?.some((task) => task.threadId === target.threadId) || bot.threadId === target.threadId)
  ) {
    dispatch({ type: "switchTask", botId: target.botId, threadId: target.threadId });
  }
}

interface NavControlsSnapshot {
  canGoBack: boolean;
  canGoForward: boolean;
}

const listeners = new Set<() => void>();
let controlsSnapshot: NavControlsSnapshot = { canGoBack: false, canGoForward: false };
let stepHandler: ((delta: -1 | 1) => void) | null = null;

function emitControls() {
  for (const listener of listeners) listener();
}

function setControlsSnapshot(next: NavControlsSnapshot) {
  if (
    next.canGoBack === controlsSnapshot.canGoBack &&
    next.canGoForward === controlsSnapshot.canGoForward
  ) {
    return;
  }
  controlsSnapshot = next;
  emitControls();
}

export function navigateBack(): void {
  stepHandler?.(-1);
}

export function navigateForward(): void {
  stepHandler?.(1);
}

export function resetNavigationControls(): void {
  stepHandler = null;
  setControlsSnapshot({ canGoBack: false, canGoForward: false });
}

export function setNavigationControlsForTest(next: NavControlsSnapshot, onStep: (delta: -1 | 1) => void): void {
  stepHandler = onStep;
  setControlsSnapshot(next);
}

export function useNavigationHistoryControls(): NavControlsSnapshot & {
  goBack: () => void;
  goForward: () => void;
} {
  const snapshot = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    () => controlsSnapshot,
    () => controlsSnapshot,
  );
  return {
    ...snapshot,
    goBack: navigateBack,
    goForward: navigateForward,
  };
}

export function useNavigationHistoryTracker({
  state,
  inboxFullPage,
  inboxReading,
  localVmBotId,
  setLocalVmBotId,
  dispatch,
}: {
  state: HistorySourceState;
  inboxFullPage: boolean;
  inboxReading: string | null;
  localVmBotId: string | null;
  setLocalVmBotId: (botId: string | null) => void;
  dispatch: Dispatch<Action>;
}): void {
  const historyRef = useRef<HistoryState>(EMPTY_HISTORY);
  const pendingReplayRef = useRef<{ targetKey: string; fromKey: string; expiresAt: number } | null>(null);
  const latestRef = useRef({ state, inboxFullPage, setLocalVmBotId, dispatch });
  latestRef.current = { state, inboxFullPage, setLocalVmBotId, dispatch };

  const snapshot = snapshotFromApp({ state, inboxFullPage, inboxReading, localVmBotId });
  const snapshotKey = snapshot?.key ?? null;

  const syncControls = useCallback(() => {
    const currentState = latestRef.current.state;
    const isValid = (entry: NavEntry) => isNavEntryValid(entry, currentState);
    setControlsSnapshot({
      canGoBack: stepHistory(historyRef.current, -1, isValid) !== null,
      canGoForward: stepHistory(historyRef.current, 1, isValid) !== null,
    });
  }, []);

  useEffect(() => {
    if (!snapshot) return;

    const pending = pendingReplayRef.current;
    if (pending) {
      if (snapshot.key === pending.targetKey) {
        pendingReplayRef.current = null;
        syncControls();
        return;
      }
      if (snapshot.key === pending.fromKey && Date.now() < pending.expiresAt) {
        return;
      }
      pendingReplayRef.current = null;
    }

    historyRef.current = recordHistory(historyRef.current, snapshot);
    syncControls();
  }, [snapshotKey, snapshot, state.bots, state.groups, syncControls]);

  useEffect(() => {
    stepHandler = (delta: -1 | 1) => {
      const { state: currentState, inboxFullPage: currentInboxOpen, setLocalVmBotId: setVm, dispatch: currentDispatch } = latestRef.current;
      const stepped = stepHistory(historyRef.current, delta, (entry) => isNavEntryValid(entry, currentState));
      if (!stepped) return;
      const fromKey = historyRef.current.entries[historyRef.current.index]?.key ?? "";
      historyRef.current = stepped.nextHistory;
      pendingReplayRef.current = {
        targetKey: stepped.target.key,
        fromKey,
        expiresAt: Date.now() + 2_000,
      };
      syncControls();
      applyNavEntry(stepped.target.entry, {
        state: currentState,
        inboxOpen: currentInboxOpen,
        dispatch: currentDispatch,
        setLocalVmBotId: setVm,
      });
    };
    return () => {
      resetNavigationControls();
    };
  }, [syncControls]);
}
