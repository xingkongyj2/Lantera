import { HELD_FOR_PLACE } from "./message-history";
import type { Message } from "./store";

/** The rows of a conversation the reader left, kept so switching back draws them at once instead of waiting for the
 * server's page. Only the newest `HELD_FOR_PLACE` rows are kept: the same run a fresh snapshot would have to page back. */
export interface HeldThreadRows {
  messages: Message[];
  hasMore?: boolean;
  activeLeafId?: string | null;
  pinnedMessageId?: string;
}

const MAX_HELD_THREADS = 8;
const held = new Map<string, HeldThreadRows>();

export function holdThreadRows(threadId: string, rows: HeldThreadRows): void {
  const messages = rows.messages ?? [];
  if (!threadId || messages.length === 0) return;
  held.delete(threadId);
  held.set(threadId, messages.length > HELD_FOR_PLACE
    ? { ...rows, messages: messages.slice(-HELD_FOR_PLACE), hasMore: true }
    : { ...rows, messages });
  if (held.size > MAX_HELD_THREADS) held.delete(held.keys().next().value!);
}

export function readThreadRows(threadId: string): HeldThreadRows | undefined {
  return held.get(threadId);
}

/** The rows are back in the bot, so the copy held here is no longer the only place they exist. */
export function dropThreadRows(threadId: string): void {
  held.delete(threadId);
}

/** Tests only. */
export function forgetThreadRows(): void {
  held.clear();
}
