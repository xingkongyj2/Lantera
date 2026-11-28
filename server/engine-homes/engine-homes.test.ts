import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { ProviderInstance } from "../contracts.ts";
import { spawnCli } from "../procs.ts";
import { EngineHomes, engineHomes, withEngineHomes } from "./engine-homes.ts";
import { audienceHome } from "./layout.ts";

const posix = describe.skipIf(process.platform === "win32");
let root = "", home = "", dataDir = "";
const setup = () => ({ dataDir, serverHome: home, audienceOf: () => "team" as const, threads: () => [], log: () => {} });

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "omb-engine-homes-"));
  home = join(root, "home");
  dataDir = join(home, ".openmausbot");
  mkdirSync(join(home, ".claude"), { recursive: true });
  writeFileSync(join(home, ".claude", ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "tok-1" } }));
});
afterEach(() => {
  engineHomes.stop();
  rmSync(root, { recursive: true, force: true });
});

describe("engine homes at run time", () => {
  it("change nothing off a Team Cloud: no home for any spawn, and adapters are not wrapped", () => {
    const homes = new EngineHomes();
    expect(homes.within("t-bob", () => homes.forSpawn({ HOME: home }))).toBeNull();
    expect(homes.within("t-bob", () => homes.scope())).toBeNull();
    const adapter = { sendTurn: async () => ({ turnId: "x" }) };
    const instance = { adapter } as unknown as ProviderInstance;
    expect(withEngineHomes(instance, homes).adapter).toBe(adapter);
  });

  it("name every place an engine can run from", () => {
    const homes = new EngineHomes();
    const env = { HOME: home };
    expect(homes.everyHome(env)).toEqual([env]);
    homes.start(setup());
    const teamHome = audienceHome(dataDir, "team");
    mkdirSync(teamHome, { recursive: true });
    expect(homes.everyHome(env)).toEqual([env, expect.objectContaining({ HOME: teamHome })]);
  });

  it("give a conversation's spawns its engine home, made private, with the sign-in in it", () => {
    const homes = new EngineHomes();
    homes.start(setup());
    expect(homes.forSpawn({ HOME: home })).toBeNull();
    const homed = homes.within("t-bob", () => homes.forSpawn({ HOME: home, PATH: "/usr/bin" }))!;
    const team = audienceHome(dataDir, "team");
    expect(homed.env).toEqual({ HOME: team, PATH: "/usr/bin" });
    if (process.platform !== "win32") expect(statSync(team).mode & 0o077).toBe(0);
    expect(JSON.parse(readFileSync(join(team, ".claude", ".credentials.json"), "utf8")).claudeAiOauth.accessToken).toBe("tok-1");
    expect(homes.within("t-owner", () => homes.forSpawn({ HOME: home }))!.home).toBe(team);
    expect(existsSync(join(dataDir, "engine-homes", ".migrated"))).toBe(true);
  });

  it("wrap every turn, keep-warm ping and warm summary in its conversation", async () => {
    const homes = new EngineHomes();
    homes.start(setup());
    const seen: Array<string | null> = [];
    const instance = withEngineHomes({ adapter: {
      sendTurn: async () => { await new Promise((resolve) => setTimeout(resolve, 1)); seen.push(homes.scope()); return { turnId: "x" }; },
      cacheKeepWarm: {
        ping: async () => { seen.push(homes.scope()); return { ok: false, reason: "test" }; }, hold: () => false,
        compact: async () => { seen.push(homes.scope()); return { ok: false, reason: "test" }; },
      },
    } } as unknown as ProviderInstance, homes);
    await instance.adapter.sendTurn({ threadId: "t-bob", text: "hi" });
    await instance.adapter.cacheKeepWarm!.ping("t-main");
    await instance.adapter.cacheKeepWarm!.compact!("t-owner", { instructions: "" });
    expect(seen).toEqual(["team", "team", "team"]);
  });

  it("wrap an engine's in-place compaction in its conversation, and leave an engine without one without", async () => {
    const homes = new EngineHomes();
    homes.start(setup());
    const seen: Array<string | null> = [];
    const asked: unknown[] = [];
    const instance = withEngineHomes({ adapter: {
      sendTurn: async () => ({ turnId: "x" }),
      compactSession: async (_threadId: string, options: unknown) => { asked.push(options); seen.push(homes.scope()); return { ok: true, usage: null, model: null }; },
    } } as unknown as ProviderInstance, homes);
    const options = { session: "native-1", model: "m", botId: "b1" };
    await expect(instance.adapter.compactSession!("t-bob", options)).resolves.toEqual({ ok: true, usage: null, model: null });
    await instance.adapter.compactSession!("t-owner", { session: "native-2" });
    expect(asked[0]).toBe(options);
    expect(seen).toEqual(["team", "team"]);
    const without = withEngineHomes({ adapter: { sendTurn: async () => ({ turnId: "x" }) } } as unknown as ProviderInstance, homes);
    expect(without.adapter.compactSession).toBeUndefined();
  });
});

posix("a bot's engine spawned with engine homes", () => {
  const homeOf = (owner: "bot" | "openmausbot", options: { engineHome?: boolean } = {}) => new Promise<string>((resolve, reject) => {
    const child = spawnCli("/bin/sh", ["-c", 'printf %s "$HOME"'], { env: { PATH: "/usr/bin:/bin", HOME: home }, stdio: ["ignore", "pipe", "pipe"], ...options }, owner);
    let out = "";
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.once("error", reject);
    child.once("close", () => resolve(out));
  });

  it("runs in its conversation's engine home; the server's own spawns keep the server's HOME", async () => {
    engineHomes.start(setup());
    const team = audienceHome(dataDir, "team");
    expect(await engineHomes.within("t-bob", () => homeOf("bot"))).toBe(team);
    expect(await engineHomes.within("t-main", () => homeOf("bot"))).toBe(team);
    expect(await engineHomes.within("t-bob", () => homeOf("openmausbot"))).toBe(home);
    expect(await engineHomes.within("t-bob", () => homeOf("openmausbot", { engineHome: true }))).toBe(team);
    expect(await homeOf("bot")).toBe(home);
    engineHomes.stop();
    expect(await engineHomes.within("t-bob", () => homeOf("bot"))).toBe(home);
  });
});
