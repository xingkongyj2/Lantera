import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, ExternalLink, Loader2 } from "lucide-react";
import { api, type ConfigStatus } from "@/state/store";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import {
  ALIYUN_IMAGE_DEFAULT_BASE_URL,
  IMAGE_DEFAULT_MODELS,
  IMAGE_MODEL_CHOICES,
  normalizeImageGenerationUrl,
  type ImageProviderTest,
} from "../../../shared/image-generation";
import { Select } from "../Select";
import { deciderFailureText } from "../DecisionModelSettings";
import { KEY_FIELD, MaskedKey } from "./KeyRow";
import { cleanKey, desktopStore } from "./key-save";

type JevMode = "jev" | "custom";
type CustomApi = "chat" | "systemone" | "decisions";
type DeciderTestResult = { ok: true; latencyMs: number } | { ok: false; reason: string; status?: number };

const OTHER_MODEL = "\u0000other";

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']*': (?:\w+: )?/, "") : String(cause);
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

  const [jevKey, setJevKey] = useState("");
  const [jevReplacing, setJevReplacing] = useState(false);

  const serverUrl = decider?.customBaseUrl ?? (decider?.provider === "custom" ? decider.baseUrl ?? "" : "");
  const serverModel = decider?.customModel ?? (decider?.provider === "custom" ? decider.model ?? "" : "");
  const serverApi: CustomApi = decider?.customApi ?? "chat";

  const [customUrl, setCustomUrl] = useState(serverUrl);
  const [customModel, setCustomModel] = useState(serverModel);
  const [customApi, setCustomApi] = useState<CustomApi>(serverApi);
  const [customKey, setCustomKey] = useState("");
  const [customReplacing, setCustomReplacing] = useState(false);

  useEffect(() => { setCustomUrl(serverUrl); }, [serverUrl]);
  useEffect(() => { setCustomModel(serverModel); }, [serverModel]);
  useEffect(() => { setCustomApi(serverApi); }, [serverApi]);

  const [busy, setBusy] = useState<"saving" | "testing" | "removing" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [verdict, setVerdict] = useState<{ ok: boolean; text: string } | null>(null);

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
    const cleaned = cleanKey(jevKey);
    if (!cleaned || busy) return;
    setBusy("saving");
    setError(null);
    setVerdict(null);
    try {
      const store = desktopStore("jevApiKey");
      let next: ConfigStatus;
      if (store) {
        next = await store(cleaned);
        if (next.decider?.provider !== "jev") {
          next = await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ decider: { provider: "jev", enabled: true } }) });
        }
      } else {
        next = await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ decider: { provider: "jev", key: cleaned, enabled: true } }) });
      }
      applyConfig(next);
      setJevKey("");
      setJevReplacing(false);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(null);
    }
  };

  const removeJev = async () => {
    if (busy) return;
    setBusy("removing");
    setError(null);
    setVerdict(null);
    try {
      const store = desktopStore("jevApiKey");
      const next = store
        ? await store("")
        : await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ decider: { key: "" } }) });
      applyConfig(next);
      setJevReplacing(false);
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
    if (!url) { setError(t("keys.jev.custom.needUrl")); return; }
    if (!model) { setError(t("keys.jev.custom.needModel")); return; }
    if (!customSaved.configured && !key) { setError(t("keys.jev.custom.needKey")); return; }
    setBusy("saving");
    setError(null);
    setVerdict(null);
    try {
      const basePatch = { provider: "custom" as const, customBaseUrl: url, customModel: model, customApi, enabled: true };
      const store = desktopStore("customDeciderKey");
      let next: ConfigStatus;
      if (store && key) {
        // Persist endpoint/model/protocol first so the desktop key check validates against the new URL and model.
        await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ decider: { customBaseUrl: url, customModel: model, customApi } }) });
        next = await store(key);
        if (next.decider?.provider !== "custom") {
          next = await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ decider: { provider: "custom", enabled: true } }) });
        }
      } else {
        next = await api<ConfigStatus>("/api/config", {
          method: "PUT",
          body: JSON.stringify({ decider: { ...basePatch, ...(key ? { customKey: key } : {}) } }),
        });
      }
      applyConfig(next);
      setCustomKey("");
      setCustomReplacing(false);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(null);
    }
  };

  const removeCustom = async () => {
    if (busy) return;
    setBusy("removing");
    setError(null);
    setVerdict(null);
    try {
      const store = desktopStore("customDeciderKey");
      const next = store
        ? await store("")
        : await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ decider: { customKey: "" } }) });
      applyConfig(next);
      setCustomReplacing(false);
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

  const customDirty = customUrl.trim() !== serverUrl || customModel.trim() !== serverModel || customApi !== serverApi || Boolean(cleanKey(customKey)) || decider?.provider !== "custom";

  return (
    <div data-jev-decider-panel className="flex flex-col gap-2">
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
          {jevSaved.configured && !jevReplacing ? (
            <div className="flex flex-wrap items-center gap-2">
              <MaskedKey saved={jevSaved} label={t("keys.label.jevDecider")} />
              <button type="button" onClick={() => setJevReplacing(true)} disabled={busy !== null} className="ui-button">
                {t("keys.replace")}
              </button>
              <button type="button" onClick={() => void testDecider()} disabled={busy !== null} className="ui-button">
                {busy === "testing" ? <Loader2 size={12} className="animate-spin" /> : t("keys.test")}
              </button>
              <button type="button" onClick={() => void removeJev()} disabled={busy !== null} className="settings-quiet cursor-pointer text-danger">
                {t("keys.removeKey")}
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="password"
                data-key-input
                value={jevKey}
                onChange={(e) => { setJevKey(e.target.value); setError(null); }}
                onKeyDown={(e) => e.key === "Enter" && void saveJev()}
                disabled={busy !== null}
                placeholder={t("decider.key.placeholder")}
                aria-label={t("decider.key.label")}
                autoComplete="off"
                spellCheck={false}
                className={cn(KEY_FIELD, "min-w-[min(100%,12rem)] flex-1")}
              />
              <button type="button" onClick={() => void saveJev()} disabled={busy !== null || !cleanKey(jevKey)} className="ui-button ui-button-primary">
                {busy === "saving" ? <Loader2 size={12} className="animate-spin" /> : t("common.save")}
              </button>
              {jevReplacing && (
                <button type="button" onClick={() => { setJevReplacing(false); setJevKey(""); }} disabled={busy !== null} className="ui-button">
                  {t("common.cancel")}
                </button>
              )}
            </div>
          )}
          <div className="flex items-center gap-3 text-[12px] leading-4 text-ink-secondary">
            <span>{t("keys.jev.officialHint")}</span>
            <a href="https://typesafe.ai" target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-1 text-accent-text hover:underline">
              {t("keys.row.getKey")}<ExternalLink size={11} aria-hidden="true" />
            </a>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-[12px] text-ink-secondary">
              <span>{t("decider.custom.baseUrl.label")}</span>
              <input
                type="url"
                data-jev-custom-url
                value={customUrl}
                onChange={(e) => { setCustomUrl(e.target.value); setError(null); }}
                disabled={busy !== null}
                placeholder="https://dashscope.aliyuncs.com/compatible-mode/v1"
                autoComplete="off"
                spellCheck={false}
                className={KEY_FIELD}
              />
            </label>
            <label className="flex flex-col gap-1 text-[12px] text-ink-secondary">
              <span>{t("decider.custom.model.label")}</span>
              <input
                type="text"
                data-jev-custom-model
                value={customModel}
                onChange={(e) => { setCustomModel(e.target.value); setError(null); }}
                disabled={busy !== null}
                placeholder="qwen3.8-flash"
                autoComplete="off"
                spellCheck={false}
                className={KEY_FIELD}
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            <label htmlFor="jev-custom-api" className="shrink-0 text-ink-secondary">{t("decider.custom.api.label")}</label>
            <Select
              id="jev-custom-api"
              data-jev-custom-api=""
              variant="hairline"
              size="sm"
              value={customApi}
              disabled={busy !== null}
              onChange={(e) => setCustomApi(e.target.value as CustomApi)}
              className="min-w-[180px]"
            >
              <option value="chat">{t("decider.custom.api.chat")}</option>
              <option value="systemone">{t("decider.custom.api.systemone")}</option>
              <option value="decisions">{t("decider.custom.api.decisions")}</option>
            </Select>
          </div>

          {customSaved.configured && !customReplacing ? (
            <div className="flex flex-wrap items-center gap-2">
              <MaskedKey saved={customSaved} label={t("decider.custom.key.label")} />
              {customDirty && (
                <button type="button" onClick={() => void saveCustom()} disabled={busy !== null} className="ui-button ui-button-primary">
                  {busy === "saving" ? <Loader2 size={12} className="animate-spin" /> : t("common.save")}
                </button>
              )}
              <button type="button" onClick={() => setCustomReplacing(true)} disabled={busy !== null} className="ui-button">
                {t("keys.replace")}
              </button>
              <button type="button" onClick={() => void testDecider()} disabled={busy !== null} className="ui-button">
                {busy === "testing" ? <Loader2 size={12} className="animate-spin" /> : t("keys.test")}
              </button>
              <button type="button" onClick={() => void removeCustom()} disabled={busy !== null} className="settings-quiet cursor-pointer text-danger">
                {t("keys.removeKey")}
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="password"
                data-key-input
                value={customKey}
                onChange={(e) => { setCustomKey(e.target.value); setError(null); }}
                onKeyDown={(e) => e.key === "Enter" && void saveCustom()}
                disabled={busy !== null}
                placeholder={t("decider.custom.key.placeholder")}
                aria-label={t("decider.custom.key.label")}
                autoComplete="off"
                spellCheck={false}
                className={cn(KEY_FIELD, "min-w-[min(100%,12rem)] flex-1")}
              />
              <button type="button" onClick={() => void saveCustom()} disabled={busy !== null || !customUrl.trim() || !customModel.trim() || (!customSaved.configured && !cleanKey(customKey))} className="ui-button ui-button-primary">
                {busy === "saving" ? <Loader2 size={12} className="animate-spin" /> : t("common.save")}
              </button>
              {customReplacing && (
                <button type="button" onClick={() => { setCustomReplacing(false); setCustomKey(""); }} disabled={busy !== null} className="ui-button">
                  {t("common.cancel")}
                </button>
              )}
            </div>
          )}
          <p className="text-[12px] leading-4 text-ink-secondary">{t("keys.jev.customHint")}</p>
        </div>
      )}

      {verdict && <div role="status" className={cn("text-[12px] leading-4", verdict.ok ? "text-success" : "text-danger")}>{verdict.text}</div>}
      {error && <div role="alert" className="text-[12px] leading-4 text-danger">{error}</div>}
    </div>
  );
}

function aliyunImageTestText(result: ImageProviderTest): { ok: boolean; text: string } {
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

  const [modelDraft, setModelDraft] = useState<string | null>(null);
  const [urlDraft, setUrlDraft] = useState(savedUrl);
  const [showAdvanced, setShowAdvanced] = useState(Boolean(savedUrl));
  const [keyDraft, setKeyDraft] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [busy, setBusy] = useState<"saving" | "testing" | "removing" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [verdict, setVerdict] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => { setUrlDraft(savedUrl); }, [savedUrl]);

  const choices = IMAGE_MODEL_CHOICES.aliyun;
  const isPreset = choices.some((choice) => choice.id === savedModel);
  const typingModel = modelDraft !== null || !isPreset;

  const applyConfig = (next: ConfigStatus) => dispatch({ type: "configStatus", config: next });

  const saveModel = async (model: string) => {
    const trimmed = model.trim();
    if (!trimmed || busy) return;
    setBusy("saving");
    setError(null);
    try {
      applyConfig(await api<ConfigStatus>("/api/config", {
        method: "PUT",
        body: JSON.stringify({ imageGen: { primary: { provider: "aliyun", model: trimmed } } }),
      }));
      setModelDraft(null);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(null);
    }
  };

  const saveUrl = async () => {
    if (busy || urlDraft.trim() === savedUrl) return;
    setBusy("saving");
    setError(null);
    try {
      const normalized = urlDraft.trim() ? normalizeImageGenerationUrl(urlDraft.trim()) : "";
      applyConfig(await api<ConfigStatus>("/api/config", {
        method: "PUT",
        body: JSON.stringify({ imageGen: { aliyunUrl: normalized } }),
      }));
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(null);
    }
  };

  const saveKey = async () => {
    const cleaned = cleanKey(keyDraft);
    if (!cleaned || busy) return;
    setBusy("saving");
    setError(null);
    setVerdict(null);
    try {
      const store = desktopStore("aliyunImageApiKey");
      let next = store
        ? await store(cleaned)
        : await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ imageGen: { aliyunKey: cleaned } }) });
      if (next.imageGen?.primary?.provider !== "aliyun") {
        next = await api<ConfigStatus>("/api/config", {
          method: "PUT",
          body: JSON.stringify({ imageGen: { primary: { provider: "aliyun", model: savedModel } } }),
        });
      }
      applyConfig(next);
      setKeyDraft("");
      setReplacing(false);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(null);
    }
  };

  const removeKey = async () => {
    if (busy) return;
    setBusy("removing");
    setError(null);
    setVerdict(null);
    try {
      const store = desktopStore("aliyunImageApiKey");
      const next = store
        ? await store("")
        : await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ imageGen: { aliyunKey: "" } }) });
      applyConfig(next);
      setReplacing(false);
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
    <div data-aliyun-image-panel className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        <label htmlFor="aliyun-image-model" className="shrink-0 text-ink-secondary">{t("keys.imageAliyun.model")}</label>
        <Select
          id="aliyun-image-model"
          data-aliyun-image-model=""
          variant="hairline"
          size="sm"
          value={typingModel ? OTHER_MODEL : savedModel}
          disabled={busy !== null}
          onChange={(e) => {
            if (e.target.value === OTHER_MODEL) setModelDraft(savedModel);
            else { setModelDraft(null); void saveModel(e.target.value); }
          }}
          className="min-w-[210px] flex-1"
        >
          {choices.map((choice) => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
          <option value={OTHER_MODEL}>{t("imageGen.model.other")}</option>
        </Select>
        {typingModel && (
          <input
            type="text"
            value={modelDraft ?? savedModel}
            onChange={(e) => setModelDraft(e.target.value)}
            onBlur={() => modelDraft !== null && void saveModel(modelDraft)}
            onKeyDown={(e) => e.key === "Enter" && modelDraft !== null && void saveModel(modelDraft)}
            disabled={busy !== null}
            placeholder={IMAGE_DEFAULT_MODELS.aliyun}
            aria-label={t("keys.imageAliyun.customModel")}
            autoComplete="off"
            spellCheck={false}
            className={cn(KEY_FIELD, "w-[180px]")}
          />
        )}
      </div>

      {ownSaved.configured && !replacing ? (
        <div className="flex flex-wrap items-center gap-2">
          <MaskedKey saved={ownSaved} label={t("keys.label.imageAliyun")} />
          <button type="button" onClick={() => setReplacing(true)} disabled={busy !== null} className="ui-button">
            {t("keys.replace")}
          </button>
          <button type="button" onClick={() => void test()} disabled={busy !== null} className="ui-button">
            {busy === "testing" ? <Loader2 size={12} className="animate-spin" /> : t("keys.test")}
          </button>
          <button type="button" onClick={() => void removeKey()} disabled={busy !== null} className="settings-quiet cursor-pointer text-danger">
            {t("keys.removeKey")}
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {sharedFromQwen && (
            <div className="flex flex-wrap items-center gap-2 text-[12px] leading-4 text-ink-secondary" data-aliyun-image-shared>
              <span className="flex-1">{t("keys.imageAliyun.reusingQwen")}</span>
              <button type="button" onClick={() => void test()} disabled={busy !== null} className="ui-button">
                {busy === "testing" ? <Loader2 size={12} className="animate-spin" /> : t("keys.test")}
              </button>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="password"
              data-key-input
              value={keyDraft}
              onChange={(e) => { setKeyDraft(e.target.value); setError(null); }}
              onKeyDown={(e) => e.key === "Enter" && void saveKey()}
              disabled={busy !== null}
              placeholder={sharedFromQwen ? t("keys.imageAliyun.overridePlaceholder") : "sk-…"}
              aria-label={t("keys.label.imageAliyun")}
              autoComplete="off"
              spellCheck={false}
              className={cn(KEY_FIELD, "min-w-[min(100%,12rem)] flex-1")}
            />
            <button type="button" onClick={() => void saveKey()} disabled={busy !== null || !cleanKey(keyDraft)} className="ui-button ui-button-primary">
              {busy === "saving" ? <Loader2 size={12} className="animate-spin" /> : t("common.save")}
            </button>
            {replacing && (
              <button type="button" onClick={() => { setReplacing(false); setKeyDraft(""); }} disabled={busy !== null} className="ui-button">
                {t("common.cancel")}
              </button>
            )}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 text-[12px] leading-4 text-ink-secondary">
        <a href="https://bailian.console.aliyun.com/cn-beijing/model/settings/api-key" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent-text hover:underline">
          {t("keys.row.getKey")}<ExternalLink size={11} aria-hidden="true" />
        </a>
        <button
          type="button"
          onClick={() => setShowAdvanced((open) => !open)}
          className="inline-flex cursor-pointer items-center gap-1 text-ink-secondary hover:text-ink"
        >
          {showAdvanced ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          {t("keys.imageAliyun.endpointToggle")}
        </button>
      </div>

      {showAdvanced && (
        <label className="flex flex-col gap-1 text-[12px] text-ink-secondary">
          <span>{t("keys.imageAliyun.endpointLabel")}</span>
          <input
            type="url"
            value={urlDraft}
            onChange={(e) => { setUrlDraft(e.target.value); setError(null); }}
            onBlur={() => void saveUrl()}
            onKeyDown={(e) => e.key === "Enter" && void saveUrl()}
            disabled={busy !== null}
            placeholder={ALIYUN_IMAGE_DEFAULT_BASE_URL}
            autoComplete="off"
            spellCheck={false}
            className={KEY_FIELD}
          />
        </label>
      )}

      {verdict && <div role="status" className={cn("text-[12px] leading-4", verdict.ok ? "text-success" : "text-danger")}>{verdict.text}</div>}
      {error && <div role="alert" className="text-[12px] leading-4 text-danger">{error}</div>}
    </div>
  );
}
