// Transcript-replay driver for DeepSeek, Qwen, and custom OpenAI chat-completions endpoints.
import { titleCaseModelId, type ModelCatalog, type ProviderDriver } from "../contracts.ts";
import { onWorkspaceServer, operatorEnvKey } from "../credential-env.ts";
import { isLoopback } from "../provider-key-check.ts";
import { lmStudioV1Catalog } from "./local-inject.ts";
import { isContextName } from "./ollama-context.ts";
import { createOpenAIChatRuntime } from "./openai-chat.ts";
import { decodeReasoningEfforts, reasoningBody, reasoningCatalog, reasoningChoices, rememberReasoning, waitForCatalog, type ReasoningChoices } from "./compat-reasoning.ts";
import {
  API_PROVIDER_PRESETS,
  detectApiPreset,
  normalizeStructuredOutputMode,
  normalizeThinkingProtocol,
  resolveThinkingEnabled,
  resolveThinkingProtocol,
  thinkingRequestParams,
  type BuiltInApiPresetId,
  type StructuredOutputMode,
  type ThinkingProtocol,
} from "../../shared/api-providers.ts";

const DRIVER_KIND = "openai-compat";
const DEFAULT_IDLE_TIMEOUT_MS = 180_000;
const idleTimeoutMs = () => {
  const raw = process.env.OPENMAUS_OPENAI_COMPAT_IDLE_TIMEOUT_MS;
  if (!raw) return DEFAULT_IDLE_TIMEOUT_MS;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= 1_000 && value <= 2_147_483_647 ? value : DEFAULT_IDLE_TIMEOUT_MS;
};
const LIVENESS_EVERY_MS = 30_000;
const livenessEveryMs = () => {
  const value = Number(process.env.OPENMAUS_OPENAI_COMPAT_PROBE_MS);
  return Number.isSafeInteger(value) && value >= 100 ? value : LIVENESS_EVERY_MS;
};

/** LM Studio or llama.cpp on this machine or a home/office network: asking it for its models is free. */
export function onThisNetwork(url: string): boolean {
  let host: string;
  try { host = new URL(url).hostname.replace(/^\[|\]$/g, ""); } catch { return false; }
  return isLoopback(host) || host.endsWith(".local") || /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) || /^f[cd][0-9a-f]{2}:/i.test(host);
}

const NO_MODELS: ModelCatalog = { default: "", options: [] };
const EFFORT_CHOICES = ["low", "medium", "high"].map((id) => ({ id, label: titleCaseModelId(id, /[-_ ]+/) }));
const OPENAI_REASONING = /^(?:o1(?!-mini|-preview)|o[3-9]|gpt-(?:[5-9]|[1-9]\d)(?![\d.]*-chat))/i;

const DEFAULT_KEY_ENV = "OPENAI_COMPAT_API_KEY";
const OWN_KEY_ENVS = new Set(["OMB_DEEPSEEK_API_KEY", "OMB_QWEN_API_KEY"]);

const GEMINI_VIDEO_BYTES = 12 * 1024 * 1024;

function isGeminiOrigin(url: string): boolean {
  try {
    return new URL(url).origin === "https://generativelanguage.googleapis.com";
  } catch {
    return false;
  }
}

function geminiChatModelId(id: string): string | null {
  const bare = id.replace(/^models\//, "");
  return bare.startsWith("gemini-") && !/embedding|tts|image|live|native-audio/.test(bare) ? bare : null;
}

export function isOpenAIChatModel(id: string): boolean {
  if (!/^(gpt-|chatgpt-|o\d)/i.test(id)) return false;
  return !/(audio|realtime|tts|transcribe|search|image|embedding|moderation|instruct|codex|computer-use|deep-research|-pro\b)/i.test(id);
}

export interface OpenAICompatConfig {
  tools?: boolean;
  url: string;
  apiKeyEnv: string;
  catalog?: "openai" | "lmstudio";
  preset?: BuiltInApiPresetId;
  thinkingEnabled?: boolean;
  thinkingProtocol?: ThinkingProtocol;
  structuredOutput?: StructuredOutputMode;
  key?: string;
  model?: string;
  provider?: string;
  managedModels?: string[];
  reasoningEfforts?: Record<string, string[]>;
  replyWaitMinutes?: number;
}

const CATALOGS = ["openai", "lmstudio"] as const;
export const MAX_REPLY_WAIT_MINUTES = 60;
const isReplyWait = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1 && (value as number) <= MAX_REPLY_WAIT_MINUTES;

function positiveTokens(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

export function advertisedContextWindow(row: Record<string, unknown>): number | undefined {
  const limits = ["context_length", "context_window", "max_model_len", "max_context_length", "contextWindow"].map((key) => positiveTokens(row[key]));
  const provider = row.top_provider;
  if (provider && typeof provider === "object") limits.push(positiveTokens((provider as Record<string, unknown>).context_length));
  const valid = limits.filter((value): value is number => value !== undefined);
  return valid.length ? Math.min(...valid) : undefined;
}

function isOpenRouterUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === "openrouter.ai" || host.endsWith(".openrouter.ai");
  } catch {
    return false;
  }
}

const isClaudeModel = (model: string) => /^anthropic\//iu.test(model);

function openRouterPromptCache(threadId: string | undefined): Record<string, unknown> {
  return { cache_control: { type: "ephemeral" }, ...(threadId ? { session_id: threadId } : {}) };
}

function loopbackLmStudioV1Url(baseUrl: string): string | null {
  try {
    const url = new URL(baseUrl);
    const host = url.hostname.toLowerCase();
    if (host !== "127.0.0.1" && host !== "localhost" && host !== "::1") return null;
    if (url.pathname.replace(/\/+$/, "") !== "/v1") return null;
    return `${url.origin}/api/v1/models`;
  } catch {
    return null;
  }
}

function presetForKeyEnv(apiKeyEnv: string, explicitPreset: unknown): BuiltInApiPresetId | undefined {
  if (explicitPreset === "deepseek" || explicitPreset === "qwen" || explicitPreset === "custom") return explicitPreset;
  if (apiKeyEnv === "OMB_DEEPSEEK_API_KEY") return "deepseek";
  if (apiKeyEnv === "OMB_QWEN_API_KEY") return "qwen";
  return undefined;
}

function presetSpec(preset: BuiltInApiPresetId | undefined) {
  if (preset === "deepseek") return API_PROVIDER_PRESETS.deepseek;
  if (preset === "qwen") return API_PROVIDER_PRESETS.qwenApi;
  return undefined;
}

function decodeConfig(raw: unknown): OpenAICompatConfig {
  const config = (raw ?? {}) as Record<string, unknown>;
  const reasoningEfforts = decodeReasoningEfforts(config.reasoningEfforts);
  if (config.tools !== undefined && typeof config.tools !== "boolean") throw new Error("tools must be a boolean");
  if (config.thinkingEnabled !== undefined && typeof config.thinkingEnabled !== "boolean") throw new Error("thinkingEnabled must be a boolean");
  if (config.managedModels !== undefined && (!Array.isArray(config.managedModels) || !config.managedModels.length || config.managedModels.some(model => typeof model !== "string" || !model.trim()))) throw new Error("Invalid managed models.");
  const apiKeyEnv = typeof config.apiKeyEnv === "string" && config.apiKeyEnv ? config.apiKeyEnv : DEFAULT_KEY_ENV;
  const ownKey = OWN_KEY_ENVS.has(apiKeyEnv);
  if (config.catalog !== undefined && !CATALOGS.includes(config.catalog as never)) throw new Error("catalog must be \"openai\" or \"lmstudio\"");
  if (config.replyWaitMinutes !== undefined && !isReplyWait(config.replyWaitMinutes)) throw new Error(`replyWaitMinutes must be a whole number from 1 to ${MAX_REPLY_WAIT_MINUTES}`);
  const envUrl = ownKey ? undefined : process.env.OPENAI_COMPAT_URL;
  const preset = presetForKeyEnv(apiKeyEnv, config.preset);
  const spec = presetSpec(preset);
  const rawUrl = typeof config.url === "string" && config.url.trim() ? config.url.trim() : spec?.defaultBaseUrl || envUrl || "";
  const inherits = !ownKey && onWorkspaceServer(config.url, envUrl);
  const model = typeof config.model === "string" && config.model.trim()
    ? config.model.trim()
    : spec?.defaultModel || (inherits ? process.env.OPENAI_COMPAT_MODEL || undefined : undefined);
  return {
    ...(config.tools !== undefined ? { tools: config.tools as boolean } : {}),
    ...(config.managedModels ? { managedModels: config.managedModels as string[] } : {}),
    ...(reasoningEfforts ? { reasoningEfforts } : {}),
    ...(isReplyWait(config.replyWaitMinutes) ? { replyWaitMinutes: config.replyWaitMinutes } : {}),
    url: rawUrl.replace(/\/+$/, ""),
    apiKeyEnv,
    ...(preset ? { preset } : {}),
    ...(config.thinkingEnabled !== undefined ? { thinkingEnabled: config.thinkingEnabled } : {}),
    ...(config.thinkingProtocol !== undefined ? { thinkingProtocol: normalizeThinkingProtocol(config.thinkingProtocol) } : {}),
    ...(config.structuredOutput !== undefined ? { structuredOutput: normalizeStructuredOutputMode(config.structuredOutput) } : {}),
    ...(CATALOGS.includes(config.catalog as never) ? { catalog: config.catalog as OpenAICompatConfig["catalog"] } : {}),
    key: typeof config.key === "string" && config.key ? config.key : undefined,
    ...(model ? { model } : {}),
    provider: typeof config.provider === "string"
      ? config.provider || undefined
      : inherits ? process.env.OPENAI_COMPAT_PROVIDER || undefined : undefined,
  };
}

function initialCatalog(config: OpenAICompatConfig): ModelCatalog {
  const effectivePreset = detectApiPreset(config.url, config.apiKeyEnv, config.preset);
  const spec = presetSpec(effectivePreset);
  if (config.managedModels) {
    return { default: config.managedModels[0]!, options: config.managedModels.map(id => ({ id, label: id })) };
  }
  if (spec) {
    const baseOptions = spec.models.map((entry) => ({
      id: entry.id,
      label: entry.label,
      ...(entry.contextWindow ? { contextWindow: entry.contextWindow } : {}),
    }));
    const options = config.model && !baseOptions.some((entry) => entry.id === config.model)
      ? [{ id: config.model, label: config.model, custom: true }, ...baseOptions]
      : baseOptions;
    return { default: config.model || spec.defaultModel, options };
  }
  if (config.model) {
    return { default: config.model, options: [{ id: config.model, label: config.model, custom: true }] };
  }
  return NO_MODELS;
}

export const OpenAICompatDriver: ProviderDriver<OpenAICompatConfig> = {
  driverKind: DRIVER_KIND,
  metadata: {
    displayName: "Custom API",
    supportsMultipleInstances: true,
    access: "api",
  },
  models: NO_MODELS,
  install: {
    settings: "connections",
    signInCommand: "Configure this API provider in Settings → AI → API.",
  },
  decodeConfig,
  defaultConfig: () => decodeConfig({}),

  async create(input) {
    const { config } = input;
    const ownKeyVariable = config.apiKeyEnv !== DEFAULT_KEY_ENV;
    const savedKey =
      config.key ??
      input.environment[config.apiKeyEnv] ??
      (ownKeyVariable ? undefined : input.environment[DEFAULT_KEY_ENV]) ??
      operatorEnvKey(config.apiKeyEnv) ??
      (ownKeyVariable ? undefined : operatorEnvKey(DEFAULT_KEY_ENV)) ??
      "";
    const apiKey = savedKey;
    const missingConfig = !config.url
      ? "Enter an API Base URL in Settings → AI → API."
      : !ownKeyVariable || OWN_KEY_ENVS.has(config.apiKeyEnv)
      ? "No API key — open Settings → AI → API."
      : `no API key — set ${config.apiKeyEnv} or add it to the instance config`;

    const preset = detectApiPreset(config.url, config.apiKeyEnv, config.preset);
    const presetMeta = API_PROVIDER_PRESETS[preset === "qwen" ? "qwenApi" : preset === "deepseek" ? "deepseek" : "openaiCompat"];
    let catalog = initialCatalog(config);
    const gemini = config.url ? isGeminiOrigin(config.url) : false;

    const reasoningMetadata = new Map<string, ReasoningChoices>();
    const protocolFor = (model: string) =>
      resolveThinkingProtocol(config.url, model, config.thinkingProtocol ?? presetMeta.defaultThinkingProtocol);
    const reasoningFor = (model: string) => {
      if (protocolFor(model) !== "none") return undefined;
      return reasoningChoices({
        model, catalog, metadata: reasoningMetadata, configured: config.reasoningEfforts,
        manual: config.catalog !== "openai",
        wire: config.url && isOpenRouterUrl(config.url) ? "nested" : "flat",
      });
    };

    const takesEffort = (id: string, row: Record<string, unknown>) => config.catalog === "openai"
      ? OPENAI_REASONING.test(id)
      : config.url && isOpenRouterUrl(config.url) && Array.isArray(row.supported_parameters) && row.supported_parameters.includes("reasoning");
    const apiEffort = (model: string, variant: string | undefined) => {
      if (protocolFor(model) !== "none") return {};
      const selected = reasoningFor(model);
      const listed = catalog.options.find((option) => option.id === model)?.variants;
      if (variant && (config.catalog === "openai" || (config.url && isOpenRouterUrl(config.url))) && !(selected?.choices ?? listed ?? []).some((choice) => choice.id === variant)) return {};
      const explicit = reasoningBody(selected, variant);
      if (explicit) return explicit;
      if (!variant || !listed?.some((choice) => choice.id === variant)) return {};
      return config.url && isOpenRouterUrl(config.url) ? { reasoning: { effort: variant } } : { reasoning_effort: variant };
    };

    const fetchModels = async () => {
      if (!config.url || !apiKey) return;
      if (config.managedModels || presetMeta.fixedModels) return;
      try {
        const nativeUrl = config.catalog === "lmstudio" ? loopbackLmStudioV1Url(config.url) : null;
        if (nativeUrl) {
          try {
            const native = await fetch(nativeUrl, {
              headers: { authorization: `Bearer ${apiKey}` },
              signal: AbortSignal.timeout(8_000),
            });
            if (native.ok) {
              const parsed = lmStudioV1Catalog(await native.json().catch(() => null));
              if (parsed?.ids.length) {
                const options = parsed.ids.map((id) => ({ id, label: id, custom: true as const }));
                if (config.model && !options.some((model) => model.id === config.model)) {
                  options.unshift({ id: config.model, label: config.model, custom: true });
                }
                catalog = { default: config.model ?? options[0]!.id, options };
                return;
              }
            }
          } catch {}
        }
        const response = await fetch(`${config.url}/models`, {
          headers: { authorization: `Bearer ${apiKey}` },
          signal: AbortSignal.timeout(8_000),
        });
        if (!response.ok) return;
        type Row = Record<string, unknown> & { id?: unknown; name?: unknown; created?: unknown; owned_by?: unknown };
        const json = await response.json() as { data?: Row[] } | Row[];
        let rows = Array.isArray(json) ? json : Array.isArray(json.data) ? json.data : [];
        rememberReasoning(reasoningMetadata, rows, (id) => gemini ? geminiChatModelId(id) : id);
        if (config.catalog === "openai") {
          rows = rows
            .filter((row) => typeof row.id === "string" && isOpenAIChatModel(row.id))
            .sort((a, b) => (typeof b.created === "number" ? b.created : 0) - (typeof a.created === "number" ? a.created : 0));
        }
        const presetBase = preset === "deepseek" || preset === "qwen" ? presetMeta.models : [];
        const seen = new Set<string>(presetBase.map((entry) => entry.id));
        const options: ModelCatalog["options"] = presetBase.map((entry) => ({
          id: entry.id,
          label: entry.label,
          ...(entry.contextWindow ? { contextWindow: entry.contextWindow } : {}),
        }));
        for (const row of rows) {
          const rawId = typeof row.id === "string" ? row.id : "";
          const id = gemini ? geminiChatModelId(rawId) ?? "" : rawId;
          if (!id || seen.has(id) || isContextName(id)) continue;
          seen.add(id);
          const label = typeof row.name === "string" && row.name.trim() ? row.name : id;
          const contextWindow = advertisedContextWindow(row);
          options.push({
            id,
            label,
            ...(contextWindow ? { contextWindow } : {}),
            ...(takesEffort(id, row) ? { variants: EFFORT_CHOICES } : {}),
            ...(config.catalog === "openai" ? {} : { custom: true }),
          });
        }
        if (!options.length) return;
        for (const selected of rows.filter((row) => row.owned_by === "llamacpp" && typeof row.id === "string")) {
          try {
            const url = new URL(config.url);
            url.pathname = url.pathname.replace(/\/v1\/?$/, "").replace(/\/$/, "") + "/props";
            url.searchParams.set("model", String(selected.id));
            url.searchParams.set("autoload", "false");
            const props = await fetch(url, { redirect: "error", headers: { authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(3_000) });
            if (!props.ok) continue;
            const json = await props.json() as { default_generation_settings?: { n_ctx?: unknown } };
            const window = positiveTokens(json.default_generation_settings?.n_ctx);
            const option = options.find((option) => option.id === selected.id);
            if (window && option) option.contextWindow = window;
          } catch {}
        }
        if (config.model && !options.some((model) => model.id === config.model)) {
          options.unshift({ id: config.model, label: config.model, custom: true });
        }
        catalog = { default: config.model || presetMeta.defaultModel || options[0]!.id, options };
      } catch {}
    };
    const loading = config.url && apiKey && !presetMeta.fixedModels ? fetchModels() : null;

    return createOpenAIChatRuntime({
      input,
      driverKind: DRIVER_KIND,
      apiKey,
      apiUrl: config.url,
      tools: config.tools,
      computerUse: true,
      nudgeAnnouncedAction: true,
      models: () => reasoningCatalog(catalog, reasoningFor),
      prepareTurn: (turn, signal) => loading && turn.variant ? waitForCatalog(loading, signal) : undefined,
      refreshModels: fetchModels,
      ...(gemini ? { videoBytes: GEMINI_VIDEO_BYTES } : {}),
      thinkingProtocol: protocolFor,
      reasoningOffBody: (model) => {
        const protocol = protocolFor(model);
        return protocol !== "none" ? thinkingRequestParams(protocol, false, model) : { reasoning_effort: "none" };
      },
      modelVariants: true,
      requestBody: (model, messages, stream, variant, threadId, selectedModel) => {
        const protocol = protocolFor(model);
        const thinkingOn = resolveThinkingEnabled(config.thinkingEnabled, presetMeta.defaultThinkingEnabled, variant);
        return {
          model,
          messages,
          stream,
          stream_options: stream ? { include_usage: true } : undefined,
          ...thinkingRequestParams(protocol, thinkingOn, model),
          ...apiEffort(selectedModel ?? model, variant),
          ...(config.provider && config.url && isOpenRouterUrl(config.url)
            ? { provider: { order: [config.provider], allow_fallbacks: false } }
            : {}),
          ...(config.url && isOpenRouterUrl(config.url) && isClaudeModel(model) ? openRouterPromptCache(threadId) : {}),
        };
      },
      httpErrorLabel: "upstream",
      missingKeyError: missingConfig,
      unavailableReason: missingConfig,
      timeoutMs: config.replyWaitMinutes ? config.replyWaitMinutes * 60_000 : idleTimeoutMs(),
      ...(config.url && onThisNetwork(config.url) ? { livenessEveryMs: livenessEveryMs(), localModel: true } : {}),
      reasoning: true,
      billing: "metered",
      includeUsageInCompleted: true,
      retryScale: Number(process.env.FAKE_OPENAI_COMPAT_RETRY_SCALE ?? "1"),
      nativeLog: {
        source: "openai-compat.chat.completions",
        outgoing: (_turn, messages, model, tools) => ({
          model,
          messageCount: messages.length,
          tools: tools.map(tool => tool.function.name),
        }),
        incoming: ({ text, reasoning, usage }) => ({
          textLength: text.length,
          reasoningLength: reasoning.length,
          usage,
        }),
      },
    });
  },
};
