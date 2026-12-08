import type { ServerText, ServerTextParams } from "../../shared/server-text.ts";
import { noticeFailure, type ChatNoticeKey } from "../chat-notices.ts";
import { ChatProtocolError } from "./openai-chat-protocol.ts";

export class RuntimeNoticeError extends Error {
  readonly text: ServerText;

  constructor(message: string, key: ChatNoticeKey, params?: ServerTextParams) {
    super(message);
    this.text = noticeFailure(key, params).text;
  }
}

export function runtimeErrorText(error: unknown): ServerText | undefined {
  return error instanceof RuntimeNoticeError ? error.text
    : error instanceof ChatProtocolError ? error.text
    : undefined;
}
