import { useId, useState } from "react";
import { Check, CircleAlert, ExternalLink, Eye, EyeOff, Loader2, RefreshCw } from "lucide-react";
import {
  API_PROVIDER_ORDER,
  API_PROVIDER_PRESETS,
  isThinkingSupported,
  resolveThinkingProtocol,
  type ApiProviderId,
  type ThinkingProtocol,
} from "../../shared/api-providers";
import { api, type ConfigStatus, type InstanceInfo } from "@/state/store";
import type { ApiProviderStatus } from "@/state/config-status";
import { sameFields, useStoreActions, useStoreSelector } from "@/state/store-select";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { desktopStore } from "./keys/key-save";
import { InstanceProviderMark } from "./ProviderIcons";
import { Select } from "./Select";
import { SettingsGroup, SettingsMark, SettingsRows, StatusDot, Switch } from "./SettingsPrimitives";

interface ApiDraft {
  enabled: boolean;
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

function isAlreadySetUp(id: ApiProviderId, status: ApiProviderStatus | undefined): boolean {
  const configured = status?.configured === true;
  if (id === "openaiCompat") return configured || Boolean(status?.url?.trim()) || status?.enabled === false;
  return configured || status?.enabled === false;
}

function isProviderReady(id: ApiProviderId, status: ApiProviderStatus | undefined): boolean {
  const configured = status?.configured === true;
  const savedUrl = status?.url?.trim() ?? "";
  const enabled = status?.enabled ?? (id === "openaiCompat" ? Boolean(savedUrl) : configured);
  return enabled && (id === "openaiCompat" ? Boolean(savedUrl) : configured);
}

function draftFromConfig(id: ApiProviderId, status: ApiProviderStatus | undefined): ApiDraft {
  const preset = API_PROVIDER_PRESETS[id];
  const rawModel = status?.model?.trim() ?? "";
  const model = preset.fixedModels
    ? (preset.models.some((entry) => entry.id === rawModel) ? rawModel : preset.defaultModel)
    : (rawModel || preset.defaultModel);
  return {
    enabled: status?.enabled ?? true,
    keyDraft: "",
    url: preset.fixedModels ? preset.defaultBaseUrl : (status?.url ?? preset.defaultBaseUrl),
    model,
    thinkingEnabled: status?.thinkingEnabled ?? preset.defaultThinkingEnabled,
    thinkingProtocol: status?.thinkingProtocol ?? preset.defaultThinkingProtocol,
  };
}

function draftsMatch(a: ApiDraft, b: ApiDraft): boolean {
  return a.enabled === b.enabled
    && a.keyDraft.trim() === b.keyDraft.trim()
    && a.url.trim() === b.url.trim()
    && a.model.trim() === b.model.trim()
    && a.thinkingEnabled === b.thinkingEnabled
    && a.thinkingProtocol === b.thinkingProtocol;
}

function rowStatus(
  id: ApiProviderId,
  status: ApiProviderStatus | undefined,
): { ready: boolean; tone: "success" | null; text: string } {
  const preset = API_PROVIDER_PRESETS[id];
  const configured = status?.configured === true;
  const savedUrl = status?.url?.trim() ?? "";
  const ready = isProviderReady(id, status);
  if (ready) {
    const rawModel = status?.model?.trim() ?? "";
    const resolvedId = preset.fixedModels
      ? (preset.models.some((entry) => entry.id === rawModel) ? rawModel : preset.defaultModel)
      : rawModel;
    const modelLabel = preset.models.find((entry) => entry.id === resolvedId)?.label || resolvedId || savedUrl;
    const parts = [t("settings.ai.ready"), ...(modelLabel ? [modelLabel] : [])];
    if (configured && status?.last4) parts.push(t("apiProviders.apiKeySaved", { last4: status.last4 }));
    return { ready: true, tone: "success", text: parts.join(" · ") };
  }
  if (configured || (id === "openaiCompat" && savedUrl)) {
    const text = configured && status?.last4
      ? `${t("apiProviders.disabled")} · ${t("apiProviders.apiKeySaved", { last4: status.last4 })}`
      : t("apiProviders.disabled");
    return { ready: false, tone: null, text };
  }
  const setupHint = id === "openaiCompat" ? t("apiProviders.customSetupSubtitle") : t("settings.ai.needsKey");
  return { ready: false, tone: null, text: `${t("settings.ai.notSetUp")} · ${setupHint}` };
}

function ApiProviderRow({
  id,
  status,
  instance,
  open,
  onToggle,
}: {
  id: ApiProviderId;
  status: ApiProviderStatus | undefined;
  instance: InstanceInfo | undefined;
  open: boolean;
  onToggle: () => void;
}) {
  const { dispatch, refreshInstances, refreshModels } = useStoreActions();
  const [draft, setDraft] = useState<ApiDraft | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removingKey, setRemovingKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);
  const [discoveredModels, setDiscoveredModels] = useState<Array<{ id: string; label: string }>>([]);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const keyFieldId = useId();
  const urlFieldId = useId();
  const modelFieldId = useId();
  const protocolFieldId = useId();

  const preset = API_PROVIDER_PRESETS[id];
  const readOnly = instance?.readOnly === true;
  const savedConfigured = status?.configured === true;
  const alreadySetUp = isAlreadySetUp(id, status);
  const summary = rowStatus(id, status);
  const baseDraft = draftFromConfig(id, status);
  const current = draft ?? baseDraft;
  const dirty = !draftsMatch(current, baseDraft);

  const effectiveProtocol: ThinkingProtocol = preset.fixedModels
    ? preset.defaultThinkingProtocol
    : current.thinkingProtocol;
  const thinkingSupported = isThinkingSupported(current.url, current.model, effectiveProtocol);
  const resolvedProtocol = resolveThinkingProtocol(current.url, current.model, effectiveProtocol);

  const customModelOptions = (() => {
    if (preset.fixedModels) return [];
    const merged = new Map<string, string>();
    for (const item of instance?.models?.options ?? []) merged.set(item.id, item.label);
    for (const item of discoveredModels) if (!merged.has(item.id)) merged.set(item.id, item.label);
    return [...merged.entries()].map(([modelId, label]) => ({ id: modelId, label }));
  })();
  const customSelectValue = customModelOptions.some((item) => item.id === current.model.trim())
    ? current.model.trim()
    : "__custom__";

  const patchDraft = (patch: Partial<ApiDraft>) => {
    setNotice(null);
    setDraft((prev) => ({ ...(prev ?? draftFromConfig(id, status)), ...patch }));
  };

  const handleRowToggle = () => {
    if (open) {
      setShowKey(false);
      setNotice(null);
      setDraft(null);
    }
    onToggle();
  };

  const persist = async (nextDraft: ApiDraft) => {
    if (saving || readOnly) return;
    setSaving(true);
    setNotice(null);
    try {
      const key = nextDraft.keyDraft.trim();
      const store = desktopStore(SLOTS[id]);
      let latestConfig: ConfigStatus | undefined;
      if (key && store) {
        latestConfig = await store(key);
      }
      const payload: Record<string, unknown> = {
        enabled: nextDraft.enabled,
        url: nextDraft.url.trim(),
        model: nextDraft.model.trim(),
        thinkingEnabled: nextDraft.thinkingEnabled,
        thinkingProtocol: preset.fixedModels ? preset.defaultThinkingProtocol : nextDraft.thinkingProtocol,
      };
      if (key && !store) payload.key = key;
      latestConfig = await api<ConfigStatus>("/api/config", {
        method: "PUT",
        body: JSON.stringify({ [id]: payload }),
      });
      dispatch({ type: "configStatus", config: latestConfig });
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

  const handleToggleEnabled = (nextEnabled: boolean) => {
    const nextDraft = { ...current, enabled: nextEnabled };
    patchDraft({ enabled: nextEnabled });
    if (!dirty && alreadySetUp) {
      void persist(nextDraft);
    }
  };

  const handleRemoveKey = async () => {
    if (removingKey || readOnly) return;
    setRemovingKey(true);
    setNotice(null);
    try {
      const store = desktopStore(SLOTS[id]);
      const nextConfig: ConfigStatus = store
        ? await store("")
        : await api<ConfigStatus>("/api/config", {
            method: "PUT",
            body: JSON.stringify({ [id]: { key: "" } }),
          });
      dispatch({ type: "configStatus", config: nextConfig });
      patchDraft({ keyDraft: "" });
      await refreshInstances().catch(() => {});
    } catch (cause) {
      setNotice({ ok: false, text: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      setRemovingKey(false);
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
    <>
      <div data-api-row={id} className="flex min-h-16 items-center gap-3 px-4 py-3">
        <SettingsMark><InstanceProviderMark instance={instance ?? { driverKind: id }} size={18} subtle /></SettingsMark>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[14px] leading-5 text-ink">{t(`apiProviders.tab.${id}`)}</span>
          <span className="truncate text-[13px] leading-[18px] text-ink-secondary">
            <StatusDot tone={summary.tone} />
            {summary.text}
          </span>
        </span>
        <button
          type="button"
          data-api-toggle={id}
          aria-expanded={open}
          className="ui-button ml-3 shrink-0"
          onClick={handleRowToggle}
        >
          {t(open ? "common.close" : summary.ready ? "settings.simple.ai.manage" : "settings.simple.ai.setUp")}
        </button>
      </div>

      {open && (
        <div data-api-fold={id} className="flex flex-col gap-3 pb-4 pl-[60px] pr-4 pt-3">
          {alreadySetUp && (
            <label className="flex items-center justify-between gap-3 py-1 text-[13px] leading-[18px] text-ink">
              <span>{t("apiProviders.enabled")}</span>
              <Switch
                data-api-enable-switch={id}
                checked={current.enabled}
                disabled={saving || readOnly}
                onClick={() => handleToggleEnabled(!current.enabled)}
                aria-label={t("apiProviders.enabled")}
              />
            </label>
          )}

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
                placeholder={t("apiProviders.baseUrlPlaceholder")}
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
              <div className="flex items-center gap-3">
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
                {savedConfigured && !readOnly && (
                  <button
                    type="button"
                    data-api-remove-key={id}
                    disabled={removingKey || saving}
                    onClick={() => void handleRemoveKey()}
                    className="cursor-pointer text-[12px] leading-4 text-danger hover:underline disabled:opacity-50"
                  >
                    {t("apiProviders.removeKey")}
                  </button>
                )}
              </div>
            </div>
            <div className="relative">
              <input
                id={keyFieldId}
                data-api-key-input={id}
                type={showKey ? "text" : "password"}
                value={current.keyDraft}
                onChange={(event) => patchDraft({ keyDraft: event.target.value })}
                disabled={saving || readOnly}
                placeholder={savedConfigured
                  ? `••••••••${status?.last4 ?? ""}`
                  : t("apiProviders.apiKeyPlaceholder")}
                autoComplete="off"
                spellCheck={false}
                className={cn(INPUT_CLS, "pr-8 font-mono")}
              />
              <button
                type="button"
                onClick={() => setShowKey((value) => !value)}
                aria-label={t(showKey ? "apiProviders.hideKey" : "apiProviders.showKey")}
                className="absolute right-1.5 top-1/2 flex size-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-ink-secondary hover:bg-control hover:text-ink"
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

            {preset.fixedModels ? (
              <Select
                id={modelFieldId}
                data-api-model-select={id}
                value={current.model}
                disabled={saving || readOnly}
                onChange={(event) => patchDraft({ model: event.target.value })}
                className="w-full"
              >
                {preset.models.map((item) => (
                  <option key={item.id} value={item.id}>{item.label}</option>
                ))}
              </Select>
            ) : (
              <>
                {customModelOptions.length > 0 && (
                  <Select
                    data-api-model-select={id}
                    value={customSelectValue}
                    disabled={saving || readOnly}
                    onChange={(event) => {
                      const value = event.target.value;
                      if (value !== "__custom__") patchDraft({ model: value });
                    }}
                    className="w-full"
                  >
                    {customModelOptions.map((item) => (
                      <option key={item.id} value={item.id}>{item.label}</option>
                    ))}
                    <option value="__custom__">{t("apiProviders.customModelOption")}</option>
                  </Select>
                )}
                <input
                  id={modelFieldId}
                  data-api-model-input={id}
                  type="text"
                  value={current.model}
                  onChange={(event) => patchDraft({ model: event.target.value })}
                  disabled={saving || readOnly}
                  placeholder={t("apiProviders.modelPlaceholder")}
                  aria-label={t("apiProviders.customModelInput")}
                  autoComplete="off"
                  spellCheck={false}
                  className={cn(INPUT_CLS, "font-mono")}
                />
              </>
            )}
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
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium leading-[18px] text-ink">{t("apiProviders.thinking")}</div>
              <div className="text-[12px] leading-4 text-ink-secondary">
                {thinkingSupported
                  ? t("apiProviders.thinkingHint", { protocol: resolvedProtocol })
                  : t("apiProviders.thinkingUnsupportedHint")}
              </div>
            </div>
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
              {notice ? (
                <span className={cn("inline-flex items-start gap-1.5", notice.ok ? "text-success" : "text-danger")}>
                  {notice.ok
                    ? <Check size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                    : <CircleAlert size={14} className="mt-0.5 shrink-0" aria-hidden="true" />}
                  <span className="break-words">{notice.text}</span>
                </span>
              ) : dirty ? (
                <span className="text-ink-secondary">{t("apiProviders.unsavedHint")}</span>
              ) : null}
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
                disabled={saving || readOnly || (!dirty && !current.keyDraft.trim())}
                onClick={() => void persist(current)}
                className="ui-button ui-button-md cursor-pointer rounded-full border-transparent bg-ink text-app hover:brightness-110 disabled:opacity-40"
              >
                {saving && <Loader2 size={13} className="animate-spin" aria-hidden="true" />}
                {t(saving ? "apiProviders.saving" : "apiProviders.save")}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function ApiProvidersPanel() {
  const state = useStoreSelector(
    (s) => ({ config: s.config, instances: s.instances }),
    sameFields,
  );
  const [opened, setOpened] = useState<ApiProviderId | null>(null);

  return (
    <SettingsGroup label={t("settings.ai.api")} block="api-providers">
      <SettingsRows icons>
        {API_PROVIDER_ORDER.map((id) => (
          <ApiProviderRow
            key={id}
            id={id}
            status={state.config?.[id]}
            instance={state.instances.find((item) => item.instanceId === id)}
            open={opened === id}
            onToggle={() => setOpened((current) => (current === id ? null : id))}
          />
        ))}
      </SettingsRows>
    </SettingsGroup>
  );
}
