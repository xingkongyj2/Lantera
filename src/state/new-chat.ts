import type { Dispatch } from "react";
import type { Action, AppState, Bot, Task } from "./store";

/** A blank new chat with one bot: shown in place of its open conversation and made into one by the first send. */
export type NewChat = { session: number; botId: string; projectId?: string; held: HeldAction[] };
type HeldAction = Extract<Action, { type: "setModel" } | { type: "updateTask" }>;
/** Makes the conversation a bot's blank chat stands for, as its first send would, and answers with its thread. */
export type MakeNewChatAction = { type: "makeNewChat"; botId: string; threadId: string; onMade: (threadId: string) => void; onError?: () => void };

const THREAD_PREFIX = "new-chat-";
export const newChatThreadId = (botId: string) => `${THREAD_PREFIX}${botId}`;
export const isNewChatThread = (threadId: unknown): threadId is string => typeof threadId === "string" && threadId.startsWith(THREAD_PREFIX);

const LEAVING = new Set<Action["type"]>(["select", "switchTask", "taskSwitched", "newGroupTask", "switchGroupTask", "openSignIn", "openDataResult", "showRoutines", "showTeamMap", "showWebPanel", "showPublishedApps", "showSkillBurgers"]);

/** The reducer's first step: `done` when the action belongs to the blank chat alone and the rest of the reducer must not
 * see it. A blank chat the person left for another bot waits in `parkedNewChat` and comes back when they open that bot
 * again; opening a conversation of its own bot ends it. */
export function reduceNewChat(state: AppState, action: Action): [state: AppState, done: boolean] {
  const open = state.newChat ?? null;
  const parked = state.parkedNewChat ?? null;
  if (action.type === "newTask" && action.cwd === undefined) {
    if (open?.botId === action.botId) return [open.projectId === action.projectId ? state : { ...state, newChat: { ...open, projectId: action.projectId } }, false];
    return [{ ...state, newChat: { session: action.blankChat ?? 0, botId: action.botId, projectId: action.projectId, held: [] }, parkedNewChat: open ?? (parked?.botId === action.botId ? null : parked) }, false];
  }
  if ("threadId" in action && isNewChatThread(action.threadId)) {
    const held = open && action.threadId === newChatThreadId(open.botId) && (action.type === "setModel" || action.type === "updateTask");
    return [held ? { ...state, newChat: { ...open, held: [...open.held, action] } } : state, true];
  }
  if (!LEAVING.has(action.type)) return [state, false];
  if (action.type === "select") {
    if (open?.botId === action.id) return [state, false];
    const back = parked?.botId === action.id ? parked : null;
    if (!back && !open) return [state, false];
    return [{ ...state, newChat: back, parkedNewChat: back ? open : open ?? parked }, false];
  }
  if (action.type === "taskSwitched") {
    if (action.bot.id === open?.botId) return [{ ...state, newChat: null }, false];
    return action.bot.id === parked?.botId ? [{ ...state, parkedNewChat: null }, false] : [state, false];
  }
  if (action.type === "switchTask" || action.type === "openSignIn" || action.type === "openDataResult") {
    const waiting = action.botId === open?.botId ? parked : action.botId === parked?.botId ? open : open ?? parked;
    return open || waiting !== parked ? [{ ...state, newChat: null, parkedNewChat: waiting }, false] : [state, false];
  }
  return open ? [{ ...state, newChat: null }, false] : [state, false];
}

/** The bot as the chat draws it while its blank chat is open: no messages, not busy, the choices made so far. */
export function newChatBot(bot: Bot, open: NewChat | null | undefined): Bot {
  if (open?.botId !== bot.id) return bot;
  let shown: Bot = {
    ...bot, threadId: newChatThreadId(bot.id), messages: [], activeLeafId: null, hasMore: false, busy: false, activity: undefined,
    turnStartedAt: null, waitingForTeammates: false, pinnedMessageId: undefined, awaitingThreadSnapshot: false, switchingTo: undefined,
  };
  for (const held of open.held) {
    if (held.type === "setModel") shown = { ...shown, modelSelection: held.selection };
    else {
      const { modelSelection, approvalMode, autoApprove } = held.patch;
      shown = { ...shown, ...(modelSelection ? { modelSelection } : {}), ...(approvalMode ? { approvalMode } : {}), ...(autoApprove === undefined ? {} : { autoApprove }) };
    }
  }
  return shown;
}

/** The surface choice pinned on a blank new chat before its first send creates the thread, or undefined if none. */
export function newChatSurface(open: NewChat | null | undefined, botId: string | undefined): NonNullable<Task["surface"]> | null | undefined {
  if (!open || !botId || open.botId !== botId) return undefined;
  let surface: NonNullable<Task["surface"]> | null | undefined;
  for (const held of open.held) {
    if (held.type === "updateTask" && Object.hasOwn(held.patch, "surface")) {
      surface = held.patch.surface ?? null;
    }
  }
  return surface;
}

type Effects = {
  state: () => AppState;
  rawDispatch: Dispatch<Action>;
  dispatch: Dispatch<Action>;
  create: (botId: string, projectId: string | undefined) => Promise<{ bot: Bot }>;
  navigated: (botId: string) => void;
  showError: (error: unknown) => void;
  /** Settles once the conversation's held settings (approval mode, model) are saved, as a send waits for them. */
  settled: (botId: string, threadId: string) => Promise<unknown>;
};

/** The store's effects for the blank chat, answering true for an action they took. While a bot's blank chat is open, a
 * send to the conversation it covers goes into the blank chat too. The first send makes the conversation, once per blank
 * chat however many arrive while it is being made, then each is sent into it. The conversation opens if the person is
 * still in that blank chat when it is made, and otherwise lands on the bot they left it for. A Live call started in the
 * blank chat makes it the same way. */
export function createNewChat(effects: Effects) {
  const making = new Map<number, Promise<string>>(), heldWhileMaking = new Map<number, HeldAction[]>();
  let sessions = 0;
  const make = (open: NewChat) => {
    heldWhileMaking.set(open.session, open.held);
    const made = effects.create(open.botId, open.projectId).then(({ bot }) => {
      const now = effects.state();
      const same = (draft: NewChat | null | undefined) => draft?.session === open.session && draft.botId === open.botId;
      if (same(now.newChat) || same(now.parkedNewChat)) effects.dispatch({ type: "taskSwitched", bot });
      for (const held of heldWhileMaking.get(open.session) ?? open.held) effects.dispatch({ ...held, threadId: bot.threadId });
      return bot.threadId;
    });
    making.set(open.session, made);
    void made.finally(() => { making.delete(open.session); heldWhileMaking.delete(open.session); }).catch(() => {});
    return made;
  };
  return (action: Action): boolean => {
    if (action.type === "newTask" && action.cwd === undefined) {
      effects.navigated(action.botId);
      effects.rawDispatch({ ...action, blankChat: ++sessions });
      focusComposer();
      return true;
    }
    const state = effects.state(), open = state.newChat;
    const intoBlank = action.type === "send" && open?.botId === action.botId && action.threadId === state.bots.find((bot) => bot.id === action.botId)?.threadId;
    if (!intoBlank && !("threadId" in action && isNewChatThread(action.threadId))) return false;
    const conversationFor = (botId: string) => open?.botId === botId ? making.get(open.session) ?? make(open) : null;
    if (action.type === "makeNewChat") {
      const made = conversationFor(action.botId);
      if (!made) action.onError?.();
      else made.then((threadId) => effects.settled(action.botId, threadId).then(() => action.onMade(threadId)))
        .catch((error: unknown) => {
          action.onError?.();
          effects.showError(error);
        });
      return true;
    }
    if (action.type !== "send") {
      effects.rawDispatch(action);
      const after = effects.state().newChat;
      if (after && heldWhileMaking.has(after.session)) heldWhileMaking.set(after.session, after.held);
      return true;
    }
    const made = conversationFor(action.botId);
    if (!made) {
      action.onError?.();
      return true;
    }
    made.then((threadId) => effects.dispatch({ ...action, threadId }), (error: unknown) => {
      effects.showError(error);
      action.onError?.();
    });
    return true;
  };
}

function focusComposer() {
  if (typeof requestAnimationFrame !== "function" || window.matchMedia?.("(hover: none) and (pointer: coarse)").matches) return;
  requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('main[data-look="chat"] textarea')?.focus()));
}
