// An MCP server's key kept in the Vault: config.json holds `vault:<id>` in its env, headers or OAuth client secret, and
// the value is read only when the server is started, tested or called, so there is one copy, one place to change it, and
// no plain text in config.json.
// Security: a pointer is read only for a server it was given to, so a `vault:` string planted in config.json or typed
// by a bot reads nothing; and only for a bot the item lets use it.
import { loginUsableBy } from "../../shared/logins.ts";
import type { McpServerSpec } from "../contracts.ts";
import type { McpOAuthClientConfig } from "../mcp-registry.ts";
import type { VaultStore } from "../vault-store.ts";

const ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const POINTER = new RegExp(`(?<![\\w-])vault:(${ID})`, "gu");
const ITEM_ID = new RegExp(`^(?:${ID})$`, "u");
const MARK_USED_MS = 10 * 60_000;

export const vaultPointer = (item: string): string => `vault:${item}`;
export const isVaultItemId = (value: unknown): value is string => typeof value === "string" && ITEM_ID.test(value);

/** Text anywhere in `value` holding a `vault:<id>`: only a secretRef redeemed by Lantera may put one in a server. */
export function holdsVaultPointer(value: unknown): boolean {
  if (typeof value === "string") return value.search(POINTER) !== -1;
  if (Array.isArray(value)) return value.some(holdsVaultPointer);
  if (value && typeof value === "object") return Object.values(value).some(holdsVaultPointer);
  return false;
}

type KeyedServer = McpServerSpec & { oauth?: McpOAuthClientConfig };

export type McpKeyOffReason = "removed" | "kept";
export type McpKeyOff = { ok: false; reason: McpKeyOffReason; why: string };

export interface McpKeysDeps {
  store: Pick<VaultStore, "secret" | "markUsed" | "mcpServerKeys" | "serversUsingKey" | "grantMcpKeys" | "forgetMcpServer">;
  now?: () => number;
}

const REMOVED: McpKeyOff = { ok: false, reason: "removed", why: "its key is no longer in the Vault." };
const KEPT: McpKeyOff = { ok: false, reason: "kept", why: "its key in the Vault is kept to other bots. The person can let you use it in Settings → Vault." };

export function createMcpKeys(deps: McpKeysDeps) {
  const now = deps.now ?? Date.now;
  const lastMarked = new Map<string, number>();

  function valueOf(server: string, item: string, botId: string | undefined): string | McpKeyOff {
    if (!deps.store.mcpServerKeys(server).includes(item)) return REMOVED;
    const secret = deps.store.secret(item);
    // Security: an MCP server serves the whole team, so a member's own secret is never its key.
    if (!secret || secret.person) return REMOVED;
    if (botId !== undefined && !loginUsableBy(secret, botId)) return KEPT;
    if (botId !== undefined && now() - (lastMarked.get(item) ?? 0) >= MARK_USED_MS) { lastMarked.set(item, now()); deps.store.markUsed(item); }
    return secret.value;
  }

  /** `text` with every pointer swapped for its value, or why the key is off. Plain text, and text naming no pointer, comes back as it is. */
  function swapped(server: string, text: string, botId: string | undefined, oneLine = false): string | McpKeyOff {
    let off: McpKeyOff | null = null;
    const out = text.replace(POINTER, (whole, item: string) => {
      const value = valueOf(server, item, botId);
      if (typeof value !== "string") { off ??= value; return whole; }
      if (oneLine && /[\r\n]/u.test(value)) { off ??= REMOVED; return whole; }
      return value;
    });
    return off ?? out;
  }

  function swappedAll(server: string, entries: Record<string, string>, botId: string | undefined, oneLine = false): { ok: true; values: Record<string, string> } | McpKeyOff {
    const values: Record<string, string> = {};
    for (const [key, text] of Object.entries(entries)) {
      const value = swapped(server, text, botId, oneLine);
      if (typeof value !== "string") return value;
      values[key] = value;
    }
    return { ok: true, values };
  }

  /** The server as it is to be started or called (`botId` absent: for the person, Test or a start check). */
  function resolve<T extends KeyedServer>(name: string, server: T, botId?: string): { ok: true; server: T } | McpKeyOff {
    if (!holdsVaultPointer("url" in server ? [server.headers, server.oauth?.clientSecret] : server.env)) return { ok: true, server };
    if ("url" in server) {
      const headers = swappedAll(name, server.headers, botId, true);
      if (!headers.ok) return headers;
      const client = server.oauth?.clientSecret ? swapped(name, server.oauth.clientSecret, botId, true) : undefined;
      if (typeof client === "object") return client;
      return { ok: true, server: { ...server, headers: headers.values, ...(server.oauth ? { oauth: { ...server.oauth, ...(client === undefined ? {} : { clientSecret: client }) } } : {}) } as T };
    }
    const env = swappedAll(name, server.env, botId);
    if (!env.ok) return env;
    return { ok: true, server: { ...server, env: env.values } as T };
  }

  /** An OAuth app as a sign-in uses it: its client secret read now, or left out while its key is off. */
  function oauthClient(name: string, oauth: McpOAuthClientConfig): McpOAuthClientConfig {
    if (!oauth.clientSecret || !holdsVaultPointer(oauth.clientSecret)) return oauth;
    const secret = swapped(name, oauth.clientSecret, undefined, true);
    const { clientSecret: _pointer, ...rest } = oauth;
    return typeof secret === "string" ? { ...rest, clientSecret: secret } : rest;
  }

  return {
    resolve,
    oauthClient,
    forgetServer: (name: string): void => deps.store.forgetMcpServer(name),
    /** The MCP servers that lose their key if this item goes. */
    usedBy: (item: string): string[] => deps.store.serversUsingKey(item),
    /** Given to `name` by a move, or by a bot's secretRef. */
    grant: (name: string, items: readonly string[]): void => deps.store.grantMcpKeys(name, items.filter(isVaultItemId)),
    given: (name: string): string[] => deps.store.mcpServerKeys(name),
  };
}

export type McpKeys = ReturnType<typeof createMcpKeys>;
