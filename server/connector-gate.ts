// Security invariant: a page's connector call never exceeds what the bot's own turn may run.
import { APP_LIMITS, type AppConnectorUse } from "../shared/app.ts";
import { pageConnectorUndeclared } from "../shared/app-frame/bridge.ts";
import { redactSecretsInText } from "../shared/redact.ts";
import { allowsTool, canUseMcpServer } from "../shared/tool-scope.ts";
import { rowRate } from "./chat-apps.ts";
import { modelVisible } from "./mcp-app-observer.ts";
import type { DecisionRow } from "./decision-log.ts";
import { sendsWithoutAsking } from "./outbound-hold.ts";
import type { BotRecord } from "./store.ts";

type Json = Record<string, unknown>;

export type ConnectorTarget = { connector: string; tool: string } | { server: string; tool: string };

export type GateBot = Pick<BotRecord, "id" | "name" | "connectorTools" | "connectorScopes" | "outbound" | "toolScope">;

export type GateRefusal =
  | "not-declared" | "not-granted" | "not-connected" | "needs-access" | "needs-click" | "rate-limited" | "too-large" | "timeout" | "tool-failed" | "unavailable";

export type GateAnswer = { ok: true; result: unknown; truncated?: true } | { ok: false; reason: GateRefusal; status: number; message: string };

export interface ConnectorCaller {
  botId: string;
  person: string | null;
  declared: readonly AppConnectorUse[];
  fullAccess(): boolean;
  engaged: boolean;
  audit: { label: string; key: string; threadId?: string };
  what?: string;
}

export interface OpenedServer {
  label: string;
  tools(signal: AbortSignal): Promise<Json[]>;
  call(tool: string, args: Json, signal: AbortSignal): Promise<{ ok: true; body: Json } | { ok: false; text: string }>;
}

export interface GateServers {
  open(bot: GateBot, person: string | null, name: string): Promise<{ ok: true; server: OpenedServer } | { ok: false; reason: "not-granted" | "not-connected"; label: string }>;
}

export interface ConnectorGateDeps {
  bot(id: string): GateBot | undefined;
  servers?: GateServers;
  decide(row: Omit<DecisionRow, "at">): void;
  log?(line: string): void;
  now?(): number;
  callMs?: number;
}

export interface ConnectorListing {
  connector?: string;
  server?: string;
  label: string;
  connected: boolean;
  tools: string[];
}

export interface ConnectorGate {
  call(caller: ConnectorCaller, target: ConnectorTarget, args: unknown): Promise<GateAnswer>;
  list(caller: ConnectorCaller): Promise<ConnectorListing[]>;
}

function isRecord(value: unknown): value is Json {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function clip(text: string, limit: number): string {
  return text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;
}

const bytesOf = (value: unknown): number => Buffer.byteLength(JSON.stringify(value) ?? "null");

export function fitResult(value: unknown, limit: number): { value: unknown; truncated: boolean } {
  if (bytesOf(value) <= limit) return { value, truncated: false };
  const shorten = (list: unknown[], rebuild: (kept: unknown[]) => unknown): unknown => {
    let low = 0, high = list.length;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (bytesOf(rebuild(list.slice(0, mid))) <= limit) low = mid; else high = mid - 1;
    }
    const kept = rebuild(list.slice(0, low));
    return bytesOf(kept) <= limit ? kept : undefined;
  };
  if (Array.isArray(value)) {
    const kept = shorten(value, (items) => items);
    if (kept !== undefined) return { value: kept, truncated: true };
  } else if (isRecord(value)) {
    const longest = Object.entries(value).filter(([, field]) => Array.isArray(field)).sort(([, a], [, b]) => bytesOf(b) - bytesOf(a))[0];
    if (longest) {
      const kept = shorten(longest[1] as unknown[], (items) => ({ ...value, [longest[0]]: items }));
      if (kept !== undefined) return { value: kept, truncated: true };
    }
  }
  const text = JSON.stringify(value) ?? "";
  let cut = text.slice(0, limit);
  while (Buffer.byteLength(cut) > limit) cut = cut.slice(0, Math.floor(cut.length * 0.9));
  return { value: cut, truncated: true };
}

function failureText(label: string, text: string): string {
  const own = clip(redactSecretsInText(text).replace(/\s+/g, " ").trim(), APP_LIMITS.pageConnectorErrorChars);
  return own ? `${label} said: ${own}` : `${label} could not do that.`;
}

function contentText(result: Json): string {
  return (Array.isArray(result.content) ? result.content : []).flatMap((part) => (isRecord(part) && typeof part.text === "string" ? [part.text] : [])).join("\n");
}

const refusal = (reason: GateRefusal, status: number, message: string): GateAnswer => ({ ok: false, reason, status, message });

export function createConnectorGate(deps: ConnectorGateDeps): ConnectorGate {
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((line: string) => console.info(`connector gate: ${line}`));
  const callerRate = rowRate(APP_LIMITS.pageConnectorCallsPerMinute, 60_000);
  const connectorRate = rowRate(APP_LIMITS.connectorCallsPerMinute, 60_000);
  const callMs = deps.callMs ?? APP_LIMITS.pageConnectorMs;

  const audit = (caller: ConnectorCaller, bot: GateBot | undefined, target: ConnectorTarget, answer: GateAnswer, started: number, sent: boolean): GateAnswer => {
    const where = "server" in target ? `mcp:${target.server}` : target.connector;
    log(`${caller.audit.label} bot=${caller.botId} ${where} tool=${target.tool.slice(0, 128)} → ${answer.ok ? "ok" : answer.reason} ${now() - started}ms`);
    deps.decide({
      threadId: caller.audit.threadId ?? "",
      botId: caller.botId,
      ...(bot ? { botName: bot.name } : {}),
      tool: target.tool,
      summary: `${caller.audit.label}: ${answer.ok ? "ran" : sent ? `ran, ${answer.reason}` : answer.reason} (${where})`.slice(0, 240),
      decision: answer.ok || sent ? "auto-approved" : "auto-denied",
      source: "connector-scope",
      rule: `outside-turn:${where}`,
    });
    return answer;
  };

  const accessRefusal = (caller: ConnectorCaller, bot: GateBot, label: string, sends: boolean): string | null => {
    const what = caller.what ?? "this page";
    if (!caller.fullAccess()) {
      return `${bot.name} asks before it changes anything, so ${what} can only read ${label}. Ask ${bot.name} in the chat to do it, or set ${bot.name} to Full access.`;
    }
    if (sends && !sendsWithoutAsking(bot.outbound, true, false)) {
      return `${bot.name} asks before it sends anything for you, so ${what} cannot send through ${label}. Ask ${bot.name} in the chat to send it.`;
    }
    return null;
  };

  const NEEDS_CLICK = (caller: ConnectorCaller, label: string) => `This changes something in ${label}, so it runs only right after the person clicks in ${caller.what ?? "this page"}.`;

  async function callServer(caller: ConnectorCaller, target: { server: string; tool: string }, args: Json, signal: AbortSignal, sent: () => void): Promise<GateAnswer> {
    const { server: name, tool } = target;
    const bot = deps.bot(caller.botId);
    const toolGranted = (one: GateBot | undefined) => Boolean(one && canUseMcpServer(one.toolScope, name) && allowsTool(one.toolScope, { kind: "mcp", server: name, name: tool }));
    if (!deps.servers || !bot || !toolGranted(bot)) return refusal("not-granted", 403, `${bot?.name ?? "This bot"} is not allowed ${tool} on ${name}. The person can allow it in its tool settings.`);
    const opened = await deps.servers.open(bot, caller.person, name);
    if (!opened.ok) {
      return opened.reason === "not-granted"
        ? refusal("not-granted", 403, `${bot.name} does not use ${opened.label}.`)
        : refusal("not-connected", 409, `Connect ${opened.label} in Settings first.`);
    }
    const { server } = opened;
    let tools: Json[];
    try { tools = await server.tools(signal); } catch { return refusal("unavailable", 503, `${server.label} can't be reached right now.`); }
    const definition = tools.find((one) => one.name === tool);
    if (!definition || !modelVisible(definition)) return refusal("not-granted", 403, `${server.label} has no tool ${tool} for ${bot.name}.`);
    const annotations = isRecord(definition.annotations) ? definition.annotations : {};
    if (annotations.readOnlyHint !== true) {
      const refused = accessRefusal(caller, bot, server.label, false);
      if (refused) return refusal("needs-access", 403, refused);
      if (!caller.engaged) return refusal("needs-click", 403, NEEDS_CLICK(caller, server.label));
    }
    if (!toolGranted(deps.bot(caller.botId))) return refusal("not-granted", 403, `${bot.name} is no longer allowed ${tool} on ${name}.`);
    sent();
    const answer = await server.call(tool, args, signal);
    if (!answer.ok) return refusal("tool-failed", 502, failureText(server.label, answer.text));
    if (answer.body.isError === true) return refusal("tool-failed", 502, failureText(server.label, contentText(answer.body)));
    return { ok: true, result: answer.body.structuredContent !== undefined ? answer.body.structuredContent : contentText(answer.body) };
  }

  async function call(caller: ConnectorCaller, target: ConnectorTarget, args: unknown): Promise<GateAnswer> {
    const started = now();
    const bot = deps.bot(caller.botId);
    let sent = false;
    const done = (answer: GateAnswer) => audit(caller, bot, target, answer, started, sent);
    const declared = caller.declared.some((group) => ("server" in target
      ? "server" in group && group.server === target.server
      : "connector" in group && group.connector === target.connector) && group.tools.includes(target.tool));
    if (!declared) return done(refusal("not-declared", 409, pageConnectorUndeclared(target)));
    if (args !== undefined && !isRecord(args)) return done(refusal("too-large", 400, "A connector call's arguments are one object."));
    const given = (args ?? {}) as Json;
    if (bytesOf(given) > APP_LIMITS.pageConnectorArgsBytes) return done(refusal("too-large", 413, `A connector call's arguments are at most ${APP_LIMITS.pageConnectorArgsBytes} bytes of JSON.`));
    if (!("server" in target)) {
      return done(refusal("not-granted", 403, `${bot?.name ?? "This bot"} cannot use connected apps.`));
    }
    const where = `mcp:${target.server}`;
    const at = now();
    if (!callerRate.take(caller.audit.key, at)) return done(refusal("rate-limited", 429, `Too many calls from ${caller.what ?? "this page"}. Wait a minute.`));
    if (!connectorRate.take(`${caller.botId}\u0000${where}`, at)) {
      return done(refusal("rate-limited", 429, `Too many calls to ${target.server} from ${caller.what ?? "this page"}'s bot. Wait a minute.`));
    }
    const signal = AbortSignal.timeout(callMs);
    const expired = new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
    const went = () => { sent = true; };
    try {
      const answer = await Promise.race([
        callServer(caller, target, given, signal, went),
        expired,
      ]);
      if (!answer.ok) return done(answer);
      const fitted = fitResult(answer.result, APP_LIMITS.pageConnectorResultBytes);
      return done({ ok: true, result: fitted.value, ...(fitted.truncated ? { truncated: true as const } : {}) });
    } catch (error) {
      if (signal.aborted) return done(refusal("timeout", 504, `The call ran past ${Math.round(callMs / 1000)} seconds.`));
      log(`${caller.audit.label} failed: ${error instanceof Error ? error.message : String(error)}`);
      return done(refusal("unavailable", 502, "That MCP server could not be reached. Try again in a moment."));
    }
  }

  async function list(caller: ConnectorCaller): Promise<ConnectorListing[]> {
    const bot = deps.bot(caller.botId);
    return Promise.all(caller.declared.map(async (group): Promise<ConnectorListing> => {
      if ("server" in group) {
        const opened = bot && deps.servers ? await deps.servers.open(bot, caller.person, group.server).catch(() => null) : null;
        return { server: group.server, label: opened?.ok ? opened.server.label : opened?.label ?? group.server, connected: opened?.ok === true, tools: [...group.tools] };
      }
      return { connector: group.connector, label: group.connector, connected: false, tools: [...group.tools] };
    }));
  }

  return { call, list };
}

export function bindConnectorGate(gate: ConnectorGate, caller: Omit<ConnectorCaller, "declared">) {
  return (declaration: readonly AppConnectorUse[], connector: string, tool: string, args: unknown): Promise<GateAnswer> =>
    gate.call({ ...caller, declared: declaration }, connector.startsWith("mcp:") ? { server: connector.slice(4), tool } : { connector, tool }, args);
}
