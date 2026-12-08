// Why a chat-engine turn (openai-chat.ts) stopped on a tool call that failed or was not allowed: which calls, so the
// person, a routine's run log and a Chief read the cause. The calls' own output stays in their steps: a tool's error text
// ("403", "quota exceeded") must not read as the engine's own sign-in or usage limit to the failure classifiers.
import type { ServerText } from "../../shared/server-text.ts";
import { noticeFailure } from "../chat-notices.ts";

const SHOWN = 3;
const NAME_CHARS = 80;

const quoted = (name: string) => `“${name.length > NAME_CHARS ? `${name.slice(0, NAME_CHARS - 1)}…` : name}”`;

function list(names: readonly string[]): string {
  const shown = names.slice(0, SHOWN).map(quoted);
  const more = names.length - shown.length;
  if (more > 0) return `${shown.join(", ")} and ${more} more`;
  return shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}` : shown[0] ?? "";
}

/** `failed`: the calls whose result was a failure, in order, refused ones included; `refused`: the ones not allowed. */
export function toolFailureMessage(failed: readonly string[], refused: readonly string[]): string {
  const notAllowed = [...new Set(refused)];
  const broke = [...new Set(failed)].filter((name) => !notAllowed.includes(name));
  const calls = (names: readonly string[]) => `${names.length === 1 ? "the tool call" : "the tool calls"} ${list(names)}`;
  const wasnt = notAllowed.length === 1 ? "wasn't allowed" : "weren't allowed";
  const why = broke.length && notAllowed.length ? `${calls(broke)} failed and ${list(notAllowed)} ${wasnt}`
    : broke.length ? `${calls(broke)} failed`
    : notAllowed.length ? `${calls(notAllowed)} ${wasnt}`
    : "a tool call failed";
  const after = broke.length || !notAllowed.length ? "the failed step shows the error" : "that step didn't run";
  return `Stopped because ${why}. The bot's reply isn't proof the work was done; ${after}.`;
}

export function toolFailureNotice(
  failed: readonly string[],
  refused: readonly string[],
  options?: { browserHeld?: boolean },
): { message: string; text: ServerText } {
  const notAllowed = [...new Set(refused)];
  const broke = [...new Set(failed)].filter((name) => !notAllowed.includes(name));
  if (options?.browserHeld && broke.length > 0 && notAllowed.length === 0) {
    const call = broke[0]!.length > NAME_CHARS ? `${broke[0]!.slice(0, NAME_CHARS - 1)}…` : broke[0]!;
    return noticeFailure("chat.notice.browserHeldPaused", { call });
  }
  const message = toolFailureMessage(failed, refused);
  let text: ServerText;
  if (broke.length && notAllowed.length) {
    const failedPart = `${broke.length === 1 ? "the tool call" : "the tool calls"} ${list(broke)}`;
    text = noticeFailure(
      notAllowed.length === 1 ? "chat.notice.toolCallFailedAndDeniedOne" : "chat.notice.toolCallFailedAndDeniedMany",
      { failed: failedPart, denied: list(notAllowed) },
    ).text;
  } else if (broke.length) {
    text = noticeFailure(broke.length === 1 ? "chat.notice.toolCallFailedOne" : "chat.notice.toolCallFailedMany", { calls: list(broke) }).text;
  } else if (notAllowed.length) {
    text = noticeFailure(notAllowed.length === 1 ? "chat.notice.toolCallDeniedOne" : "chat.notice.toolCallDeniedMany", { calls: list(notAllowed) }).text;
  } else {
    text = noticeFailure("chat.notice.toolCallGeneric").text;
  }
  return { message, text };
}
