import { useEffect, useState } from "react";
import type { LocaleKey } from "@/locales";
import { t } from "@/lib/i18n";
import { useFeature, type Feature } from "@/lib/use-feature";
import { api, type ConfigStatus } from "@/state/store";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { SettingRow, SettingsGroup, SettingsRows, Switch } from "../../SettingsPrimitives";

const COPY: Record<Feature, LocaleKey> = {
  skillBurger: "settings.features.skillBurger",
  threadTabs: "settings.features.threadTabs",
  suggestedReplies: "settings.features.suggestedReplies",
};

/** One switch kept in this place's config.json; shown once its server says it knows the switch. */
function FeatureRow({ name }: { name: Feature }) {
  const on = useFeature(name);
  const known = useStoreSelector((state) => typeof state.config?.features?.[name] === "boolean");
  const dispatch = useStoreDispatch();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  if (!known) return null;
  const save = async (next: boolean) => {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const config: ConfigStatus = await api("/api/config", { method: "PATCH", body: JSON.stringify({ features: { [name]: next } }) });
      dispatch({ type: "configStatus", config });
    } catch {
      setError(t("settings.features.error"));
    } finally {
      setSaving(false);
    }
  };
  const title = t(COPY[name]);
  return (
    <SettingRow title={title} message={error ? <p role="alert" className="text-danger">{error}</p> : null}>
      <Switch data-feature-switch={name} checked={on} aria-label={title} disabled={saving} onClick={() => void save(!on)}
        className="disabled:cursor-wait disabled:opacity-50" />
    </SettingRow>
  );
}

/** While a Mac sleeps no schedule runs: the shell can hold it awake the hour before one is due, plugged in only. */
function RoutineWakeRow() {
  const bridge = typeof window !== "undefined" ? window.ogb?.routines : undefined;
  const [state, setState] = useState<DesktopRoutineWake | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!bridge) return;
    let cancelled = false;
    const load = () => bridge.wakeState().then((next) => { if (!cancelled) setState(next); }).catch(() => {});
    void load();
    const timer = window.setInterval(load, 30_000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [bridge]);
  if (!bridge || !state) return null;
  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      setState(await bridge.keepAwake(!state.keepAwake));
    } catch {
      setError(t("settings.features.error"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <SettingRow
      title={t("automations.wake")}
      subtitle={state.keepAwake && state.onBattery ? t("automations.wakeBattery") : undefined}
      message={error ? <p role="alert" className="text-danger">{error}</p> : null}
    >
      <Switch
        data-feature-switch="keepAwake"
        checked={state.keepAwake}
        disabled={busy}
        aria-label={t("automations.wake")}
        onClick={() => void toggle()}
        className="disabled:cursor-wait disabled:opacity-50"
      />
    </SettingRow>
  );
}

/** On this computer: one switch makes it an always-on home, so the bots keep running while it is closed or away. */
function AutoStartRow() {
  const bridge = typeof window !== "undefined" ? window.ogb?.alwaysOnHome : undefined;
  const [home, setHome] = useState<AlwaysOnHomeState | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!bridge) return;
    let cancelled = false;
    void bridge.state().then((next) => { if (!cancelled) setHome(next); }).catch(() => {});
    return () => { cancelled = true; };
  }, [bridge]);
  if (!bridge || !home) return null;
  const title = t("alwaysOn.title");
  const set = (on: boolean) => {
    setBusy(true);
    setFailed(false);
    void bridge.set(on).then(setHome, () => setFailed(true)).finally(() => setBusy(false));
  };
  return (
    <SettingRow title={title} message={failed ? <span role="alert" className="text-danger">{t("alwaysOn.failed")}</span> : undefined}>
      <Switch data-feature-switch="autoStart" checked={home.on} disabled={busy} aria-label={title} onClick={() => set(!home.on)}
        className="disabled:cursor-wait disabled:opacity-50" />
    </SettingRow>
  );
}

export function FeaturesPage() {
  return (
    <SettingsGroup block="features">
      <SettingsRows>
        <FeatureRow name="skillBurger" />
        <FeatureRow name="threadTabs" />
        <FeatureRow name="suggestedReplies" />
        <RoutineWakeRow />
        <AutoStartRow />
      </SettingsRows>
    </SettingsGroup>
  );
}
