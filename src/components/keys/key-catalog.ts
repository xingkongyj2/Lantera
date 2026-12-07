import { Fingerprint, Image, LockKeyhole, Monitor, Server, Zap, type LucideIcon } from "lucide-react";
import type { AppSettingsSection, ConfigStatus } from "@/state/store";
import type { SavedKey } from "@/state/config-status";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import type { ProviderIconPreset } from "../../../shared/provider-icon";

export type KeySectionId = "ai" | "computers" | "helpers";

export const KEY_SECTIONS: ReadonlyArray<{ id: KeySectionId; titleKey: LocaleKey; purposeKey: LocaleKey }> = [
  { id: "ai", titleKey: "keys.section.ai", purposeKey: "keys.section.ai.purpose" },
  { id: "computers", titleKey: "keys.section.computers", purposeKey: "keys.section.computers.purpose" },
  { id: "helpers", titleKey: "keys.section.helpers", purposeKey: "keys.section.helpers.purpose" },
];

export type TestableProvider = "anthropic" | "deepseek" | "qwenApi" | "openaiCompat";

export type DesktopSlot = Parameters<NonNullable<NonNullable<Window["ogb"]>["setCredential"]>>[0];
export type DesktopSlotOptions = NonNullable<Parameters<NonNullable<NonNullable<Window["ogb"]>["setCredential"]>>[2]>;

export interface SavedState { configured: boolean; last4?: string }

export interface KeyTarget {
  patch: (value: string, firstKey: boolean) => Record<string, unknown>;
  slot?: DesktopSlot;
  storeOptions?: (value: string, firstKey: boolean) => DesktopSlotOptions | undefined;
  saved: (config: ConfigStatus) => SavedState;
  placeholder: string;
  placeholderKey?: LocaleKey;
  href?: string;
  test?: TestableProvider;
  /** The address the check sends the key to, when it is set beside the key: a new address checks the saved key again. */
  testAt?: (config: ConfigStatus) => string | undefined;
  verifiedOnSave?: boolean;
  shape?: RegExp;
  warningKey?: LocaleKey;
  noteKey?: LocaleKey;
}

export type KeyId =
  | "anthropic" | "deepseek" | "qwenApi" | "openaiCompat"
  | "box" | "vps" | "onePassword"
  | "jev" | "openrouterHelper" | "workersAi" | "customDecider" | "imageOpenai" | "imageGemini" | "imageCustom";

export type KeyMark = { driverKind: string; preset?: ProviderIconPreset } | { icon: LucideIcon };

export interface KeyEntry {
  id: KeyId;
  section: KeySectionId;
  labelKey: LocaleKey;
  purposeKey: LocaleKey;
  name: string;
  env: readonly string[];
  words: readonly string[];
  mark: KeyMark;
  kind: "key" | "uses" | "panel" | "elsewhere";
  target?: KeyTarget;
  uses?: KeyId;
  opens?: AppSettingsSection;
  whereKey?: LocaleKey;
  status?: (config: ConfigStatus) => SavedState;
}

function flag(saved: SavedKey | undefined): SavedState {
  return { configured: saved?.configured === true, ...(saved?.configured && saved.last4 ? { last4: saved.last4 } : {}) };
}

const OPENAI_SHAPE = /^sk-(proj|svcacct|admin)-/;
const provider = (driverKind: string, preset?: ProviderIconPreset): KeyMark => ({ driverKind, ...(preset ? { preset } : {}) });

export const KEY_CATALOG: readonly KeyEntry[] = [
  { id: "anthropic", section: "ai", labelKey: "keys.anthropic.label", purposeKey: "keys.purpose.anthropic", name: "Anthropic", env: ["OMB_ANTHROPIC_API_KEY"],
    words: ["anthropic", "claude"], mark: provider("claudeAgent", "anthropic"), kind: "key",
    target: { patch: (value, firstKey) => ({ anthropic: { key: value, ...(firstKey && value ? { everyClaudeBot: false } : {}) } }), saved: (config) => flag(config.anthropic),
      slot: "anthropicApiKey", storeOptions: (value, firstKey) => firstKey && value ? { everyClaudeBot: false } : undefined,
      placeholder: "sk-ant-…", href: "https://console.anthropic.com/settings/keys", test: "anthropic", shape: /^sk-ant-/ } },
  { id: "deepseek", section: "ai", labelKey: "keys.deepseek.label", purposeKey: "keys.purpose.deepseek", name: "DeepSeek", env: ["OMB_DEEPSEEK_API_KEY"],
    words: ["deepseek", "api"], mark: provider("deepseek", "deepseek"), kind: "key",
    target: { patch: (value) => ({ deepseek: { key: value } }), slot: "deepseekApiKey", saved: (config) => flag(config.deepseek),
      placeholder: "sk-…", href: "https://platform.deepseek.com/api_keys", test: "deepseek", testAt: (config) => config.deepseek?.url } },
  { id: "qwenApi", section: "ai", labelKey: "keys.qwenApi.label", purposeKey: "keys.purpose.qwenApi", name: "Qwen API", env: ["OMB_QWEN_API_KEY", "DASHSCOPE_API_KEY"],
    words: ["qwen", "dashscope", "aliyun", "千问", "通义", "api"], mark: provider("qwenApi", "qwen"), kind: "key",
    target: { patch: (value) => ({ qwenApi: { key: value } }), slot: "qwenApiKey", saved: (config) => flag(config.qwenApi),
      placeholder: "sk-…", href: "https://bailian.console.aliyun.com/cn-beijing/model/settings/api-key", test: "qwenApi", testAt: (config) => config.qwenApi?.url } },
  { id: "openaiCompat", section: "ai", labelKey: "keys.openaiCompat.label", purposeKey: "keys.purpose.openaiCompat", name: "Custom API", env: ["OPENAI_COMPAT_API_KEY", "OPENAI_COMPAT_URL"],
    words: ["custom", "openai-compatible", "openai compatible", "自定义", "base url", "api"], mark: provider("openai-compat", "custom"), kind: "key",
    target: { patch: (value) => ({ openaiCompat: { key: value } }), slot: "openaiCompatApiKey", saved: (config) => flag(config.openaiCompat),
      placeholder: "…", placeholderKey: "keys.openaiCompat.placeholder", test: "openaiCompat", testAt: (config) => config.openaiCompat?.url } },
  { id: "box", section: "computers", labelKey: "keys.boat.label", purposeKey: "keys.purpose.box", name: "云端桌面（阿里云 / PPIO / E2B）", env: ["E2B_API_KEY", "PPIO_API_KEY"],
    words: ["e2b", "agent sandbox", "sandbox", "aliyun", "alibaba", "ppio", "派欧", "阿里云", "智能体沙箱", "极速版", "云端桌面", "云电脑", "cloud desktop", "cloud computer", "box"], mark: { icon: Monitor }, kind: "key",
    target: { patch: (value) => ({ box: { token: value } }), slot: "boxToken", verifiedOnSave: true,
      saved: (config) => flag(config.box),
      placeholder: "e2b_…", href: "https://console.aliyun.com/sandbox", shape: /^(?:e2b_|sk_)/, warningKey: "keys.boat.warning" } },
  { id: "vps", section: "computers", labelKey: "keys.vps.ownServer", purposeKey: "keys.purpose.vps", name: "VPS", env: [],
    words: ["vps", "ssh", "server", "self-hosted", "computer", "docker"], mark: { icon: Server }, kind: "panel",
    status: (config) => ({ configured: config.vps?.configured === true }) },
  { id: "onePassword", section: "computers", labelKey: "settings.logins.onePassword.title", purposeKey: "keys.purpose.onePassword", name: "1Password", env: [],
    words: ["1password", "one password", "logins", "passwords", "vault", "service account"], mark: { icon: LockKeyhole }, kind: "elsewhere",
    opens: "logins", whereKey: "keys.where.vault" },
  { id: "jev", section: "helpers", labelKey: "decider.key.label", purposeKey: "keys.purpose.jev", name: "Jev", env: ["OMB_JEV_API_KEY"],
    words: ["jev", "typesafe", "decisions", "extraction", "helper", "rooms"], mark: { icon: Zap }, kind: "key",
    target: { patch: (value) => ({ decider: { key: value } }), slot: "jevApiKey", verifiedOnSave: true,
      saved: (config) => flag(config.savedKeys?.jevApiKey ?? { configured: config.helpers?.own.jev === true }),
      placeholder: "…", placeholderKey: "decider.key.placeholder", href: "https://typesafe.ai" } },
  { id: "openrouterHelper", section: "helpers", labelKey: "keys.label.openrouterHelper", purposeKey: "keys.purpose.openrouterHelper", name: "OpenRouter", env: ["OMB_OPENROUTER_DECIDER_KEY"],
    words: ["openrouter", "decisions", "helper"], mark: { icon: Zap }, kind: "key",
    target: { patch: (value) => ({ decider: { openrouterKey: value } }), slot: "openrouterDeciderKey", verifiedOnSave: true,
      saved: (config) => flag(config.savedKeys?.openrouterDeciderKey ?? { configured: config.helpers?.own.openrouter === true }),
      placeholder: "sk-or-v1-…", href: "https://openrouter.ai/keys", shape: /^sk-or-/ } },
  { id: "workersAi", section: "helpers", labelKey: "decider.workersAi.title", purposeKey: "keys.purpose.workersAi", name: "Cloudflare", env: ["OMB_WORKERS_AI_TOKEN"],
    words: ["cloudflare", "workers ai", "clef", "clairic", "decisions", "helper"], mark: { icon: Zap }, kind: "elsewhere",
    opens: "decisionModel", whereKey: "keys.where.decisions",
    status: (config) => flag(config.savedKeys?.workersAiToken ?? { configured: config.helpers?.own.workersAi === true }) },
  { id: "customDecider", section: "helpers", labelKey: "decider.custom.key.label", purposeKey: "keys.purpose.customDecider", name: "Custom endpoint", env: ["OMB_CUSTOM_DECIDER_KEY"],
    words: ["custom", "endpoint", "gateway", "system one", "decisions", "helper"], mark: { icon: Zap }, kind: "elsewhere",
    opens: "decisionModel", whereKey: "keys.where.decisions",
    status: (config) => flag(config.savedKeys?.customDeciderKey ?? { configured: false }) },
  { id: "imageOpenai", section: "helpers", labelKey: "keys.label.imageOpenai", purposeKey: "keys.purpose.imageOpenai", name: "OpenAI", env: ["OMB_OPENAI_IMAGE_KEY"],
    words: ["openai", "image", "images", "pictures", "avatar", "gpt image"], mark: { icon: Image }, kind: "key",
    target: { patch: (value) => ({ imageGen: { key: value } }), slot: "openaiImageApiKey",
      saved: (config) => flag(config.savedKeys?.openaiImageApiKey ?? { configured: config.imageGen?.openaiConfigured === true }),
      placeholder: "sk-…", href: "https://platform.openai.com/api-keys", shape: OPENAI_SHAPE } },
  { id: "imageGemini", section: "helpers", labelKey: "keys.label.imageGemini", purposeKey: "keys.purpose.imageGemini", name: "Gemini", env: ["OMB_GEMINI_IMAGE_KEY"],
    words: ["gemini", "google", "nano banana", "image", "images", "pictures"], mark: { icon: Image }, kind: "elsewhere",
    opens: "imageGeneration", whereKey: "keys.where.imageGeneration",
    status: (config) => flag(config.savedKeys?.geminiImageApiKey ?? { configured: config.imageGen?.geminiConfigured === true }) },
  { id: "imageCustom", section: "helpers", labelKey: "keys.label.imageCustom", purposeKey: "keys.purpose.imageCustom", name: "Custom", env: ["OMB_CUSTOM_IMAGE_KEY"],
    words: ["image", "images", "pictures", "avatar", "custom"], mark: { icon: Fingerprint }, kind: "elsewhere",
    opens: "imageGeneration", whereKey: "keys.where.imageGeneration",
    status: (config) => flag(config.savedKeys?.customImageApiKey ?? { configured: config.imageGen?.customKeyConfigured === true }) },
];

export function keyEntry(id: KeyId): KeyEntry {
  const entry = KEY_CATALOG.find((candidate) => candidate.id === id);
  if (!entry) throw new Error(`no key ${id}`);
  return entry;
}

export function shownKeyEntry(id: KeyId, _config?: ConfigStatus | null): KeyEntry {
  return keyEntry(id);
}

export function keySection(entry: KeyEntry) {
  return KEY_SECTIONS.find((section) => section.id === entry.section)!;
}

export function savedState(entry: KeyEntry, config: ConfigStatus | null | undefined): SavedState {
  if (!config) return { configured: false };
  if (entry.uses) return savedState(keyEntry(entry.uses), config);
  return entry.target?.saved(config) ?? entry.status?.(config) ?? { configured: false };
}

export function keyHidden(_id: KeyId, _config?: ConfigStatus | null): boolean {
  return false;
}

export function keyMatches(entry: KeyEntry, query: string, config?: ConfigStatus | null): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const shown = config ? shownKeyEntry(entry.id, config) : entry;
  return [t(shown.labelKey), t(shown.purposeKey), t(keySection(shown).titleKey), shown.name, ...shown.words].some((part) => part.toLowerCase().includes(q));
}

export function looksLikeOtherKey(entry: KeyEntry, value: string): KeyEntry | null {
  const key = value.trim();
  const own = entry.uses ? keyEntry(entry.uses) : entry;
  if (!key || own.target?.shape?.test(key)) return null;
  return KEY_CATALOG.find((other) => other.name !== own.name && other.target?.shape?.test(key)) ?? null;
}

const INSTANCE_KEYS: Readonly<Record<string, KeyId>> = {
  claudeApi: "anthropic", deepseek: "deepseek", qwenApi: "qwenApi", openaiCompat: "openaiCompat",
};

export function keyForInstance(instanceId: string | undefined): KeyId | undefined {
  return instanceId ? INSTANCE_KEYS[instanceId] : undefined;
}
