import type { ChatContentPart } from "../../drivers/chat-images.ts";
import type { OpenAIChatMessage } from "../../drivers/openai-chat.ts";

const BROWSER_SNAPSHOT_TOOLS = new Set([
  "agent_browser_snapshot",
  "agent_browser_open",
  "agent_browser_run",
]);

const SNAPSHOT_COLLAPSE_THRESHOLD_BYTES = 1_500;
const KEEP_RECENT_SNAPSHOTS = 2;
const KEEP_RECENT_SCREENSHOT_ROUNDS = 1;

export const COLLAPSED_SCREENSHOT_PLACEHOLDER = "[Earlier browser screenshot omitted to save context tokens. Take a fresh screenshot if visual state is needed again.]";

function extractSummaryLine(text: string): string {
  const pageLine = text.split("\n").find((line) => /^(?:Page\b|Opened\b|\[State:|Completed\b|Stopped\b)/u.test(line.trim()));
  if (pageLine) return pageLine.trim().slice(0, 180);
  const first = text.trim().split("\n")[0] ?? "";
  return first.slice(0, 180);
}

function collapseToolEnvelope(rawContent: string, toolName: string): string {
  try {
    const parsed = JSON.parse(rawContent) as { ok?: unknown; result?: unknown };
    if (parsed && typeof parsed === "object" && typeof parsed.result === "string") {
      if (Buffer.byteLength(parsed.result, "utf8") < SNAPSHOT_COLLAPSE_THRESHOLD_BYTES) return rawContent;
      const summary = extractSummaryLine(parsed.result);
      const tombstone = `[Earlier ${toolName} snapshot collapsed: ${summary} — refs expired; see latest browser state below.]`;
      return JSON.stringify({ ...parsed, result: tombstone });
    }
  } catch {
    // Non-JSON tool content.
  }
  if (Buffer.byteLength(rawContent, "utf8") < SNAPSHOT_COLLAPSE_THRESHOLD_BYTES) return rawContent;
  const summary = extractSummaryLine(rawContent);
  return `[Earlier ${toolName} snapshot collapsed: ${summary} — refs expired; see latest browser state below.]`;
}

function isBrowserScreenshotMessage(message: OpenAIChatMessage, browserCallIds: ReadonlySet<string>): boolean {
  if (message.role !== "user" || !Array.isArray(message.content)) return false;
  let hasImage = false;
  let fromBrowserTool = false;
  for (const part of message.content) {
    if (part.type === "image_url") hasImage = true;
    if (part.type === "text") {
      const match = /tool call ([a-zA-Z0-9_-]+)/i.exec(part.text);
      if (match && browserCallIds.has(match[1]!)) fromBrowserTool = true;
      if (/browser screenshot|agent_browser_/i.test(part.text)) fromBrowserTool = true;
    }
  }
  return hasImage && fromBrowserTool;
}

function evictImagesFromMessage(message: OpenAIChatMessage): OpenAIChatMessage {
  if (!Array.isArray(message.content)) return message;
  const next: ChatContentPart[] = message.content.map((part) =>
    part.type === "image_url" ? { type: "text", text: COLLAPSED_SCREENSHOT_PLACEHOLDER } : part,
  );
  return { ...message, content: next };
}

/**
 * Proactively tombstones superseded browser snapshots (keeping the latest 2 verbatim)
 * and evicts browser tool screenshots older than the latest round, while leaving user
 * attachments and non-browser tool outputs untouched. Returns a shallow copy ready to send.
 */
export function compactBrowserContext(
  messages: readonly OpenAIChatMessage[],
  options: { keepSnapshots?: number; keepScreenshotRounds?: number } = {},
): OpenAIChatMessage[] {
  const keepSnapshots = options.keepSnapshots ?? KEEP_RECENT_SNAPSHOTS;
  const keepScreenshotRounds = options.keepScreenshotRounds ?? KEEP_RECENT_SCREENSHOT_ROUNDS;

  const toolNameByCallId = new Map<string, string>();
  const browserCallIds = new Set<string>();
  for (const msg of messages) {
    if (msg.role === "assistant" && Array.isArray(msg.tool_calls)) {
      for (const call of msg.tool_calls) {
        toolNameByCallId.set(call.id, call.function.name);
        if (call.function.name.startsWith("agent_browser_")) {
          browserCallIds.add(call.id);
        }
      }
    }
  }

  const snapshotIndices: number[] = [];
  const screenshotIndices: number[] = [];
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i]!;
    if (msg.role === "tool" && msg.tool_call_id) {
      const name = toolNameByCallId.get(msg.tool_call_id);
      if (name && BROWSER_SNAPSHOT_TOOLS.has(name) && typeof msg.content === "string" && Buffer.byteLength(msg.content, "utf8") >= SNAPSHOT_COLLAPSE_THRESHOLD_BYTES) {
        snapshotIndices.push(i);
      }
    } else if (isBrowserScreenshotMessage(msg, browserCallIds)) {
      screenshotIndices.push(i);
    }
  }

  const collapseSnapshots = new Set(snapshotIndices.slice(0, Math.max(0, snapshotIndices.length - keepSnapshots)));
  const evictScreenshots = new Set(screenshotIndices.slice(0, Math.max(0, screenshotIndices.length - keepScreenshotRounds)));

  if (!collapseSnapshots.size && !evictScreenshots.size) return [...messages];

  return messages.map((msg, idx) => {
    if (collapseSnapshots.has(idx) && msg.role === "tool" && typeof msg.content === "string") {
      const name = toolNameByCallId.get(msg.tool_call_id ?? "") ?? "agent_browser_snapshot";
      return { ...msg, content: collapseToolEnvelope(msg.content, name) };
    }
    if (evictScreenshots.has(idx)) {
      return evictImagesFromMessage(msg);
    }
    return msg;
  });
}
