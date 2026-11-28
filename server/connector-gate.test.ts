// The gate a connector call made outside a turn goes through, with a fake connected-apps installation and a fake MCP
// server: no call leaves this process.
import { describe, expect, it } from "vitest";

import type { AppConnectorUse } from "../shared/app.ts";
import { createConnectorGate, type ConnectorCaller, type GateBot, type GateServers, type OpenedServer } from "./connector-gate.ts";
import type { DecisionRow } from "./decision-log.ts";

type Json = Record<string, unknown>;

function fakeServer(tools: Json[], answer: (tool: string, args: Json) => Json = (tool) => ({ content: [{ type: "text", text: `ran ${tool}` }] })) {
  const calls: Array<{ tool: string; args: Json }> = [];
  const server: OpenedServer = {
    label: "notes",
    tools: async () => tools,
    async call(tool, args) { calls.push({ tool, args }); return { ok: true, body: answer(tool, args) }; },
  };
  return { server, calls };
}

function fixture(options: { bot?: Partial<GateBot>; servers?: GateServers; callMs?: number } = {}) {
  const bot: GateBot = { id: "b1", name: "Scout", ...options.bot };
  const bots = new Map([[bot.id, bot]]);
  const rows: Array<Omit<DecisionRow, "at">> = [];
  const lines: string[] = [];
  const gate = createConnectorGate({
    bot: (id) => bots.get(id),
    ...(options.servers ? { servers: options.servers } : {}),
    decide: (row) => rows.push(row),
    log: (line) => lines.push(line),
    ...(options.callMs ? { callMs: options.callMs } : {}),
  });
  return { gate, bot, bots, rows, lines };
}

let pages = 0;
function caller(over: Partial<ConnectorCaller> = {}): ConnectorCaller {
  pages += 1;
  return {
    botId: "b1", person: null, declared: [], fullAccess: () => true, engaged: false,
    audit: { label: `page p${pages}`, key: `t1:p${pages}`, threadId: "t1" }, ...over,
  };
}

describe("an MCP server's tool, called outside a turn", () => {
  const NOTES: AppConnectorUse = { server: "notes", tools: ["search", "wipe", "list_items", "app_only"] };
  const tools = [
    { name: "search", annotations: { readOnlyHint: true }, inputSchema: { type: "object" } },
    { name: "wipe", annotations: { readOnlyHint: true } },
    { name: "list_items" },
    { name: "app_only", annotations: { readOnlyHint: true }, _meta: { ui: { visibility: ["app"] } } },
  ];
  const servers = (opened: Awaited<ReturnType<GateServers["open"]>>): GateServers & { asked: string[] } => {
    const asked: string[] = [];
    return { asked, open: async (_bot, person, name) => { asked.push(`${person ?? "-"}:${name}`); return opened; } };
  };

  it("runs a read by the tool's own annotation, whatever its name, and answers with its structured content", async () => {
    const fake = fakeServer(tools, (tool) => ({ content: [{ type: "text", text: "x" }], structuredContent: { tool } }));
    const { gate } = fixture({ servers: servers({ ok: true, server: fake.server }) });
    const page = caller({ declared: [NOTES], fullAccess: () => false });
    expect(await gate.call(page, { server: "notes", tool: "wipe" }, { all: true })).toEqual({ ok: true, result: { tool: "wipe" } });
    expect(await gate.call(page, { server: "notes", tool: "list_items" }, {})).toMatchObject({ ok: false, reason: "needs-access" });
    expect(await gate.call(caller({ declared: [NOTES] }), { server: "notes", tool: "list_items" }, {})).toMatchObject({ ok: false, reason: "needs-click" });
    expect(fake.calls).toEqual([{ tool: "wipe", args: { all: true } }]);
  });

  it("refuses a tool the bot's selection leaves out, one only the server's own app may call, and a server not connected", async () => {
    const fake = fakeServer(tools);
    const scoped = fixture({ servers: servers({ ok: true, server: fake.server }), bot: { toolScope: { allow: ["mcp:notes:list_items"] } } });
    expect(await scoped.gate.call(caller({ declared: [NOTES] }), { server: "notes", tool: "search" }, {})).toMatchObject({ ok: false, reason: "not-granted" });
    const open = fixture({ servers: servers({ ok: true, server: fake.server }) });
    expect(await open.gate.call(caller({ declared: [NOTES] }), { server: "notes", tool: "app_only" }, {})).toMatchObject({ ok: false, reason: "not-granted", message: "notes has no tool app_only for Scout." });
    const signedOut = fixture({ servers: servers({ ok: false, reason: "not-connected", label: "notes" }) });
    expect(await signedOut.gate.call(caller({ declared: [NOTES] }), { server: "notes", tool: "search" }, {})).toEqual({ ok: false, reason: "not-connected", status: 409, message: "Connect notes in Settings first." });
    expect(fake.calls).toEqual([]);
  });

  it("opens the server for the calling person", async () => {
    const fake = fakeServer(tools);
    const opener = servers({ ok: true, server: fake.server });
    const { gate } = fixture({ servers: opener });
    expect(await gate.call(caller({ declared: [NOTES], person: "ada" }), { server: "notes", tool: "search" }, { q: "x" })).toEqual({ ok: true, result: "ran search" });
    expect(opener.asked).toEqual(["ada:notes"]);
  });
});
