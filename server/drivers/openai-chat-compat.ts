import { createHash } from "node:crypto";
import type { OpenAIChatMessage } from "./openai-chat.ts";
import type { ThinkingProtocol } from "../../shared/api-providers.ts";

export interface DeliveredUserMessage {
  text: string;
  sent: string;
  volatile?: string;
  after: string;
}

const MAX_REPLAY_EXTRA_BYTES = 24_000;
export const fingerprintUserMessage = (text: string) => createHash("sha256").update(text).digest("base64url");

export function replayDelivered(
  transcript: ReadonlyArray<{ role: "user" | "assistant"; text: string }>,
  records: readonly DeliveredUserMessage[],
): { content: Map<number, string>; matched: DeliveredUserMessage[]; volatile: string | undefined } {
  const found: Array<{ index: number; record: DeliveredUserMessage }> = [];
  let next = records.length - 1;
  for (let index = transcript.length - 1; index >= 0 && next >= 0; index--) {
    const message = transcript[index]!;
    if (message.role !== "user" || !message.text) continue;
    const after = index > 0 ? fingerprintUserMessage(transcript[index - 1]!.text) : undefined;
    for (let at = next; at >= 0; at--) {
      const record = records[at]!;
      if (record.text !== message.text && !record.text.endsWith("\n\n" + message.text)) continue;
      if (after !== undefined && record.after !== after) continue;
      found.unshift({ index, record });
      next = at - 1;
      break;
    }
  }
  const content = new Map<number, string>();
  let volatile: string | undefined;
  let budget = MAX_REPLAY_EXTRA_BYTES;
  for (const { index, record } of found) {
    const extra = Buffer.byteLength(record.sent) - Buffer.byteLength(transcript[index]!.text);
    if (extra > budget) break;
    budget -= extra;
    content.set(index, record.sent);
    if (record.volatile !== undefined) volatile = record.volatile;
  }
  return { content, matched: found.map(({ record }) => record), volatile };
}

export type ResolvedThinkingProtocol = Exclude<ThinkingProtocol, "auto">;

const STREAM_OPTIONS_RE = /stream_options|include_usage/i;
const MAX_TOKENS_RE = /max_(?:completion_)?tokens|output tokens|completion tokens|maximum context|context length/i;
const CONTEXT_LENGTH_RE = /(?:context length|context window)\D{0,12}(\d[\d,]*)/i;
const INPUT_TOKENS_PATTERNS = [
  /(\d[\d,]*)\s*tokens?\s*from the (?:input|prompt|messages)/i,
  /(?:has|contains|with)\s*(\d[\d,]*)\s*(?:input|prompt)\s*tokens?/i,
  /(\d[\d,]*)\s*(?:input|prompt)\s*tokens?/i,
];

function parseCount(match: RegExpExecArray | null): number {
  return match ? Number(match[1]!.replaceAll(",", "")) || 0 : 0;
}

function contextHeadroom(message: string): number {
  const windowSize = parseCount(CONTEXT_LENGTH_RE.exec(message));
  if (windowSize < 1024) return 0;
  let used = 0;
  for (const pattern of INPUT_TOKENS_PATTERNS) {
    used = parseCount(pattern.exec(message));
    if (used > 0) break;
  }
  if (!used || used >= windowSize) return 0;
  return Math.max(0, windowSize - used - Math.max(256, Math.floor(windowSize / 50)));
}

/** DeepSeek-chat rejects thinking fields & historical reasoning_content; DeepSeek reasoning models require reasoning_content on assistant messages during tool replay. */
export function prepareSheetMateMessages(
  messages: OpenAIChatMessage[],
  hasTools: boolean,
  protocol: ResolvedThinkingProtocol | undefined,
  model: string,
  replayRejected: boolean,
): OpenAIChatMessage[] {
  const isDeepSeekChat = model.trim().toLowerCase().includes("deepseek-chat");
  if (isDeepSeekChat) {
    return messages.map((message) => {
      if (message.reasoning_content === undefined) return message;
      const copy = { ...message };
      delete copy.reasoning_content;
      return copy;
    });
  }
  if (protocol === "deepseek" && hasTools && !replayRejected) {
    return messages.map((message) =>
      message.role === "assistant" && message.reasoning_content === undefined
        ? { reasoning_content: "", ...message }
        : message,
    );
  }
  return messages;
}

export function prepareSheetMatePayload(
  payload: Record<string, unknown>,
  model: string,
): Record<string, unknown> {
  if (!model.trim().toLowerCase().includes("deepseek-chat")) return payload;
  if (!("thinking" in payload) && !("reasoning_effort" in payload) && !("enable_thinking" in payload)) {
    return payload;
  }
  const next = { ...payload };
  delete next.thinking;
  delete next.reasoning_effort;
  delete next.enable_thinking;
  return next;
}

export function rejectsStreamOptions(status: number, body: string): boolean {
  return (status === 400 || status === 422) && STREAM_OPTIONS_RE.test(body);
}

/** Downgrades or strips max_tokens when an upstream HTTP 400/422 reports a lower cap. */
export function lowerMaxTokensOnRefusal(
  payload: Record<string, unknown>,
  status: number,
  body: string,
): boolean {
  if (status !== 400 && status !== 422) return false;
  const current = typeof payload.max_tokens === "number" ? payload.max_tokens : 0;
  if (current <= 0 || !MAX_TOKENS_RE.test(body)) return false;
  const headroom = contextHeadroom(body);
  if (headroom > 0 && headroom < 256) return false;
  if (headroom >= 256 && headroom < current) {
    payload.max_tokens = headroom;
    return true;
  }
  const numbers = Array.from(body.matchAll(/\d[\d,]*/g), (m) => Number(m[0].replaceAll(",", "")))
    .filter((n) => Number.isFinite(n) && n >= 256 && n < current);
  if (numbers.length > 0) {
    payload.max_tokens = Math.max(...numbers);
    return true;
  }
  delete payload.max_tokens;
  return true;
}

export async function sendChatCompletionWithCompat(options: {
  endpoint: string;
  apiKey: string;
  apiUrl: string;
  model: string;
  body: Record<string, unknown>;
  hasImages: boolean;
  signal: AbortSignal;
  timeoutMs: number;
  unsupportedStreamOptions: Set<string>;
  sendFn: (url: string, init: RequestInit) => Promise<Response>;
}): Promise<{ response: Response; payload: string; errorBody?: string }> {
  const { endpoint, apiKey, apiUrl, model, hasImages, signal, unsupportedStreamOptions, sendFn } = options;
  const streamKey = `${apiUrl}\0${model}`;
  const bodyObj: Record<string, unknown> = { ...options.body };
  if (unsupportedStreamOptions.has(streamKey)) delete bodyObj.stream_options;

  const attempt = async () => {
    const payload = JSON.stringify(bodyObj);
    const response = await sendFn(endpoint, {
      method: "POST",
      ...(hasImages ? { redirect: "error" as const } : {}),
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: payload,
      signal,
    });
    return { response, payload };
  };

  let { response, payload } = await attempt();
  if (response.ok) return { response, payload };

  let errorBody = await response.text().catch(() => "");
  for (let retries = 0; retries < 2 && !response.ok; retries++) {
    if (bodyObj.stream_options !== undefined && rejectsStreamOptions(response.status, errorBody)) {
      unsupportedStreamOptions.add(streamKey);
      delete bodyObj.stream_options;
      ({ response, payload } = await attempt());
      if (response.ok) return { response, payload };
      errorBody = await response.text().catch(() => "");
      continue;
    }
    if (typeof bodyObj.max_tokens === "number" && lowerMaxTokensOnRefusal(bodyObj, response.status, errorBody)) {
      ({ response, payload } = await attempt());
      if (response.ok) return { response, payload };
      errorBody = await response.text().catch(() => "");
      continue;
    }
    break;
  }
  return { response, payload, errorBody };
}
