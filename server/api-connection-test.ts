import {
  resolveThinkingProtocol,
  thinkingRequestParams,
  type ThinkingProtocol,
} from "../shared/api-providers.ts";

export type ApiUrlCheck =
  | { ok: true; url: string }
  | { ok: false; error: string };

export interface ApiModelPreviewItem {
  id: string;
  label: string;
}

export interface ModelsPreviewResult {
  ok: boolean;
  models?: ApiModelPreviewItem[];
  status?: number;
  error?: string;
}

export interface ApiConnectionTestOptions {
  url: string;
  key: string;
  model?: string;
  thinkingProtocol?: ThinkingProtocol;
  provider?: string;
  timeoutMs?: number;
}

export interface ApiConnectionTestResult {
  ok: boolean;
  model?: string;
  reply?: string;
  latencyMs?: number;
  status?: number;
  error?: string;
}

const DEFAULT_MODELS_TIMEOUT_MS = 12_000;
const DEFAULT_TEST_TIMEOUT_MS = 20_000;
const MAX_REPLY_CHARS = 120;

export function normalizeAndValidateApiUrl(raw: string): ApiUrlCheck {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: "Enter an API base URL." };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Enter a valid http or https API base URL." };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, error: "API base URL must start with http:// or https://." };
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    return { ok: false, error: "Enter an http or https base URL without a username, password, query string, or fragment." };
  }
  const normalizedPath = parsed.pathname
    .replace(/\/+$/u, "")
    .replace(/\/(?:chat\/completions|models)$/iu, "");
  return { ok: true, url: `${parsed.origin}${normalizedPath}` };
}

function readUpstreamError(payload: unknown, fallbackStatus: number, rawText: string): string {
  if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>;
    const err = record.error;
    if (typeof err === "string" && err.trim()) return err.trim();
    if (err && typeof err === "object") {
      const msg = (err as Record<string, unknown>).message;
      if (typeof msg === "string" && msg.trim()) return msg.trim();
    }
    if (typeof record.message === "string" && record.message.trim()) return record.message.trim();
    if (typeof record.detail === "string" && record.detail.trim()) return record.detail.trim();
  }
  const snippet = rawText.trim().slice(0, 200);
  return snippet ? `HTTP ${fallbackStatus}: ${snippet}` : `HTTP ${fallbackStatus}`;
}

function formatFetchError(cause: unknown, timeoutMs: number): string {
  if (cause instanceof Error) {
    if (cause.name === "TimeoutError" || cause.name === "AbortError") {
      return `Request timed out after ${Math.round(timeoutMs / 1000)}s.`;
    }
    return cause.message || String(cause);
  }
  return String(cause);
}

function parseModelList(payload: unknown): ApiModelPreviewItem[] {
  const rawList = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object" && Array.isArray((payload as { data?: unknown }).data)
      ? (payload as { data: unknown[] }).data
      : null;
  if (!rawList) return [];
  const seen = new Set<string>();
  const models: ApiModelPreviewItem[] = [];
  for (const entry of rawList) {
    let id = "";
    let label = "";
    if (typeof entry === "string") {
      id = entry.trim();
    } else if (entry && typeof entry === "object") {
      const record = entry as Record<string, unknown>;
      if (typeof record.id === "string") id = record.id.trim();
      if (typeof record.name === "string") label = record.name.trim();
    }
    if (!id || seen.has(id)) continue;
    seen.add(id);
    models.push({ id, label: label || id });
  }
  return models;
}

function extractReplyText(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const choices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || !choices.length) return "";
  const first = choices[0] as Record<string, unknown> | undefined;
  if (!first || typeof first !== "object") return "";
  const message = first.message as Record<string, unknown> | undefined;
  let text = "";
  if (message && typeof message === "object") {
    if (typeof message.content === "string") {
      text = message.content;
    } else if (Array.isArray(message.content)) {
      text = message.content
        .map((part) => (part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string"
          ? (part as { text: string }).text
          : ""))
        .join("");
    }
    if (!text.trim() && typeof message.reasoning_content === "string") {
      text = message.reasoning_content;
    }
  }
  if (!text.trim() && typeof first.text === "string") text = first.text;
  const compact = text.trim().replace(/\s+/gu, " ");
  return compact.length > MAX_REPLY_CHARS ? `${compact.slice(0, MAX_REPLY_CHARS - 1)}…` : compact;
}

export async function previewApiModels(options: {
  url: string;
  key: string;
  timeoutMs?: number;
}): Promise<ModelsPreviewResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_MODELS_TIMEOUT_MS;
  try {
    const response = await fetch(`${options.url}/models`, {
      method: "GET",
      headers: {
        authorization: `Bearer ${options.key}`,
        accept: "application/json",
      },
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const rawText = await response.text();
    let payload: unknown = null;
    try { payload = rawText ? JSON.parse(rawText) : null; } catch {}
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error: readUpstreamError(payload, response.status, rawText),
      };
    }
    return { ok: true, models: parseModelList(payload) };
  } catch (cause) {
    return { ok: false, error: formatFetchError(cause, timeoutMs) };
  }
}

export async function testApiProviderConnection(options: ApiConnectionTestOptions): Promise<ApiConnectionTestResult> {
  const startedAt = Date.now();
  const timeoutMs = options.timeoutMs ?? DEFAULT_TEST_TIMEOUT_MS;
  let model = options.model?.trim() ?? "";
  if (!model) {
    const preview = await previewApiModels({
      url: options.url,
      key: options.key,
      timeoutMs: Math.min(timeoutMs, DEFAULT_MODELS_TIMEOUT_MS),
    });
    if (!preview.ok) {
      return {
        ok: false,
        latencyMs: Date.now() - startedAt,
        status: preview.status,
        error: preview.error ?? "Failed to list models from the API server.",
      };
    }
    model = preview.models?.[0]?.id ?? "";
    if (!model) {
      return {
        ok: false,
        latencyMs: Date.now() - startedAt,
        error: "Enter a model ID first: the server returned no models.",
      };
    }
  }

  const resolvedProtocol = resolveThinkingProtocol(options.url, model, options.thinkingProtocol ?? "auto");
  const extraParams = thinkingRequestParams(resolvedProtocol, false, model);

  try {
    const response = await fetch(`${options.url}/chat/completions`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${options.key}`,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "Reply with OK." }],
        max_tokens: 16,
        stream: false,
        ...extraParams,
      }),
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const rawText = await response.text();
    let payload: unknown = null;
    try { payload = rawText ? JSON.parse(rawText) : null; } catch {}
    const latencyMs = Date.now() - startedAt;
    if (!response.ok) {
      return {
        ok: false,
        model,
        latencyMs,
        status: response.status,
        error: readUpstreamError(payload, response.status, rawText),
      };
    }
    const actualModel = payload && typeof payload === "object" && typeof (payload as { model?: unknown }).model === "string"
      ? ((payload as { model: string }).model.trim() || model)
      : model;
    const reply = extractReplyText(payload);
    return {
      ok: true,
      model: actualModel,
      ...(reply ? { reply } : {}),
      latencyMs,
    };
  } catch (cause) {
    return {
      ok: false,
      model,
      latencyMs: Date.now() - startedAt,
      error: formatFetchError(cause, timeoutMs),
    };
  }
}
