import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { removeTempDir } from "../testing/cleanup.ts";
import { codexLoginCheck, keptCodexLogin, readCodexTerminalConfig } from "./codex-login.ts";

const FAKE_CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "testing", "fake-codex-app-server.ts");

describe("Codex login check", () => {
  let home: string;
  const env = (mode: string) => ({ PATH: process.env.PATH, HOME: home, USERPROFILE: home, CODEX_HOME: home, FAKE_CODEX_MODE: mode });

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "omb-codex-login-"));
    chmodSync(FAKE_CLI, 0o755);
  });
  afterEach(async () => { await removeTempDir(home); });

  it("does not let a status asked before forget confirm the login again", async () => {
    const login = codexLoginCheck(FAKE_CLI);
    const asked = login.check(env("api-key-configured"));
    login.forget();
    await expect(asked).resolves.toBe("present");
    await expect(login.check(env("logged-out"))).resolves.toBe("missing");
  });
});

describe("Codex sign-in through a check that could not finish", () => {
  it("keeps the last answer; an answer that finished always counts", () => {
    const signedIn = keptCodexLogin();
    expect(signedIn({ status: "unknown", busy: true })).toBe(false);
    expect(signedIn({ status: "signed-in" })).toBe(true);
    expect(signedIn({ status: "unknown", busy: true })).toBe(true);
    expect(signedIn({ status: "unknown" })).toBe(false);
    expect(signedIn({ status: "unknown", busy: true })).toBe(false);
    expect(signedIn({ status: "signed-in" })).toBe(true);
    expect(signedIn({ status: "signed-out" })).toBe(false);
  });
});

describe("readCodexTerminalConfig", () => {
  let home: string;
  beforeEach(() => { home = mkdtempSync(join(tmpdir(), "omb-codex-term-")); });
  afterEach(async () => { await removeTempDir(home); });

  it("detects custom model_provider in ~/.codex/config.toml without leaking tokens", () => {
    writeFileSync(join(home, "config.toml"), `
model = "gpt-6.1-sol"
model_provider = "custom"

[model_providers.custom]
name = "SudoCode"
base_url = "https://api.sudorelay.test/v1?secret=nope"
experimental_bearer_token = "sk-super-secret-codex-token"
`);
    const config = readCodexTerminalConfig({ HOME: home, CODEX_HOME: home });
    expect(config).toEqual({
      configured: true,
      source: "config",
      provider: "SudoCode",
      model: "gpt-6.1-sol",
      label: "SudoCode · gpt-6.1-sol",
      usesOpenAiApiKeyEnv: false,
    });
    expect(JSON.stringify(config)).not.toContain("sk-super-secret-codex-token");
    expect(JSON.stringify(config)).not.toContain("secret=nope");
  });

  it("detects OPENAI_BASE_URL + OPENAI_API_KEY and env_key = OPENAI_API_KEY", () => {
    const envOnly = readCodexTerminalConfig({
      HOME: home,
      CODEX_HOME: home,
      OPENAI_BASE_URL: "https://relay.example.test/v1",
      OPENAI_API_KEY: "sk-env-secret",
    });
    expect(envOnly).toEqual({
      configured: true,
      source: "env",
      provider: "relay.example.test",
      label: "relay.example.test",
      usesOpenAiApiKeyEnv: true,
    });
    expect(JSON.stringify(envOnly)).not.toContain("sk-env-secret");
  });
});
