import { useState } from "react";
import { api, type ConfigStatus } from "@/state/store";
import { t } from "@/lib/i18n";
import { IMAGE_MAX_PER_TURN_DEFAULT } from "../../shared/image-generation";
import { LearnMore, SettingRow, SettingsGroup, SettingsRows, StatusDot } from "./SettingsPrimitives";
import { Select } from "./Select";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";

export function ImageGenerationSettings() {
  const state = useStoreSelector((s) => ({ config: s.config }), sameFields), dispatch = useStoreDispatch();
  const status = state.config?.imageGen;
  const ready = status?.aliyunConfigured === true || status?.aliyunSharedFromQwen === true || status?.ready === true;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);

  const save = async (patch: object) => {
    setSaving(true);
    setError(null);
    try {
      const next: ConfigStatus = await api("/api/config", { method: "PUT", body: JSON.stringify(patch) });
      dispatch({ type: "configStatus", config: next });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingsGroup label={t("settings.ai.images")} block="images"
      description={<>{t("imageGen.introShort")}{" "}<LearnMore onClick={() => setMore((open) => !open)} /></>}
      footnote={<span role="status" data-testid="image-gen-status" className="inline-flex items-center">
        {ready ? <StatusDot tone="success" /> : <span aria-hidden="true" className="mr-1.5 inline-block size-1.5 rounded-full bg-ink/20" />}
        {ready ? t("imageGen.status.ready", { provider: t("keys.imageAliyun.providerName") }) : t("imageGen.status.notReady")}
      </span>}>
      {more && <p data-image-gen-more="" className="px-4 text-[12px] leading-4 text-ink-secondary">{t("imageGen.intro")}</p>}
      <SettingsRows selectWidth={200}>
        <SettingRow title={t("imageGen.maxPerTurn.label")} subtitle={t("imageGen.maxPerTurn.help")} message={error ? <span role="alert" className="text-danger">{error}</span> : undefined}>
          <Select
            data-testid="image-gen-max"
            value={String(status?.maxPerTurn ?? IMAGE_MAX_PER_TURN_DEFAULT)}
            onChange={(event) => void save({ imageGen: { maxPerTurn: Number(event.target.value) } })}
            disabled={saving || !state.config}
            aria-label={t("imageGen.maxPerTurn.label")}
          >
            {Array.from({ length: 10 }, (_, index) => index + 1).map((count) => <option key={count} value={count}>{count}</option>)}
          </Select>
        </SettingRow>
      </SettingsRows>
    </SettingsGroup>
  );
}
