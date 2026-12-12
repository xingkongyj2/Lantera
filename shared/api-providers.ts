export type ApiProviderId = "deepseek" | "qwenApi" | "openaiCompat";
export type BuiltInApiPresetId = "deepseek" | "qwen" | "custom";
export type ThinkingProtocol = "auto" | "deepseek" | "qwen" | "none";
export type StructuredOutputMode = "auto" | "json_schema" | "json_object" | "prompt";

export interface ApiModelOptionSpec {
  id: string;
  label: string;
  contextWindow?: number;
}

export interface ApiProviderPreset {
  instanceId: ApiProviderId;
  preset: BuiltInApiPresetId;
  defaultBaseUrl: string;
  baseUrls: readonly string[];
  defaultModel: string;
  models: readonly ApiModelOptionSpec[];
  fixedModels: boolean;
  thinkingModels: readonly string[];
  thinkingAliases: readonly string[];
  defaultThinkingEnabled: boolean;
  defaultThinkingProtocol: ThinkingProtocol;
  keyUrl?: string;
}

export const DEEPSEEK_DEFAULT_BASE_URL = "https://api.deepseek.com";
export const DEEPSEEK_BASE_URLS = [DEEPSEEK_DEFAULT_BASE_URL, "https://api.deepseek.com/v1"] as const;
export const DEEPSEEK_DEFAULT_MODEL = "deepseek-v4-pro";
export const DEEPSEEK_MODELS: readonly ApiModelOptionSpec[] = [
  { id: "deepseek-flash", label: "DeepSeek Flash", contextWindow: 1_000_000 },
  { id: "deepseek-v4-pro", label: "DeepSeek V4 Pro", contextWindow: 1_000_000 },
];
export const DEEPSEEK_THINKING_ALIASES = [
  "deepseek-v4-pro",
  "deepseek-flash",
  "deepseek-v4-flash",
  "deepseek-v4-1-flash",
  "deepseek-v4-1-pro",
  "deepseek-reasoner",
] as const;

export const QWEN_DEFAULT_BASE_URL = "https://dashscope.aliyuncs.com/compatible-mode/v1";
export const QWEN_BASE_URLS = [
  QWEN_DEFAULT_BASE_URL,
  "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
  "https://dashscope-us.aliyuncs.com/compatible-mode/v1",
] as const;
export const QWEN_DEFAULT_MODEL = "qwen3.8-flash";
export const QWEN_MODELS: readonly ApiModelOptionSpec[] = [
  { id: "qwen3.8-flash", label: "Qwen3.8 Flash", contextWindow: 1_000_000 },
  { id: "qwen3.8-max", label: "Qwen3.8 Max", contextWindow: 1_000_000 },
];
export const QWEN_THINKING_MODELS = [
  "qwen3.8-flash",
  "qwen3.8-max",
] as const;

export const API_PROVIDER_ORDER: readonly ApiProviderId[] = ["deepseek", "qwenApi", "openaiCompat"];

export const API_PROVIDER_PRESETS: Readonly<Record<ApiProviderId, ApiProviderPreset>> = {
  deepseek: {
    instanceId: "deepseek",
    preset: "deepseek",
    defaultBaseUrl: DEEPSEEK_DEFAULT_BASE_URL,
    baseUrls: DEEPSEEK_BASE_URLS,
    defaultModel: DEEPSEEK_DEFAULT_MODEL,
    models: DEEPSEEK_MODELS,
    fixedModels: true,
    thinkingModels: DEEPSEEK_MODELS.map((entry) => entry.id),
    thinkingAliases: DEEPSEEK_THINKING_ALIASES,
    defaultThinkingEnabled: true,
    defaultThinkingProtocol: "deepseek",
    keyUrl: "https://platform.deepseek.com/api_keys",
  },
  qwenApi: {
    instanceId: "qwenApi",
    preset: "qwen",
    defaultBaseUrl: QWEN_DEFAULT_BASE_URL,
    baseUrls: QWEN_BASE_URLS,
    defaultModel: QWEN_DEFAULT_MODEL,
    models: QWEN_MODELS,
    fixedModels: true,
    thinkingModels: QWEN_THINKING_MODELS,
    thinkingAliases: [],
    defaultThinkingEnabled: false,
    defaultThinkingProtocol: "qwen",
    keyUrl: "https://bailian.console.aliyun.com/cn-beijing/model/settings/api-key",
  },
  openaiCompat: {
    instanceId: "openaiCompat",
    preset: "custom",
    defaultBaseUrl: "",
    baseUrls: [],
    defaultModel: "",
    models: [],
    fixedModels: false,
    thinkingModels: [],
    thinkingAliases: [],
    defaultThinkingEnabled: false,
    defaultThinkingProtocol: "auto",
  },
};

export function normalizeThinkingProtocol(value: unknown, fallback: ThinkingProtocol = "auto"): ThinkingProtocol {
  return value === "auto" || value === "deepseek" || value === "qwen" || value === "none" ? value : fallback;
}

export function normalizeStructuredOutputMode(value: unknown, fallback: StructuredOutputMode = "auto"): StructuredOutputMode {
  return value === "auto" || value === "json_schema" || value === "json_object" || value === "prompt" ? value : fallback;
}

/** Matches SheetMate's LLMSettings.resolve_thinking_protocol behavior. */
export function resolveThinkingProtocol(
  baseUrl: string,
  model: string,
  configured: ThinkingProtocol = "auto",
): Exclude<ThinkingProtocol, "auto"> {
  if (configured === "none") return "none";
  const normalizedUrl = baseUrl.trim().replace(/\/+$/u, "").toLowerCase();
  const normalizedModel = model.trim().toLowerCase();
  if (normalizedModel.includes("deepseek-chat")) return "none";
  if (configured === "deepseek" || configured === "qwen") return configured;
  if ((normalizedUrl === "https://api.deepseek.com" || normalizedUrl === "https://api.deepseek.com/v1")
    && (normalizedModel === "" || (DEEPSEEK_THINKING_ALIASES as readonly string[]).includes(normalizedModel)
      || normalizedModel.includes("reasoner"))) {
    return "deepseek";
  }
  if ((QWEN_BASE_URLS as readonly string[]).includes(normalizedUrl)
    && (normalizedModel === "" || (QWEN_THINKING_MODELS as readonly string[]).includes(normalizedModel)
      || /^(?:qwen3\.8-(?:flash|max)|qwen-(?:plus|flash))(?:-|$)/u.test(normalizedModel))) {
    return "qwen";
  }
  return "none";
}

export function isThinkingSupported(
  baseUrl: string,
  model: string,
  configured: ThinkingProtocol = "auto",
): boolean {
  if (configured === "none") return false;
  if (configured === "deepseek") return !model.trim().toLowerCase().includes("deepseek-chat");
  if (configured === "qwen") return true;
  return resolveThinkingProtocol(baseUrl, model, configured) !== "none";
}

export function thinkingRequestParams(
  protocol: Exclude<ThinkingProtocol, "auto">,
  enabled: boolean,
  model = "",
): Record<string, unknown> {
  if (protocol === "deepseek") {
    if (model.trim().toLowerCase().includes("deepseek-chat")) return {};
    return { thinking: { type: enabled ? "enabled" : "disabled" } };
  }
  if (protocol === "qwen") {
    return { enable_thinking: Boolean(enabled) };
  }
  return {};
}

export function resolveThinkingEnabled(
  configuredEnabled: boolean | undefined,
  defaultEnabled: boolean,
  variant?: string,
): boolean {
  const normalized = variant?.trim().toLowerCase();
  if (normalized === "off" || normalized === "none" || normalized === "disabled" || normalized === "false") return false;
  if (
    normalized === "on"
    || normalized === "enabled"
    || normalized === "true"
    || normalized === "low"
    || normalized === "medium"
    || normalized === "high"
    || normalized === "xhigh"
  ) {
    return true;
  }
  return configuredEnabled ?? defaultEnabled;
}

export function detectApiPreset(
  baseUrl?: string,
  apiKeyEnv?: string,
  explicitPreset?: unknown,
): BuiltInApiPresetId {
  if (explicitPreset === "deepseek" || explicitPreset === "qwen" || explicitPreset === "custom") return explicitPreset;
  if (apiKeyEnv === "OMB_DEEPSEEK_API_KEY") return "deepseek";
  if (apiKeyEnv === "OMB_QWEN_API_KEY") return "qwen";
  const normalizedUrl = (baseUrl ?? "").trim().replace(/\/+$/u, "").toLowerCase();
  if (normalizedUrl === "https://api.deepseek.com" || normalizedUrl === "https://api.deepseek.com/v1") return "deepseek";
  if ((QWEN_BASE_URLS as readonly string[]).includes(normalizedUrl)) return "qwen";
  return "custom";
}
