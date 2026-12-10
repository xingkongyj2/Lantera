import { readThreadRows } from "./thread-rows";
import type { Bot } from "./store";

export interface ShownThread {
  /** The conversation the chat draws. While a switch is on its way the app already names its target, so the pane moves
   * to it at once instead of waiting for the snapshot to come back. */
  bot: Bot;
  /** The target's rows are not local: the chat keeps its space steady and shows its loader once the wait is long. */
  pending: boolean;
}

export function shownThread(bot: Bot): ShownThread {
  const target = bot.switchingTo;
  if (!target || target === bot.threadId) return { bot, pending: false };
  // A send names the thread it was written in, so the composer stays usable: what the person types goes to what they see.
  const held = readThreadRows(target);
  if (held) return { bot: { ...bot, ...held, threadId: target }, pending: false };
  return {
    bot: { ...bot, threadId: target, messages: [], hasMore: undefined, activeLeafId: undefined, pinnedMessageId: undefined },
    pending: true,
  };
}
