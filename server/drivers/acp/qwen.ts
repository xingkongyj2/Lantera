// Qwen Code (`qwen --acp`), custom-only: live local hosts are written into ~/.qwen/settings.json modelProviders.
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

import type { ModelCatalog, ProviderSnapshot } from "../../contracts.ts";
import { qualifiedModelLabel } from "../../contracts.ts";
import { harnessHome } from "../../env-path.ts";
import { parseQwenLogLine } from "./quiet-status.ts";
import { decodeInjectId, hostApiKey, localHost, mergeLocalInject } from "../local-inject.ts";
import { createAcpDriver, type AcpSupport } from "./core.ts";

const EMPTY: ModelCatalog = { default: "", options: [] };
const QWEN_CREDENTIAL_ENV = [
  "QWEN_API_KEY",
  "DASHSCOPE_API_KEY",
  "BAILIAN_CODING_PLAN_API_KEY",
  "BAILIAN_TOKEN_PLAN_API_KEY",
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function readQwenSettings(env: Record<string, string | undefined>): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(readFileSync(join(harnessHome("qwen", env), "settings.json"), "utf8")) as unknown;
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function readQwenOAuthCreds(env: Record<string, string | undefined>): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(readFileSync(join(harnessHome("qwen", env), "oauth_creds.json"), "utf8")) as unknown;
    if (!isRecord(parsed)) return null;
    return Object.keys(parsed).length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function hasQwenDotEnv(env: Record<string, string | undefined>): boolean {
  try {
    const raw = readFileSync(join(harnessHome("qwen", env), ".env"), "utf8");
    return raw.split(/\r?\n/u).some((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) return false;
      const eq = trimmed.indexOf("=");
      return eq > 0 && trimmed.slice(eq + 1).trim().replace(/^["']|["']$/gu, "") !== "";
    });
  } catch {
    return false;
  }
}

function readQwenAuthType(settings: Record<string, unknown> | null): string | undefined {
  if (!settings || !isRecord(settings.security) || !isRecord(settings.security.auth)) return undefined;
  const selected = settings.security.auth.selectedType;
  return typeof selected === "string" && selected.trim() ? selected.trim() : undefined;
}

function readQwenActiveModel(settings: Record<string, unknown> | null): string | undefined {
  if (!settings || !isRecord(settings.model)) return undefined;
  const name = settings.model.name;
  return typeof name === "string" && name.trim() ? name.trim() : undefined;
}

function hasQwenEnvKey(env: Record<string, string | undefined>): boolean {
  return QWEN_CREDENTIAL_ENV.some((key) => typeof env[key] === "string" && env[key]!.trim() !== "");
}

function safeReadQwenRoutes(env: Record<string, string | undefined>): QwenRoute[] {
  try {
    return readQwenRoutes(env);
  } catch {
    return [];
  }
}

function hasQwenDiskAuth(env: Record<string, string | undefined>): boolean {
  if (readQwenOAuthCreds(env)) return true;
  const settings = readQwenSettings(env);
  if (readQwenAuthType(settings)) return true;
  if (safeReadQwenRoutes(env).length > 0) return true;
  if (hasQwenDotEnv(env)) return true;
  return false;
}

/** True when Qwen Code has local OAuth/provider settings or Qwen/Bailian API env credentials. */
export function qwenSignedIn(env: Record<string, string | undefined> = process.env): boolean {
  return hasQwenDiskAuth(env) || hasQwenEnvKey(env);
}

/** Public account summary for Qwen Code without exposing keys, tokens, or endpoint URLs. */
export function qwenAccountInfo(
  env: Record<string, string | undefined>,
  authenticated: boolean,
): ProviderSnapshot["account"] | undefined {
  if (!authenticated) return undefined;
  const oauth = readQwenOAuthCreds(env);
  const settings = readQwenSettings(env);
  const authType = readQwenAuthType(settings);
  const activeModel = readQwenActiveModel(settings);
  const routes = safeReadQwenRoutes(env);
  const diskAuth = Boolean(oauth || authType || routes.length > 0 || hasQwenDotEnv(env));
  const oauthEmail = typeof oauth?.email === "string" && oauth.email.trim() ? oauth.email.trim() : undefined;
  let label: string | undefined;
  if (authType === "qwen-oauth" || (!authType && oauth)) {
    label = oauthEmail ?? "Qwen OAuth";
  } else if (authType) {
    label = activeModel ? `${authType} · ${activeModel}` : authType;
  } else if (activeModel) {
    label = activeModel;
  } else if (routes[0]) {
    label = `${routes[0].provider} · ${routes[0].model}`;
  } else if (hasQwenDotEnv(env)) {
    label = "Qwen CLI (.env)";
  }
  return {
    method: diskAuth ? "login" : "api-key",
    ...(label ? { email: label } : {}),
  };
}

/** Clears Qwen Code's local OAuth/provider auth files while preserving non-auth settings (MCP, hooks, UI). */
export async function qwenSignOut(env: Record<string, string | undefined> = process.env): Promise<void> {
  const dir = harnessHome("qwen", env);
  rmSync(join(dir, "oauth_creds.json"), { force: true });
  rmSync(join(dir, ".env"), { force: true });
  const settingsPath = join(dir, "settings.json");
  if (existsSync(settingsPath)) {
    const settings = readQwenSettings(env);
    if (settings) {
      const next: Record<string, unknown> = { ...settings };
      delete next.modelProviders;
      delete next.providerProtocol;
      delete next.model;
      delete next.env;
      if (isRecord(next.security)) {
        const security = { ...next.security };
        delete security.auth;
        if (Object.keys(security).length === 0) delete next.security;
        else next.security = security;
      }
      writeFileSync(settingsPath, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
      try {
        chmodSync(settingsPath, 0o600);
      } catch {}
    }
  }
  if (qwenSignedIn(env)) {
    throw new Error("Qwen is signed in by an environment variable on this computer. Unset it to sign out.");
  }
}

type QwenRoute = { id: string; model: string; label: string; provider: string; protocol: string; baseUrl?: string; envKey?: string };
const PROTOCOLS = new Set(["openai", "anthropic", "gemini", "vertex-ai"]);

function readQwenRoutes(env: Record<string, string | undefined>): QwenRoute[] {
  let settings: unknown;
  try {
    settings = JSON.parse(readFileSync(join(harnessHome("qwen", env), "settings.json"), "utf8")) as unknown;
  } catch {
    return [];
  }
  if (!isRecord(settings) || !isRecord(settings.modelProviders)) return [];

  const routes: QwenRoute[] = [];
  const seen = new Set<string>();
  const mappings = isRecord(settings.providerProtocol) ? settings.providerProtocol : {};
  for (const [provider, rows] of Object.entries(settings.modelProviders)) {
    const protocol = Object.hasOwn(mappings, provider) ? mappings[provider] : provider;
    if (typeof protocol !== "string" || !PROTOCOLS.has(protocol) || !Array.isArray(rows)) continue;
    for (const row of rows) {
      if (!isRecord(row) || typeof row.id !== "string") continue;
      const model = row.id;
      if (!model.trim()) continue;
      if (row.baseUrl !== undefined && typeof row.baseUrl !== "string") continue;
      const baseUrl = typeof row.baseUrl === "string" && row.baseUrl ? row.baseUrl : undefined;
      if (baseUrl) {
        try { new URL(baseUrl); }
        catch { throw new Error("A Qwen model has an invalid endpoint. Fix its baseUrl in Qwen settings and refresh models."); }
      }
      const identity = JSON.stringify([protocol, model, baseUrl ?? null]);
      if (seen.has(identity)) continue;
      seen.add(identity);
      if (row.imageOnly === true || row.voiceOnly === true || row.fastOnly === true) continue;
      routes.push({ id: `${model}(${protocol})`, model, provider, protocol, baseUrl,
        label: typeof row.name === "string" && row.name ? row.name : model,
        envKey: typeof row.envKey === "string" ? row.envKey : undefined });
    }
  }
  // Qwen's ACP route identity, from QwenLM/qwen-code acpModelUtils.ts
  // (Copyright 2025 Qwen Team, Apache-2.0). Never publish endpoints or env keys.
  const counts = new Map<string, number>();
  for (const route of routes) counts.set(route.id, (counts.get(route.id) ?? 0) + 1);
  for (const route of routes) {
    if (counts.get(route.id) === 1) continue;
    const endpoint = route.baseUrl ?? (route.protocol === "openai" ? "https://api.openai.com/v1" : "");
    let publicEndpoint: string | null = null;
    if (endpoint) {
      try {
        const url = new URL(endpoint);
        url.username = ""; url.password = ""; url.search = ""; url.hash = "";
        publicEndpoint = url.href;
      } catch { throw new Error("A Qwen model has an invalid endpoint. Fix its baseUrl in Qwen settings and refresh models."); }
    }
    const identity = [route.id, route.label, route.envKey ?? null, route.baseUrl === undefined, publicEndpoint];
    route.id = `qwen-route:v1:${createHash("sha256").update(JSON.stringify(identity)).digest("base64url").slice(0, 16)}`;
  }
  if (new Set(routes.map((route) => route.id)).size !== routes.length) {
    throw new Error("Qwen has indistinguishable model routes. Give them distinct names, envKey values, or public endpoints in Qwen settings.");
  }
  return routes;
}

/** Public metadata only. Use Qwen's provider-qualified ACP selectors, not raw model IDs. */
export function readQwenModelCatalog(env: Record<string, string | undefined> = process.env): ModelCatalog {
  const options = readQwenRoutes(env).map(({ id, model, label, provider }) => ({
    id,
    label: qualifiedModelLabel(model, label, {
      redundantWhen: (id, name) => name.toLocaleLowerCase().endsWith(id.toLocaleLowerCase()),
    }),
    custom: true as const, provider,
  }));
  return { default: options[0]?.id ?? "", options };
}

function envKeyFor(hostId: string): string {
  return `LANTERA_QWEN_${hostId.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}_API_KEY`;
}

/** Upsert an OpenAI-compatible provider row so `qwen -m` can reach the host. */
export function ensureQwenInjectModel(
  modelId: string,
  env: Record<string, string | undefined> = process.env,
): string {
  const inject = decodeInjectId(modelId);
  if (!inject) return modelId;
  const host = localHost(inject.host);
  if (!host) return modelId;

  const dir = harnessHome("qwen", env);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "settings.json");
  let settings: Record<string, unknown> = {};
  if (existsSync(path)) {
    try {
      settings = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    } catch {}
  }
  const keyName = envKeyFor(inject.host);
  const key = hostApiKey(host, env);
  const envMap =
    settings.env && typeof settings.env === "object" && !Array.isArray(settings.env)
      ? { ...(settings.env as Record<string, unknown>) }
      : {};
  envMap[keyName] = key;
  settings.env = envMap;

  const providers =
    settings.modelProviders && typeof settings.modelProviders === "object" && !Array.isArray(settings.modelProviders)
      ? { ...(settings.modelProviders as Record<string, unknown>) }
      : {};
  const openai = Array.isArray(providers.openai) ? [...providers.openai] : [];
  const match = openai.find(
    (row) =>
      row &&
      typeof row === "object" &&
      (row as { id?: unknown }).id === inject.model &&
      (row as { baseUrl?: unknown }).baseUrl === host.baseUrl,
  );
  if (!match) {
    openai.push({
      id: inject.model,
      name: `${inject.model} (${host.label})`,
      baseUrl: host.baseUrl,
      envKey: keyName,
    });
    providers.openai = openai;
    settings.modelProviders = providers;
  }
  writeFileSync(path, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 });
  try {
    chmodSync(path, 0o600);
  } catch {}
  return inject.model;
}

async function resolveModels(env: Record<string, string | undefined>): Promise<ModelCatalog> {
  const catalog = await mergeLocalInject(readQwenModelCatalog(env), env);
  const routes = readQwenRoutes(env);
  const replacements = new Map<string, string>();
  for (const option of catalog.options) {
    const injected = decodeInjectId(option.id);
    if (!injected) continue;
    const endpoint = localHost(injected.host)?.baseUrl;
    for (const route of routes) {
      if (route.protocol === "openai" && route.model === injected.model && route.baseUrl === endpoint) {
        replacements.set(route.id, option.id);
      }
    }
  }
  const options = catalog.options.filter((option) => !replacements.has(option.id));
  const preferred = replacements.get(catalog.default) ?? catalog.default;
  return { default: options.some((option) => option.id === preferred) ? preferred : options[0]?.id ?? "", options };
}

export function resolveQwenTurnModel(model: string | undefined, env: Record<string, string | undefined>): string | undefined {
  if (!model) return model;
  const injected = decodeInjectId(model);
  if (injected) ensureQwenInjectModel(model, env);
  const routes = readQwenRoutes(env);
  if (injected) {
    const route = routes.find((row) => row.protocol === "openai" && row.model === injected.model
      && row.baseUrl === localHost(injected.host)?.baseUrl);
    if (!route) throw new Error("Qwen could not configure this local model. Refresh models and select it again.");
    return route.id;
  }
  if (routes.some((route) => route.id === model)) return model;
  const matches = routes.filter((route) => route.model === model);
  if (matches.length > 1) throw new Error("This Qwen model has multiple providers. Refresh models and select the intended provider again.");
  if (!matches.length) throw new Error("This Qwen model is no longer configured. Refresh models and select it again.");
  return matches[0].id;
}

/** Where Qwen Code 0.24 writes a session's debug log: `<runtime dir>/debug/<session id>.txt`,
 * the runtime dir being QWEN_RUNTIME_DIR, else QWEN_HOME, else ~/.qwen. */
export function qwenDebugLogPath(env: Record<string, string | undefined>, sessionId: string): string | null {
  const off = ["", "0", "false", "off", "no"].includes((env.QWEN_DEBUG_LOG_FILE ?? "").trim().toLowerCase());
  if (off || !/^[\w-]{1,128}$/.test(sessionId)) return null;
  const base = env.QWEN_RUNTIME_DIR || env.QWEN_HOME || harnessHome("qwen", env);
  return join(base, "debug", `${sessionId}.txt`);
}

/** Qwen Code's approval ladder (qwen --help, 0.24): `--approval-mode default` asks, `auto-edit` approves
 * edits, `auto` runs Qwen's LLM classifier, `--yolo` approves everything. Ask sends nothing, for older CLIs. */
export function qwenApprovalArgs(fullAuto: boolean, approvalMode: string | undefined): string[] {
  if (fullAuto) return ["--yolo"];
  if (approvalMode === "auto") return ["--approval-mode", "auto"];
  if (approvalMode === "edits") return ["--approval-mode", "auto-edit"];
  return [];
}

const support: AcpSupport = {
  driverKind: "qwenAgent",
  displayName: "Qwen",
  access: "subscription",
  models: EMPTY,
  resolveModels,
  resolveTurnModel: resolveQwenTurnModel,
  defaultCli: "qwen",
  nativeSource: "qwen.acp",
  loginNote: "Qwen Code isn't signed in yet. Run `qwen` in Terminal and use `/auth` to sign in or configure a model provider.",
  install: {
    command: {
      darwin: "curl -fsSL https://qwen-code-assets.oss-cn-hangzhou.aliyuncs.com/installation/install-qwen-standalone.sh | bash",
      linux: "curl -fsSL https://qwen-code-assets.oss-cn-hangzhou.aliyuncs.com/installation/install-qwen-standalone.sh | bash",
      win32: "irm https://qwen-code-assets.oss-cn-hangzhou.aliyuncs.com/installation/install-qwen-standalone.ps1 | iex",
    },
    npmPackage: "@qwen-code/qwen-code",
    signInCommand: "qwen",
    docsUrl: "https://qwenlm.github.io/qwen-code-docs/en/users/overview/",
  },
  // A raw -m changes the model only within the saved provider; ACP switches and confirms the whole route.
  spawnArgs: (config, turn) => ["--acp", ...qwenApprovalArgs(config.fullAuto, turn.approvalMode)],
  // Qwen's live session/load returns its cached MCP clients, ignoring fresh credentials.
  restartOnMcpChange: true,
  selectModel: { configId: "model" },
  pickAuthMethod: () => null,
  authFailure: "continue",
  isAuthenticated: (env) => qwenSignedIn(env),
  accountInfo: qwenAccountInfo,
  signOut: (env) => qwenSignOut(env),
  buildPromptText: (turn) => (turn.system ? `${turn.system}\n\n${turn.text}` : turn.text),
  // Qwen says nothing over ACP while it retries or compresses, but its debug log does.
  transformEnv: (env) => {
    if (env.QWEN_DEBUG_LOG_FILE === undefined) env.QWEN_DEBUG_LOG_FILE = "1";
  },
  statusLog: { path: qwenDebugLogPath, parse: parseQwenLogLine },
};

export const QwenAgentDriver = createAcpDriver(support);
