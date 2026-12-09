import type { LocaleKey } from "@/locales";
import { t } from "@/lib/i18n";

const DEFAULT_NAMES: Readonly<Record<string, { key: LocaleKey; english: string }>> = {
  claudeApi: { key: "engines.defaultName.claudeApi", english: "Claude (API key)" },
  deepseek: { key: "engines.defaultName.deepseek", english: "DeepSeek API" },
  qwenApi: { key: "engines.defaultName.qwenApi", english: "Qwen API" },
  openaiCompat: { key: "engines.defaultName.openaiCompat", english: "Custom API" },
};

export function engineDisplayName(instance: { instanceId: string; displayName: string }): string {
  const entry = Object.hasOwn(DEFAULT_NAMES, instance.instanceId) ? DEFAULT_NAMES[instance.instanceId] : undefined;
  return entry && instance.displayName === entry.english ? t(entry.key) : instance.displayName;
}
