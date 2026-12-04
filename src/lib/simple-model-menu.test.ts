import { beforeEach, describe, expect, it, vi } from "vitest";
import type { InstanceInfo, ModelSelection } from "@/state/store";
import { favoriteKey, favoriteModels, forgetFavoriteModelsForTest, toggleFavoriteModel } from "./favorite-models";
import {
  CURRENT_GROUP_SUGGESTIONS,
  GROUP_SUGGESTIONS,
  modelName,
  SIMPLE_SEARCH_AFTER,
  simpleModelMenu,
  SINGLE_GROUP_SUGGESTIONS,
} from "./simple-model-menu";

vi.hoisted(() => {
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
});

type Menu = ReturnType<typeof simpleModelMenu>;
type Option = InstanceInfo["models"]["options"][number];

const claudeModels: Option[] = [
  { id: "sonnet-5", label: "Claude Sonnet 5" },
  { id: "fable-5-1", label: "Claude Fable 5.1" },
  { id: "fable-5", label: "Claude Fable 5" },
  { id: "opus-5-5", label: "Claude Opus 5.5" },
  { id: "opus-5", label: "Claude Opus 5" },
  { id: "haiku-5-5", label: "Claude Haiku 5.5" },
  { id: "haiku-5", label: "Claude Haiku 5" },
  { id: "sonnet-4-5", label: "Claude Sonnet 4.5" },
  { id: "opus-4-5", label: "Claude Opus 4.5" },
  { id: "haiku-4-5", label: "Claude Haiku 4.5" },
];
const engine = (instanceId: string, driverKind: string, displayName: string, access: InstanceInfo["access"], options: Option[], extra: Partial<InstanceInfo> = {}): InstanceInfo => ({
  instanceId, driverKind, displayName, access,
  snapshot: { state: "available", version: "1.0.0", authenticated: true },
  models: { default: options.find((option) => !option.custom)?.id ?? "", options },
  ...extra,
});
const claude = (extra: Partial<InstanceInfo> = {}, options = claudeModels) => engine("claude", "claudeAgent", "Claude", "subscription", options, { ...extra, models: { default: "sonnet-5", options } });
const codex = engine("codex", "codex", "Codex", "subscription", [{ id: "gpt-5.6", label: "GPT-5.6" }, { id: "gpt-5.6-mini", label: "GPT-5.6 mini" }, { id: "gpt-5.5", label: "GPT-5.5" }]);
const cursor = engine("cursor", "cursorAgent", "Cursor", "subscription", [{ id: "auto", label: "Auto" }]);
const deepseekKey = engine("deepseek", "deepseek", "DeepSeek", "api", [{ id: "deepseek-flash", label: "DeepSeek Flash" }, { id: "deepseek-pro", label: "DeepSeek V4 Pro" }]);
const openaiKey = engine("openai", "openai-compat", "OpenAI", "api", [{ id: "gpt-5.6", label: "GPT-5.6" }]);
const claudeKey = engine("claudeApi", "claudeAgent", "Claude (API key)", "api", claudeModels.slice(0, 2));
const pi = engine("pi", "piAgent", "pi", "custom", [
  { id: "llama", label: "Llama 4", custom: true },
  { id: "gemma", label: "Gemma 4", custom: true, loaded: true },
]);
const sonnet: ModelSelection = { instanceId: "claude", model: "sonnet-5" };

function menu(listed: InstanceInfo[], options: Partial<Parameters<typeof simpleModelMenu>[0]> = {}): Menu {
  return simpleModelMenu({
    instances: listed, listed, selection: sonnet,
    bot: { name: "Pepper", selection: sonnet },
    query: "", expanded: new Set(), probing: new Set(), loading: false,
    ...options,
  });
}
const rows = (built: Menu, index = 0) => {
  const body = built.groups[index]!.body;
  return body.kind === "models" ? body.rows.map((row) => row.label) : [];
};
const allRows = (built: Menu, index = 0) => {
  const body = built.groups[index]!.body;
  return body.kind === "models" ? body.allRows.map((row) => row.label) : [];
};
const body = (built: Menu, index = 0) => built.groups[index]!.body;

describe("a starred model", () => {
  const stored = new Map<string, string>();
  beforeEach(() => {
    stored.clear();
    forgetFavoriteModelsForTest();
    vi.stubGlobal("localStorage", { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value) });
  });

  it("comes early among its provider's suggestions, alongside the current model", () => {
    toggleFavoriteModel("claude", "haiku-4-5");
    const built = menu([claude(), codex]);
    expect(rows(built)).toHaveLength(CURRENT_GROUP_SUGGESTIONS);
    expect(rows(built).slice(0, 2)).toEqual(["Sonnet 5", "Haiku 4.5"]);
  });

  it("stays out of another provider, and goes back when unstarred", () => {
    toggleFavoriteModel("codex", "haiku-4-5");
    expect(rows(menu([claude(), codex]))).not.toContain("Haiku 4.5");
    toggleFavoriteModel("claude", "haiku-4-5");
    toggleFavoriteModel("claude", "haiku-4-5");
    expect(rows(menu([claude(), codex]))).not.toContain("Haiku 4.5");
  });

  it("survives a reload, and a saved list that makes no sense counts as none", () => {
    toggleFavoriteModel("claude", "haiku-5");
    forgetFavoriteModelsForTest();
    expect(favoriteModels().has(favoriteKey("claude", "haiku-5"))).toBe(true);
    stored.set("omb-favorite-models", "{not json");
    forgetFavoriteModelsForTest();
    expect(favoriteModels().size).toBe(0);
    stored.set("omb-favorite-models", JSON.stringify({ a: 1 }));
    forgetFavoriteModelsForTest();
    expect(favoriteModels().size).toBe(0);
  });
});

describe("the Simple model menu", () => {
  it("keeps the current model inside its provider group instead of splitting the provider apart", () => {
    const built = menu([deepseekKey], {
      selection: { instanceId: "deepseek", model: "deepseek-flash" },
      bot: { name: "Pepper", selection: { instanceId: "deepseek", model: "deepseek-flash" } },
    });
    expect(built.current).toBeNull();
    expect(built.groups.map((group) => group.label)).toEqual(["DeepSeek"]);
    expect(rows(built)).toEqual(["DeepSeek Flash", "DeepSeek V4 Pro"]);
    const groupBody = body(built);
    if (groupBody.kind !== "models") throw new Error("expected models");
    expect(groupBody.rows.map((row) => row.current)).toEqual([true, false]);
    expect(built.search).toBe(false);
  });

  it("expands a long single provider in place, exposes allRows for provider filtering, and folds back", () => {
    const built = menu([claude()]);
    expect(rows(built)).toHaveLength(SINGLE_GROUP_SUGGESTIONS);
    expect(allRows(built)).toHaveLength(claudeModels.length);
    expect(body(built)).toMatchObject({ kind: "models", total: claudeModels.length, toggle: "more" });
    const opened = menu([claude()], { expanded: new Set(["claude"]) });
    expect(rows(opened)).toHaveLength(claudeModels.length);
    expect(body(opened)).toMatchObject({ toggle: "less" });
  });

  it("shows the one model a toggle would hide instead of showing a toggle", () => {
    const built = menu([claude({}, claudeModels.slice(0, SINGLE_GROUP_SUGGESTIONS + 1))]);
    expect(rows(built)).toHaveLength(SINGLE_GROUP_SUGGESTIONS + 1);
    expect(body(built)).toMatchObject({ toggle: null });
  });

  it("omits redundant API key suffixes when a provider is unique, and disambiguates only when needed", () => {
    const built = menu([codex, deepseekKey, openaiKey, pi, claude(), claudeKey]);
    expect(built.groups.map((group) => group.label)).toEqual(["Claude", "Codex", "DeepSeek", "OpenAI", "Claude · API key", "pi"]);
    expect(rows(built, 1)).toEqual(["GPT-5.6", "GPT-5.6 mini", "GPT-5.5"]);
    expect(rows(built, 4)).toEqual(["Sonnet 5", "Fable 5.1"]);
  });

  it("offers four suggestions in another provider when multiple providers are shown", () => {
    const built = menu([claude(), engine("other", "codex", "Codex", "subscription", claudeModels.slice(0, 7))]);
    expect(rows(built, 1)).toHaveLength(GROUP_SUGGESTIONS);
    expect(body(built, 1)).toMatchObject({ toggle: "more", total: 7 });
  });

  it("keeps a provider whose only model is the current one in place", () => {
    const built = menu([cursor], { selection: { instanceId: "cursor", model: "auto" } });
    expect(built.current).toBeNull();
    expect(built.groups.map((group) => group.label)).toEqual(["Cursor"]);
    expect(rows(built)).toEqual(["Auto"]);
  });

  it("hides uninstalled, signed-out, and empty providers instead of showing sign-in or setup rows", () => {
    const missing = { ...cursor, snapshot: { state: "unavailable" as const, reason: "not found" } };
    const signedOut = { ...codex, snapshot: { state: "available" as const, authenticated: false } };
    const plan = engine("chatgpt", "codex", "ChatGPT plan", "subscription", [], { snapshot: { state: "available", authenticated: true, chatgptPlan: true } });
    const built = menu([claude(), missing, signedOut, plan]);
    expect(built.groups.map((group) => group.instance.instanceId)).toEqual(["claude"]);
    expect(built.empty).toBeNull();
  });

  it("shows empty=none when every installed provider is signed out", () => {
    const signedOut = { ...codex, snapshot: { state: "available" as const, authenticated: false } };
    const built = menu([signedOut], { selection: { instanceId: "codex", model: "gpt-5.6" } });
    expect(built.groups).toEqual([]);
    expect(built.empty).toBe("none");
    expect(built.current).toMatchObject({ meta: "Sign-in required", warning: true });
  });

  it("names each signed-in account of the Codex family, and omits signed-out siblings", () => {
    const work = engine("codex-work", "codex", "Work", "subscription", [{ id: "gpt-5.6", label: "GPT-5.6" }]);
    const home = { ...engine("codex-home", "codex", "Home", "subscription", [{ id: "gpt-5.6", label: "GPT-5.6" }]),
      snapshot: { state: "available" as const, authenticated: false } };
    const built = menu([codex, work, home], { selection: { instanceId: "codex", model: "gpt-5.6" }, bot: { name: "Pepper", selection: { instanceId: "codex", model: "gpt-5.6" } } });
    expect(built.groups.map((group) => [group.label, group.body.kind])).toEqual([
      ["Codex", "models"], ["Codex · Work", "models"],
    ]);
    expect(built.groups[1]).toMatchObject({ provider: "Codex", account: "Work" });
  });

  it("lifts a shared custom source like SudoCode to the group heading and omits any sign-in nag row", () => {
    const sudocode = engine("codex", "codex", "Codex", "subscription", [
      ...codex.models.options,
      { id: "sudocode::gpt-6.1-sol", label: "gpt-6.1-sol (SudoCode)", custom: true },
      { id: "sudocode::gpt-5.6-sol", label: "gpt-5.6-sol (SudoCode)", custom: true },
      { id: "sudocode::gpt-6-astra", label: "gpt-6-astra (SudoCode)", custom: true },
    ], { snapshot: { state: "available", authenticated: false } });
    const built = menu([deepseekKey, sudocode], {
      selection: { instanceId: "deepseek", model: "deepseek-flash" },
      bot: { name: "Pepper", selection: { instanceId: "deepseek", model: "deepseek-flash" } },
    });
    expect(built.groups.map((group) => ({ label: group.label, pillLabel: group.pillLabel }))).toEqual([
      { label: "DeepSeek", pillLabel: "DeepSeek" },
      { label: "Codex · SudoCode", pillLabel: "SudoCode" },
    ]);
    expect(rows(built, 1)).toEqual(["gpt-6.1-sol", "gpt-5.6-sol", "gpt-6-astra"]);
  });

  it("moves a mixed custom model's source into a quiet badge instead of repeating parentheses in the name", () => {
    const withLocal = claude({}, [...claudeModels.slice(0, 2), { id: "ollama::qwen3", label: "qwen3 (Ollama)", custom: true }]);
    const groupBody = body(menu([withLocal]));
    if (groupBody.kind !== "models") throw new Error("expected models");
    expect(groupBody.rows.map((row) => [row.label, row.source])).toEqual([
      ["Sonnet 5", undefined],
      ["Fable 5.1", undefined],
      ["qwen3", "Ollama"],
    ]);
  });

  it("shows a loading group only while an authenticated provider is actively refreshing its empty catalog", () => {
    const unlisted = claude({}, []);
    const loading = menu([unlisted], { refreshing: "claude" });
    expect(loading.current).toMatchObject({ label: "sonnet-5", pending: true });
    expect(body(loading)).toEqual({ kind: "empty", loading: true });
    expect(menu([unlisted]).groups).toEqual([]);
    expect(menu([unlisted]).empty).toBe("none");
  });

  it("says it is looking for local models while a provider with none yet is probed", () => {
    expect(body(menu([claude()], { probing: new Set(["claude"]) }))).toMatchObject({ probing: true });
    const withLocal = claude({}, [...claudeModels, { id: "ollama::qwen3", label: "qwen3 (Ollama)", custom: true }]);
    expect(body(menu([withLocal], { probing: new Set(["claude"]) }))).toMatchObject({ probing: false });
  });

  it("tells same-named models apart by their route", () => {
    const routes = engine("pi", "piAgent", "pi", "custom", [
      { id: "anthropic/sonnet", label: "Claude Sonnet 4.5", custom: true, provider: "anthropic" },
      { id: "bedrock/sonnet", label: "Claude Sonnet 4.5", custom: true, provider: "amazon-bedrock" },
      { id: "openai/gpt", label: "GPT-5.6", custom: true, provider: "openai" },
    ]);
    const piRows = (menu([claude(), routes]).groups[1]!.body as Extract<Menu["groups"][number]["body"], { kind: "models" }>).rows;
    expect(piRows.map((row) => [row.label, row.route])).toEqual([
      ["Claude Sonnet 4.5", "anthropic"], ["Claude Sonnet 4.5", "amazon-bedrock"], ["GPT-5.6", undefined],
    ]);
  });

  it("keeps the bot's model pickable in its provider while offering the follow row on top", () => {
    const own = menu([claude(), codex], { bot: { name: "Pepper", selection: { instanceId: "codex", model: "gpt-5.6" }, follows: false } });
    expect(own.follow).toBe(true);
    expect(rows(own, 1)).toEqual(["GPT-5.6", "GPT-5.6 mini", "GPT-5.5"]);
  });

  it("names a model the catalog calls by one bare word with its provider", () => {
    expect(modelName(cursor, "auto")).toBe("Cursor Auto");
    expect(modelName(claude(), "sonnet-5")).toBe("Claude Sonnet 5");
    expect(modelName(codex, "gpt-5.6")).toBe("GPT-5.6");
    expect(modelName(pi, "llama")).toBe("Llama 4");
    expect(modelName(undefined, "gone-model")).toBe("gone-model");
    expect(modelName(cursor, "gone-model")).toBe("gone-model");
  });

  it("lists Antigravity thinking variants together in place with the active one checked", () => {
    const variants = [{ id: "low", label: "Low" }, { id: "medium", label: "Medium" }];
    const gemini = engine("antigravity", "antigravityAgent", "Google Gemini", "subscription", [
      { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", variants },
    ], { capabilities: { modelVariants: true } });
    const picked = menu([gemini], { selection: { instanceId: "antigravity", model: "gemini-3.8-flash", variant: "medium" } });
    expect(picked.current).toBeNull();
    const groupBody = body(picked);
    if (groupBody.kind !== "models") throw new Error("expected models");
    expect(groupBody.rows.map((row) => [row.label, row.current])).toEqual([
      ["Gemini 3.8 Flash · Low", false],
      ["Gemini 3.8 Flash · Medium", true],
    ]);
    expect(modelName(gemini, "gemini-3.8-flash", "medium")).toBe("Gemini 3.8 Flash · Medium");
    expect(modelName(gemini, "gemini-3.8-flash")).toBe("Gemini 3.8 Flash");
    expect(modelName(gemini, "gemini-3.8-flash", "gone")).toBe("Gemini 3.8 Flash");
    expect(modelName({ ...gemini, driverKind: "opencodeGo" }, "gemini-3.8-flash", "medium")).toBe("Gemini 3.8 Flash");
  });

  it("is busy while the menu reads its providers or one provider's models", () => {
    expect(menu([claude()]).busy).toBe(false);
    expect(menu([claude()], { loading: true }).busy).toBe(true);
    expect(menu([claude()], { refreshing: "claude" }).busy).toBe(true);
  });

  it("shows a model whose engine has not loaded as waiting, then as unavailable", () => {
    expect(menu([], { loading: true }).current).toMatchObject({ label: "sonnet-5", pending: true });
    expect(menu([], { loading: true }).empty).toBe("loading");
    expect(menu([]).current).toMatchObject({ meta: "Unavailable", warning: true, pending: false });
    expect(menu([]).empty).toBe("none");
  });

  it("counts only ready models toward the search box and searches by model or provider name", () => {
    const missing = engine("cursor", "cursorAgent", "Cursor", "subscription", claudeModels.slice(0, 6), { snapshot: { state: "unavailable", reason: "not found" } });
    expect(menu([deepseekKey, missing], { selection: { instanceId: "deepseek", model: "deepseek-flash" } }).search).toBe(false);
    const many = engine("router", "openai-compat", "OpenRouter", "api",
      Array.from({ length: SIMPLE_SEARCH_AFTER }, (_, index) => ({ id: `model-${index}`, label: `Router ${index}` })));
    expect(menu([deepseekKey, many], { selection: { instanceId: "deepseek", model: "deepseek-flash" }, query: "flash" }).search).toBe(true);
    const byProvider = menu([deepseekKey, codex, many], { selection: { instanceId: "deepseek", model: "deepseek-flash" }, query: "codex" });
    expect(byProvider.groups.map((group) => group.label)).toEqual(["Codex"]);
    expect(byProvider.results).toBe(3);
    expect(menu([claude(), codex, many], { query: "zzz" })).toMatchObject({ groups: [], results: 0 });
  });
});

describe("a model the organization turned off", () => {
  const blockedModels = claudeModels.map((option) => option.id === "opus-5-5" ? { ...option, orgBlocked: true as const } : option);
  const pick = (model: string) => ({ instanceId: "claude", model });
  const menuOn = (model: string) => simpleModelMenu({
    instances: [claude({}, blockedModels)], listed: [claude({}, blockedModels)], selection: pick(model),
    bot: { name: "Scout", selection: pick(model) }, query: "", expanded: new Set(["claude"]), probing: new Set(), loading: false,
  });

  it("stays listed, marked, among the others", () => {
    const groupBody = menuOn("sonnet-5").groups[0]!.body;
    if (groupBody.kind !== "models") throw new Error("expected the models");
    expect(groupBody.rows.filter((row) => row.blocked).map((row) => row.option.id)).toEqual(["opus-5-5"]);
    expect(groupBody.rows.length).toBeGreaterThan(1);
  });

  it("shows a fallback current warning row when the active model is blocked", () => {
    expect(menuOn("opus-5-5").current).toMatchObject({ warning: true, blocked: true, meta: "Turned off by your organization" });
    expect(menuOn("sonnet-5").current).toBeNull();
  });
});

describe("custom ACP engine with a discovered catalog", () => {
  const devin = engine("devin", "customAcp", "Devin", "custom", [
    { id: "agent-default", label: "Agent default", custom: true },
    { id: "swe-2-high", label: "SWE-2", variants: [{ id: "medium", label: "Medium" }, { id: "high", label: "High" }, { id: "max", label: "Max" }] },
    { id: "deepseek-v4-1-flash-high", label: "DeepSeek V4.1 Flash" },
  ]);
  const devinSelection: ModelSelection = { instanceId: "devin", model: "swe-2-high", variant: "high" };

  it("lists discovered catalog models alongside hand-added ones", () => {
    const built = menu([devin], { selection: devinSelection, bot: { name: "Pepper", selection: devinSelection } });
    const labels = rows(built);
    expect(labels).toContain("SWE-2");
    expect(labels).toContain("DeepSeek V4.1 Flash");
    expect(labels).toContain("Agent default");
  });
});

describe("custom Claude endpoint", () => {
  const endpoint = claude({ access: "custom" }, [
    { id: "deepseek-chat", label: "deepseek-chat", custom: true },
    { id: "deepseek-reasoner", label: "deepseek-reasoner", custom: true },
  ]);

  it("lists the endpoint's own models and none of Claude's", () => {
    expect(rows(menu([endpoint]), 0)).toEqual(["deepseek-chat", "deepseek-reasoner"]);
  });
});
