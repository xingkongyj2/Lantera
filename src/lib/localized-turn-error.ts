import { activeLocale, t } from "@/lib/i18n";
import { isBrowserControlRefusalMessage } from "../../shared/browser-control-refusal";

const SPLIT_AND_MORE = /^(“[^”]+”(?:, “[^”]+”)*) and (\d+) more$/;
const SPLIT_PAIR = /^(“[^”]+”(?:, “[^”]+”)*) and (“[^”]+”)$/;

export function formatCallListForLocale(raw: string): string {
  if (activeLocale() === "en") return raw;
  const more = SPLIT_AND_MORE.exec(raw);
  if (more) return `${more[1]!.replaceAll(", ", "、")} 等额外 ${more[2]!} 项`;
  const pair = SPLIT_PAIR.exec(raw);
  if (pair) return `${pair[1]!.replaceAll(", ", "、")} 和 ${pair[2]!}`;
  return raw;
}

export function isBrowserControlFailure(tool: { name?: string; nameCode?: string } | undefined, cause?: string): boolean {
  if (tool?.nameCode === "chat.notice.browserHeldPaused" || tool?.nameCode === "chat.notice.browserHeldSimple") return true;
  return isBrowserControlRefusalMessage(cause) || isBrowserControlRefusalMessage(tool?.name);
}

const TOOL_MIXED = /^Stopped because (?:the tool calls? )(.+?) failed and (.+?) (?:wasn't|weren't) allowed\. The bot's reply isn't proof the work was done; the failed step shows the error\.$/;
const TOOL_FAILED = /^Stopped because (?:the tool calls? )(.+?) failed\. The bot's reply isn't proof the work was done; the failed step shows the error\.$/;
const TOOL_DENIED = /^Stopped because (?:the tool calls? )(.+?) (?:wasn't|weren't) allowed\. The bot's reply isn't proof the work was done; that step didn't run\.$/;
const TOOL_GENERIC = /^Stopped because a tool call failed\. The bot's reply isn't proof the work was done; the failed step shows the error\.$/;
const BROWSER_HELD_PAUSED = /^Paused because you still control the browser \((.+?) couldn't run\)\. Hand control back so the bot can continue\.$/;
const NUDGE_LIMIT = /^Stopped after (\d+) announcement nudges without a verified final answer\./;
const NUDGE_STALLED = /^The model announced another action without tool progress after a nudge\./;
const TOOL_CALL_LIMIT = /^Stopped after (\d+) tool calls without a final answer\./;
const STEP_LIMIT = /^Stopped after (\d+) steps without a final answer\./;
const REPEAT_FAILED = /^The model kept repeating a call to (.+?) that had already failed (\d+) times the same way, so the turn was stopped\./;
const REPEAT_SAME = /^The model made the same call to (.+?) (\d+) times and got the same answer each time, so the turn was stopped\./;
const INCOMPLETE_REPLY = /^provider did not finish the response \((.+)\)$/;
const CREDITS_OUT = /^Your (.+?) account is out of credits(.*)\. Add credits with \1, then run it again\.$/;
const RATE_LIMITED = /^(.+?) hit a rate limit(.*)\. Wait a minute, then run it again\.$/;
const OVERLOADED = /^(.+?) is overloaded right now(.*)\. This is usually temporary, so try again in a few minutes\.$/;
const SERVER_PROBLEM = /^(.+?) had a temporary server problem(.*)\. Try again in a few minutes\.$/;
const PROVIDER_STOPPED = /^(.+?) stopped with an error(.*)\.$/;

export function localizeTurnError(raw: string): string | null {
  if (activeLocale() === "en") return null;
  const text = raw.trim();
  if (!text) return null;
  const heldPaused = BROWSER_HELD_PAUSED.exec(text);
  if (heldPaused) return t("chat.notice.browserHeldPaused", { call: heldPaused[1]! });
  if (isBrowserControlRefusalMessage(text)) return t("chat.notice.browserHeldSimple");
  const mixed = TOOL_MIXED.exec(text);
  if (mixed) return t("chat.notice.toolCallFailedAndDeniedOne", { failed: formatCallListForLocale(mixed[1]!), denied: formatCallListForLocale(mixed[2]!) });
  const failed = TOOL_FAILED.exec(text);
  if (failed) return t("chat.notice.toolCallFailedOne", { calls: formatCallListForLocale(failed[1]!) });
  const denied = TOOL_DENIED.exec(text);
  if (denied) return t("chat.notice.toolCallDeniedOne", { calls: formatCallListForLocale(denied[1]!) });
  if (TOOL_GENERIC.test(text)) return t("chat.notice.toolCallGeneric");
  const nudgeLimit = NUDGE_LIMIT.exec(text);
  if (nudgeLimit) return t("chat.notice.nudgeLimit", { count: nudgeLimit[1]! });
  if (NUDGE_STALLED.test(text)) return t("chat.notice.nudgeStalled");
  const callLimit = TOOL_CALL_LIMIT.exec(text);
  if (callLimit) return t("chat.notice.turnToolCallLimit", { limit: callLimit[1]! });
  const stepLimit = STEP_LIMIT.exec(text);
  if (stepLimit) return t("chat.error.stepLimitReached", { count: stepLimit[1]! });
  const repeatFailed = REPEAT_FAILED.exec(text);
  if (repeatFailed) return t("chat.notice.repeatFailedLimit", { name: repeatFailed[1]!, count: repeatFailed[2]! });
  const repeatSame = REPEAT_SAME.exec(text);
  if (repeatSame) return t("chat.notice.repeatSameLimit", { name: repeatSame[1]!, count: repeatSame[2]! });
  if (text === "provider returned an empty response") return t("chat.notice.emptyAiReply");
  const incomplete = INCOMPLETE_REPLY.exec(text);
  if (incomplete) return t("chat.notice.incompleteAiReply", { reason: incomplete[1]! });
  const credits = CREDITS_OUT.exec(text);
  if (credits) return t("chat.error.creditsOut", { provider: credits[1]!, detail: credits[2]! });
  const rate = RATE_LIMITED.exec(text);
  if (rate) return t("chat.error.rateLimited", { provider: rate[1]!, detail: rate[2]! });
  const overloaded = OVERLOADED.exec(text);
  if (overloaded) return t("chat.error.overloaded", { provider: overloaded[1]!, detail: overloaded[2]! });
  const server = SERVER_PROBLEM.exec(text);
  if (server) return t("chat.error.temporaryProblem", { provider: server[1]!, detail: server[2]! });
  const stopped = PROVIDER_STOPPED.exec(text);
  if (stopped) return t("chat.error.providerStopped", { provider: stopped[1]!, detail: stopped[2]! });
  return null;
}
