import { useEffect, useState } from "react";
import { API_PROVIDER_ORDER, type ApiProviderId } from "../../shared/api-providers";
import { api, type InstanceInfo } from "@/state/store";
import type { ConfigStatus } from "@/state/config-status";
import { sameFields, useStoreSelector } from "@/state/store-select";
import {
  forgetAppCopySwitches,
  isEngineJobActive,
  syncEngineInstallJobs,
  useEngineInstallJobs,
  type EngineInstallJob,
} from "@/state/engine-install";
import { t } from "@/lib/i18n";
import { InstanceProviderMark } from "./ProviderIcons";
import { Segmented, SettingsFoldRow, SettingsGroup, SettingsMark, SettingsRows, StatusDot } from "./SettingsPrimitives";
import { SettingsDialog } from "./settings/SettingsDialog";
import { RefreshEngines } from "./EngineLibrary";
import { AccountsCard, accountGroupOf, accountGroupTitle, accountsReady, type AccountGroup } from "./EngineAccounts";
import { SUBSCRIPTION_DRIVERS, groupedAccounts, isSubscriptionInstance, simpleStatus } from "./EnginesSettings";
import { CliEnginePanel } from "./CliEnginePanel";
import { ApiProviderSetup, apiProviderStatus, isApiProviderReady, isApiProviderSetUp } from "./ApiProviderSetup";
import { HiddenProviderRows, useHiddenProviders } from "./HiddenProviders";
import { ClaudeBedrockEndpoints } from "./ClaudeBedrock";

type Method = "web" | "cli" | "api";

interface Vendor {
  key: string;
  title: string;
  mark: Pick<InstanceInfo, "driverKind" | "icon">;
  web?: { group: AccountGroup; accounts: InstanceInfo[] };
  cli?: { instance: InstanceInfo; accounts: InstanceInfo[] };
  api?: ApiProviderId;
}

function webReady(vendor: Vendor): boolean {
  return vendor.web ? accountsReady(vendor.web.accounts) : false;
}

function cliReady(vendor: Vendor): boolean {
  return vendor.cli ? accountsReady(vendor.cli.accounts) : false;
}

/** The row says whichever way in works: the subscription first, then the API key. */
function vendorStatus(vendor: Vendor, config: ConfigStatus | null | undefined): { tone: "success" | "warning" | null; text: string } {
  if (webReady(vendor)) return simpleStatus(vendor.web!.accounts[0]!, true);
  if (cliReady(vendor)) return simpleStatus(vendor.cli!.instance, true);
  const api = vendor.api ? apiProviderStatus(vendor.api, config?.[vendor.api]) : null;
  if (api?.ready) return api;
  const primary = vendor.web?.accounts[0] ?? vendor.cli?.instance;
  if (primary) {
    const status = simpleStatus(primary, false);
    if (status.tone === "warning") return status;
  }
  if (vendor.api && api && isApiProviderSetUp(vendor.api, config?.[vendor.api])) return api;
  return { tone: null, text: t("settings.ai.notSetUp") };
}

function methodsOf(vendor: Vendor): Method[] {
  return [
    ...(vendor.web ? ["web" as const] : []),
    ...(vendor.cli ? ["cli" as const] : []),
    ...(vendor.api ? ["api" as const] : []),
  ];
}

function vendorActiveJob(vendor: Vendor, jobs: Readonly<Record<string, EngineInstallJob>>): EngineInstallJob | undefined {
  const candidates = [
    ...(vendor.cli ? [vendor.cli.instance, ...vendor.cli.accounts] : []),
    ...(vendor.web ? vendor.web.accounts : []),
  ];
  for (const candidate of candidates) {
    const job = jobs[candidate.instanceId];
    if (isEngineJobActive(job)) return job;
  }
  return undefined;
}

function defaultMethod(vendor: Vendor, config: ConfigStatus | null | undefined, jobs: Readonly<Record<string, EngineInstallJob>>): Method {
  if (vendor.cli && isEngineJobActive(jobs[vendor.cli.instance.instanceId])) return "cli";
  if (webReady(vendor)) return "web";
  if (cliReady(vendor)) return "cli";
  if (vendor.api && isApiProviderReady(vendor.api, config?.[vendor.api])) return "api";
  return methodsOf(vendor)[0]!;
}

/** One vendor's dialog: a tab per way in (web sign-in, CLI, API key), then just the action for the picked way. */
function VendorDialog({ vendor, config, apiInstance, jobs, onClose }: {
  vendor: Vendor;
  config: ConfigStatus | null | undefined;
  apiInstance: InstanceInfo | undefined;
  jobs: Readonly<Record<string, EngineInstallJob>>;
  onClose: () => void;
}) {
  const methods = methodsOf(vendor);
  const [picked, setPicked] = useState<Method>(() => defaultMethod(vendor, config, jobs));
  const method = methods.includes(picked) ? picked : methods[0]!;
  return (
    <SettingsDialog title={vendor.title} onClose={onClose}>
      <div data-vendor-dialog={vendor.key} className="flex flex-col gap-4">
        <Segmented
          value={method}
          onChange={setPicked}
          label={t("settings.ai.signInMethod")}
          options={methods.map((item) => ({
            value: item,
            label: t(item === "web" ? "settings.ai.web" : item === "cli" ? "settings.ai.cli" : "settings.ai.api"),
          }))}
        />
        {method === "web" && vendor.web
          ? <AccountsCard group={vendor.web.group} accounts={vendor.web.accounts} bare simple />
          : method === "cli" && vendor.cli
            ? <CliEnginePanel instance={vendor.cli.instance} />
            : method === "api" && vendor.api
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
  const jobs = useEngineInstallJobs();
  useEffect(() => {
    void syncEngineInstallJobs(api);
    return forgetAppCopySwitches;
  }, []);
  const [opened, setOpened] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const allHidden = useHiddenProviders();
  const hidden = allHidden.filter((entry) => !entry.driverKind || SUBSCRIPTION_DRIVERS.has(entry.driverKind));

  const listed = state.instances.filter((i) => isSubscriptionInstance(i) || accountGroupOf(i) !== null || i.claudeEndpoint !== undefined || i.claudeBedrock !== undefined);
  const { groups, groupOf, rows } = groupedAccounts(listed);
  const hasBedrock = listed.some((instance) => instance.claudeBedrock !== undefined);

  const vendors: Vendor[] = [];
  const byKey = new Map<string, Vendor>();
  const merged = new Set<ApiProviderId>();
  const vendorFor = (key: string, instance: InstanceInfo, title: string): Vendor => {
    const existing = byKey.get(key);
    if (existing) return existing;
    const vendor: Vendor = { key, title, mark: instance };
    byKey.set(key, vendor);
    vendors.push(vendor);
    return vendor;
  };
  for (const instance of rows) {
    const group = groupOf(instance);
    const accounts = group ? groups.get(group)! : [instance];
    // Codex is ChatGPT's CLI: even uninstalled it joins that vendor instead of getting a row of its own.
    const codexCli = instance.driverKind === "codex" && !instance.readOnly && instance.access !== "custom" && !instance.codexEndpoint;
    if (group === "chatgpt" || codexCli) {
      const vendor = vendorFor("chatgpt", accounts[0]!, accountGroupTitle("chatgpt"));
      const web = accounts.filter((item) => item.snapshot.chatgptPlan === true || item.authentication?.method === "browser-pkce");
      const cli = accounts.filter((item) => !web.includes(item));
      vendor.web = { group: "chatgpt", accounts: [...(vendor.web?.accounts ?? []), ...web] };
      if (cli.length) vendor.cli = { instance: vendor.cli?.instance ?? cli[0]!, accounts: [...(vendor.cli?.accounts ?? []), ...cli] };
      continue;
    }
    if (instance.driverKind === "qwenAgent") {
      merged.add("qwenApi");
      const vendor = vendorFor(instance.instanceId, instance, instance.displayName);
      vendor.api = "qwenApi";
      vendor.cli = { instance, accounts };
      continue;
    }
    if (group === "claude") {
      // A key or a custom endpoint is Claude Code itself, not the browser sign-in.
      const vendor = vendorFor(instance.instanceId, instance, accountGroupTitle(group));
      const cli = accounts.filter((item) => item.snapshot.account?.method === "api-key");
      const web = accounts.filter((item) => !cli.includes(item));
      if (web.length) vendor.web = { group, accounts: web };
      if (cli.length) vendor.cli = { instance: cli[0]!, accounts: cli };
      continue;
    }
    const vendor = vendorFor(instance.instanceId, instance, group ? accountGroupTitle(group) : instance.displayName);
    if (group) vendor.web = { group, accounts };
    else vendor.cli = { instance, accounts };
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
          const activeJob = vendorActiveJob(vendor, jobs);
          const status = vendorStatus(vendor, config);
          const ready = status.tone === "success";
          const jobText = activeJob
            ? activeJob.operation === "uninstall"
              ? t("cliPanel.rowUninstalling")
              : t("cliPanel.rowInstalling", { percent: Math.max(0, Math.min(100, Math.round(activeJob.percent))) })
            : null;
          return (
            <div key={vendor.key} data-vendor-row={vendor.key} className="flex min-h-16 items-center gap-3 px-4 py-3">
              <SettingsMark><InstanceProviderMark instance={vendor.mark} size={18} subtle /></SettingsMark>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-[14px] leading-5 text-ink">{vendor.title}</span>
                {activeJob && jobText ? (
                  <span data-vendor-progress={vendor.key} className="flex flex-col gap-1">
                    <span className="truncate text-[13px] leading-[18px] tabular-nums text-ink-secondary">{jobText}</span>
                    <span className="h-0.5 w-32 overflow-hidden rounded-full bg-ink/[0.08]">
                      <span
                        className="block h-full rounded-full bg-ink transition-[width] duration-300 ease-out motion-reduce:transition-none"
                        style={{ width: `${Math.max(6, Math.min(100, Math.round(activeJob.percent)))}%` }}
                      />
                    </span>
                  </span>
                ) : (
                  <span className="truncate text-[13px] leading-[18px] text-ink-secondary"><StatusDot tone={status.tone} />{status.text}</span>
                )}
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
          jobs={jobs}
          onClose={() => setOpened(null)}
        />
      )}
    </SettingsGroup>
  );
}
