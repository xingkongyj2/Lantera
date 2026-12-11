import { useEffect, useId, useState } from "react";
import { Check, CircleAlert, ExternalLink, Eye, EyeOff, Loader2, RefreshCw } from "lucide-react";
import {
  API_PROVIDER_PRESETS,
  isThinkingSupported,
  type ApiProviderId,
  type ThinkingProtocol,
} from "../../shared/api-providers";
import { api, type ConfigStatus, type InstanceInfo } from "@/state/store";
import type { ApiProviderStatus } from "@/state/config-status";
import { useStoreActions } from "@/state/store-select";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { desktopStore } from "./keys/key-save";
import { Select } from "./Select";
import { Switch } from "./SettingsPrimitives";

interface ApiDraft {
  keyDraft: string;
  url: string;
  model: string;
  thinkingEnabled: boolean;
  thinkingProtocol: ThinkingProtocol;
}

interface ProbeResponse {
  ok: boolean;
  model?: string;
  reply?: string;
  latencyMs?: number;
  error?: string;
}

interface ModelsPreviewResponse {
  ok: boolean;
  models?: Array<{ id: string; label: string }>;
  error?: string;
}

const SLOTS: Record<ApiProviderId, "deepseekApiKey" | "qwenApiKey" | "openaiCompatApiKey"> = {
  deepseek: "deepseekApiKey",
  qwenApi: "qwenApiKey",
  openaiCompat: "openaiCompatApiKey",
};

const INPUT_CLS =
  "h-9 w-full min-w-0 rounded-lg border-[0.5px] border-(--settings-edge) bg-app px-3 text-[13px] leading-5 text-ink placeholder:text-ink-tertiary focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus disabled:opacity-50";

export function isApiProviderSetUp(id: ApiProviderId, status: ApiProviderStatus | undefined): boolean {
  const configured = status?.configured === true;
  if (id === "openaiCompat") return configured || Boolean(status?.url?.trim()) || status?.enabled === false;
  return configured || status?.enabled === false;
}

export function isApiProviderReady(id: ApiProviderId, status: ApiProviderStatus | undefined): boolean {
  const configured = status?.configured === true;
  const savedUrl = status?.url?.trim() ?? "";
  const enabled = status?.enabled ?? (id === "openaiCompat" ? Boolean(savedUrl) : configured);
  return enabled && (id === "openaiCompat" ? Boolean(savedUrl) : configured);
}

function draftFromConfig(id: ApiProviderId, status: ApiProviderStatus | undefined, savedKey: string): ApiDraft {
  const preset = API_PROVIDER_PRESETS[id];
  return {
    keyDraft: savedKey,
    url: preset.fixedModels ? preset.defaultBaseUrl : (status?.url ?? preset.defaultBaseUrl),
    model: status?.model?.trim() || preset.defaultModel,
    thinkingEnabled: status?.thinkingEnabled ?? preset.defaultThinkingEnabled,
    thinkingProtocol: status?.thinkingProtocol ?? preset.defaultThinkingProtocol,
  };
}

function draftsMatch(a: ApiDraft, b: ApiDraft): boolean {
  return a.keyDraft.trim() === b.keyDraft.trim()
    && a.url.trim() === b.url.trim()
    && a.model.trim() === b.model.trim()
    && a.thinkingEnabled === b.thinkingEnabled
    && a.thinkingProtocol === b.thinkingProtocol;
}

export function apiProviderStatus(
  id: ApiProviderId,
  status: ApiProviderStatus | undefined,
): { ready: boolean; tone: "success" | "warning" | null; text: string } {
  const configured = status?.configured === true;
  const savedUrl = status?.url?.trim() ?? "";
  if (isApiProviderReady(id, status)) return { ready: true, tone: "success", text: t("settings.ai.statusSetUp") };
  if (configured || (id === "openaiCompat" && savedUrl)) return { ready: false, tone: "warning", text: t("settings.ai.statusPending") };
  return { ready: false, tone: null, text: t("settings.ai.notSetUp") };
}

/** One API provider's key form: the body of its vendor dialog, and the whole setup for an API-only vendor. */
export function ApiProviderSetup({
  id,
  status,
  instance,
}: {
  id: ApiProviderId;
  status: ApiProviderStatus | undefined;
  instance: InstanceInfo | undefined;
}) {
  const { dispatch, refreshInstances, refreshModels } = useStoreActions();
  const [draft, setDraft] = useState<ApiDraft | null>(null);
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);
  const [discoveredModels, setDiscoveredModels] = useState<Array<{ id: string; label: string }>>([]);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const keyFieldId = useId();
  const urlFieldId = useId();
  const modelFieldId = useId();
  const modelListId = useId();
  const protocolFieldId = useId();

  const preset = API_PROVIDER_PRESETS[id];
  const readOnly = instance?.readOnly === true;
  const savedConfigured = status?.configured === true;
  const baseDraft = draftFromConfig(id, status, savedKey ?? "");
  const current = draft ?? baseDraft;
  const dirty = !draftsMatch(current, baseDraft);

  useEffect(() => {
    if (!savedConfigured || readOnly) return;
    let cancelled = false;
    api<{ key: string }>(`/api/config/api-key?id=${encodeURIComponent(id)}`)
      .then(({ key }) => {
        if (cancelled) return;
        setSavedKey(key);
        setDraft((prev) => (prev && prev.keyDraft === "" ? { ...prev, keyDraft: key } : prev));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [id, savedConfigured, readOnly]);

  const effectiveProtocol: ThinkingProtocol = preset.fixedModels
    ? preset.defaultThinkingProtocol
    : current.thinkingProtocol;
  const thinkingSupported = isThinkingSupported(current.url, current.model, effectiveProtocol);

  const modelOptions = (() => {
    if (preset.fixedModels) return [...preset.models];
    const merged = new Map<string, string>();
    for (const item of instance?.models?.options ?? []) merged.set(item.id, item.label);
    for (const item of discoveredModels) if (!merged.has(item.id)) merged.set(item.id, item.label);
    return [...merged.entries()].map(([modelId, label]) => ({ id: modelId, label }));
  })();

  const patchDraft = (patch: Partial<ApiDraft>) => {
    setNotice(null);
    setDraft((prev) => ({ ...(prev ?? draftFromConfig(id, status, savedKey ?? "")), ...patch }));
  };

  const persist = async (nextDraft: ApiDraft) => {
    if (saving || readOnly) return;
    setSaving(true);
    setNotice(null);
    try {
      const key = nextDraft.keyDraft.trim();
      const keyChanged = key !== (savedKey ?? "");
      const store = desktopStore(SLOTS[id]);
      let latestConfig: ConfigStatus | undefined;
      if (keyChanged && store) {
        latestConfig = await store(key);
      }
      const payload: Record<string, unknown> = {
        enabled: true,
        url: nextDraft.url.trim(),
        model: nextDraft.model.trim(),
        thinkingEnabled: nextDraft.thinkingEnabled,
        thinkingProtocol: preset.fixedModels ? preset.defaultThinkingProtocol : nextDraft.thinkingProtocol,
      };
      if (keyChanged && !store) payload.key = key;
      latestConfig = await api<ConfigStatus>("/api/config", {
        method: "PUT",
        body: JSON.stringify({ [id]: payload }),
      });
      dispatch({ type: "configStatus", config: latestConfig });
      if (keyChanged) setSavedKey(key);
      setDraft(null);
      await Promise.all([
        refreshInstances().catch(() => {}),
        refreshModels(id).catch(() => {}),
      ]);
      setNotice({ ok: true, text: t("apiProviders.savedNotice") });
    } catch (cause) {
      setNotice({ ok: false, text: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      setSaving(false);
    }
  };

  const handleRefreshModels = async () => {
    if (loadingModels) return;
    setLoadingModels(true);
    setNotice(null);
    try {
      const res = await api<ModelsPreviewResponse>(`/api/instances/${encodeURIComponent(id)}/models-preview`, {
        method: "POST",
        body: JSON.stringify({
          ...(current.url.trim() ? { url: current.url.trim() } : {}),
          ...(current.keyDraft.trim() ? { key: current.keyDraft.trim() } : {}),
        }),
      });
      if (!res.ok) {
        setNotice({ ok: false, text: res.error ?? t("apiInstances.failed") });
        return;
      }
      const list = res.models ?? [];
      setDiscoveredModels(list);
      if (!current.model.trim() && list[0]?.id) {
        patchDraft({ model: list[0].id });
      }
      setNotice({ ok: true, text: t("apiProviders.modelsLoaded", { count: list.length }) });
    } catch (cause) {
      setNotice({ ok: false, text: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      setLoadingModels(false);
    }
  };

  const handleTest = async () => {
    if (testing) return;
    setTesting(true);
    setNotice(null);
    try {
      const res = await api<ProbeResponse>(`/api/instances/${encodeURIComponent(id)}/test`, {
        method: "POST",
        body: JSON.stringify({
          ...(current.url.trim() ? { url: current.url.trim() } : {}),
          ...(current.keyDraft.trim() ? { key: current.keyDraft.trim() } : {}),
          ...(current.model.trim() ? { model: current.model.trim() } : {}),
          thinkingProtocol: effectiveProtocol,
        }),
      });
      if (res.ok) {
        const latencyMs = typeof res.latencyMs === "number" ? res.latencyMs : 0;
        const model = res.model ?? current.model.trim();
        const text = res.reply
          ? t("apiProviders.testSuccessReply", { model, latencyMs, reply: res.reply })
          : t("apiProviders.testSuccess", { model, latencyMs });
        setNotice({ ok: true, text });
      } else {
        setNotice({ ok: false, text: res.error ?? t("apiInstances.failed") });
      }
    } catch (cause) {
      setNotice({ ok: false, text: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div data-api-setup={id} className="flex flex-col gap-3">
      {!preset.fixedModels && (
        <div className="flex flex-col gap-1">
          <label htmlFor={urlFieldId} className="text-[12px] font-medium leading-4 text-ink-secondary">
            {t("apiProviders.baseUrl")}
          </label>
          <input
            id={urlFieldId}
            data-api-url-input={id}
            type="url"
            value={current.url}
            onChange={(event) => patchDraft({ url: event.target.value })}
            disabled={saving || readOnly}
            autoComplete="off"
            spellCheck={false}
            className={cn(INPUT_CLS, "font-mono")}
          />
        </div>
      )}

      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={keyFieldId} className="text-[12px] font-medium leading-4 text-ink-secondary">
            {t("apiProviders.apiKey")}
          </label>
          {preset.keyUrl && (
            <a
              href={preset.keyUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[12px] leading-4 text-accent-text hover:underline"
            >
              {t("apiProviders.getKey")}
              <ExternalLink size={11} aria-hidden="true" />
            </a>
          )}
        </div>
        <div className="relative">
          <input
            id={keyFieldId}
            data-api-key-input={id}
            type={showKey ? "text" : "password"}
            value={current.keyDraft}
            onChange={(event) => patchDraft({ keyDraft: event.target.value })}
            disabled={saving || readOnly}
            placeholder={savedConfigured && savedKey === null ? `••••••••${status?.last4 ?? ""}` : undefined}
            autoComplete="off"
            spellCheck={false}
            className={cn(INPUT_CLS, "pe-9 font-mono")}
          />
          <button
            type="button"
            onClick={() => setShowKey((value) => !value)}
            aria-label={t(showKey ? "apiProviders.hideKey" : "apiProviders.showKey")}
            className="absolute end-1.5 top-1/2 flex size-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-ink-secondary hover:bg-control hover:text-ink"
          >
            {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={modelFieldId} className="text-[12px] font-medium leading-4 text-ink-secondary">
            {t("apiProviders.model")}
          </label>
          {!preset.fixedModels && (
            <button
              type="button"
              data-api-refresh-models={id}
              disabled={loadingModels || saving || !current.url.trim()}
              onClick={() => void handleRefreshModels()}
              className="inline-flex cursor-pointer items-center gap-1 text-[12px] leading-4 text-accent-text hover:underline disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loadingModels ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
              {t(loadingModels ? "apiProviders.refreshingModels" : "apiProviders.refreshModels")}
            </button>
          )}
        </div>
        <input
          id={modelFieldId}
          data-api-model-input={id}
          type="text"
          list={modelListId}
          value={current.model}
          onChange={(event) => patchDraft({ model: event.target.value })}
          disabled={saving || readOnly}
          autoComplete="off"
          spellCheck={false}
          className={cn(INPUT_CLS, "font-mono")}
        />
        <datalist id={modelListId}>
          {modelOptions.map((item) => (
            <option key={item.id} value={item.id}>{item.label}</option>
          ))}
        </datalist>
      </div>

      {!preset.fixedModels && (
        <div className="flex flex-col gap-1">
          <label htmlFor={protocolFieldId} className="text-[12px] font-medium leading-4 text-ink-secondary">
            {t("apiProviders.thinkingProtocol")}
          </label>
          <Select
            id={protocolFieldId}
            data-api-thinking-protocol={id}
            value={current.thinkingProtocol}
            disabled={saving || readOnly}
            onChange={(event) => patchDraft({ thinkingProtocol: event.target.value as ThinkingProtocol })}
            className="w-full"
          >
            <option value="auto">{t("apiProviders.protocol.auto")}</option>
            <option value="deepseek">{t("apiProviders.protocol.deepseek")}</option>
            <option value="qwen">{t("apiProviders.protocol.qwen")}</option>
            <option value="none">{t("apiProviders.protocol.none")}</option>
          </Select>
        </div>
      )}

      <div className="flex items-center justify-between gap-3 py-1">
        <div className="text-[13px] font-medium leading-[18px] text-ink">{t("apiProviders.thinking")}</div>
        <Switch
          data-api-thinking-switch={id}
          checked={thinkingSupported && current.thinkingEnabled}
          disabled={saving || readOnly || !thinkingSupported}
          onClick={() => patchDraft({ thinkingEnabled: !current.thinkingEnabled })}
          aria-label={t("apiProviders.thinking")}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <div className="min-w-0 flex-1 text-[12px] leading-4" role="status" aria-live="polite">
          {notice && (
            <span className={cn("inline-flex items-start gap-1.5", notice.ok ? "text-success" : "text-danger")}>
              {notice.ok
                ? <Check size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                : <CircleAlert size={14} className="mt-0.5 shrink-0" aria-hidden="true" />}
              <span className="break-words">{notice.text}</span>
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            data-api-test={id}
            disabled={testing || saving || !current.url.trim()}
            onClick={() => void handleTest()}
            className="ui-button ui-button-md cursor-pointer rounded-full"
          >
            {testing && <Loader2 size={13} className="animate-spin" aria-hidden="true" />}
            {t(testing ? "apiProviders.testing" : "apiProviders.test")}
          </button>
          <button
            type="button"
            data-api-save={id}
            disabled={saving || readOnly || !dirty}
            onClick={() => void persist(current)}
            className="ui-button ui-button-md ui-button-primary cursor-pointer rounded-full"
          >
            {saving && <Loader2 size={13} className="animate-spin" aria-hidden="true" />}
            {t(saving ? "apiProviders.saving" : "apiProviders.save")}
          </button>
        </div>
      </div>
    </div>
  );
}
