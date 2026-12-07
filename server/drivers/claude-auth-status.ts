// What `claude auth status --json` and the local Claude Code terminal config say about the account.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, normalize } from "node:path";
import type { ProviderSnapshot } from "../contracts.ts";
import { execCli } from "../procs.ts";

/** Whether `claude` is signed in, per the CLI's own `auth status`: credential storage varies by
 * platform (Keychain, a JSON file) and presence checks accept stale credentials. Only `loggedIn: false`
 * means signed out. A check that timed out (a Keychain prompt left open) or gave no readable status
 * says nothing, so `authenticated` is left out. */
export function claudeAuthStatus(
  cli: string,
  env: NodeJS.ProcessEnv,
  run: typeof execCli = execCli,
): Promise<{ authenticated?: boolean; account?: ProviderSnapshot["account"] }> {
  return new Promise((resolve) => {
    run(cli, ["auth", "status", "--json"], { timeout: 8000, maxBuffer: 65_536, env }, (error, stdout) => {
      if ((error as { killed?: boolean } | null)?.killed) return resolve({});
      try {
        const status: unknown = JSON.parse(stdout);
        const loggedIn = status && typeof status === "object" && "loggedIn" in status ? status.loggedIn : undefined;
        if (loggedIn !== true) return resolve(loggedIn === false ? { authenticated: false } : {});
        const identity = status as { email?: unknown; orgName?: unknown; authMethod?: unknown };
        const boundedText = (value: unknown, max: number): string | undefined =>
          typeof value === "string" && value.trim().length > 0 && value.length <= max && !/[\p{Cc}\p{Cf}]/u.test(value)
            ? value.trim() : undefined;
        const candidateEmail = boundedText(identity.email, 254);
        const email = candidateEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidateEmail) ? candidateEmail : undefined;
        const organization = boundedText(identity.orgName, 160);
        const account = {
          ...(email ? { email } : {}),
          ...(organization ? { organization } : {}),
          ...(identity.authMethod === "api_key" ? { method: "api-key" as const } : {}),
        };
        resolve({ authenticated: true, ...(Object.keys(account).length ? { account } : {}) });
      } catch {
        resolve({});
      }
    });
  });
}

export async function claudeSignedIn(
  cli: string,
  env: NodeJS.ProcessEnv,
  run: typeof execCli = execCli,
): Promise<boolean> {
  return (await claudeAuthStatus(cli, env, run)).authenticated === true;
}

export interface ClaudeTerminalConfig {
  configured: boolean;
  source?: "settings" | "env";
  host?: string;
  model?: string;
  label?: string;
}

function safeDisplayText(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= max && !/[\p{Cc}\p{Cf}]/u.test(trimmed) ? trimmed : undefined;
}

function safeHost(rawUrl: unknown): string | undefined {
  const text = safeDisplayText(rawUrl, 512);
  if (!text) return undefined;
  try {
    const parsed = new URL(text);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
    return parsed.host || undefined;
  } catch {
    return undefined;
  }
}

function claudeConfigDirFromEnv(env: NodeJS.ProcessEnv): string | null {
  const home = env.HOME || env.USERPROFILE || homedir();
  const configured = env.CLAUDE_CONFIG_DIR?.trim() || join(home, ".claude");
  const expanded = configured === "~" ? home : configured.startsWith("~/") ? join(home, configured.slice(2)) : configured;
  if (!isAbsolute(expanded) || /[\p{Cc}\p{Cf}]/u.test(expanded)) return null;
  return normalize(expanded);
}

/** Reads non-secret terminal configuration indicators from ~/.claude/settings.json and shell env. */
export function readClaudeTerminalConfig(env: NodeJS.ProcessEnv): ClaudeTerminalConfig {
  let settings: Record<string, unknown> = {};
  try {
    const dir = claudeConfigDirFromEnv(env);
    if (dir) {
      const parsed = JSON.parse(readFileSync(join(dir, "settings.json"), "utf8")) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) settings = parsed as Record<string, unknown>;
    }
  } catch {
    settings = {};
  }
  const sEnv = settings.env && typeof settings.env === "object" && !Array.isArray(settings.env)
    ? (settings.env as Record<string, unknown>)
    : {};
  const nonEmpty = (value: unknown) => typeof value === "string" && value.trim().length > 0;
  const flagOn = (value: unknown) => value === "1" || value === "true";

  const hasSettingsAuth = nonEmpty(sEnv.ANTHROPIC_AUTH_TOKEN)
    || nonEmpty(sEnv.ANTHROPIC_API_KEY)
    || nonEmpty(sEnv.CLAUDE_CODE_OAUTH_TOKEN)
    || nonEmpty(settings.apiKeyHelper)
    || flagOn(sEnv.CLAUDE_CODE_USE_BEDROCK)
    || flagOn(sEnv.CLAUDE_CODE_USE_VERTEX)
    || flagOn(sEnv.CLAUDE_CODE_USE_FOUNDRY);

  const hasEnvAuth = nonEmpty(env.ANTHROPIC_AUTH_TOKEN)
    || nonEmpty(env.ANTHROPIC_API_KEY)
    || nonEmpty(env.CLAUDE_CODE_OAUTH_TOKEN)
    || flagOn(env.CLAUDE_CODE_USE_BEDROCK)
    || flagOn(env.CLAUDE_CODE_USE_VERTEX)
    || flagOn(env.CLAUDE_CODE_USE_FOUNDRY);

  const host = safeHost(sEnv.ANTHROPIC_BASE_URL) ?? safeHost(env.ANTHROPIC_BASE_URL);
  const rawModel = safeDisplayText(sEnv.ANTHROPIC_MODEL, 120)
    ?? safeDisplayText(env.ANTHROPIC_MODEL, 120)
    ?? safeDisplayText(settings.model, 120)
    ?? safeDisplayText(sEnv.ANTHROPIC_DEFAULT_SONNET_MODEL, 120)
    ?? safeDisplayText(env.ANTHROPIC_DEFAULT_SONNET_MODEL, 120);
  const model = rawModel && rawModel !== "default" ? rawModel : undefined;
  const configured = hasSettingsAuth || hasEnvAuth;
  const source: "settings" | "env" | undefined = hasSettingsAuth ? "settings" : hasEnvAuth ? "env" : undefined;
  const label = [host, model].filter(Boolean).join(" · ")
    || (source === "settings" ? "~/.claude/settings.json" : source === "env" ? "Terminal env" : undefined);

  return {
    configured,
    ...(source ? { source } : {}),
    ...(host ? { host } : {}),
    ...(model ? { model } : {}),
    ...(label ? { label } : {}),
  };
}

/** Resolves auth status combining `claude auth status --json` with local terminal settings/env. */
export async function resolveClaudeTerminalAuth(
  cli: string,
  env: NodeJS.ProcessEnv,
  useTerminalFallback = true,
  run: typeof execCli = execCli,
): Promise<{ authenticated?: boolean; account?: ProviderSnapshot["account"] }> {
  const probed = await claudeAuthStatus(cli, env, run);
  if (!useTerminalFallback) return probed;
  const terminal = readClaudeTerminalConfig(env);
  if (probed.authenticated === true) {
    if (probed.account?.email) return probed;
    if (terminal.configured || terminal.host) {
      return {
        authenticated: true,
        account: {
          ...probed.account,
          method: "api-key",
          ...(terminal.label ? { email: terminal.label } : {}),
        },
      };
    }
    return probed;
  }
  if (terminal.configured) {
    return {
      authenticated: true,
      account: {
        method: "api-key",
        ...(terminal.label ? { email: terminal.label } : {}),
      },
    };
  }
  return probed;
}
