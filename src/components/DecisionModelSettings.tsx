// Security: the key is write-only; the server reports configured-or-not, never the value.
import { useState } from "react";
import { api, type ConfigStatus } from "@/state/store";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { LearnMore, SettingRow, SettingsGroup, SettingsRows, Switch } from "./SettingsPrimitives";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";

const FAILURES: Record<string, LocaleKey> = {
  rejected: "decider.error.rejected",
  unreachable: "decider.error.unreachable",
  timeout: "decider.error.timeout",
  rate_limited: "decider.error.rateLimited",
  overloaded: "decider.error.overloaded",
  malformed: "decider.error.malformed",
  no_key: "decider.error.noKey",
  misconfigured: "decider.error.misconfigured",
};

const CUSTOM_FAILURES: Record<string, LocaleKey> = {
  ...FAILURES,
  rejected: "decider.custom.error.rejected",
  unreachable: "decider.custom.error.unreachable",
  timeout: "decider.custom.error.timeout",
  rate_limited: "decider.custom.error.rateLimited",
  overloaded: "decider.custom.error.overloaded",
  malformed: "decider.custom.error.malformed",
  misconfigured: "decider.custom.error.misconfigured",
};

const BY: Record<"jev" | "workersai" | "openrouter" | "custom" | "gemini", LocaleKey> = {
  jev: "decider.status.byJev", workersai: "decider.status.byWorkersAi", openrouter: "decider.status.byOpenRouter", custom: "decider.status.byCustom",
  gemini: "decider.status.byGemini",
};

export function helpersStatusLine(config: ConfigStatus | null): string {
  const decider = config?.decider;
  const extraction = config?.helpers?.extraction;
  const decisions = !decider?.configured ? t("decider.status.notSetUp") : t(BY[decider.provider] ?? BY.jev);
  const reading = !extraction?.provider ? t("decider.status.notSetUp") : t(BY[extraction.provider]);
  return t("decider.status.line", { decisions, extraction: reading });
}

/** A fixed sentence per failure: the vendor's own body never reaches the UI. */
export function deciderFailureText(result: { reason: string; status?: number }, _included = false, provider: "jev" | "custom" = "jev"): string {
  if (provider === "custom") {
    if (result.reason === "http_error") return t("decider.custom.error.http", { status: String(result.status ?? "?") });
    const key = CUSTOM_FAILURES[result.reason];
    return key ? t(key) : t("decider.error.other");
  }
  if (result.reason === "http_error") return t("decider.error.http", { status: String(result.status ?? "?") });
  const key = FAILURES[result.reason];
  return key ? t(key) : t("decider.error.other");
}

export function DecisionModelSettings() {
  const state = useStoreSelector((s) => ({ config: s.config }), sameFields), dispatch = useStoreDispatch();
  const decider = state.config?.decider;
  const custom = decider?.provider === "custom";
  const configured = decider?.configured ?? false;
  const enabled = decider?.enabled ?? false;
  const roomRouting = decider?.jobs.roomRouting ?? true;
  const browserSelect = decider?.jobs.browserSelect ?? true;
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);

  const patch = async (decision: Record<string, unknown>) => {
    if (switching) return;
    setSwitching(true);
    setError(null);
    try {
      dispatch({ type: "configStatus", config: await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ decider: decision }) }) });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSwitching(false);
    }
  };

  const masterKey: LocaleKey = custom ? "decider.custom.master" : "decider.master";
  const needsKey: LocaleKey = custom ? "decider.custom.masterNeedsKey" : "decider.masterNeedsKey";

  return (
    <>
      <SettingsGroup label={t("settings.ai.routing")} block="routing"
        description={<>{t("decider.introShort")}{" "}<LearnMore onClick={() => setMore(!more)} /></>}>
        {more && <p data-decider-more="" className="px-4 text-[12px] leading-4 text-ink-secondary">{t("decider.intro")}</p>}
        <SettingsRows>
          <SettingRow
            title={t(masterKey)}
            subtitle={<span role="status" data-testid="helpers-status">{helpersStatusLine(state.config)}</span>}
            message={error ? <span role="alert" className="text-danger">{error}</span> : configured ? undefined : t(needsKey)}
          >
            <Switch
              data-testid="decider-master"
              aria-label={t(masterKey)}
              checked={enabled}
              disabled={!configured || switching || !state.config}
              onClick={() => void patch({ enabled: !enabled })}
              className="cursor-pointer"
            />
          </SettingRow>
        </SettingsRows>
      </SettingsGroup>

      <SettingsGroup label={t("decider.jobs.title")} block="routing-jobs">
        <SettingsRows>
          <SettingRow title={t("decider.jobs.roomRouting")} subtitle={t("decider.jobs.roomRoutingDetail")}>
            <Switch
              data-testid="decider-job-roomRouting"
              aria-label={t("decider.jobs.roomRouting")}
              checked={enabled && roomRouting}
              disabled={!enabled || switching}
              onClick={() => void patch({ jobs: { roomRouting: !roomRouting } })}
              className="cursor-pointer"
            />
          </SettingRow>
          <SettingRow title={t("decider.jobs.browserSelect")} subtitle={t("decider.jobs.browserSelectDetail")}>
            <Switch
              data-testid="decider-job-browserSelect"
              aria-label={t("decider.jobs.browserSelect")}
              checked={enabled && browserSelect}
              disabled={!enabled || switching}
              onClick={() => void patch({ jobs: { browserSelect: !browserSelect } })}
              className="cursor-pointer"
            />
          </SettingRow>
        </SettingsRows>
      </SettingsGroup>
    </>
  );
}
