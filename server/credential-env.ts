export const WORKSPACE_CREDENTIAL_ENV = [
  "OMB_DEEPSEEK_API_KEY",
  "OMB_ANTHROPIC_API_KEY",
  "OMB_ANTHROPIC_API_URL",
  "OMB_QWEN_API_KEY",
  "OMB_HOSTED_MODEL_TOKEN",
  "OMB_HOSTED_MODELS",
  "OPENAI_COMPAT_API_KEY",
  "OPENAI_COMPAT_URL",
  "E2B_API_KEY",
  "PPIO_API_KEY",
  "E2B_API_URL",
  "E2B_DOMAIN",
  "E2B_REGION_ID",
  "E2B_PROVIDER",
  "E2B_DESKTOP_TEMPLATE",
  "E2B_DESKTOP_IMAGE",
  "BOX_TOKEN",
  "XAI_API_KEY",
  "OPENCODE_API_KEY",
  "OMB_TTS_KEY",
  "OMB_FISH_AUDIO_API_KEY",
  "OMB_GEMINI_API_KEY",
  "OMB_JEV_API_KEY",
  "OMB_OPENROUTER_DECIDER_KEY",
  "OMB_WORKERS_AI_TOKEN",
  "OMB_CUSTOM_DECIDER_KEY",
  "OMB_ALIYUN_IMAGE_KEY",
  "OMB_OPENAI_IMAGE_KEY",
  "OMB_XAI_IMAGE_KEY",
  "OMB_OPENROUTER_IMAGE_KEY",
  "OMB_CUSTOM_IMAGE_KEY",
  "OMB_GEMINI_IMAGE_KEY",
  "OMB_OPENAI_LIVE_KEY",
  "OMB_TREG_KEY",
  "OMB_POSTIZ_API_KEY",
  "COMPOSIO_API_KEY",
  "OMB_COMPOSIO_BROKER_TOKEN",
  "OMB_CLOUD_BOAT_TOKEN",
  "OMB_CLOUD_VOICE_TOKEN",
  "OMB_CLOUD_DECIDER_TOKEN",
  "OMB_CLOUD_AI_TOKEN",
  "OMB_CLOUD_X_TOKEN",
  "OMB_CLOUD_HOSTING_TOKEN",
  "OMB_CLOUD_CONNECTED_APPS_GRANT",
  // Private even though they are not traditional API credentials.
  "OMB_BROWSER_CONNECTION",
  "OMB_USER_DATA",
  "OMB_BOAT_API",
] as const;

export const CONTROL_PLANE_ENV_PREFIX = "OMB_CP_";
export const CONTROL_PLANE_ENV = [
  "OMB_CP_BASE",
  "OMB_CP_TOKEN",
  "OMB_CP_WORKSPACE",
  "OMB_CP_DEVICE_TOKEN",
] as const;

export function onWorkspaceServer(url: unknown, workspaceUrl: string | undefined): boolean {
  const bare = (value: string) => value.trim().replace(/\/+$/u, "");
  return typeof url !== "string" || !url.trim() || (Boolean(workspaceUrl) && bare(url) === bare(workspaceUrl!));
}

export function stripControlPlaneEnv(env: Record<string, string | undefined>): void {
  for (const key of CONTROL_PLANE_ENV) delete env[key];
  for (const key of Object.keys(env)) {
    if (key.startsWith(CONTROL_PLANE_ENV_PREFIX)) delete env[key];
  }
}

export function stripWorkspaceCredentialEnv(env: Record<string, string | undefined>): void {
  for (const key of WORKSPACE_CREDENTIAL_ENV) delete env[key];
}

const DESKTOP_STORE_KEY_ENV: ReadonlySet<string> = new Set([
  "OMB_DEEPSEEK_API_KEY",
  "OMB_QWEN_API_KEY",
  "OPENAI_COMPAT_API_KEY",
]);

export function fallbackEnv(env: NodeJS.ProcessEnv, name: string): string | undefined {
  return env.OMB_DESKTOP_PARENT === "1" && DESKTOP_STORE_KEY_ENV.has(name) ? undefined : env[name];
}

export function operatorEnvKey(name: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  return fallbackEnv(env, name);
}

/** Provider and model API key names removed from CLI spawns so subscriptions cannot fall back to metered billing. */
export const PROVIDER_CREDENTIAL_ENV = [
  "ANTHROPIC_API_KEY",
  "OPENAI_API_KEY",
  "OPENAI_BASE_URL",
  "DEEPSEEK_API_KEY",
  "OMB_DEEPSEEK_API_KEY",
  "QWEN_API_KEY",
  "OMB_QWEN_API_KEY",
  "DASHSCOPE_API_KEY",
  "MOONSHOT_API_KEY",
  "KIMI_API_KEY",
  "GOOGLE_API_KEY",
  "GEMINI_API_KEY",
  "GOOGLE_GEMINI_BASE_URL",
  "OPENAI_COMPAT_API_KEY",
  "OPENAI_COMPAT_URL",
  "API_KEY",
] as const;
