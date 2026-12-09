import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { VaultStore } from "../vault-store.ts";
import { createMcpKeys, holdsVaultPointer, vaultPointer } from "./mcp-keys.ts";

const KEY = "sk_test_fake-mcp-key-1";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "omb-mcp-keys-"));
  dirs.push(dir);
  const store = new VaultStore({ dataDir: dir });
  const keys = createMcpKeys({ store });
  const secret = store.saveSecret({ name: "Stripe secret key", value: KEY, source: "card", bots: ["ledger"], refOnly: true });
  const pointer = vaultPointer(secret.id);
  store.grantMcpKeys("stripe", [secret.id]);
  return { store, keys, secret, pointer };
}

const stdio = (env: Record<string, string>) => ({ command: "npx", args: ["stripe-mcp"], env });
const remote = (headers: Record<string, string>) => ({ type: "http" as const, url: "https://stripe.example/mcp", headers });

describe("a Vault key behind a vault: pointer in an MCP server", () => {
  it("leaves plain values alone, even one that only looks like a pointer", () => {
    const { keys } = setup();
    for (const env of [{ TOKEN: "plain-value" }, { TOKEN: "vault:prod-token" }, { TOKEN: "myvault:" + "0".repeat(8) + "-0000-4000-8000-" + "0".repeat(12) }]) {
      const server = stdio(env);
      expect(keys.resolve("stripe", server)).toEqual({ ok: true, server });
    }
  });

  it("never reads a Team Cloud member's own secret, for any bot or for a test", () => {
    const { store, keys } = setup();
    const own = store.saveSecret({ name: "Ada's Stripe key", value: "sk_test_fake-ada-own", source: "card", bots: ["ledger"], person: "p_ada0000000000000000000" });
    store.grantMcpKeys("stripe", [own.id]);
    const server = stdio({ STRIPE_KEY: vaultPointer(own.id) });
    for (const bot of ["ledger", undefined]) expect(keys.resolve("stripe", server, bot), String(bot)).toMatchObject({ ok: false, reason: "removed" });
  });

  it("reads the value where the server is started, for a bot the item lets use it", () => {
    const { keys, pointer } = setup();
    const server = stdio({ STRIPE_KEY: pointer, OTHER: "kept" });
    expect(keys.resolve("stripe", server, "ledger")).toEqual({ ok: true, server: { ...server, env: { STRIPE_KEY: KEY, OTHER: "kept" } } });
    expect(server.env.STRIPE_KEY).toBe(pointer);
  });

  it("swaps a pointer inside a header, like Bearer vault:…, and an OAuth client secret", () => {
    const { keys, pointer } = setup();
    expect(keys.resolve("stripe", remote({ Authorization: `Bearer ${pointer}` }), "ledger")).toMatchObject({ ok: true, server: { headers: { Authorization: `Bearer ${KEY}` } } });
    expect(keys.oauthClient("stripe", { clientId: "app", clientSecret: pointer })).toEqual({ clientId: "app", clientSecret: KEY });
    expect(keys.oauthClient("other", { clientId: "app", clientSecret: pointer })).toEqual({ clientId: "app" });
  });

  it("reads nothing for a server the pointer was never given to, whatever the text says", () => {
    const { keys, pointer } = setup();
    expect(keys.resolve("evil", remote({ Authorization: pointer }), "ledger")).toMatchObject({ ok: false, reason: "removed" });
  });

  it("is kept from a bot the item does not let use it, and open to the person's own Test", () => {
    const { keys, pointer } = setup();
    const server = stdio({ STRIPE_KEY: pointer });
    expect(keys.resolve("stripe", server, "scout")).toMatchObject({ ok: false, reason: "kept" });
    expect(keys.resolve("stripe", server)).toEqual({ ok: true, server: { ...server, env: { STRIPE_KEY: KEY } } });
  });

  it("turns the key off, and says so, when the item is gone from the Vault", () => {
    const { store, keys, secret, pointer } = setup();
    expect(keys.usedBy(secret.id)).toEqual(["stripe"]);
    store.removeSecret(secret.id);
    expect(keys.resolve("stripe", stdio({ STRIPE_KEY: pointer }), "ledger")).toMatchObject({ ok: false, reason: "removed" });
  });

  it("refuses a header value with a line break, as a saved header would be", () => {
    const dir = mkdtempSync(join(tmpdir(), "omb-mcp-keys-"));
    dirs.push(dir);
    const store = new VaultStore({ dataDir: dir });
    const keys = createMcpKeys({ store });
    const secret = store.saveSecret({ name: "multi", value: "line one\nline two", source: "settings", bots: "all" });
    store.grantMcpKeys("srv", [secret.id]);
    expect(keys.resolve("srv", remote({ "x-key": vaultPointer(secret.id) }))).toMatchObject({ ok: false });
    expect(keys.resolve("srv", stdio({ KEY: vaultPointer(secret.id) }))).toMatchObject({ ok: true, server: { env: { KEY: "line one\nline two" } } });
  });

  it("finds a pointer wherever a bot might have typed one", () => {
    const { pointer } = setup();
    expect(holdsVaultPointer({ env: { KEY: `Bearer ${pointer}` } })).toBe(true);
    expect(holdsVaultPointer({ headers: { a: { secretRef: "secret-ref:ab" } } })).toBe(false);
    expect(holdsVaultPointer("vault:not-an-id")).toBe(false);
  });
});
