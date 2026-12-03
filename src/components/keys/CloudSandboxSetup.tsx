import { useState } from "react";
import { ChevronDown, ChevronRight, ExternalLink, ShieldCheck, Sparkles } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import {
  ALIYUN_SANDBOX_REGIONS,
  CLOUD_SANDBOX_PROVIDERS,
  cloudSandboxConsoleUrl,
  DEFAULT_ALIYUN_DESKTOP_TEMPLATE,
  DEFAULT_CUSTOM_E2B_DOMAIN,
  DEFAULT_E2B_DESKTOP_TEMPLATE,
  type CloudSandboxProvider,
} from "../../../shared/cloud-sandbox";
import { FIELD_EDGE } from "../SettingsPrimitives";

export interface CloudSandboxDraft {
  provider: CloudSandboxProvider;
  region: string;
  domain: string;
  template: string;
}

const REGION_LABEL_KEYS: Record<(typeof ALIYUN_SANDBOX_REGIONS)[number], LocaleKey> = {
  "cn-beijing": "keys.sandbox.region.cn-beijing",
  "cn-shanghai": "keys.sandbox.region.cn-shanghai",
  "cn-hangzhou": "keys.sandbox.region.cn-hangzhou",
  "cn-shenzhen": "keys.sandbox.region.cn-shenzhen",
  "cn-hongkong": "keys.sandbox.region.cn-hongkong",
  "ap-southeast-1": "keys.sandbox.region.ap-southeast-1",
};

const PROVIDER_LABEL_KEYS: Record<CloudSandboxProvider, LocaleKey> = {
  aliyun: "keys.sandbox.provider.aliyun",
  ppio: "keys.sandbox.provider.ppio",
  custom: "keys.sandbox.provider.custom",
};

export function cloudSandboxKeyPlaceholder(provider: CloudSandboxProvider): string {
  return provider === "ppio" ? "sk_…" : "e2b_…";
}

export function cloudSandboxProviderMismatch(provider: CloudSandboxProvider, key: string): CloudSandboxProvider | null {
  const trimmed = key.trim();
  if (!trimmed) return null;
  if (provider === "aliyun" && trimmed.startsWith("sk_")) return "ppio";
  if (provider === "ppio" && trimmed.startsWith("e2b_")) return "aliyun";
  return null;
}

export function CloudSandboxProviderBar({
  draft,
  configured,
  disabled,
  onChange,
}: {
  draft: CloudSandboxDraft;
  configured: boolean;
  disabled: boolean;
  onChange: (next: CloudSandboxDraft, commitNow: boolean) => void;
}) {
  const [showAdvanced, setShowAdvanced] = useState(Boolean(draft.template.trim()));

  return (
    <div data-cloud-sandbox-config className="flex flex-col gap-2">
      <div
        role="tablist"
        aria-label={t("keys.sandbox.providerAria")}
        className="inline-flex w-full flex-wrap gap-1 rounded-xl bg-inset/80 p-1"
      >
        {CLOUD_SANDBOX_PROVIDERS.map((provider) => {
          const active = draft.provider === provider;
          return (
            <button
              key={provider}
              type="button"
              role="tab"
              aria-selected={active}
              data-sandbox-provider={provider}
              disabled={disabled}
              onClick={() => onChange({ ...draft, provider }, !configured)}
              className={cn(
                "flex-1 cursor-pointer rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition-all disabled:opacity-50",
                active
                  ? "bg-card text-ink shadow-xs"
                  : "text-ink-secondary hover:text-ink",
              )}
            >
              <span>{t(PROVIDER_LABEL_KEYS[provider])}</span>
            </button>
          );
        })}
      </div>

      {draft.provider === "aliyun" && (
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            <label htmlFor="cloud-sandbox-region" className="shrink-0 text-ink-secondary">
              {t("keys.sandbox.regionLabel")}
            </label>
            <select
              id="cloud-sandbox-region"
              data-sandbox-region
              value={draft.region}
              disabled={disabled}
              onChange={(event) => onChange({ ...draft, region: event.target.value }, !configured)}
              className={cn(
                "h-8 min-w-[11rem] flex-1 rounded-lg bg-app px-2 text-[12.5px] text-ink focus:outline-none focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50",
                FIELD_EDGE,
              )}
            >
              {ALIYUN_SANDBOX_REGIONS.map((region) => (
                <option key={region} value={region}>
                  {t(REGION_LABEL_KEYS[region])} ({region})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="inline-flex cursor-pointer items-center gap-0.5 text-[12px] text-ink-secondary hover:text-ink"
            >
              {showAdvanced ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />}
              {t("keys.sandbox.advancedToggle")}
            </button>
          </div>
          {showAdvanced && (
            <div className="flex flex-wrap items-center gap-2 text-[12px]">
              <label htmlFor="cloud-sandbox-template" className="shrink-0 text-ink-secondary">
                {t("keys.sandbox.templateLabel")}
              </label>
              <input
                id="cloud-sandbox-template"
                data-sandbox-template
                type="text"
                value={draft.template}
                disabled={disabled}
                placeholder={t("keys.sandbox.aliyunTemplatePlaceholder", { name: DEFAULT_ALIYUN_DESKTOP_TEMPLATE })}
                onChange={(event) => onChange({ ...draft, template: event.target.value }, false)}
                onBlur={() => { if (!configured) onChange(draft, true); }}
                className={cn(
                  "h-8 min-w-[12rem] flex-1 rounded-lg bg-app px-2 text-[12.5px] text-ink placeholder:text-ink-tertiary focus:outline-none focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50",
                  FIELD_EDGE,
                )}
              />
            </div>
          )}
        </div>
      )}

      {draft.provider === "ppio" && (
        <div className="flex items-center gap-1.5 rounded-lg bg-inset/60 px-2.5 py-1.5 text-[12px] text-ink-secondary">
          <Sparkles size={13} aria-hidden="true" className="shrink-0 text-success" />
          <span>{t("keys.sandbox.ppioReadyNote")}</span>
        </div>
      )}

      {draft.provider === "custom" && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-[12px] text-ink-secondary">
            <span>{t("keys.sandbox.domainLabel")}</span>
            <input
              data-sandbox-domain
              type="text"
              value={draft.domain}
              disabled={disabled}
              placeholder={DEFAULT_CUSTOM_E2B_DOMAIN}
              onChange={(event) => onChange({ ...draft, domain: event.target.value }, false)}
              onBlur={() => { if (!configured) onChange(draft, true); }}
              className={cn(
                "h-8 rounded-lg bg-app px-2 text-[12.5px] text-ink placeholder:text-ink-tertiary focus:outline-none focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50",
                FIELD_EDGE,
              )}
            />
          </label>
          <label className="flex flex-col gap-1 text-[12px] text-ink-secondary">
            <span>{t("keys.sandbox.templateLabel")}</span>
            <input
              data-sandbox-template
              type="text"
              value={draft.template}
              disabled={disabled}
              placeholder={DEFAULT_E2B_DESKTOP_TEMPLATE}
              onChange={(event) => onChange({ ...draft, template: event.target.value }, false)}
              onBlur={() => { if (!configured) onChange(draft, true); }}
              className={cn(
                "h-8 rounded-lg bg-app px-2 text-[12.5px] text-ink placeholder:text-ink-tertiary focus:outline-none focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50",
                FIELD_EDGE,
              )}
            />
          </label>
        </div>
      )}
    </div>
  );
}

export function CloudSandboxGuide({ provider, region }: { provider: CloudSandboxProvider; region?: string }) {
  const href = cloudSandboxConsoleUrl(provider, region);
  const steps: Array<{ title: string; body: string }> = provider === "aliyun"
    ? [
      { title: t("keys.sandbox.guide.aliyun.step1Title"), body: t("keys.sandbox.guide.aliyun.step1Body") },
      { title: t("keys.sandbox.guide.aliyun.step2Title"), body: t("keys.sandbox.guide.aliyun.step2Body") },
      { title: t("keys.sandbox.guide.aliyun.step3Title"), body: t("keys.sandbox.guide.aliyun.step3Body") },
    ]
    : provider === "ppio"
      ? [
        { title: t("keys.sandbox.guide.ppio.step1Title"), body: t("keys.sandbox.guide.ppio.step1Body") },
        { title: t("keys.sandbox.guide.ppio.step2Title"), body: t("keys.sandbox.guide.ppio.step2Body") },
        { title: t("keys.sandbox.guide.ppio.step3Title"), body: t("keys.sandbox.guide.ppio.step3Body") },
      ]
      : [
        { title: t("keys.sandbox.guide.custom.step1Title"), body: t("keys.sandbox.guide.custom.step1Body") },
        { title: t("keys.sandbox.guide.custom.step2Title"), body: t("keys.sandbox.guide.custom.step2Body") },
      ];

  const openLabel = provider === "aliyun"
    ? t("keys.sandbox.guide.aliyun.openConsole")
    : provider === "ppio"
      ? t("keys.sandbox.guide.ppio.openConsole")
      : t("keys.sandbox.guide.custom.openConsole");

  const costNote = provider === "aliyun"
    ? t("keys.sandbox.guide.aliyun.costNote")
    : provider === "ppio"
      ? t("keys.sandbox.guide.ppio.costNote")
      : t("keys.sandbox.guide.custom.costNote");

  return (
    <div
      data-cloud-sandbox-guide={provider}
      className="mt-1 flex flex-col gap-3 rounded-xl bg-inset/75 p-3.5 text-[12px] leading-5 text-ink-secondary"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[13px] font-medium text-ink">{t("keys.sandbox.guide.title")}</span>
          <span className="rounded-full bg-card px-2 py-0.5 text-[11px] text-ink-secondary">
            {provider === "custom" ? t("keys.sandbox.guide.badgeCustom") : t("keys.sandbox.guide.badge")}
          </span>
        </div>
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 rounded-full bg-ink px-3 py-1 text-[12px] font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus/60"
        >
          {openLabel}
          <ExternalLink size={12} aria-hidden="true" />
        </a>
      </div>

      <ol className="flex flex-col gap-2">
        {steps.map((step, index) => (
          <li key={step.title} className="flex items-start gap-2.5">
            <span
              aria-hidden="true"
              className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-card text-[11px] font-semibold text-ink shadow-xs"
            >
              {index + 1}
            </span>
            <div className="min-w-0 flex-1">
              <div className="font-medium text-ink">{step.title}</div>
              <div className="text-ink-secondary">{step.body}</div>
            </div>
          </li>
        ))}
      </ol>

      <div className="flex items-start gap-2 rounded-lg bg-card/80 px-2.5 py-2 text-[11.5px] leading-[18px] text-ink-secondary">
        <ShieldCheck size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-success" />
        <span>{costNote}</span>
      </div>
    </div>
  );
}
