import { Image, Monitor, Server, Zap, type LucideIcon } from "lucide-react";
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
  | "box" | "vps"
  | "jev" | "imageAliyun";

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
  { id: "box", section: "computers", labelKey: "keys.boat.label", purposeKey: "keys.purpose.box", name: "云端桌面（阿里云 / PPIO / E2B）", env: ["BOX_TOKEN", "E2B_API_KEY", "PPIO_API_KEY"],
    words: ["e2b", "agent sandbox", "sandbox", "aliyun", "alibaba", "ppio", "派欧", "阿里云", "智能体沙箱", "极速版", "云端桌面", "云电脑", "cloud desktop", "cloud computer", "box"], mark: { icon: Monitor }, kind: "key",
    target: { patch: (value) => ({ box: { token: value } }), slot: "boxToken", verifiedOnSave: true,
      saved: (config) => flag(config.box),
      placeholder: "e2b_…", href: "https://console.aliyun.com/sandbox", shape: /^(?:e2b_|sk_)/ } },
  { id: "vps", section: "computers", labelKey: "keys.vps.ownServer", purposeKey: "keys.purpose.vps", name: "VPS", env: [],
    words: ["vps", "ssh", "server", "self-hosted", "computer", "docker"], mark: { icon: Server }, kind: "panel",
    status: (config) => ({ configured: config.vps?.configured === true }) },
  { id: "jev", section: "helpers", labelKey: "keys.label.jevDecider", purposeKey: "keys.purpose.jev", name: "Jev API", env: ["OMB_JEV_API_KEY", "OMB_CUSTOM_DECIDER_KEY"],
    words: ["jev", "typesafe", "decisions", "extraction", "helper", "rooms", "custom", "endpoint", "gateway", "system one", "判断", "小助手", "自定义"], mark: { icon: Zap }, kind: "panel",
    status: (config) => ({ configured: config.decider?.configured === true || config.helpers?.own.jev === true || config.helpers?.own.custom === true }) },
  { id: "imageAliyun", section: "helpers", labelKey: "keys.label.imageAliyun", purposeKey: "keys.purpose.imageAliyun", name: "阿里云百炼图片", env: ["OMB_ALIYUN_IMAGE_KEY"],
    words: ["aliyun", "alibaba", "dashscope", "wan", "wanx", "qwen-image", "百炼", "阿里云", "万相", "图片", "生图", "图像", "image", "images", "pictures", "avatar"], mark: { icon: Image }, kind: "panel",
    status: (config) => ({ configured: config.imageGen?.aliyunConfigured === true || config.imageGen?.aliyunSharedFromQwen === true }) },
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
