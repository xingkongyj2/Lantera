import { backgroundTextSlots, type JobSlots } from "./job-slots.ts";

export const LANE_OPENING_TIMEOUT_MS = 10_000;
const ASK_MAX_CHARS = 800;
const LINE_MAX_CHARS = 280;

export function laneOpeningPrompt(ask: string, botName: string, language?: string): string {
  const request = ask.trim().slice(0, ASK_MAX_CHARS);
  if (language && /^zh(?:-|$)/i.test(language.trim())) {
    return [
      `机器人「${botName}」在群聊里工作。群里最新的一条请求是：`,
      request,
      "机器人正在和这个人单独开一个对话来推进这件事。请用一句简短自然的话说出现在的情况和接下来要做什么，像平时说话一样。只回复这句话本身：纯文本，不要引号、标题或问候。",
    ].join("\n");
  }
  return [
    `The bot "${botName}" works in a group chat. The latest request there is:`,
    request,
    "The bot is opening its own conversation with this person to get this done. Say in one short, natural sentence what the situation is and what the bot is about to do next, the way you would say it to a person. Reply with that sentence only: plain text, no quotes, no heading, no greeting.",
  ].join("\n");
}

/** One sentence the bot says when it opens its own conversation for a room's work, so the conversation starts with a
 * situation rather than a copy of the room. */
export function laneOpeningFromLlm(reply: string): string | null {
  const text = reply.replace(/\s+/g, " ")
    .replace(/^[\s"'“”‘’「」『』【】]+|[\s"'“”‘’「」『』【】]+$/g, "")
    .trim();
  if (!text) return null;
  return text.length > LINE_MAX_CHARS ? `${text.slice(0, LINE_MAX_CHARS - 1)}…` : text;
}

export async function generateLaneOpening(
  provider: { generateText?: (prompt: string, options?: { signal?: AbortSignal }) => Promise<string> },
  input: { ask: string; botName: string; language?: string },
  slots: JobSlots = backgroundTextSlots,
): Promise<string | null> {
  const prompt = laneOpeningPrompt(input.ask, input.botName, input.language);
  return new Promise<string | null>((answer) => {
    void slots.run(async () => {
      const expiry = new AbortController();
      const timer = setTimeout(() => {
        expiry.abort();
        answer(null);
      }, LANE_OPENING_TIMEOUT_MS);
      try {
        const reply = await provider.generateText!(prompt, { signal: expiry.signal });
        if (expiry.signal.aborted) return;
        answer(laneOpeningFromLlm(reply));
      } catch {
        if (!expiry.signal.aborted) answer(null);
      } finally {
        clearTimeout(timer);
      }
    }, { interactive: true }).catch(() => answer(null));
  });
}
