import type { AppConfig } from "../../config.ts";
import { deciderOpenRouterKey } from "../../decider/accounts.ts";
import { OPENROUTER_DEFAULT_BASE_URL, OPENROUTER_DEFAULT_MODEL } from "../../decider/openrouter.ts";

export interface WorkerModelEndpoint {
  provider: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  disableThinking: boolean;
}

export interface WorkerMessageContentPart {
  type: "text" | "image_url";
  text?: string;
  image_url?: { url: string };
}

export interface WorkerChatMessage {
  role: "system" | "user" | "assistant";
  content: string | WorkerMessageContentPart[];
}

export interface WorkerCompletionResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  model: string;
}

export type WorkerCompleteFn = (
  messages: WorkerChatMessage[],
  options: { signal?: AbortSignal; timeoutMs?: number },
) => Promise<WorkerCompletionResult>;

const DEFAULT_URLS = {
  deepseek: "https://api.deepseek.com/v1",
  qwenApi: "https://dashscope.aliyuncs.com/compatible-mode/v1",
} as const;

const DEFAULT_MODELS = {
  deepseek: "deepseek-chat",
  qwenApi: "qwen-turbo",
} as const;

function cleanBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/u, "");
}

function candidateFor(cfg: AppConfig, provider: string, modelOverride?: string): WorkerModelEndpoint | null {
  if (provider === "qwenApi") {
    const key = cfg.qwenApi?.key?.trim();
    if (!key) return null;
    return {
      provider: "qwenApi",
      baseUrl: cleanBaseUrl(cfg.qwenApi?.url?.trim() || DEFAULT_URLS.qwenApi),
      apiKey: key,
      model: modelOverride || cfg.qwenApi?.model?.trim() || DEFAULT_MODELS.qwenApi,
      disableThinking: true,
    };
  }
  if (provider === "deepseek") {
    const key = cfg.deepseek?.key?.trim();
    if (!key) return null;
    return {
      provider: "deepseek",
      baseUrl: cleanBaseUrl(cfg.deepseek?.url?.trim() || DEFAULT_URLS.deepseek),
      apiKey: key,
      model: modelOverride || cfg.deepseek?.model?.trim() || DEFAULT_MODELS.deepseek,
      disableThinking: true,
    };
  }
  if (provider === "openaiCompat") {
    const key = cfg.openaiCompat?.key?.trim();
    const url = cfg.openaiCompat?.url?.trim();
    const model = modelOverride || cfg.openaiCompat?.model?.trim();
    if (!key || !url || !model) return null;
    return {
      provider: "openaiCompat",
      baseUrl: cleanBaseUrl(url),
      apiKey: key,
      model,
      disableThinking: true,
    };
  }
  if (provider === "openrouter") {
    const key = deciderOpenRouterKey(cfg)?.token;
    if (!key) return null;
    return {
      provider: "openrouter",
      baseUrl: cleanBaseUrl(cfg.decider?.openrouterBaseUrl?.trim() || OPENROUTER_DEFAULT_BASE_URL),
      apiKey: key,
      model: modelOverride || cfg.decider?.openrouterModel?.trim() || OPENROUTER_DEFAULT_MODEL,
      disableThinking: true,
    };
  }
  if (provider === "custom") {
    const key = cfg.decider?.customKey?.trim();
    const url = cfg.decider?.customBaseUrl?.trim();
    const model = modelOverride || cfg.decider?.customModel?.trim();
    if (!key || !url || !model || cfg.decider?.customApi !== "chat") return null;
    return {
      provider: "custom",
      baseUrl: cleanBaseUrl(url),
      apiKey: key,
      model,
      disableThinking: true,
    };
  }
  return null;
}

/**
 * Resolves the fast non-thinking API model used by `agent_browser_delegate`.
 * Respects `browserEngine.worker` when configured; otherwise auto-selects the fastest
 * available OpenAI-compatible API model already configured in Lantera settings.
 */
export function resolveWorkerEndpoint(cfg: AppConfig | undefined): WorkerModelEndpoint | null {
  if (!cfg) return null;
  const worker = cfg.browserEngine?.worker;
  if (worker?.enabled === false) return null;
  const modelOverride = worker?.model?.trim() || undefined;
  if (worker?.provider && worker.provider !== "auto") {
    return candidateFor(cfg, worker.provider, modelOverride);
  }
  for (const provider of ["qwenApi", "deepseek", "openaiCompat", "openrouter", "custom"] as const) {
    const found = candidateFor(cfg, provider, modelOverride);
    if (found) return found;
  }
  return null;
}

/** Sends a non-thinking JSON chat completion request to an OpenAI-compatible fast model endpoint. */
export async function completeWorkerJson(
  endpoint: WorkerModelEndpoint,
  messages: WorkerChatMessage[],
  options: { signal?: AbortSignal; timeoutMs?: number; fetchImpl?: typeof fetch } = {},
): Promise<WorkerCompletionResult> {
  const fetchFn = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 20_000;
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  options.signal?.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();

  const endpointUrl = endpoint.baseUrl.endsWith("/chat/completions")
    ? endpoint.baseUrl
    : `${endpoint.baseUrl}/chat/completions`;

  const send = async (withExtras: boolean) => {
    const body: Record<string, unknown> = {
      model: endpoint.model,
      messages,
      temperature: 0,
      max_tokens: 1_200,
      ...(withExtras ? { response_format: { type: "json_object" } } : {}),
      ...(withExtras && endpoint.disableThinking ? { enable_thinking: false } : {}),
    };
    const res = await fetchFn(endpointUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${endpoint.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    return res;
  };

  try {
    let response = await send(true);
    if (response.status === 400 || response.status === 422) {
      // Retry once without provider-specific extras (`enable_thinking` / `response_format`).
      response = await send(false);
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`Browser worker model HTTP ${response.status}: ${detail.slice(0, 240)}`);
    }
    const json = await response.json() as {
      model?: string;
      choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const rawContent = json.choices?.[0]?.message?.content;
    const text = typeof rawContent === "string"
      ? rawContent
      : Array.isArray(rawContent)
        ? rawContent.map((p) => (typeof p?.text === "string" ? p.text : "")).join("")
        : "";
    if (!text.trim()) throw new Error("Browser worker model returned empty content.");
    return {
      text,
      inputTokens: json.usage?.prompt_tokens ?? 0,
      outputTokens: json.usage?.completion_tokens ?? 0,
      model: json.model || endpoint.model,
    };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onAbort);
  }
}
