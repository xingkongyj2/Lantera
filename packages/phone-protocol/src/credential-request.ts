/**
 * Credentials an agent may ask the person to provide through an inline
 * card. The id is the entire authority surface: agents never choose a
 * config path, label, URL, or arbitrary field name.
 */
export const CREDENTIAL_TARGETS = {
  boxToken: {
    label: "Cloud Desktop API key",
    description: "Gives bots an isolated cloud desktop via Alibaba Cloud Agent Sandbox Express, PPIO Sandbox, or any E2B-compatible service.",
    placeholder: "e2b_… / sk_…",
    helpUrl: "https://console.aliyun.com/sandbox",
  },
  openaiImageApiKey: {
    label: "OpenAI API key",
    description: "Used to generate images in chats and bot avatars when OpenAI is the image provider.",
    placeholder: "sk-…",
    helpUrl: "https://platform.openai.com/api-keys",
  },
  onePasswordToken: {
    label: "1Password service account token",
    description: "Lets bots sign in with the website logins in the 1Password vault this token can read, the way Settings → Vault does.",
    placeholder: "ops_…",
    helpUrl: "https://developer.1password.com/docs/service-accounts/get-started/",
  },
  anthropicApiKey: {
    label: "Anthropic API key",
    description: "Runs Claude models with your own key. Bots signed in to Claude keep using their sign-in.",
    placeholder: "sk-ant-…",
    helpUrl: "https://console.anthropic.com/settings/keys",
  },
  deepseekApiKey: {
    label: "DeepSeek API key",
    description: "Runs DeepSeek models with your own key.",
    placeholder: "sk-…",
    helpUrl: "https://platform.deepseek.com/api_keys",
  },
  qwenApiKey: {
    label: "Qwen API key",
    description: "Runs Qwen (DashScope) models with your own key.",
    placeholder: "sk-…",
    helpUrl: "https://bailian.console.aliyun.com/cn-beijing/model/settings/api-key",
  },
} as const;

export type CredentialTargetId = keyof typeof CREDENTIAL_TARGETS;
/** Saved in the sealed login store, not the settings file. */
export type LoginCredentialTargetId = "onePasswordToken";
export type ConfigCredentialTargetId = Exclude<CredentialTargetId, LoginCredentialTargetId>;
/** AI provider keys: refused where Admin manages the models, and typed only in the computer's own app or a desktop paired to it, never on a phone. */
export const PROVIDER_CREDENTIAL_TARGETS = [
  "anthropicApiKey", "deepseekApiKey", "qwenApiKey",
] as const satisfies readonly ConfigCredentialTargetId[];
export type DesktopCredentialSlot = ConfigCredentialTargetId;
export type CredentialConfig = {
  box?: { token?: string };
  imageGen?: { key?: string };
  anthropic?: { key?: string; everyClaudeBot?: boolean };
  deepseek?: { key?: string };
  qwenApi?: { key?: string };
  /** Not in the settings file: the server fills it from its login store. */
  onePassword?: { connected?: boolean };
};

/** A secret Lantera does not keep itself: the bot names it, and gets a one-use reference or a private file. */
export const CUSTOM_SECRET_TARGET = "customSecret";
export type SecretDelivery = "ref" | "file";
export const SECRET_DELIVERIES: readonly SecretDelivery[] = ["ref", "file"];
export const CUSTOM_SECRET_LABEL_MAX = 80;
export const CUSTOM_SECRET_REASON_MAX = 240;

export function isCredentialTargetId(value: unknown): value is CredentialTargetId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(CREDENTIAL_TARGETS, value);
}

export function isConfigCredentialTarget(id: CredentialTargetId): id is ConfigCredentialTargetId {
  return id !== "onePasswordToken";
}

export function isProviderCredentialTarget(id: CredentialTargetId): boolean {
  return (PROVIDER_CREDENTIAL_TARGETS as readonly string[]).includes(id);
}

/** The desktop's encrypted-store slot that holds this key, where Settings saves it; null for the 1Password token, which Logins keeps. */
export function desktopCredentialSlot(id: CredentialTargetId): DesktopCredentialSlot | null {
  return isConfigCredentialTarget(id) ? id : null;
}

/** Where a card saves what the person typed: the 1Password token goes to Logins, which checks it reaches 1Password. */
export function credentialSaveRequest(id: CredentialTargetId, value: string): { path: string; method: "PUT" | "POST"; body: object } {
  return isConfigCredentialTarget(id)
    ? { path: "/api/config", method: "PUT", body: credentialConfigPatch(id, value) }
    : { path: "/api/logins/1password", method: "POST", body: { token: value } };
}

export function credentialConfigPatch(id: ConfigCredentialTargetId, value: string): CredentialConfig {
  switch (id) {
    case "boxToken":
      return { box: { token: value } };
    case "openaiImageApiKey":
      return { imageGen: { key: value } };
    case "anthropicApiKey":
      return { anthropic: { key: value, everyClaudeBot: false } };
    case "deepseekApiKey":
      return { deepseek: { key: value } };
    case "qwenApiKey":
      return { qwenApi: { key: value } };
  }
}

export function credentialIsConfigured(config: CredentialConfig, id: CredentialTargetId): boolean {
  switch (id) {
    case "boxToken":
      return Boolean(config.box?.token);
    case "openaiImageApiKey":
      return Boolean(config.imageGen?.key);
    case "onePasswordToken":
      return Boolean(config.onePassword?.connected);
    case "anthropicApiKey":
      return Boolean(config.anthropic?.key);
    case "deepseekApiKey":
      return Boolean(config.deepseek?.key);
    case "qwenApiKey":
      return Boolean(config.qwenApi?.key);
  }
}

/** A still-pending credential card for this target — the set a newer
 * request supersedes. Provided, dismissed, and already-superseded cards
 * keep their settled state untouched. */
export function isPendingCredentialRequest(
  message: {
    kind?: unknown;
    secret?: { target?: unknown; provided?: unknown; dismissed?: unknown; superseded?: unknown };
    from?: { botId?: unknown };
  },
  target: CredentialTargetId,
  requestingBotId: string,
  roomThread: boolean,
): boolean {
  return (
    message.kind === "secret" &&
    message.secret?.target === target &&
    message.secret.provided !== true &&
    message.secret.dismissed !== true &&
    message.secret.superseded !== true &&
    (!roomThread || message.from?.botId === requestingBotId)
  );
}

/** A still-pending card from this bot for a custom secret with the same name, which a newer request supersedes. */
export function isPendingCustomSecretRequest(
  message: {
    kind?: unknown;
    secret?: { target?: unknown; label?: unknown; provided?: unknown; dismissed?: unknown; superseded?: unknown };
    from?: { botId?: unknown };
  },
  label: string,
  requestingBotId: string,
  roomThread: boolean,
): boolean {
  return (
    message.kind === "secret" &&
    message.secret?.target === CUSTOM_SECRET_TARGET &&
    typeof message.secret.label === "string" &&
    message.secret.label.toLowerCase() === label.toLowerCase() &&
    message.secret.provided !== true &&
    message.secret.dismissed !== true &&
    message.secret.superseded !== true &&
    (!roomThread || message.from?.botId === requestingBotId)
  );
}

export function credentialResumeOutcome(state: {
  provided?: unknown;
  dismissed?: unknown;
}): "provided" | "dismissed" | null {
  const provided = state.provided === true;
  const dismissed = state.dismissed === true;
  if (provided === dismissed) return null;
  return provided ? "provided" : "dismissed";
}
