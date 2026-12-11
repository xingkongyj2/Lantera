import { describe, expect, it } from "vitest";

import type { RequestAuth } from "../request-auth.ts";
import { createConfigRoutes, type ConfigRouteDeps } from "./config.ts";

const desktop: RequestAuth = { kind: "loopback", scopes: ["admin", "client"] };
const service: RequestAuth = { kind: "loopback", scopes: ["client"], trust: "service" };
const clientSession = { kind: "session", scopes: ["client"], session: {}, via: "cookie" } as unknown as RequestAuth;
const adminSession = { kind: "session", scopes: ["admin"], session: {}, via: "cookie" } as unknown as RequestAuth;
const phoneHeaders = { "x-lantera-companion": "1", "x-lantera-companion-device": "phone-1" };

async function get(auth: RequestAuth, id: string, headers: Record<string, string> = {}) {
  const replies: Array<{ status: number; body: unknown }> = [];
  const route = createConfigRoutes({
    cfg: {
      deepseek: { key: "sk-deepseek-secret" },
      qwenApi: {},
      openaiCompat: { key: "sk-custom" },
      decider: { key: "sk-jev-secret", customKey: "sk-custom-decider" },
      imageGen: { aliyunKey: "sk-aliyun-secret" },
      box: { token: "e2b-box-secret" },
    },
  } as unknown as ConfigRouteDeps);
  await route({
    req: { headers }, res: {}, url: new URL(`http://host/api/config/api-key?id=${id}`), path: "/api/config/api-key", method: "GET", auth,
    json: (_res: unknown, status: number, reply: unknown) => { replies.push({ status, body: reply }); },
    readBody: async () => ({}),
  } as unknown as Parameters<typeof route>[0]);
  return replies[0];
}

describe("GET /api/config/api-key", () => {
  it("returns the saved key to the desktop owner", async () => {
    expect(await get(desktop, "deepseek")).toEqual({ status: 200, body: { key: "sk-deepseek-secret" } });
    expect(await get(desktop, "openaiCompat")).toEqual({ status: 200, body: { key: "sk-custom" } });
    expect(await get(desktop, "jev")).toEqual({ status: 200, body: { key: "sk-jev-secret" } });
    expect(await get(desktop, "customDecider")).toEqual({ status: 200, body: { key: "sk-custom-decider" } });
    expect(await get(desktop, "aliyunImage")).toEqual({ status: 200, body: { key: "sk-aliyun-secret" } });
    expect(await get(desktop, "box")).toEqual({ status: 200, body: { key: "e2b-box-secret" } });
  });

  it("returns an empty string when no key is saved", async () => {
    expect(await get(desktop, "qwenApi")).toEqual({ status: 200, body: { key: "" } });
  });

  it("refuses an unknown provider", async () => {
    expect((await get(desktop, "anthropic"))?.status).toBe(400);
    expect((await get(desktop, ""))?.status).toBe(400);
  });

  it("never sends a key to a paired phone", async () => {
    expect((await get(desktop, "deepseek", phoneHeaders))?.status).toBe(403);
    expect((await get(desktop, "jev", phoneHeaders))?.status).toBe(403);
    expect((await get(desktop, "aliyunImage", phoneHeaders))?.status).toBe(403);
    expect((await get(desktop, "box", phoneHeaders))?.status).toBe(403);
    expect((await get({ ...desktop, companionDevice: "phone-1" }, "deepseek", phoneHeaders))?.status).toBe(403);
  });

  it("refuses service loopback and client sessions", async () => {
    expect((await get(service, "deepseek"))?.status).toBe(403);
    expect((await get(clientSession, "deepseek"))?.status).toBe(403);
  });

  it("allows an admin session", async () => {
    expect(await get(adminSession, "deepseek")).toEqual({ status: 200, body: { key: "sk-deepseek-secret" } });
  });
});
