import { useEffect, useId, useState } from "react";
import { ChevronDown, ChevronRight, ExternalLink, Eye, EyeOff, Loader2 } from "lucide-react";
import { api, type ConfigStatus } from "@/state/store";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import {
  IMAGE_DEFAULT_MODELS,
  IMAGE_MODEL_CHOICES,
  normalizeImageGenerationUrl,
  type ImageProviderTest,
} from "../../../shared/image-generation";
import { Select } from "../Select";
import { deciderFailureText } from "../DecisionModelSettings";
import { KEY_FIELD } from "./KeyRow";
import { cleanKey, desktopStore } from "./key-save";

type JevMode = "jev" | "custom";
type CustomApi = "chat" | "systemone" | "decisions";
type DeciderTestResult = { ok: true; latencyMs: number } | { ok: false; reason: string; status?: number };
type Busy = "saving" | "testing" | null;
type Notice = { ok: boolean; text: string };
type SavedHint = { configured: boolean; last4?: string };

export function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']*': (?:\w+: )?/, "") : String(cause);
}

/** Security: the one read-back of a saved key, for the eye toggle. The route refuses paired phones. */
export function useSavedKey(id: "jev" | "customDecider" | "aliyunImage" | "box", configured: boolean) {
  const [savedKey, setSavedKey] = useState<string | null>(null);
  useEffect(() => {
    if (!configured) {
      setSavedKey(null);
      return;
    }
    let cancelled = false;
    api<{ key: string }>(`/api/config/api-key?id=${encodeURIComponent(id)}`)
      .then(({ key }) => {
        if (!cancelled) setSavedKey(key);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [id, configured]);
  return [savedKey, setSavedKey] as const;
}

export function keyChanged(draft: string, savedKey: string | null): boolean {
  return cleanKey(draft) !== (savedKey === null ? "" : cleanKey(savedKey));
}

function maskedHint(saved: SavedHint, savedKey: string | null): string | undefined {
  return saved.configured && savedKey === null ? `••••••••${saved.last4 ?? ""}` : undefined;
}

export function KeyInput({
  id,
  value,
  saved,
  savedKey,
  shown,
  onToggleShown,
  onChange,
  onEnter,
  disabled,
  label,
}: {
  id: string;
  value: string;
  saved: SavedHint;
  savedKey: string | null;
  shown: boolean;
  onToggleShown: () => void;
  onChange: (value: string) => void;
  onEnter: () => void;
  disabled: boolean;
  label: string;
}) {
  return (
    <div className="relative min-w-[min(100%,12rem)] flex-1">
      <input
        id={id}
        type={shown ? "text" : "password"}
        data-key-input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => event.key === "Enter" && onEnter()}
        disabled={disabled}
        placeholder={maskedHint(saved, savedKey)}
        aria-label={label}
        autoComplete="off"
        spellCheck={false}
        className={cn(KEY_FIELD, "pe-8 font-mono")}
      />
      <button
        type="button"
        onClick={onToggleShown}
        disabled={disabled}
        aria-label={t(shown ? "keys.row.hide" : "keys.row.show")}
        className="absolute end-0.5 top-1/2 flex size-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-ink-secondary hover:bg-control hover:text-ink"
      >
        {shown ? <EyeOff size={14} /> : <Eye size={14} />}
      </button>
    </div>
  );
}

export function PanelActions({
  notice,
  error,
  busy,
  saveDisabled,
  onTest,
  onSave,
}: {
  notice: Notice | null;
  error: string | null;
  busy: Busy;
  saveDisabled: boolean;
  onTest?: () => void;
  onSave: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
      <div className="min-w-0 flex-1 text-[12px] leading-4">
        {notice && <div role="status" className={cn(notice.ok ? "text-success" : "text-danger")}>{notice.text}</div>}
        {error && <div role="alert" className="text-danger">{error}</div>}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {onTest && (
          <button type="button" onClick={onTest} disabled={busy !== null} className="ui-button">
            {busy === "testing" ? <Loader2 size={12} className="animate-spin" /> : t("keys.test")}
          </button>
        )}
        <button type="button" onClick={onSave} disabled={busy !== null || saveDisabled} className="ui-button ui-button-primary">
          {busy === "saving" ? <Loader2 size={12} className="animate-spin" /> : t("common.save")}
        </button>
      </div>
    </div>
  );
}

/** Unified Jev API decision helper: supports official Jev (typesafe.ai) and any custom compatible endpoint (OpenAI Chat / System One / Decisions). */
export function JevDeciderPanel() {
  const { config } = useStoreSelector((s) => ({ config: s.config }), sameFields);
  const dispatch = useStoreDispatch();
  const decider = config?.decider;
  const serverMode: JevMode = decider?.provider === "custom" ? "custom" : "jev";
  const [mode, setMode] = useState<JevMode>(serverMode);
  useEffect(() => { setMode(serverMode); }, [serverMode]);

  const jevSaved = config?.savedKeys?.jevApiKey ?? { configured: decider?.jevConfigured === true || config?.helpers?.own.jev === true };
  const customSaved = config?.savedKeys?.customDeciderKey ?? { configured: decider?.customConfigured === true || config?.helpers?.own.custom === true };

  const [savedJevKey, setSavedJevKey] = useSavedKey("jev", jevSaved.configured);
  const [savedCustomKey, setSavedCustomKey] = useSavedKey("customDecider", customSaved.configured);

  const serverUrl = decider?.customBaseUrl ?? (decider?.provider === "custom" ? decider.baseUrl ?? "" : "");
  const serverModel = decider?.customModel ?? (decider?.provider === "custom" ? decider.model ?? "" : "");
  const serverApi: CustomApi = decider?.customApi ?? "chat";

  const [jevKey, setJevKey] = useState("");
  const [showJev, setShowJev] = useState(false);
  const [customUrl, setCustomUrl] = useState(serverUrl);
  const [customModel, setCustomModel] = useState(serverModel);
  const [customApi, setCustomApi] = useState<CustomApi>(serverApi);
  const [customKey, setCustomKey] = useState("");
  const [showCustom, setShowCustom] = useState(false);

  useEffect(() => { setCustomUrl(serverUrl); }, [serverUrl]);
  useEffect(() => { setCustomModel(serverModel); }, [serverModel]);
  useEffect(() => { setCustomApi(serverApi); }, [serverApi]);
  useEffect(() => { if (savedJevKey !== null) setJevKey((prev) => (prev === "" ? savedJevKey : prev)); }, [savedJevKey]);
  useEffect(() => { if (savedCustomKey !== null) setCustomKey((prev) => (prev === "" ? savedCustomKey : prev)); }, [savedCustomKey]);

  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [verdict, setVerdict] = useState<Notice | null>(null);

  const jevKeyId = useId();
  const customKeyId = useId();
  const customUrlId = useId();
  const customModelId = useId();
  const customApiId = useId();

  const applyConfig = (next: ConfigStatus) => dispatch({ type: "configStatus", config: next });

  const switchMode = async (next: JevMode) => {
    setMode(next);
    setError(null);
    setVerdict(null);
    const hasKey = next === "jev" ? jevSaved.configured : (customSaved.configured && Boolean(serverUrl));
    if (hasKey && decider?.provider !== next) {
      setBusy("saving");
      try {
        applyConfig(await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ decider: { provider: next, enabled: true } }) }));
      } catch (cause) {
        setError(errorText(cause));
      } finally {
        setBusy(null);
      }
    }
  };

  const saveJev = async () => {
    if (busy || !keyChanged(jevKey, savedJevKey)) return;
    setBusy("saving");
    setError(null);
    setVerdict(null);
    try {
      const key = cleanKey(jevKey);
      const store = desktopStore("jevApiKey");
      let next: ConfigStatus;
      if (store) {
        next = await store(key);
        if (key && next.decider?.provider !== "jev") {
          next = await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ decider: { provider: "jev", enabled: true } }) });
        }
      } else {
        next = await api<ConfigStatus>("/api/config", {
          method: "PUT",
          body: JSON.stringify({ decider: { key, ...(key ? { provider: "jev", enabled: true } : {}) } }),
        });
      }
      applyConfig(next);
      setSavedJevKey(key);
      setJevKey(key);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(null);
    }
  };

  const saveCustom = async () => {
    if (busy) return;
    const url = customUrl.trim();
    const model = customModel.trim();
    const key = cleanKey(customKey);
    const changed = keyChanged(customKey, savedCustomKey);
    if (!url) { setError(t("keys.jev.custom.needUrl")); return; }
    if (!model) { setError(t("keys.jev.custom.needModel")); return; }
    if (!customSaved.configured && !key) { setError(t("keys.jev.custom.needKey")); return; }
    setBusy("saving");
    setError(null);
    setVerdict(null);
    try {
      const meta = { customBaseUrl: url, customModel: model, customApi };
      const store = desktopStore("customDeciderKey");
      let next: ConfigStatus;
      if (store) {
        if (changed && key) {
          // The desktop key check validates against the saved endpoint, so persist it before the key.
          await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ decider: meta }) });
          next = await store(key);
          if (next.decider?.provider !== "custom") {
            next = await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ decider: { provider: "custom", enabled: true } }) });
          }
        } else if (changed) {
          next = await store("");
        } else {
          next = await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ decider: { ...meta, provider: "custom", enabled: true } }) });
        }
      } else {
        next = key && changed
          ? await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ decider: { ...meta, provider: "custom", enabled: true, customKey: key } }) })
          : changed
            ? await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ decider: { ...meta, customKey: key } }) })
            : await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ decider: { ...meta, provider: "custom", enabled: true } }) });
      }
      applyConfig(next);
      if (changed) setSavedCustomKey(key);
      setCustomKey(key);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(null);
    }
  };

  const testDecider = async () => {
    if (busy) return;
    setBusy("testing");
    setError(null);
    setVerdict(null);
    try {
      const payload = mode === "jev"
        ? { provider: "jev", ...(cleanKey(jevKey) ? { key: cleanKey(jevKey) } : {}) }
        : {
          provider: "custom",
          ...(customUrl.trim() ? { baseUrl: customUrl.trim() } : {}),
          ...(customModel.trim() ? { model: customModel.trim() } : {}),
          api: customApi,
          ...(cleanKey(customKey) ? { key: cleanKey(customKey) } : {}),
        };
      const result = await api<DeciderTestResult>("/api/decider/test", { method: "POST", body: JSON.stringify(payload) });
      if (result.ok) {
        setVerdict({ ok: true, text: t("decider.test.ok", { ms: String(result.latencyMs) }) });
      } else {
        setVerdict({ ok: false, text: deciderFailureText(result, false, mode) });
      }
    } catch (cause) {
      setVerdict({ ok: false, text: errorText(cause) });
    } finally {
      setBusy(null);
    }
  };

  const customDirty = customUrl.trim() !== serverUrl
    || customModel.trim() !== serverModel
    || customApi !== serverApi
    || keyChanged(customKey, savedCustomKey)
    || decider?.provider !== "custom";
  const customSaveDisabled = !customDirty
    || !customUrl.trim()
    || !customModel.trim()
    || (!customSaved.configured && !cleanKey(customKey));

  return (
    <div data-jev-decider-panel className="flex flex-col gap-3">
      <div
        role="tablist"
        aria-label={t("keys.jev.modeAria")}
        className="computer-tab-track grid w-full grid-cols-2 gap-0.5 rounded-[10px] bg-ink/[0.05] p-[3px]"
      >
        {(["jev", "custom"] as const).map((tab) => {
          const active = mode === tab;
          return (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={active}
              data-jev-mode={tab}
              disabled={busy !== null}
              onClick={() => void switchMode(tab)}
              className={cn(
                "computer-tab-item flex h-[30px] min-w-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-[7px] px-2 text-[12px] transition-[background-color,color,box-shadow] duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-50",
                active ? "computer-tab-active bg-menu font-medium text-ink shadow-xs" : "text-ink-secondary hover:text-ink",
              )}
            >
              <span className="truncate">{t(tab === "jev" ? "keys.jev.mode.official" : "keys.jev.mode.custom")}</span>
            </button>
          );
        })}
      </div>

      {mode === "jev" ? (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor={jevKeyId} className="text-[12px] font-medium leading-4 text-ink-secondary">
              {t("decider.key.label")}
            </label>
            <a href="https://typesafe.ai" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[12px] leading-4 text-accent-text hover:underline">
              {t("keys.row.getKey")}
              <ExternalLink size={11} aria-hidden="true" />
            </a>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <KeyInput
              id={jevKeyId}
              value={jevKey}
              saved={jevSaved}
              savedKey={savedJevKey}
              shown={showJev}
              onToggleShown={() => setShowJev((value) => !value)}
              onChange={(value) => { setJevKey(value); setError(null); }}
              onEnter={() => void saveJev()}
              disabled={busy !== null}
              label={t("decider.key.label")}
            />
          </div>
          <PanelActions
            notice={verdict}
            error={error}
            busy={busy}
            saveDisabled={!keyChanged(jevKey, savedJevKey)}
            onTest={() => void testDecider()}
            onSave={() => void saveJev()}
          />
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label htmlFor={customUrlId} className="flex flex-col gap-1 text-[12px] font-medium leading-4 text-ink-secondary">
              {t("decider.custom.baseUrl.label")}
              <input
                id={customUrlId}
                type="url"
                data-jev-custom-url
                value={customUrl}
                onChange={(event) => { setCustomUrl(event.target.value); setError(null); }}
                disabled={busy !== null}
                autoComplete="off"
                spellCheck={false}
                className={cn(KEY_FIELD, "font-mono")}
              />
            </label>
            <label htmlFor={customModelId} className="flex flex-col gap-1 text-[12px] font-medium leading-4 text-ink-secondary">
              {t("decider.custom.model.label")}
              <input
                id={customModelId}
                type="text"
                data-jev-custom-model
                value={customModel}
                onChange={(event) => { setCustomModel(event.target.value); setError(null); }}
                disabled={busy !== null}
                autoComplete="off"
                spellCheck={false}
                className={cn(KEY_FIELD, "font-mono")}
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            <label htmlFor={customApiId} className="shrink-0 font-medium text-ink-secondary">{t("decider.custom.api.label")}</label>
            <Select
              id={customApiId}
              data-jev-custom-api=""
              variant="hairline"
              size="sm"
              value={customApi}
              disabled={busy !== null}
              onChange={(event) => setCustomApi(event.target.value as CustomApi)}
              className="min-w-[180px]"
            >
              <option value="chat">{t("decider.custom.api.chat")}</option>
              <option value="systemone">{t("decider.custom.api.systemone")}</option>
              <option value="decisions">{t("decider.custom.api.decisions")}</option>
            </Select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor={customKeyId} className="text-[12px] font-medium leading-4 text-ink-secondary">
              {t("decider.custom.key.label")}
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <KeyInput
                id={customKeyId}
                value={customKey}
                saved={customSaved}
                savedKey={savedCustomKey}
                shown={showCustom}
                onToggleShown={() => setShowCustom((value) => !value)}
                onChange={(value) => { setCustomKey(value); setError(null); }}
                onEnter={() => void saveCustom()}
                disabled={busy !== null}
                label={t("decider.custom.key.label")}
              />
            </div>
          </div>

          <PanelActions
            notice={verdict}
            error={error}
            busy={busy}
            saveDisabled={customSaveDisabled}
            onTest={() => void testDecider()}
            onSave={() => void saveCustom()}
          />
        </div>
      )}
    </div>
  );
}

function aliyunImageTestText(result: ImageProviderTest): Notice {
  if (result.ok) return { ok: true, text: t("imageGen.test.ok") };
  if (result.reason === "rejected") return { ok: false, text: t("imageGen.test.rejected") };
  if (result.reason === "unreachable") return { ok: false, text: t("imageGen.test.unreachable") };
  if (result.reason === "no_key") return { ok: false, text: t("imageGen.key.missing") };
  return { ok: false, text: t("imageGen.test.unexpected") };
}

/** Alibaba Cloud DashScope image generation panel (Wan / Qwen-Image), automatically falling back to Qwen API key when unset. */
export function AliyunImagePanel() {
  const { config } = useStoreSelector((s) => ({ config: s.config }), sameFields);
  const dispatch = useStoreDispatch();
  const status = config?.imageGen;
  const savedModel = (status?.primary?.provider === "aliyun" ? status.primary.model : undefined) || IMAGE_DEFAULT_MODELS.aliyun;
  const savedUrl = status?.aliyunUrl ?? "";
  const ownSaved = config?.savedKeys?.aliyunImageApiKey ?? { configured: status?.aliyunConfigured === true };
  const sharedFromQwen = !ownSaved.configured && status?.aliyunSharedFromQwen === true;

  const [savedKey, setSavedKey] = useSavedKey("aliyunImage", ownSaved.configured);

  const [modelDraft, setModelDraft] = useState<string | null>(null);
  const [urlDraft, setUrlDraft] = useState(savedUrl);
  const [showAdvanced, setShowAdvanced] = useState(Boolean(savedUrl));
  const [keyDraft, setKeyDraft] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [verdict, setVerdict] = useState<Notice | null>(null);

  const modelFieldId = useId();
  const modelListId = useId();
  const urlFieldId = useId();
  const keyFieldId = useId();

  useEffect(() => { setUrlDraft(savedUrl); }, [savedUrl]);
  useEffect(() => { setModelDraft(null); }, [savedModel]);
  useEffect(() => { if (savedKey !== null) setKeyDraft((prev) => (prev === "" ? savedKey : prev)); }, [savedKey]);

  const choices = IMAGE_MODEL_CHOICES.aliyun;
  const modelValue = modelDraft ?? savedModel;
  const modelDirty = modelValue.trim() !== savedModel;
  const urlDirty = urlDraft.trim() !== savedUrl;
  const changed = keyChanged(keyDraft, savedKey);
  const dirty = modelDirty || urlDirty || changed;

  const applyConfig = (next: ConfigStatus) => dispatch({ type: "configStatus", config: next });

  const save = async () => {
    if (busy || !dirty) return;
    const model = modelValue.trim();
    const key = cleanKey(keyDraft);
    if (!model) { setError(t("keys.jev.custom.needModel")); return; }
    setBusy("saving");
    setError(null);
    setVerdict(null);
    try {
      const patch: Record<string, unknown> = {};
      if (modelDirty) patch.primary = { provider: "aliyun", model };
      if (urlDirty) patch.aliyunUrl = urlDraft.trim() ? normalizeImageGenerationUrl(urlDraft.trim()) : "";
      const store = desktopStore("aliyunImageApiKey");
      let next: ConfigStatus;
      if (store && changed) {
        if (Object.keys(patch).length) {
          await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ imageGen: patch }) });
        }
        next = await store(key);
      } else {
        if (changed) patch.aliyunKey = key;
        next = await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ imageGen: patch }) });
      }
      if (changed && key && next.imageGen?.primary?.provider !== "aliyun") {
        next = await api<ConfigStatus>("/api/config", {
          method: "PUT",
          body: JSON.stringify({ imageGen: { primary: { provider: "aliyun", model } } }),
        });
      }
      applyConfig(next);
      if (changed) setSavedKey(key);
      setKeyDraft(key);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    if (busy) return;
    setBusy("testing");
    setError(null);
    setVerdict(null);
    try {
      const result = await api<ImageProviderTest>("/api/images/test", { method: "POST", body: JSON.stringify({ provider: "aliyun" }) });
      setVerdict(aliyunImageTestText(result));
    } catch (cause) {
      setVerdict({ ok: false, text: errorText(cause) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div data-aliyun-image-panel className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <label htmlFor={modelFieldId} className="text-[12px] font-medium leading-4 text-ink-secondary">
          {t("keys.imageAliyun.model")}
        </label>
        <input
          id={modelFieldId}
          data-aliyun-image-model
          type="text"
          list={modelListId}
          value={modelValue}
          onChange={(event) => { setModelDraft(event.target.value); setError(null); }}
          disabled={busy !== null}
          autoComplete="off"
          spellCheck={false}
          className={cn(KEY_FIELD, "font-mono")}
        />
        <datalist id={modelListId}>
          {choices.map((choice) => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
        </datalist>
      </div>

      {sharedFromQwen && (
        <div className="text-[12px] leading-4 text-ink-secondary" data-aliyun-image-shared>
          {t("keys.imageAliyun.reusingQwen")}
        </div>
      )}

      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={keyFieldId} className="text-[12px] font-medium leading-4 text-ink-secondary">
            {t("apiProviders.apiKey")}
          </label>
          <a href="https://bailian.console.aliyun.com/cn-beijing/model/settings/api-key" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[12px] leading-4 text-accent-text hover:underline">
            {t("keys.row.getKey")}
            <ExternalLink size={11} aria-hidden="true" />
          </a>
        </div>
        <KeyInput
          id={keyFieldId}
          value={keyDraft}
          saved={ownSaved}
          savedKey={savedKey}
          shown={showKey}
          onToggleShown={() => setShowKey((value) => !value)}
          onChange={(value) => { setKeyDraft(value); setError(null); }}
          onEnter={() => void save()}
          disabled={busy !== null}
          label={t("apiProviders.apiKey")}
        />
      </div>

      <button
        type="button"
        onClick={() => setShowAdvanced((open) => !open)}
        className="inline-flex w-fit cursor-pointer items-center gap-1 text-[12px] leading-4 text-ink-secondary hover:text-ink"
      >
        {showAdvanced ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        {t("keys.imageAliyun.endpointToggle")}
      </button>

      {showAdvanced && (
        <label htmlFor={urlFieldId} className="flex flex-col gap-1 text-[12px] font-medium leading-4 text-ink-secondary">
          {t("keys.imageAliyun.endpointLabel")}
          <input
            id={urlFieldId}
            type="url"
            value={urlDraft}
            onChange={(event) => { setUrlDraft(event.target.value); setError(null); }}
            disabled={busy !== null}
            autoComplete="off"
            spellCheck={false}
            className={cn(KEY_FIELD, "font-mono")}
          />
        </label>
      )}

      <PanelActions
        notice={verdict}
        error={error}
        busy={busy}
        saveDisabled={!dirty}
        onTest={() => void test()}
        onSave={() => void save()}
      />
    </div>
  );
}