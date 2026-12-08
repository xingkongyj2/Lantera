import { describe, expect, it } from "vitest";

import { classifyContinuable } from "../turn-continuation.ts";
import { toolFailureMessage, toolFailureNotice } from "./tool-failure.ts";

const AFTER_FAILURE = "The bot's reply isn't proof the work was done; the failed step shows the error.";

describe("why a chat turn stopped on a tool call", () => {
  it("names the call that failed", () => {
    expect(toolFailureMessage(["composio_CLARITY_GET_INSIGHTS"], [])).toBe(`Stopped because the tool call “composio_CLARITY_GET_INSIGHTS” failed. ${AFTER_FAILURE}`);
  });

  it("tells a call that wasn't allowed apart from one that failed", () => {
    expect(toolFailureMessage(["gmail_send"], ["gmail_send"]))
      .toBe("Stopped because the tool call “gmail_send” wasn't allowed. The bot's reply isn't proof the work was done; that step didn't run.");
    expect(toolFailureMessage(["gmail_send", "notion_search"], ["gmail_send"]))
      .toBe(`Stopped because the tool call “notion_search” failed and “gmail_send” wasn't allowed. ${AFTER_FAILURE}`);
  });

  it("names each call once and at most three", () => {
    expect(toolFailureMessage(["a", "b", "a"], [])).toBe(`Stopped because the tool calls “a” and “b” failed. ${AFTER_FAILURE}`);
    expect(toolFailureMessage(["a", "b", "c", "d", "e"], [])).toBe(`Stopped because the tool calls “a”, “b”, “c” and 2 more failed. ${AFTER_FAILURE}`);
    expect(toolFailureMessage(["x".repeat(200)], [])).toContain(`“${"x".repeat(79)}…”`);
  });

  it("is never read as a spent turn budget, which would continue the run by itself", () => {
    expect(classifyContinuable("tool_error", toolFailureMessage(["stopped after 3 steps"], []))).toBeNull();
  });

  it("emits structured chat.notice.* codes, and highlights when the user holds browser control", () => {
    expect(toolFailureNotice(["browser_agent_browser_status"], [], { browserHeld: true })).toEqual({
      message: "Paused because you still control the browser (browser_agent_browser_status couldn't run). Hand control back so the bot can continue.",
      text: { key: "chat.notice.browserHeldPaused", params: { call: "browser_agent_browser_status" } },
    });
    expect(toolFailureNotice(["browser_agent_browser_status"], [])).toEqual({
      message: `Stopped because the tool call “browser_agent_browser_status” failed. ${AFTER_FAILURE}`,
      text: { key: "chat.notice.toolCallFailedOne", params: { calls: "“browser_agent_browser_status”" } },
    });
    expect(toolFailureNotice(["gmail_send"], ["gmail_send"]).text).toEqual({
      key: "chat.notice.toolCallDeniedOne",
      params: { calls: "“gmail_send”" },
    });
    expect(toolFailureNotice(["gmail_send", "notion_search"], ["gmail_send"]).text).toEqual({
      key: "chat.notice.toolCallFailedAndDeniedOne",
      params: { failed: "the tool call “notion_search”", denied: "“gmail_send”" },
    });
  });
});
