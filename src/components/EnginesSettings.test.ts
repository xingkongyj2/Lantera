import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Bot, InstanceInfo } from "@/state/store";
import { EnginesSettings } from "./EnginesSettings";
import { accountActions } from "./EngineAccounts";
import { AntigravityFreeSpace, formatDiskSize } from "./AntigravityFreeSpace";

const fixture = vi.hoisted(() => ({ instances: [] as InstanceInfo[], bots: [] as Bot[], config: undefined as Record<string, unknown> | undefined }));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  useStore: () => ({ state: fixture, refreshInstances: async () => {}, refreshModels: async () => {} }),
}));
afterEach(() => vi.unstubAllGlobals());

describe("Settings → Engines → Subscription providers", () => {
  it("lists only the four subscription drivers (Kimi, Codex, Qwen, Google Gemini) and ignores other drivers", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { userAgent: "Linux" });
    fixture.bots = [];
    fixture.instances = [
      { instanceId: "kimi", driverKind: "kimiAgent", displayName: "Kimi", cliDefault: "kimi", snapshot: { state: "available", authenticated: true }, models: { default: "kimi-k2", options: [] } },
      { instanceId: "codex", driverKind: "codex", displayName: "Codex", cliDefault: "codex", snapshot: { state: "available", authenticated: true }, models: { default: "gpt-5", options: [] } },
      { instanceId: "qwen", driverKind: "qwenAgent", displayName: "Qwen", cliDefault: "qwen", snapshot: { state: "available", authenticated: true }, models: { default: "qwen3-coder", options: [] } },
      { instanceId: "antigravity", driverKind: "antigravityAgent", displayName: "Google Gemini", cliDefault: "agy", snapshot: { state: "available", authenticated: true }, models: { default: "gemini", options: [] } },
      { instanceId: "deepseek", driverKind: "openai-compat", displayName: "DeepSeek", access: "api", snapshot: { state: "available", authenticated: true }, models: { default: "deepseek-v4-pro", options: [] } },
    ];
    const html = renderToStaticMarkup(createElement(EnginesSettings));
    expect(html).toContain('data-engine-card="kimi"');
    expect(html).toContain('data-engine-card="codex"');
    expect(html).toContain('data-engine-card="qwen"');
    expect(html).toContain('data-engine-card="antigravity"');
    expect(html).not.toContain('data-engine-card="deepseek"');
  });

  it("lists signed-out Codex under ChatGPT and Kimi on its own card, and both show the sign-in", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { userAgent: "Linux" });
    fixture.bots = [];
    fixture.instances = [
      {
        instanceId: "codex", driverKind: "codex", displayName: "Codex", cliDefault: "codex",
        snapshot: { state: "available", authenticated: false }, models: { default: "gpt-5", options: [] },
        authentication: { method: "device-code", signOut: true },
        install: { signInCommand: "codex login" },
      },
      {
        instanceId: "kimi", driverKind: "kimiAgent", displayName: "Kimi", cliDefault: "kimi",
        snapshot: { state: "available", authenticated: false }, models: { default: "kimi-k2", options: [] },
        authentication: { method: "device-code", signOut: true },
        install: { signInCommand: "kimi login" },
      },
    ];
    const html = renderToStaticMarkup(createElement(EnginesSettings));
    expect(html).toContain('data-accounts="chatgpt"');
    expect(html).toContain('data-account="codex" data-account-state="signedOut"');
    expect(html).toContain('data-device-sign-in="kimi"');
    expect(html).toContain("Sign in to Kimi");

    fixture.instances[0]!.snapshot.authenticated = true;
    const connected = renderToStaticMarkup(createElement(EnginesSettings));
    expect(connected).toContain('data-account="codex" data-account-state="signedIn"');
    expect(connected).toContain("Sign in to Kimi");
  });
});

describe("Settings → Engines → setup cards", () => {
  it.each([true, false])("offers Add Google account inside the Antigravity card unless read-only or unavailable (authenticated: %s)", (authenticated) => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { userAgent: "Linux" });
    fixture.bots = [];
    const instance: InstanceInfo = {
      instanceId: "antigravity",
      driverKind: "antigravityAgent",
      displayName: "Google Gemini",
      cliDefault: "agy_acp_server",
      snapshot: { state: "available", authenticated },
      models: { default: "gemini", options: [] },
    };
    fixture.instances = [instance];
    const html = renderToStaticMarkup(createElement(EnginesSettings));
    expect(html.split("Add Google account")).toHaveLength(2);
    expect(html.indexOf("Add Google account")).toBeGreaterThan(html.indexOf('data-engine-card="antigravity"'));
    expect(html.indexOf("Add Google account")).toBeLessThan(html.lastIndexOf("</details>"));
    expect(html).not.toContain("Provider icon");

    fixture.instances = [{ ...instance, readOnly: true }];
    expect(renderToStaticMarkup(createElement(EnginesSettings))).not.toContain("Add Google account");

    fixture.instances = [{
      ...instance,
      snapshot: { ...instance.snapshot, authenticated: false, authenticationUnavailableReason: "Not supported on this server" },
    }];
    const unsupported = renderToStaticMarkup(createElement(EnginesSettings));
    expect(unsupported).not.toContain("Add Google account");
    expect(unsupported).toContain("Not supported on this server");
    expect(unsupported).not.toMatch(/<button[^>]*>Sign in<\/button>/);
  });

  it("shows the actual Google account email, and only that it is signed in with Google when the email is not known", () => {
    vi.stubGlobal("window", {});
    fixture.bots = [];
    const instance: InstanceInfo = { instanceId: "google-work", driverKind: "antigravityAgent", displayName: "Work", cliDefault: "agy_acp_server", snapshot: { state: "available", authenticated: true, account: { email: "work@example.test" } }, models: { default: "gemini", options: [] } };
    fixture.instances = [instance];
    expect(renderToStaticMarkup(createElement(EnginesSettings))).toContain("work@example.test");
    delete instance.snapshot.account;
    expect(renderToStaticMarkup(createElement(EnginesSettings))).toContain("Signed in with Google");
    expect(renderToStaticMarkup(createElement(EnginesSettings))).not.toContain("unavailable");
    instance.snapshot.authenticated = false;
    expect(renderToStaticMarkup(createElement(EnginesSettings))).not.toContain("Signed in with Google");
  });

  it("offers removal for an added Antigravity account only", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { userAgent: "Linux" });
    fixture.bots = [];
    const account = (instanceId: string): InstanceInfo => ({
      instanceId, driverKind: "antigravityAgent", displayName: "Google account", cliDefault: "agy_acp_server",
      snapshot: { state: "available", authenticated: true }, models: { default: "gemini", options: [] },
    });
    fixture.instances = [account("antigravity")];
    expect(renderToStaticMarkup(createElement(EnginesSettings))).not.toContain(">Remove<");
    fixture.instances = [account("antigravity-work")];
    expect(renderToStaticMarkup(createElement(EnginesSettings))).toContain(">Remove<");
  });

  it("offers Sign out for a signed-in Antigravity account, including the first one", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { userAgent: "Linux" });
    fixture.bots = [];
    const account = (instanceId: string, authenticated: boolean, signOut: boolean): InstanceInfo => ({
      instanceId, driverKind: "antigravityAgent", displayName: "Google account", cliDefault: "agy_acp_server",
      snapshot: { state: "available", authenticated }, models: { default: "gemini", options: [] },
      authentication: { method: "callback-url", signOut },
    });
    expect(accountActions("antigravity", account("antigravity", true, true)).signOut).toBe(true);
    expect(accountActions("antigravity", account("antigravity-work", true, true)).signOut).toBe(true);
    expect(accountActions("antigravity", account("antigravity", false, true)).signOut).toBe(false);
    expect(accountActions("antigravity", account("antigravity", true, false)).signOut).toBe(false);
    fixture.instances = [account("antigravity", true, true), account("antigravity-work", true, true)];
    const html = renderToStaticMarkup(createElement(EnginesSettings));
    expect(html.match(/data-account="antigravity[^"]*"/g)).toEqual(['data-account="antigravity"', 'data-account="antigravity-work"']);
    expect(html.match(/aria-label="Options for Google account"/g)).toHaveLength(2);
  });

  it("shows every Company provider as read-only while preserving personal controls", () => {
    vi.stubGlobal("window", {});
    fixture.bots = [];
    fixture.instances = ["kimiAgent", "codex", "qwenAgent"].map((driverKind) => ({
      instanceId: `company.fixture.${driverKind}`, displayName: `Company ${driverKind}`, driverKind, readOnly: true,
      snapshot: { state: "available", authenticated: true }, models: { default: "model", options: [] },
      authentication: { method: "device-code", signOut: true }, install: { signInCommand: "fixture login" },
    }));
    const companyOnly = renderToStaticMarkup(createElement(EnginesSettings));
    for (const driver of ["kimiAgent", "codex", "qwenAgent"]) expect(companyOnly).toContain(`Company ${driver}`);
    expect(companyOnly).toContain("managed by your organization");
    for (const control of ["Set CLI", "CLI path and updates", "fixture login"]) expect(companyOnly).not.toContain(control);
    fixture.instances.push({ instanceId: "personal", displayName: "Personal Kimi", driverKind: "kimiAgent", cliDefault: "kimi",
      snapshot: { state: "available" }, models: { default: "kimi-k2", options: [] } });
    const withPersonal = renderToStaticMarkup(createElement(EnginesSettings));
    expect(withPersonal).toContain("Set CLI");
    expect(withPersonal).toContain("CLI path and updates");
  });

  it("preserves one-click server installs and updates inside engine cards", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { userAgent: "Linux" });
    fixture.bots = [];
    fixture.instances = [{
      instanceId: "kimi", displayName: "Kimi", driverKind: "kimiAgent", cliDefault: "kimi",
      snapshot: { state: "unavailable" }, models: { default: "model", options: [] },
      install: { server: { package: "kimi-fixture" }, command: { linux: "npm install -g kimi-fixture" } },
    }];
    expect(renderToStaticMarkup(createElement(EnginesSettings))).toContain("Install Kimi here");
    fixture.instances[0]!.snapshot = {
      state: "available", authenticated: true,
      update: { title: "Kimi update available", message: "A newer version is available.", command: "npm install -g kimi-fixture@latest" },
    };
    const html = renderToStaticMarkup(createElement(EnginesSettings));
    expect(html).toContain("Update Kimi here");
    expect(html).not.toContain("Install Kimi here");
  });

  it("shows a standing warning from the snapshot without a command to run", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { userAgent: "Linux" });
    fixture.bots = [];
    fixture.instances = [{
      instanceId: "codex", displayName: "Codex", driverKind: "codex", cliDefault: "codex",
      snapshot: {
        state: "available", authenticated: true,
        warning: { title: "Custom CLI configuration active", message: "CODEX_HOME=/custom is set." },
      },
      models: { default: "model", options: [] },
    }];
    const html = renderToStaticMarkup(createElement(EnginesSettings));
    expect(html).toContain("data-engine-warning-notice");
    expect(html).toContain("Custom CLI configuration active");
    expect(html).toContain("CODEX_HOME=/custom is set.");
    expect(html).not.toContain("data-engine-update-notice");
    delete fixture.instances[0]!.snapshot.warning;
    expect(renderToStaticMarkup(createElement(EnginesSettings))).not.toContain("data-engine-warning-notice");
  });

  it("exposes managed Antigravity setup and keeps custom engines free of cloud sign-in", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { userAgent: "Linux" });
    fixture.bots = [];
    fixture.instances = [{
      instanceId: "agy", displayName: "Antigravity", driverKind: "antigravityAgent", cliDefault: "agy",
      snapshot: { state: "available", authenticated: false }, models: { default: "model", options: [] },
      install: { managed: { label: "Install Antigravity", downloadBytes: 10 } },
    }];
    const html = renderToStaticMarkup(createElement(EnginesSettings));
    expect(html).toMatch(/data-account="agy"[\s\S]*<button[^>]*>Sign in<\/button>/);
    expect(html).toContain("Sign-in required");
    expect(html).toContain("CLI path and updates");
    fixture.instances[0]!.access = "custom";
    const custom = renderToStaticMarkup(createElement(EnginesSettings));
    expect(custom).not.toContain("Sign in with Google");
    expect(custom).not.toContain("data-account=");
  });
});

describe("Settings → Engines → Antigravity → Free up space", () => {
  const antigravity = (freeUpSpace?: boolean): InstanceInfo => ({
    instanceId: "agy", displayName: "Antigravity", driverKind: "antigravityAgent", cliDefault: "agy",
    snapshot: { state: "available", authenticated: true }, models: { default: "model", options: [] },
    ...(freeUpSpace ? { freeUpSpace } : {}),
  });

  it("appears only where the server says the engine leaves files behind (Antigravity on Windows)", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { userAgent: "Linux" });
    fixture.bots = [];
    fixture.instances = [antigravity(true)];
    const html = renderToStaticMarkup(createElement(EnginesSettings));
    expect(html).toContain("Leftover files");
    expect(html).toContain("Free up space");
    expect(html).toContain("Nothing is deleted until you confirm.");
    fixture.instances = [antigravity()];
    expect(renderToStaticMarkup(createElement(EnginesSettings))).not.toContain("Free up space");
  });

  it("says how much it found before offering to delete", () => {
    const found = renderToStaticMarkup(createElement(AntigravityFreeSpace, {
      instance: antigravity(true), initial: { kind: "found", bytes: 2.5 * 1024 ** 3, complete: true },
    }));
    expect(found).toContain("Found 2.5 GB of leftover files.");
    expect(found).toContain("Delete them");
    expect(found).toContain("Cancel");
    const partial = renderToStaticMarkup(createElement(AntigravityFreeSpace, {
      instance: antigravity(true), initial: { kind: "found", bytes: 340 * 1024 ** 2, complete: false },
    }));
    expect(partial).toContain("Found at least 340 MB of leftover files.");
  });

  it("reports what it freed and what it had to leave", () => {
    const done = renderToStaticMarkup(createElement(AntigravityFreeSpace, {
      instance: antigravity(true), initial: { kind: "done", freedBytes: 1.26 * 1024 ** 3, remaining: 1 },
    }));
    expect(done).toContain("Freed 1.3 GB.");
    expect(done).toContain("Some files are still in use and were left alone.");
    const nothing = renderToStaticMarkup(createElement(AntigravityFreeSpace, {
      instance: antigravity(true), initial: { kind: "done", freedBytes: 0, remaining: 2 },
    }));
    expect(nothing).not.toContain("Freed");
    expect(nothing).toContain("Some files are still in use and were left alone.");
    expect(formatDiskSize(10)).toBe("less than 1 MB");
  });
});

describe("Settings → AI in Simple mode", () => {
  const engine = (instanceId: string, driverKind: string, authenticated: boolean, extra: Partial<InstanceInfo> = {}): InstanceInfo => ({
    instanceId, driverKind, displayName: instanceId, cliDefault: instanceId,
    snapshot: { state: "available", authenticated }, models: { default: "model", options: [] }, ...extra,
  });
  const simple = (open = false) => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { userAgent: "Linux" });
    fixture.bots = [];
    return renderToStaticMarkup(createElement(EnginesSettings, { simple: true, more: { id: "ai-more", open, onToggle: () => {} } }));
  };
  const rows = (html: string) => [...html.matchAll(/data-simple-engine="([^"]+)"/g)].map((match) => match[1]);

  it("lists each subscription provider as a row with Manage or Set up and excludes API providers", () => {
    fixture.instances = [
      engine("qwen", "qwenAgent", true),
      engine("codex", "codex", false, { authentication: { method: "device-code" } }),
      engine("kimi", "kimiAgent", false),
      engine("deepseek", "openai-compat", true, { access: "api" }),
    ];
    const html = simple();
    expect(html).toContain(">Subscription</h3>");
    expect(rows(html)).toEqual(["qwen", "codex", "kimi"]);
    expect(html).toMatch(/data-simple-engine="qwen"[\s\S]*?>Manage<\/button>/);
    expect(html).toMatch(/data-simple-engine="codex"[\s\S]*?>Set up<\/button>/);
    expect(html).not.toContain("deepseek");
  });

  it("keeps all visible subscription providers directly accessible without folding unready ones away", () => {
    fixture.instances = [
      engine("qwen", "qwenAgent", true),
      engine("kimi", "kimiAgent", false),
      engine("antigravity", "antigravityAgent", false),
      engine("deepseek", "openai-compat", false, { access: "api" }),
    ];
    const html = simple();
    expect(rows(html)).toEqual(["qwen", "kimi", "antigravity"]);
    expect(html).not.toContain("More providers");
    expect(html).not.toContain("deepseek");
  });

  it("treats installed Claude Code as immediately ready and offers one-click install when missing", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { userAgent: "Darwin" });
    fixture.bots = [];
    fixture.instances = [{
      instanceId: "claude",
      driverKind: "claudeAgent",
      displayName: "Claude",
      cliDefault: "claude",
      snapshot: { state: "unavailable", reason: "`claude` CLI not found" },
      models: { default: "claude-sonnet-5", options: [{ id: "claude-sonnet-5", label: "Claude Sonnet 5" }] },
      install: {
        command: { darwin: "npm install -g @anthropic-ai/claude-code" },
        server: { package: "@anthropic-ai/claude-code" },
        signInCommand: "claude",
      },
      authentication: { signOut: true },
    }];
    const missing = renderToStaticMarkup(createElement(EnginesSettings));
    expect(missing).toContain('data-engine-card="claude"');
    expect(missing).toContain("Install Claude here");
    expect(missing).not.toContain("data-claude-sign-in");

    fixture.instances = [{
      ...fixture.instances[0]!,
      snapshot: { state: "available", version: "2.1.302 (Claude Code)" },
    }];
    const installedReady = renderToStaticMarkup(createElement(EnginesSettings));
    expect(installedReady).toContain('data-accounts="claude"');
    expect(installedReady).toContain('data-account="claude" data-account-state="unknown"');
    expect(installedReady).toContain("Ready");
    expect(installedReady).not.toContain("Sign-in required");
    expect(installedReady).not.toContain("data-claude-sign-in");

    fixture.instances = [{
      ...fixture.instances[0]!,
      snapshot: {
        state: "available",
        authenticated: true,
        version: "2.1.302 (Claude Code)",
        account: { method: "api-key", email: "api.deepseek.test · deepseek-chat" },
      },
    }];
    const terminalReady = renderToStaticMarkup(createElement(EnginesSettings));
    expect(terminalReady).toContain('data-account="claude" data-account-state="signedIn"');
    expect(terminalReady).toContain("API key");
    expect(terminalReady).not.toContain('data-engine-sign-out="claude"');

    fixture.instances = [{
      ...fixture.instances[0]!,
      snapshot: {
        state: "available",
        authenticated: true,
        version: "2.1.302 (Claude Code)",
        account: { email: "person@example.test" },
      },
    }];
    const oauthReady = renderToStaticMarkup(createElement(EnginesSettings));
    expect(oauthReady).toContain('data-account="claude" data-account-state="signedIn"');
    expect(oauthReady).toContain("person@example.test");
  });

  it("treats installed Codex as immediately ready and offers one-click install when missing", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { userAgent: "Darwin" });
    fixture.bots = [];
    fixture.instances = [{
      instanceId: "codex",
      driverKind: "codex",
      displayName: "Codex",
      cliDefault: "codex",
      snapshot: { state: "unavailable", reason: "`codex` CLI not found" },
      models: { default: "gpt-6.1-sol", options: [{ id: "gpt-6.1-sol", label: "GPT-6.1 Sol" }] },
      install: {
        command: { darwin: "npm install -g @openai/codex" },
        server: { package: "@openai/codex" },
        signInCommand: "codex",
      },
      authentication: { signOut: true },
    }];
    const missing = renderToStaticMarkup(createElement(EnginesSettings));
    expect(missing).toContain('data-engine-card="codex"');
    expect(missing).toContain("Install Codex here");
    expect(missing).not.toContain('data-device-sign-in="codex"');

    fixture.instances = [{
      ...fixture.instances[0]!,
      snapshot: { state: "available", version: "codex-cli 0.163.0" },
    }];
    const installedReady = renderToStaticMarkup(createElement(EnginesSettings));
    expect(installedReady).toContain('data-codex-manage=""');
    expect(installedReady).toContain("v0.163.0");
    expect(installedReady).toContain("Ready");
    expect(installedReady).not.toContain('data-device-sign-in="codex"');

    fixture.instances = [{
      ...fixture.instances[0]!,
      snapshot: {
        state: "available",
        authenticated: true,
        version: "codex-cli 0.163.0",
        account: { method: "api-key", email: "SudoCode · gpt-6.1-sol" },
      },
    }];
    const customConfigReady = renderToStaticMarkup(createElement(EnginesSettings));
    expect(customConfigReady).toContain('data-codex-manage=""');
    expect(customConfigReady).toContain("SudoCode · gpt-6.1-sol");
    expect(customConfigReady).not.toContain('data-engine-sign-out="codex"');

    fixture.instances = [{
      ...fixture.instances[0]!,
      snapshot: {
        state: "available",
        authenticated: true,
        version: "codex-cli 0.163.0",
        account: { email: "person@example.test" },
      },
    }];
    const oauthReady = renderToStaticMarkup(createElement(EnginesSettings));
    expect(oauthReady).toContain('data-codex-manage=""');
    expect(oauthReady).toContain("person@example.test");
    expect(oauthReady).toContain('data-engine-sign-out="codex"');
  });
});
