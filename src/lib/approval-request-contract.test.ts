import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RuntimeEvent } from "../../shared/runtime-events";
import { CodexDriver } from "../../server/drivers/codex";
import { readMessage } from "../../server/message-db";
import { runtimeRequestCardFields } from "../../server/request-card";
import { Store } from "../../server/store";
import { recordEvents } from "../../server/testing/events";
import { ApprovalCard } from "@/components/ApprovalCard";
import { PendingApprovalPanel, pendingApprovals, spokenApprovalPrompt } from "@/components/PendingApproval";
import type { Message } from "@/state/store";
import { approvalDetailText } from "./approval-summary";
import { setLocale } from "./i18n";

vi.mock("../../server/drivers/codex-release", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../server/drivers/codex-release")>(),
  readLatestCodexRelease: async () => "0.156.1",
}));

type RequestOpened = Extract<RuntimeEvent, { type: "request.opened" }>;
const selection = () => ({ instanceId: "fixture", model: "fixture-model" });

function mcpApprovalRequest(server: string, message: string): RequestOpened {
  return {
    eventId: randomUUID(),
    provider: "codex",
    threadId: randomUUID(),
    createdAt: new Date().toISOString(),
    type: "request.opened",
    requestId: "confirmation",
    requestType: "permission",
    tool: "mcp",
    summary: server && message ? `${server}: ${message}` : server ? `${server} asks to continue` : message ? `An MCP server: ${message}` : "An MCP server asks to continue",
    summaryCode: server && message ? "chat.notice.mcpNamedMessage"
      : server ? "chat.notice.mcpContinue"
      : message ? "chat.notice.elicitationMessage"
      : "chat.notice.elicitationContinue",
    summaryParams: { ...(server ? { server } : {}), ...(message ? { message } : {}) },
    choices: ["Allow"],
  };
}

function persistedRequest(event: RequestOpened): Message {
  const store = new Store(selection);
  const sent = store.appendMessage(event.threadId, {
    role: "bot", kind: "options",
    card: { title: "Approval needed", ...runtimeRequestCardFields(event, { permission: true, guestDriven: false }) },
  });
  const stored = readMessage(event.threadId, sent.id);
  expect(stored?.card?.subtitle).toBe(sent.card?.subtitle);
  expect(stored?.card?.summaryCode).toBe(event.summaryCode);
  expect(stored?.card?.summaryParams).toEqual(sent.card?.summaryParams);
  return JSON.parse(JSON.stringify(stored));
}

function expectDetails(message: Message, detail: string) {
  expect(approvalDetailText(message.card!)).toBe(detail);
  const [pending] = pendingApprovals([message]);
  expect(pending?.detail).toBe(detail);
  expect(renderToStaticMarkup(createElement(ApprovalCard, { message }))).toContain(detail);
  expect(renderToStaticMarkup(createElement(PendingApprovalPanel, { pending: pending!, count: 1, index: 0 }))).toContain(detail);
  expect(spokenApprovalPrompt(pending!, "Scout")).toContain(detail);
}

afterEach(() => {
  setLocale("en");
  vi.unstubAllEnvs();
});

describe("approval summary from driver event through persisted card to renderer", () => {
  it.each([
    ["github", "", "github asks to continue", "github pede para continuar"],
    ["", "", "An MCP server asks to continue", "Um servidor MCP pede para continuar"],
    ["", "External words", "An MCP server: External words", "Um servidor MCP: External words"],
    ["github", "External words", "github: External words", "github: External words"],
  ])("renders and speaks MCP approval %s / %s without rewriting provider text", (server, words, english) => {
    const event = mcpApprovalRequest(server!, words!);
    const message = persistedRequest(event);
    expect(message.card?.subtitle).toBe(english);
    expectDetails(message, english!);
  });

  it.each([undefined, "Allow ChatGPT to use Safari?"])("renders and speaks Codex's real app-access event for %j", async (message) => {
    vi.stubEnv("FAKE_CODEX_MODE", "approval");
    vi.stubEnv("FAKE_CODEX_APPROVAL_REQUEST", JSON.stringify({
      method: "mcpServer/elicitation/request",
      params: {
        mode: "form", message, _meta: { app_name: "Safari" },
        requestedSchema: { properties: { approval: { enum: ["once"] } }, required: ["approval"] },
      },
    }));
    const instance = await CodexDriver.create({
      instanceId: "approval-contract", displayName: "Fixture", enabled: true, environment: {},
      config: { cli: fileURLToPath(new URL("../../server/testing/fake-codex-app-server.ts", import.meta.url)), fullAuto: false },
    });
    const recorder = recordEvents(instance.adapter);
    try {
      const threadId = randomUUID();
      await instance.adapter.sendTurn({ threadId, text: "use Safari" });
      const event = await recorder.until((candidate) => candidate.type === "request.opened");
      if (event.type !== "request.opened") throw new Error("Expected an approval request");
      const received = persistedRequest(event);
      expect(received.card?.summaryCode).toBe(message ? undefined : "chat.notice.appAccessRequested");
      expectDetails(received, message ?? "App access requested");
      setLocale("zh");
      expectDetails(received, message ?? "请求访问应用");
      expect(received.card?.subtitle).toBe(message ?? "App access requested");
      await instance.adapter.respondToRequest(threadId, event.requestId!, { behavior: "deny" });
      await recorder.until((candidate) => candidate.type === "turn.completed");
    } finally {
      recorder.stop();
      await instance.dispose();
    }
  });

  it("rewords an already collected pending approval when the language changes", () => {
    const message = persistedRequest(mcpApprovalRequest("github", ""));
    const [pending] = pendingApprovals([message]);
    expect(spokenApprovalPrompt(pending!, "Scout")).toContain("github asks to continue");
    expect(renderToStaticMarkup(createElement(PendingApprovalPanel, { pending: pending!, count: 1, index: 0 })))
      .toContain("github asks to continue");
  });

  it.each([undefined, "chat.notice.unknown", "approval.someone", "chat.notice.elicitationContinue"])("keeps the English fallback for a legacy, unknown, out-of-namespace or incomplete code %j", (summaryCode) => {
    const message = persistedRequest(mcpApprovalRequest("", ""));
    message.card!.summaryCode = summaryCode;
    setLocale("zh");
    expectDetails(message, "An MCP server asks to continue");
  });

  it("scrubs coded card params at the persistence boundary too", () => {
    const secret = `sk-${"b".repeat(24)}`;
    const event = mcpApprovalRequest("", "External words");
    event.summary = `An MCP server: ${secret}`;
    event.summaryParams = { message: secret };
    const message = persistedRequest(event);
    expect(JSON.stringify(message)).not.toContain(secret);
    expect(message.card?.summaryParams?.message).toBe("«redacted 27 chars»");
  });

  it("keeps secrets out of both the stored fallback and its params", () => {
    const secret = `sk-${"a".repeat(24)}`;
    const event = mcpApprovalRequest("", secret);
    const message = persistedRequest(event);
    expect(JSON.stringify(message)).not.toContain(secret);
    expect(message.card?.summaryParams?.message).toBe("«redacted 27 chars»");
  });
});
