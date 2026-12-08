import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import {
  ALIYUN_SANDBOX_REGIONS,
  CLOUD_SANDBOX_PROVIDERS,
  DEFAULT_ALIYUN_DESKTOP_TEMPLATE,
  DEFAULT_CUSTOM_E2B_DOMAIN,
  DEFAULT_E2B_DESKTOP_TEMPLATE,
  type CloudSandboxProvider,
} from "../../../shared/cloud-sandbox";
import { Select } from "../Select";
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

const PROVIDER_TITLE_KEYS: Record<CloudSandboxProvider, LocaleKey> = {
  aliyun: "keys.sandbox.providerTitle.aliyun",
  ppio: "keys.sandbox.providerTitle.ppio",
  custom: "keys.sandbox.providerTitle.custom",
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
        className="computer-tab-track grid w-full grid-cols-3 gap-0.5 rounded-[10px] bg-ink/[0.05] p-[3px]"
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
              title={t(PROVIDER_TITLE_KEYS[provider])}
              onClick={() => onChange({ ...draft, provider }, !configured)}
              className={cn(
                "computer-tab-item flex h-[30px] min-w-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-[7px] px-2 text-[12px] transition-[background-color,color,box-shadow] duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-50",
                active
                  ? "computer-tab-active bg-menu font-medium text-ink shadow-xs"
                  : "text-ink-secondary hover:text-ink",
              )}
            >
              <span className="truncate">{t(PROVIDER_LABEL_KEYS[provider])}</span>
            </button>
          );
        })}
      </div>

      {draft.provider === "aliyun" && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2 text-[12px]">
            <label htmlFor="cloud-sandbox-region" className="shrink-0 whitespace-nowrap text-ink-secondary">
              {t("keys.sandbox.regionLabel")}
            </label>
            <Select
              id="cloud-sandbox-region"
              data-sandbox-region=""
              variant="hairline"
              size="sm"
              value={draft.region}
              disabled={disabled}
              onChange={(event) => onChange({ ...draft, region: event.target.value }, true)}
              className="min-w-0 flex-1"
            >
              {ALIYUN_SANDBOX_REGIONS.map((region) => (
                <option key={region} value={region}>
                  {t(REGION_LABEL_KEYS[region])} · {region}
                </option>
              ))}
            </Select>
            <button
              type="button"
              aria-expanded={showAdvanced}
              onClick={() => setShowAdvanced((v) => !v)}
              className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-0.5 whitespace-nowrap rounded-md px-1.5 text-[12px] text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-2 focus-visible:outline-focus"
            >
              {showAdvanced ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />}
              <span>{t("keys.sandbox.advancedToggle")}</span>
            </button>
          </div>
          {showAdvanced && (
            <div className="flex items-center gap-2 text-[12px]">
              <label htmlFor="cloud-sandbox-template" className="shrink-0 whitespace-nowrap text-ink-secondary">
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
                onBlur={() => onChange(draft, true)}
                className={cn(
                  "h-8 min-w-0 flex-1 rounded-lg bg-app px-2 text-[13px] leading-5 text-ink placeholder:text-ink-tertiary focus:outline-none focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50",
                  FIELD_EDGE,
                )}
              />
            </div>
          )}
        </div>
      )}

      {draft.provider === "custom" && (
        <div className="@container/sandbox">
          <div className="grid grid-cols-1 gap-2 @min-[26rem]/sandbox:grid-cols-2">
            <label className="flex flex-col gap-1 text-[12px] text-ink-secondary">
              <span>{t("keys.sandbox.domainLabel")}</span>
              <input
                data-sandbox-domain
                type="text"
                value={draft.domain}
                disabled={disabled}
                placeholder={DEFAULT_CUSTOM_E2B_DOMAIN}
                onChange={(event) => onChange({ ...draft, domain: event.target.value }, false)}
                onBlur={() => onChange(draft, true)}
                className={cn(
                  "h-8 rounded-lg bg-app px-2 text-[13px] leading-5 text-ink placeholder:text-ink-tertiary focus:outline-none focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50",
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
                onBlur={() => onChange(draft, true)}
                className={cn(
                  "h-8 rounded-lg bg-app px-2 text-[13px] leading-5 text-ink placeholder:text-ink-tertiary focus:outline-none focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50",
                  FIELD_EDGE,
                )}
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
