import { useEffect, useState } from "react";
import { API_PROVIDER_ORDER, type ApiProviderId } from "../../shared/api-providers";
import type { InstanceInfo } from "@/state/store";
import type { ConfigStatus } from "@/state/config-status";
import { sameFields, useStoreSelector } from "@/state/store-select";
import { forgetAppCopySwitches } from "@/state/engine-install";
import { t } from "@/lib/i18n";
import { InstanceProviderMark } from "./ProviderIcons";
import { Segmented, SettingsFoldRow, SettingsGroup, SettingsMark, SettingsRows, StatusDot } from "./SettingsPrimitives";
import { SettingsDialog } from "./settings/SettingsDialog";
import { RefreshEngines, engineReady } from "./EngineLibrary";
import { AccountsCard, accountGroupTitle, accountsReady, type AccountGroup } from "./EngineAccounts";
import { EngineRow, SUBSCRIPTION_DRIVERS, accountsAdvanced, groupedAccounts, isSubscriptionInstance, simpleStatus } from "./EnginesSettings";
import { ApiProviderSetup, apiProviderStatus, isApiProviderReady, isApiProviderSetUp } from "./ApiProviderSetup";
import { HiddenProviderRows, useHiddenProviders } from "./HiddenProviders";
import { ClaudeBedrockEndpoints } from "./ClaudeBedrock";

type Method = "code" | "api";

interface Vendor {
  key: string;
  title: string;
  mark: Pick<InstanceInfo, "driverKind" | "icon">;
  code?: { instance: InstanceInfo; group: AccountGroup | null; accounts: InstanceInfo[] };
  api?: ApiProviderId;
}

function codeReady(vendor: Vendor): boolean {
  if (!vendor.code) return false;
  return vendor.code.group ? accountsReady(vendor.code.accounts) : engineReady(vendor.code.instance);
}

function apiReady(vendor: Vendor, config: ConfigStatus | null | undefined): boolean {
  return vendor.api ? isApiProviderReady(vendor.api, config?.[vendor.api]) : false;
}

/** The row says whichever way in works: the subscription first, then the API key. */
function vendorStatus(vendor: Vendor, config: ConfigStatus | null | undefined): { tone: "success" | "warning" | null; text: string } {
  if (vendor.code && codeReady(vendor)) return simpleStatus(vendor.code.instance, true);
  const api = vendor.api ? apiProviderStatus(vendor.api, config?.[vendor.api]) : null;
  if (api?.ready) return api;
  if (vendor.code) {
    const status = simpleStatus(vendor.code.instance, false);
    if (status.tone === "warning") return status;
  }
  if (vendor.api && api && isApiProviderSetUp(vendor.api, config?.[vendor.api])) return api;
  return { tone: null, text: t("settings.ai.notSetUp") };
}

function CodeSetup({ code }: { code: NonNullable<Vendor["code"]> }) {
  return code.group
    ? <AccountsCard group={code.group} accounts={code.accounts} bare advanced={accountsAdvanced(code.group, code.accounts)} />
    : <EngineRow instance={code.instance} bare />;
}

/** One vendor's dialog: pick the way in (subscription or API key), then set it up. */
function VendorDialog({ vendor, config, apiInstance, onClose }: {
  vendor: Vendor;
  config: ConfigStatus | null | undefined;
  apiInstance: InstanceInfo | undefined;
  onClose: () => void;
}) {
  const [method, setMethod] = useState<Method>(() =>
    codeReady(vendor) ? "code" : apiReady(vendor, config) ? "api" : vendor.code ? "code" : "api");
  return (
    <SettingsDialog title={vendor.title} onClose={onClose}>
      <div data-vendor-dialog={vendor.key} className="flex flex-col gap-4">
        {vendor.code && vendor.api && (
          <Segmented
            value={method}
            onChange={setMethod}
            label={t("settings.ai.signInMethod")}
            options={[
              { value: "code", label: t("settings.ai.subscription") },
              { value: "api", label: t("settings.ai.api") },
            ]}
          />
        )}
        {method === "code" && vendor.code
          ? <CodeSetup code={vendor.code} />
          : vendor.api
            ? <ApiProviderSetup id={vendor.api} status={config?.[vendor.api]} instance={apiInstance} />
            : null}
      </div>
    </SettingsDialog>
  );
}

/** Settings → AI: one list of vendors, each opening a dialog with its sign-in methods. Qwen's subscription and its
 * API key share one row; the API-only vendors follow the subscription ones. */
export function AiProvidersPanel() {
  const state = useStoreSelector((s) => ({ instances: s.instances, config: s.config }), sameFields);
  useEffect(() => forgetAppCopySwitches, []);
  const [opened, setOpened] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const allHidden = useHiddenProviders();
  const hidden = allHidden.filter(
    (entry) =>
      (!entry.driverKind || SUBSCRIPTION_DRIVERS.has(entry.driverKind))
      && entry.instanceId !== "chatgpt"
      && !entry.instanceId.startsWith("chatgpt-"),
  );

  const listed = state.instances.filter((i) => isSubscriptionInstance(i) || i.claudeEndpoint !== undefined || i.claudeBedrock !== undefined);
  const { groups, groupOf, rows } = groupedAccounts(listed);
  const hasBedrock = listed.some((instance) => instance.claudeBedrock !== undefined);

  const vendors: Vendor[] = [];
  const merged = new Set<ApiProviderId>();
  for (const instance of rows) {
    const group = groupOf(instance);
    const api = instance.driverKind === "qwenAgent" ? "qwenApi" as const : undefined;
    if (api) merged.add(api);
    vendors.push({
      key: instance.instanceId,
      title: group ? accountGroupTitle(group) : instance.displayName,
      mark: instance,
      code: { instance, group, accounts: group ? groups.get(group)! : [instance] },
      api,
    });
  }
  for (const id of API_PROVIDER_ORDER) {
    if (merged.has(id)) continue;
    vendors.push({ key: id, title: t(`apiProviders.tab.${id}`), mark: { driverKind: id }, api: id });
  }

  const openVendor = vendors.find((vendor) => vendor.key === opened);
  const config = state.config;

  return (
    <SettingsGroup label={t("settings.ai.providers")} block="api-providers" actions={<RefreshEngines />}>
      <SettingsRows icons>
        {vendors.map((vendor) => {
          const status = vendorStatus(vendor, config);
          const ready = status.tone === "success";
          return (
            <div key={vendor.key} data-vendor-row={vendor.key} className="flex min-h-16 items-center gap-3 px-4 py-3">
              <SettingsMark><InstanceProviderMark instance={vendor.mark} size={18} subtle /></SettingsMark>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-[14px] leading-5 text-ink">{vendor.title}</span>
                <span className="truncate text-[13px] leading-[18px] text-ink-secondary"><StatusDot tone={status.tone} />{status.text}</span>
              </span>
              <button type="button" data-vendor-toggle={vendor.key} className="ui-button ml-3 shrink-0" onClick={() => setOpened(vendor.key)}>
                {t(ready ? "settings.simple.ai.manage" : "settings.simple.ai.setUp")}
              </button>
            </div>
          );
        })}
        {hidden.length > 0 && (
          <SettingsFoldRow id="ai-more" title={t("settings.ai.moreProviders")} value={String(hidden.length)} open={more} onToggle={() => setMore((open) => !open)}
            leading={<span aria-hidden="true" />}>
            <HiddenProviderRows hidden={hidden} />
          </SettingsFoldRow>
        )}
      </SettingsRows>
      {hasBedrock && <div className="px-4"><ClaudeBedrockEndpoints /></div>}
      {openVendor && (
        <VendorDialog
          vendor={openVendor}
          config={config}
          apiInstance={openVendor.api ? state.instances.find((item) => item.instanceId === openVendor.api) : undefined}
          onClose={() => setOpened(null)}
        />
      )}
    </SettingsGroup>
  );
}
