import { useEffect, useId, useState } from "react";
import { ExternalLink, TriangleAlert } from "lucide-react";
import { api, type ConfigStatus } from "@/state/store";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { t } from "@/lib/i18n";
import { DEFAULT_ALIYUN_SANDBOX_REGION, cloudSandboxConsoleUrl, normalizeCloudSandboxProvider } from "../../../shared/cloud-sandbox";
import { CloudSandboxProviderBar, cloudSandboxProviderMismatch, type CloudSandboxDraft } from "./CloudSandboxSetup";
import { KeyInput, PanelActions, errorText, keyChanged, useSavedKey } from "./HelperPanels";
import { cleanKey, desktopStore, looksLikeKey } from "./key-save";

export function BoxPanel() {
  const { config } = useStoreSelector((s) => ({ config: s.config }), sameFields);
  const dispatch = useStoreDispatch();
  const saved = config?.box ?? { configured: false };
  const server: CloudSandboxDraft = {
    provider: normalizeCloudSandboxProvider(config?.box?.provider),
    region: config?.box?.region || DEFAULT_ALIYUN_SANDBOX_REGION,
    domain: config?.box?.domain || "",
    template: config?.box?.template || "",
  };

  const [savedKey, setSavedKey] = useSavedKey("box", saved.configured);
  const [draft, setDraft] = useState(server);
  const serverSig = `${server.provider}|${server.region}|${server.domain}|${server.template}`;
  const [syncedSig, setSyncedSig] = useState(serverSig);
  if (syncedSig !== serverSig) {
    setSyncedSig(serverSig);
    setDraft(server);
  }

  const [keyDraft, setKeyDraft] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [busy, setBusy] = useState<"saving" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const keyFieldId = useId();

  useEffect(() => { if (savedKey !== null) setKeyDraft((prev) => (prev === "" ? savedKey : prev)); }, [savedKey]);

  const key = cleanKey(keyDraft);
  const metaChanged = draft.provider !== server.provider
    || draft.region !== server.region
    || draft.domain.trim() !== server.domain.trim()
    || draft.template.trim() !== server.template.trim();
  const changed = keyChanged(keyDraft, savedKey);
  const mismatch = cloudSandboxProviderMismatch(draft.provider, keyDraft);
  const canSave = (metaChanged || changed) && (saved.configured || Boolean(key));

  const save = async () => {
    if (busy || !canSave) return;
    if (key && !looksLikeKey(key)) {
      setError(t("keys.notAKey"));
      return;
    }
    setBusy("saving");
    setError(null);
    try {
      const meta = { provider: draft.provider, region: draft.region, domain: draft.domain.trim(), template: draft.template.trim() };
      const store = desktopStore("boxToken");
      let next: ConfigStatus;
      if (store && changed) {
        if (metaChanged) await api("/api/config", { method: "PUT", body: JSON.stringify({ box: meta }) });
        next = await store(key);
      } else {
        const patch: Record<string, unknown> = {};
        if (metaChanged) Object.assign(patch, meta);
        if (changed) patch.token = key;
        next = await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ box: patch }) });
      }
      dispatch({ type: "configStatus", config: next });
      if (changed) setSavedKey(key);
      setKeyDraft(key);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div data-box-panel className="flex flex-col gap-3">
      <CloudSandboxProviderBar
        draft={draft}
        configured={saved.configured}
        disabled={busy !== null}
        onChange={(next) => { setDraft(next); setError(null); }}
      />

      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={keyFieldId} className="text-[12px] font-medium leading-4 text-ink-secondary">
            {t("apiProviders.apiKey")}
          </label>
          <a
            href={cloudSandboxConsoleUrl(draft.provider, draft.region)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-[12px] leading-4 text-accent-text hover:underline"
          >
            {t("keys.row.getKey")}
            <ExternalLink size={11} aria-hidden="true" />
          </a>
        </div>
        <KeyInput
          id={keyFieldId}
          value={keyDraft}
          saved={saved}
          savedKey={savedKey}
          shown={showKey}
          onToggleShown={() => setShowKey((value) => !value)}
          onChange={(value) => { setKeyDraft(value); setError(null); }}
          onEnter={() => void save()}
          disabled={busy !== null}
          label={t("apiProviders.apiKey")}
        />
      </div>

      {mismatch && (
        <div data-box-mismatch className="flex flex-wrap items-center gap-2 text-[12px] leading-4 text-warning">
          <span className="inline-flex items-center gap-1.5">
            <TriangleAlert size={13} aria-hidden="true" className="shrink-0" />
            <span>{t(mismatch === "ppio" ? "keys.sandbox.mismatchToPpio" : "keys.sandbox.mismatchToAliyun")}</span>
          </span>
          <button
            type="button"
            onClick={() => setDraft({ ...draft, provider: mismatch })}
            className="cursor-pointer rounded-full bg-inset px-2 py-0.5 text-[11.5px] font-medium text-ink hover:bg-raised-hover"
          >
            {t(mismatch === "ppio" ? "keys.sandbox.switchToPpio" : "keys.sandbox.switchToAliyun")}
          </button>
        </div>
      )}

      <PanelActions notice={null} error={error} busy={busy} saveDisabled={!canSave} onSave={() => void save()} />
    </div>
  );
}