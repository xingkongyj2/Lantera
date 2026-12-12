// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { resetEngineInstallJobsForTests, setEngineInstallJob } from "@/state/engine-install";
import type { InstanceInfo } from "@/state/store";

const fixture = vi.hoisted(() => ({
  instances: [] as InstanceInfo[],
  config: {} as Record<string, unknown>,
  dispatch: vi.fn(),
  refreshInstances: vi.fn(async () => {}),
  refreshModels: vi.fn(async () => {}),
}));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: vi.fn(async () => undefined),
  useStore: () => ({
    state: { instances: fixture.instances, bots: [], config: fixture.config },
    dispatch: fixture.dispatch,
    refreshInstances: fixture.refreshInstances,
    refreshModels: fixture.refreshModels,
  }),
}));

const { AiProvidersPanel } = await import("./AiProvidersPanel");

const engine = (instanceId: string, driverKind: string, extra: Partial<InstanceInfo> = {}): InstanceInfo => ({
  instanceId, driverKind, displayName: instanceId, cliDefault: instanceId,
  snapshot: { state: "available", authenticated: true }, models: { default: "model", options: [] }, ...extra,
});

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  setLocale("en");
  fixture.instances = [];
  fixture.config = {};
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  resetEngineInstallJobsForTests();
});

const render = () => flushSync(() => root.render(createElement(AiProvidersPanel)));
const rowKeys = () => [...document.querySelectorAll("[data-vendor-row]")].map((row) => row.getAttribute("data-vendor-row"));
const click = (el: Element) => flushSync(() => el.dispatchEvent(new MouseEvent("click", { bubbles: true })));
const dialog = () => document.body.querySelector("[data-vendor-dialog]");

describe("Settings → AI providers", () => {
  it("lists one row per vendor and folds Qwen's CLI and API key into that row", () => {
    fixture.instances = [engine("qwen", "qwenAgent", { displayName: "Qwen" }), engine("codex", "codex", { displayName: "Codex" })];
    render();
    expect(rowKeys()).toEqual(["qwen", "chatgpt", "deepseek", "openaiCompat"]);
    expect(document.querySelector('[data-vendor-row="qwenApi"]')).toBeNull();
    const qwen = document.querySelector('[data-vendor-row="qwen"]')!;
    expect(qwen.textContent).toContain("Qwen");
    expect(qwen.querySelector("button")!.textContent).toBe("Manage");
  });

  it("folds Codex into ChatGPT as its CLI way in, installed or not", () => {
    fixture.instances = [
      engine("chatgpt", "codex", {
        displayName: "ChatGPT plan",
        snapshot: { state: "available", authenticated: false, chatgptPlan: true },
        authentication: { method: "browser-pkce" },
      }),
      engine("codex", "codex", { displayName: "Codex", snapshot: { state: "unavailable" } }),
    ];
    render();
    expect(rowKeys()).toEqual(["chatgpt", "deepseek", "qwenApi", "openaiCompat"]);
    click(document.querySelector('[data-vendor-toggle="chatgpt"]')!);
    const radios = () => [...document.querySelectorAll('[data-settings-segmented] [role="radio"]')];
    expect(radios().map((option) => option.textContent)).toEqual(["Web sign-in", "CLI sign-in"]);
    click(radios()[1]!);
    expect(dialog()!.querySelector('[data-engine-card="codex"]')).not.toBeNull();
    expect(dialog()!.querySelector('[data-accounts="chatgpt"]')).toBeNull();

    fixture.instances = [engine("codex", "codex", { displayName: "Codex", snapshot: { state: "unavailable" } })];
    render();
    expect(rowKeys()).toEqual(["chatgpt", "deepseek", "qwenApi", "openaiCompat"]);
    click(document.querySelector('[data-vendor-toggle="chatgpt"]')!);
    expect(radios().map((option) => option.textContent)).toEqual(["Web sign-in", "CLI sign-in"]);
    click(radios()[1]!);
    expect(dialog()!.querySelector('[data-engine-card="codex"]')).not.toBeNull();
  });

  it("signs a ChatGPT account in on the web tab even while the Codex CLI is missing", () => {
    fixture.instances = [
      engine("chatgpt", "codex", {
        displayName: "ChatGPT plan",
        snapshot: { state: "unavailable", authenticated: false, chatgptPlan: true },
        authentication: { method: "browser-pkce" },
      }),
      engine("codex", "codex", { displayName: "Codex", snapshot: { state: "unavailable" } }),
    ];
    render();
    click(document.querySelector('[data-vendor-toggle="chatgpt"]')!);
    expect(document.querySelector('[data-settings-segmented] [aria-checked="true"]')!.textContent).toBe("Web sign-in");
    const account = dialog()!.querySelector('[data-account="chatgpt"]')!;
    expect(account.textContent).toContain("Pending");
    expect([...account.querySelectorAll("button")].some((button) => button.textContent === "Sign in")).toBe(true);
    expect(dialog()!.textContent).not.toContain("Installing");
  });

  it("offers ChatGPT's account sign-in on the web tab before any account exists", () => {
    fixture.instances = [engine("codex", "codex", { displayName: "Codex", snapshot: { state: "unavailable" } })];
    render();
    click(document.querySelector('[data-vendor-toggle="chatgpt"]')!);
    expect(document.querySelector('[data-settings-segmented] [aria-checked="true"]')!.textContent).toBe("Web sign-in");
    const signIn = [...dialog()!.querySelectorAll("button")].find((button) => button.textContent === "Sign in")!;
    click(signIn);
    expect(dialog()!.querySelector('[data-add-account="/api/instances/chatgpt-accounts"]')).not.toBeNull();
  });

  it("keeps the Qwen API key as its own row when no Qwen CLI account exists", () => {
    render();
    expect(rowKeys()).toEqual(["deepseek", "qwenApi", "openaiCompat"]);
  });

  it("opens a dialog to choose the sign-in method for a vendor that has both", () => {
    fixture.instances = [engine("qwen", "qwenAgent")];
    render();
    click(document.querySelector('[data-vendor-toggle="qwen"]')!);
    expect(dialog()!.getAttribute("data-vendor-dialog")).toBe("qwen");
    const methods = [...document.querySelectorAll('[data-settings-segmented] [role="radio"]')].map((option) => option.textContent);
    expect(methods).toEqual(["CLI sign-in", "API"]);
    expect(document.querySelector('[data-settings-segmented] [aria-checked="true"]')!.textContent).toBe("CLI sign-in");
    expect(dialog()!.querySelector('[data-engine-card="qwen"]')).not.toBeNull();

    click(document.querySelectorAll('[data-settings-segmented] [role="radio"]')[1]!);
    expect(dialog()!.querySelector('[data-api-setup="qwenApi"]')).not.toBeNull();
    expect(dialog()!.querySelector('[data-engine-card="qwen"]')).toBeNull();

    click(document.querySelectorAll('[data-settings-segmented] [role="radio"]')[0]!);
    expect(dialog()!.querySelector('[data-engine-card="qwen"]')).not.toBeNull();
    expect(dialog()!.querySelector('[data-api-setup="qwenApi"]')).toBeNull();
  });

  it("shows an API-only vendor's key form under a single API tab", () => {
    render();
    click(document.querySelector('[data-vendor-toggle="deepseek"]')!);
    expect(dialog()!.getAttribute("data-vendor-dialog")).toBe("deepseek");
    const methods = [...document.querySelectorAll('[data-settings-segmented] [role="radio"]')].map((option) => option.textContent);
    expect(methods).toEqual(["API"]);
    expect(dialog()!.querySelector('[data-api-setup="deepseek"]')).not.toBeNull();
  });

  it("names Antigravity plainly and keeps its account line to the three states", () => {
    fixture.instances = [engine("antigravity", "antigravityAgent", {
      displayName: "Google Gemini",
      snapshot: { state: "unavailable", reason: "The Google Antigravity CLI is not installed yet. Install it here." },
      install: { docsUrl: "https://example.test" },
    })];
    render();
    expect(document.querySelector('[data-vendor-row="antigravity"]')!.textContent).toContain("Antigravity");
    click(document.querySelector('[data-vendor-toggle="antigravity"]')!);
    expect(dialog()!.getAttribute("data-vendor-dialog")).toBe("antigravity");
    expect(dialog()!.textContent).not.toContain("not installed yet");
    expect(dialog()!.querySelector('[data-account="antigravity"]')!.textContent).toContain("Not set up");
  });

  it("opens each vendor's web sign-in as its account card, Claude and ChatGPT alike", () => {
    fixture.instances = [
      engine("claude", "claudeAgent", { displayName: "Claude" }),
      engine("claude-work", "claudeAgent", {
        displayName: "Work",
        claudeAccount: { configDir: "/tmp/claude-work", signInCommand: "claude", signInShell: "sh", isDefault: false },
      }),
      engine("chatgpt", "codex", {
        displayName: "ChatGPT plan",
        snapshot: { state: "available", authenticated: false, chatgptPlan: true },
        authentication: { method: "browser-pkce" },
      }),
    ];
    render();
    expect(rowKeys()).toEqual(["claude", "chatgpt", "deepseek", "qwenApi", "openaiCompat"]);

    click(document.querySelector('[data-vendor-toggle="claude"]')!);
    expect(dialog()!.getAttribute("data-vendor-dialog")).toBe("claude");
    expect([...document.querySelectorAll('[data-settings-segmented] [role="radio"]')].map((option) => option.textContent)).toEqual(["Web sign-in"]);
    expect(dialog()!.querySelector('[data-accounts="claude"] [data-account="claude"]')).not.toBeNull();
    expect(dialog()!.querySelector('[data-accounts="claude"] [data-account="claude-work"]')).not.toBeNull();
    expect(dialog()!.textContent).toContain("Add another Claude account");

    click(document.querySelector('[data-vendor-toggle="chatgpt"]')!);
    expect(dialog()!.getAttribute("data-vendor-dialog")).toBe("chatgpt");
    expect(dialog()!.querySelector('[data-accounts="chatgpt"] [data-account="chatgpt"]')).not.toBeNull();
    expect(dialog()!.textContent).toContain("Add another ChatGPT account");
  });

  it("shows a Claude Code sign-in by key or endpoint as CLI, beside web accounts rather than under them", () => {
    fixture.instances = [
      engine("claude", "claudeAgent", {
        displayName: "Claude",
        snapshot: { state: "available", authenticated: true, account: { method: "api-key", email: "api.sudocode.chat · claude-sonnet-5-5" } },
      }),
      engine("claude-work", "claudeAgent", {
        displayName: "Work",
        snapshot: { state: "available", authenticated: true, account: { method: "login", email: "person@example.test" } },
        claudeAccount: { configDir: "/tmp/claude-work", signInCommand: "claude", signInShell: "sh", isDefault: false },
      }),
    ];
    render();
    click(document.querySelector('[data-vendor-toggle="claude"]')!);
    const radios = () => [...document.querySelectorAll('[data-settings-segmented] [role="radio"]')];
    expect(radios().map((option) => option.textContent)).toEqual(["Web sign-in", "CLI sign-in"]);
    expect(dialog()!.querySelector('[data-accounts="claude"] [data-account="claude-work"]')).not.toBeNull();
    expect(dialog()!.querySelector('[data-accounts="claude"] [data-account="claude"]')).toBeNull();

    click(radios()[1]!);
    expect(dialog()!.querySelector('[data-engine-card="claude"]')).not.toBeNull();
    expect(dialog()!.textContent).not.toContain("api.sudocode.chat");
    expect(dialog()!.textContent).not.toContain("claude-sonnet-5-5");
  });

  it("splits ChatGPT into web and CLI tabs, with no notes or update banner", () => {
    fixture.instances = [
      engine("chatgpt", "codex", {
        displayName: "ChatGPT plan",
        snapshot: { state: "available", authenticated: false, chatgptPlan: true },
        authentication: { method: "browser-pkce" },
      }),
      engine("codex", "codex", {
        displayName: "Codex",
        snapshot: { state: "available", authenticated: false, update: { title: "Update", message: "long", command: "codex update" } },
        authentication: { method: "device-code" },
        install: { server: { package: "@openai/codex" } },
      }),
    ];
    render();
    click(document.querySelector('[data-vendor-toggle="chatgpt"]')!);
    const radios = () => [...document.querySelectorAll('[data-settings-segmented] [role="radio"]')];
    expect(radios().map((option) => option.textContent)).toEqual(["Web sign-in", "CLI sign-in"]);
    expect(dialog()!.querySelector('[data-accounts="chatgpt"]')).not.toBeNull();
    expect(dialog()!.querySelector("[data-codex-shared-setup]")).toBeNull();

    click(radios()[1]!);
    expect(dialog()!.querySelector('[data-engine-card="codex"]')).not.toBeNull();
    expect(dialog()!.querySelector('[data-accounts="chatgpt"]')).toBeNull();
    expect(dialog()!.querySelector("[data-engine-update-notice]")).toBeNull();
  });

  it("offers Set up until one of the ways in is ready, and says only the three states", () => {
    fixture.instances = [engine("qwen", "qwenAgent", { snapshot: { state: "available", authenticated: false } })];
    render();
    const rowText = (key: string) => document.querySelector(`[data-vendor-row="${key}"]`)!.textContent ?? "";
    expect(document.querySelector('[data-vendor-toggle="qwen"]')!.textContent).toBe("Set up");
    expect(rowText("qwen")).toContain("Pending");
    expect(rowText("openaiCompat")).toContain("Not set up");
    fixture.config = { deepseek: { configured: true, enabled: true, model: "deepseek-v4-pro", last4: "abcd" } };
    render();
    expect(document.querySelector('[data-vendor-toggle="deepseek"]')!.textContent).toBe("Manage");
    expect(rowText("deepseek")).toContain("Set up");
    expect(rowText("deepseek")).not.toContain("deepseek-v4-pro");
    expect(rowText("deepseek")).not.toContain("abcd");
  });

  it("shows live background CLI install progress on the vendor row and resumes it on the CLI tab when reopened", () => {
    fixture.instances = [
      engine("chatgpt", "codex", {
        displayName: "ChatGPT plan",
        snapshot: { state: "available", authenticated: false, chatgptPlan: true },
        authentication: { method: "browser-pkce" },
      }),
      engine("codex", "codex", {
        displayName: "Codex",
        snapshot: { state: "unavailable" },
        install: { server: { package: "@openai/codex" } },
      }),
    ];
    setEngineInstallJob("codex", {
      instanceId: "codex",
      operation: "install",
      phase: "downloading",
      percent: 42,
      startedAt: 1,
      updatedAt: 2,
    });
    render();
    expect(document.querySelector('[data-vendor-progress="chatgpt"]')?.textContent).toContain("Installing 42%");

    click(document.querySelector('[data-vendor-toggle="chatgpt"]')!);
    expect(document.querySelector('[data-settings-segmented] [aria-checked="true"]')!.textContent).toBe("CLI sign-in");
    expect(dialog()!.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("42");
  });
});