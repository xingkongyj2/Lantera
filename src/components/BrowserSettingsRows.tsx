import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Check, CheckCircle2, Copy, Download, Loader2, RefreshCw } from "lucide-react";

import { productName } from "@/lib/brand";
import { useCopyFeedback } from "@/lib/copy-text";
import { browserAvailable, browserUnavailableReason, builtInBrowserEnabled } from "@/lib/feature-flags";
import { t } from "@/lib/i18n";
import type { ExternalBrowserProbe, ExternalProfileImportResult } from "@/state/config-status";
import { api, type ConfigStatus } from "@/state/store";
import { Select } from "./Select";
import { MoreText, Segmented, SettingRow, Switch } from "./SettingsPrimitives";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";

/** Saves one config change through PATCH /api/config, one at a time, and shows the server's answer or its error. */
export function useConfigSave() {
  const dispatch = useStoreDispatch();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const save = async (patch: Record<string, unknown>): Promise<boolean> => {
    if (saving) return false;
    setSaving(true);
    setError("");
    try {
      const config: ConfigStatus = await api("/api/config", {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      dispatch({ type: "configStatus", config });
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("settings.experimental.error"));
      return false;
    } finally {
      setSaving(false);
    }
  };
  return { saving, error, save };
}

export function BuiltInBrowserRow() {
  const state = useStoreSelector((s) => ({ config: s.config }), sameFields);
  const browser = builtInBrowserEnabled(state.config);
  const desktopBrowser = browserAvailable(state.config);
  const browserInstallable = state.config?.browserEngine?.installable === true;
  const browserBlockedOnWindows = window.ogb?.platform === "win32" && !desktopBrowser && !browserInstallable;
  const withoutChrome = desktopBrowser && browser && state.config?.browserEngine?.noChrome === true;
  const myChrome = state.config?.browserEngine?.myChrome === true;
  const { saving, error, save } = useConfigSave();

  return (
    <SettingRow
    title={t("settings.browser.rowTitle")}
    // While it's on, the line says how it stands (Ready, or that it installs on first use), not what the switch does.
    subtitle={desktopBrowser
        ? browser
        ? withoutChrome ? t("settings.browser.noChrome") : t("settings.ai.ready")
        : t("settings.browser.offShort")
        : browserBlockedOnWindows
        ? t("settings.experimental.browserWindows")
        : browserInstallable ? (browser ? t("settings.browser.installsFirst") : t("settings.browser.notInstalledShort"))
        : browserUnavailableReason(state.config)}
    message={withoutChrome || error ? <>
      {withoutChrome && <p>{t("settings.browser.noChromeFix", { app: productName() })}{myChrome && ` ${t("settings.browser.noChromeMyChrome")}`}</p>}
      {error && <p role="alert" className="text-danger">{error}</p>}
    </> : null}
    >
      <Switch
          checked={browser}
          aria-label={t("settings.experimental.browserAria")}
          disabled={saving || (!browser && !desktopBrowser && !browserInstallable)}
          onClick={() => void save({ features: { browser: !browser } })}
          className="disabled:cursor-wait disabled:opacity-50"
      />
    </SettingRow>
  );
}

/** Self-hosted servers only, for the owner: browserEngine.egress.localNetwork lets bots' browsers open this server's
 * own sites and its local network. Lantera's own ports, cloud metadata and link-local addresses stay closed. */
export function ServerSitesRow() {
  const state = useStoreSelector((s) => ({ config: s.config }), sameFields);
  const on = state.config?.browserEngine?.serverSites;
  const { saving, error, save } = useConfigSave();
  if (on === undefined || !builtInBrowserEnabled(state.config)) return null;

  return (
    <SettingRow
      title={t("settings.browser.localSites")}
      subtitle={t("settings.browser.localSitesPlain")}
      message={error ? <p role="alert" className="text-danger">{error}</p> : null}
    >
      <Switch
        checked={on}
        aria-label={t("settings.browser.serverSites")}
        disabled={saving}
        onClick={() => void save({ browserEngine: { egress: { localNetwork: !on } } })}
        className="disabled:cursor-wait disabled:opacity-50"
      />
    </SettingRow>
  );
}

/** Owner-only unauthenticated SOCKS5 upstream for public destinations. The endpoint is write-only in the UI. */
export function BrowserProxyRow() {
  const state = useStoreSelector((s) => ({ config: s.config }), sameFields);
  const configured = state.config?.browserEngine?.proxyConfigured === true;
  const saved = state.config?.browserEngine?.proxySaved === true || configured;
  const [endpoint, setEndpoint] = useState("");
  const { saving, error, save } = useConfigSave();
  if (!builtInBrowserEnabled(state.config) && !saved) return null;

  return (
    <SettingRow
      title={t("settings.browser.proxy")}
      subtitle={configured ? t("settings.browser.proxyConfigured") : saved ? t("settings.browser.proxyInactive") : t("settings.browser.proxyDetail")}
      message={error ? <p role="alert" className="text-danger">{error}</p> : null}
    >
      <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
        <input
          aria-label={t("settings.browser.proxy")}
          autoComplete="off"
          spellCheck={false}
          placeholder="socks5://127.0.0.1:1080"
          value={endpoint}
          onChange={(event) => setEndpoint(event.target.value)}
          className="min-w-0 flex-1 rounded-lg border border-control bg-app px-3 py-2 text-[13px] text-ink sm:w-64 sm:flex-none"
        />
        <button type="button" disabled={saving || !endpoint.trim()} onClick={() => void save({ browserEngine: { egress: { proxy: endpoint.trim() } } })} className="rounded-lg bg-control px-3 py-2 text-[13px] text-ink disabled:opacity-50">
          {t("settings.browser.proxySave")}
        </button>
        {saved ? <button type="button" disabled={saving} onClick={() => void save({ browserEngine: { egress: { proxy: "" } } })} className="rounded-lg bg-control px-3 py-2 text-[13px] text-ink disabled:opacity-50">{t("settings.browser.proxyClear")}</button> : null}
      </div>
    </SettingRow>
  );
}

const REMOTE_DEBUG_URL = "chrome://inspect/#remote-debugging";

function formatImportedBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${bytes} B`;
}

function formatImportError(result: ExternalProfileImportResult): string {
  if (result.errorCode === "source_running") {
    return t("settings.browser.externalImportSourceRunning", { browser: result.browser ?? "Chrome" });
  }
  if (result.errorCode === "target_running") {
    return t("settings.browser.externalImportTargetRunning");
  }
  if (result.errorCode === "source_not_found") {
    return t("settings.browser.externalImportNotFound");
  }
  return result.error || t("settings.browser.externalImportFailed");
}

/** Lets the user switch between Lantera's isolated built-in browser and direct CDP control of an external browser, with live auto-detection. */
export function BrowserControlModeRow() {
  const state = useStoreSelector((s) => ({ config: s.config }), sameFields);
  const mode: "built-in" | "external" = state.config?.browserEngine?.mode === "external" ? "external" : "built-in";
  const savedExternalProfile: "dedicated" | "existing" = state.config?.browserEngine?.externalProfile === "existing" ? "existing" : "dedicated";
  const savedCdpUrl = state.config?.browserEngine?.attachCdpUrl ?? "";
  const { saving, error, save } = useConfigSave();
  const [checking, setChecking] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ExternalProfileImportResult | null>(null);
  const [probe, setProbe] = useState<ExternalBrowserProbe | null>(null);
  const [checkError, setCheckError] = useState("");
  const [pendingExternal, setPendingExternal] = useState(false);
  const [profileDraft, setProfileDraft] = useState<"dedicated" | "existing">(savedExternalProfile);
  const [cdpDraft, setCdpDraft] = useState(savedCdpUrl);
  const [showCustomCdp, setShowCustomCdp] = useState(Boolean(savedCdpUrl));
  const { state: copyState, copy: copyRemoteDebugUrl } = useCopyFeedback(REMOTE_DEBUG_URL);
  const copied = copyState === "copied";

  useEffect(() => {
    setProfileDraft(savedExternalProfile);
  }, [savedExternalProfile]);

  useEffect(() => {
    setCdpDraft(savedCdpUrl);
    if (savedCdpUrl) setShowCustomCdp(true);
  }, [savedCdpUrl]);

  const runCheck = useCallback(async (cdpUrl?: string, externalProfile?: "dedicated" | "existing"): Promise<ExternalBrowserProbe | null> => {
    setChecking(true);
    setCheckError("");
    try {
      const payload: Record<string, string> = {};
      if (cdpUrl !== undefined) payload.cdpUrl = cdpUrl;
      if (externalProfile !== undefined) payload.externalProfile = externalProfile;
      const result: ExternalBrowserProbe = await api("/api/browser-engine/external-check", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setProbe(result);
      return result;
    } catch (cause) {
      setProbe(null);
      setCheckError(cause instanceof Error ? cause.message : t("settings.browser.externalCheckFailed"));
      return null;
    } finally {
      setChecking(false);
    }
  }, []);

  const runLaunch = useCallback(async (cdpUrl?: string, externalProfile?: "dedicated" | "existing"): Promise<ExternalBrowserProbe | null> => {
    setLaunching(true);
    setCheckError("");
    try {
      const payload: Record<string, string> = {};
      if (cdpUrl !== undefined) payload.cdpUrl = cdpUrl;
      if (externalProfile !== undefined) payload.externalProfile = externalProfile;
      const result: ExternalBrowserProbe = await api("/api/browser-engine/external-launch", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setProbe(result);
      return result;
    } catch (cause) {
      setCheckError(cause instanceof Error ? cause.message : t("settings.browser.externalCheckFailed"));
      return null;
    } finally {
      setLaunching(false);
    }
  }, []);

  useEffect(() => {
    if (mode !== "external") return;
    setPendingExternal(false);
    void runCheck(undefined, savedExternalProfile);
  }, [mode, savedCdpUrl, savedExternalProfile, runCheck]);

  if (!builtInBrowserEnabled(state.config)) return null;

  const busy = saving || checking || launching || importing;
  const activeProfile = mode === "external" ? savedExternalProfile : profileDraft;

  const runImport = useCallback(async () => {
    setImporting(true);
    setImportResult(null);
    setCheckError("");
    try {
      const result: ExternalProfileImportResult = await api("/api/browser-engine/external-import", {
        method: "POST",
        body: JSON.stringify({}),
      });
      setImportResult(result);
      if (result.ok) {
        await runLaunch("", "dedicated");
      }
    } catch (cause) {
      setImportResult({
        ok: false,
        profiles: [],
        copiedFiles: 0,
        copiedBytes: 0,
        skippedEntries: 0,
        errorCode: "copy_failed",
        error: cause instanceof Error ? cause.message : t("settings.browser.externalImportFailed"),
      });
    } finally {
      setImporting(false);
    }
  }, [runLaunch]);

  const tryEnableExternal = async (overrideCdpUrl?: string, overrideProfile?: "dedicated" | "existing") => {
    if (busy) return;
    const nextProfile = overrideProfile ?? activeProfile;
    setPendingExternal(true);
    let result = await runCheck(overrideCdpUrl, nextProfile);
    if (result && !result.available && result.canAutoLaunch) {
      result = (await runLaunch(overrideCdpUrl, nextProfile)) ?? result;
    }
    if (!result?.available && !result?.canAutoLaunch) return;
    const patch: Record<string, unknown> = { mode: "external", externalProfile: nextProfile };
    if (overrideCdpUrl !== undefined) patch.attachCdpUrl = overrideCdpUrl;
    const ok = await save({ browserEngine: patch });
    if (ok) setPendingExternal(false);
  };

  const switchMode = async (next: "built-in" | "external") => {
    if (next === mode || busy) return;
    if (next === "external") {
      await tryEnableExternal(undefined, activeProfile);
      return;
    }
    setPendingExternal(false);
    setProbe(null);
    setCheckError("");
    await save({ browserEngine: { mode: "built-in" } });
  };

  const switchExternalProfile = async (nextProfile: "dedicated" | "existing") => {
    if (busy) return;
    setProfileDraft(nextProfile);
    if (nextProfile === "dedicated") {
      setCdpDraft("");
      setShowCustomCdp(false);
      await tryEnableExternal("", "dedicated");
      return;
    }
    await tryEnableExternal(cdpDraft.trim() || undefined, "existing");
  };

  const saveCdp = async () => {
    const trimmed = cdpDraft.trim();
    if (mode !== "external") {
      await tryEnableExternal(trimmed, trimmed ? "existing" : activeProfile);
      return;
    }
    const patch: Record<string, unknown> = { attachCdpUrl: trimmed };
    if (trimmed) patch.externalProfile = "existing";
    const ok = await save({ browserEngine: patch });
    if (ok && trimmed === savedCdpUrl) void runCheck(trimmed, trimmed ? "existing" : activeProfile);
  };

  const clearCdp = async () => {
    setCdpDraft("");
    const ok = await save({ browserEngine: { attachCdpUrl: "" } });
    if (ok && savedCdpUrl === "") void runCheck("", activeProfile);
  };

  const isDedicatedProbe = probe ? probe.dedicatedProfile === true : (!savedCdpUrl && activeProfile === "dedicated");
  const unavailableHeadline = probe && !probe.available
    ? probe.reasonCode === "configured_unreachable"
      ? t("settings.browser.externalUnavailableConfigured", { endpoint: probe.checkedEndpoint ?? (cdpDraft.trim() || savedCdpUrl || "CDP") })
      : probe.reasonCode === "no_browser_found"
        ? t("settings.browser.externalUnavailableNone")
        : probe.installedBrowsers?.length
          ? t("settings.browser.externalUnavailableInstalled", { browsers: probe.installedBrowsers.join(" / ") })
          : t("settings.browser.externalUnavailableOff")
    : "";

  const dedicatedImportBlock = probe?.dedicatedProfile ? (
    <div className="flex flex-col gap-2 px-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11.5px] leading-relaxed text-ink-secondary">
          {probe.importedFrom
            ? t("settings.browser.externalImportedSummary", { browser: probe.importedFrom.sourceBrowser, count: probe.importedFrom.profiles.length })
            : t(typeof window !== "undefined" && window.ogb?.platform === "win32" ? "settings.browser.externalDedicatedHintWin" : "settings.browser.externalDedicatedHint")}
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={() => void runImport()}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-control px-2.5 py-1 text-[11.5px] font-medium text-ink hover:bg-raised-hover disabled:opacity-50"
        >
          <Download size={11} aria-hidden="true" />
          {probe.importedFrom ? t("settings.browser.externalReimportButton") : t("settings.browser.externalImportButton")}
        </button>
      </div>
      {importing ? (
        <div className="flex items-center gap-2 text-[12px] text-ink-secondary">
          <Loader2 size={13} className="shrink-0 animate-spin" aria-hidden="true" />
          <span>{t("settings.browser.externalImporting")}</span>
        </div>
      ) : importResult?.ok ? (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-500/[0.08] px-3 py-2 text-[12px] text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 size={14} className="shrink-0" aria-hidden="true" />
          <span>
            {t("settings.browser.externalImportDone", {
              browser: importResult.browser ?? "Chrome",
              profiles: importResult.profiles.length,
              files: importResult.copiedFiles,
              size: formatImportedBytes(importResult.copiedBytes),
            })}
          </span>
        </div>
      ) : importResult && !importResult.ok ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-500/[0.09] px-3 py-2 text-[12px] text-amber-800 dark:text-amber-300">
          <span className="flex min-w-0 items-start gap-2">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{formatImportError(importResult)}</span>
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() => void runImport()}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-ink px-2.5 py-1 text-[11.5px] font-medium text-white disabled:opacity-50 dark:bg-white dark:text-black"
          >
            <RefreshCw size={11} aria-hidden="true" />
            {t("settings.browser.externalImportRetry")}
          </button>
        </div>
      ) : null}
    </div>
  ) : null;

  const showStatusPanel = mode === "external" || pendingExternal;
  const statusBlock = showStatusPanel ? (
    <div className="mt-1 flex flex-col gap-2.5" data-testid="external-browser-status">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t("settings.browser.externalProfileAria")}>
        <button
          type="button"
          disabled={busy}
          onClick={() => void switchExternalProfile("dedicated")}
          aria-pressed={activeProfile === "dedicated" && !savedCdpUrl}
          className={`cursor-pointer rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-colors disabled:opacity-50 ${
            activeProfile === "dedicated" && !savedCdpUrl
              ? "bg-ink text-white dark:bg-white dark:text-black"
              : "bg-control text-ink-secondary hover:bg-raised-hover hover:text-ink"
          }`}
        >
          {t("settings.browser.externalProfileDedicated")}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void switchExternalProfile("existing")}
          aria-pressed={activeProfile === "existing" || Boolean(savedCdpUrl)}
          className={`cursor-pointer rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-colors disabled:opacity-50 ${
            activeProfile === "existing" || Boolean(savedCdpUrl)
              ? "bg-ink text-white dark:bg-white dark:text-black"
              : "bg-control text-ink-secondary hover:bg-raised-hover hover:text-ink"
          }`}
        >
          {t("settings.browser.externalProfileExisting")}
        </button>
      </div>

      {launching ? (
        <div className="flex items-center gap-2 text-[12px] text-ink-secondary">
          <Loader2 size={13} className="shrink-0 animate-spin" aria-hidden="true" />
          <span>
            {isDedicatedProbe
              ? t("settings.browser.externalLaunchingDedicated", { browser: probe?.launchableBrowser ?? "Chrome" })
              : t("settings.browser.externalLaunching", { browser: probe?.launchableBrowser ?? "Chrome" })}
          </span>
        </div>
      ) : checking ? (
        <div className="flex items-center gap-2 text-[12px] text-ink-secondary">
          <Loader2 size={13} className="shrink-0 animate-spin" aria-hidden="true" />
          <span>{t("settings.browser.externalChecking")}</span>
        </div>
      ) : probe?.available && mode === "external" ? (
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-500/[0.08] px-3 py-2 text-[12px] text-emerald-700 dark:text-emerald-300">
            <span className="flex min-w-0 items-center gap-2">
              <CheckCircle2 size={14} className="shrink-0" aria-hidden="true" />
              <span>
                {probe.dedicatedProfile
                  ? t("settings.browser.externalReadyDedicated", { browser: probe.browser ?? "Chrome", endpoint: probe.endpoint ?? "" })
                  : probe.needsApproval
                    ? t("settings.browser.externalReadyApproval", { browser: probe.browser ?? "Chrome", endpoint: probe.endpoint ?? "" })
                    : t("settings.browser.externalReady", { browser: probe.browser ?? "Chrome", endpoint: probe.endpoint ?? "" })}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-2.5">
              <button type="button" disabled={busy} onClick={() => void runCheck(undefined, activeProfile)} className="inline-flex cursor-pointer items-center gap-1 font-medium underline-offset-2 hover:underline">
                <RefreshCw size={11} aria-hidden="true" />
                {t("settings.browser.externalRecheck")}
              </button>
              <button type="button" onClick={() => setShowCustomCdp((open) => !open)} className="cursor-pointer opacity-80 hover:opacity-100">
                {t("settings.browser.externalCustomCdp")}
              </button>
            </span>
          </div>
          {dedicatedImportBlock}
        </div>
      ) : probe?.canAutoLaunch && mode === "external" ? (
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-500/[0.08] px-3 py-2 text-[12px] text-emerald-700 dark:text-emerald-300">
            <span className="flex min-w-0 items-center gap-2">
              <CheckCircle2 size={14} className="shrink-0" aria-hidden="true" />
              <span>
                {probe.dedicatedProfile
                  ? t("settings.browser.externalReadyDedicatedAutoLaunch", { browser: probe.launchableBrowser ?? "Chrome" })
                  : t("settings.browser.externalReadyAutoLaunch", { browser: probe.launchableBrowser ?? "Chrome" })}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-2.5">
              <button type="button" disabled={busy} onClick={() => void runLaunch(undefined, activeProfile)} className="cursor-pointer font-medium underline-offset-2 hover:underline">
                {t("settings.browser.externalLaunchNow", { browser: probe.launchableBrowser ?? "Chrome" })}
              </button>
              <button type="button" disabled={busy} onClick={() => void runCheck(undefined, activeProfile)} className="inline-flex cursor-pointer items-center gap-1 opacity-80 hover:opacity-100">
                <RefreshCw size={11} aria-hidden="true" />
                {t("settings.browser.externalRecheck")}
              </button>
            </span>
          </div>
          {dedicatedImportBlock}
        </div>
      ) : (probe || checkError) ? (
        <div role="alert" className="flex flex-col gap-2 rounded-xl bg-amber-500/[0.09] px-3 py-2.5 text-[12px] leading-relaxed text-ink">
          <div className="flex items-start gap-2 font-medium text-amber-800 dark:text-amber-300">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>
              {checkError || unavailableHeadline}
              {mode !== "external" ? ` ${t("settings.browser.externalStayedBuiltIn")}` : ""}
            </span>
          </div>
          <div className="flex flex-col gap-1.5 pl-[22px] text-ink-secondary">
            {isDedicatedProbe ? (
              <p>{t("settings.browser.externalDedicatedUnavailableHint")}</p>
            ) : (
              <>
                <p>{t("settings.browser.externalHintStep1")}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="rounded-md bg-inset px-2 py-0.5 font-mono text-[11.5px] text-ink select-all">{REMOTE_DEBUG_URL}</code>
                  <button
                    type="button"
                    onClick={copyRemoteDebugUrl}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-control px-2 py-0.5 text-[11.5px] text-ink hover:bg-raised-hover"
                  >
                    {copied ? <Check size={11} aria-hidden="true" /> : <Copy size={11} aria-hidden="true" />}
                    {copied ? t("settings.browser.externalCopied") : t("settings.browser.externalCopyUrl")}
                  </button>
                </div>
                <p>{t("settings.browser.externalHintStep2")}</p>
              </>
            )}
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => (mode === "external" ? void runCheck(undefined, activeProfile) : void tryEnableExternal(cdpDraft.trim() || undefined, activeProfile))}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-ink px-3 py-1 text-[11.5px] font-medium text-white disabled:opacity-50 dark:bg-white dark:text-black"
              >
                <RefreshCw size={11} aria-hidden="true" />
                {mode === "external" ? t("settings.browser.externalRecheck") : t("settings.browser.externalRecheckAndSwitch")}
              </button>
              {mode === "external" ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void switchMode("built-in")}
                  className="cursor-pointer rounded-full bg-control px-3 py-1 text-[11.5px] text-ink hover:bg-raised-hover disabled:opacity-50"
                >
                  {t("settings.browser.externalSwitchBack")}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => { setPendingExternal(false); setProbe(null); setCheckError(""); }}
                  className="cursor-pointer rounded-full bg-control px-3 py-1 text-[11.5px] text-ink-secondary hover:bg-raised-hover disabled:opacity-50"
                >
                  {t("settings.browser.externalDismiss")}
                </button>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {(showCustomCdp || (!isDedicatedProbe && probe && !probe.available && !probe.canAutoLaunch) || Boolean(savedCdpUrl)) ? (
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <input
            aria-label={t("settings.browser.externalCdpAria")}
            autoComplete="off"
            spellCheck={false}
            placeholder={t("settings.browser.externalCdpPlaceholder")}
            value={cdpDraft}
            onChange={(event) => setCdpDraft(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void saveCdp(); } }}
            className="min-w-0 flex-1 rounded-lg border border-control bg-app px-3 py-1.5 text-[12.5px] text-ink sm:max-w-xs"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => void saveCdp()}
            className="cursor-pointer rounded-lg bg-control px-3 py-1.5 text-[12px] text-ink hover:bg-raised-hover disabled:opacity-50"
          >
            {mode === "external" ? t("settings.browser.externalCdpSave") : t("settings.browser.externalCdpSaveAndSwitch")}
          </button>
          {savedCdpUrl ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void clearCdp()}
              className="cursor-pointer rounded-lg bg-control px-3 py-1.5 text-[12px] text-ink-secondary hover:bg-raised-hover disabled:opacity-50"
            >
              {t("settings.browser.externalCdpClear")}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  ) : null;

  return (
    <div data-testid="browser-control-mode" className="contents">
      <SettingRow
        title={t("settings.browser.modeTitle")}
        subtitle={mode === "external"
          ? (isDedicatedProbe ? t("settings.browser.modeExternalDedicatedSubtitle") : t("settings.browser.modeExternalSubtitle"))
          : t("settings.browser.modeBuiltInSubtitle")}
        message={(statusBlock || error) ? <>
          {statusBlock}
          {error && <p role="alert" className="text-danger">{error}</p>}
        </> : null}
      >
        <Segmented<"built-in" | "external">
          value={mode}
          label={t("settings.browser.modeAria")}
          disabled={busy}
          options={[
            { value: "built-in", label: t("settings.browser.modeBuiltIn") },
            { value: "external", label: t("settings.browser.modeExternal") },
          ]}
          onChange={(next) => void switchMode(next)}
        />
      </SettingRow>
    </div>
  );
}

/** Lets the user choose the underlying browser engine (`chrome` CDP or `agent-browser`) while keeping the framework uniform. */
export function NewBrowserSettings() {
  const state = useStoreSelector((s) => ({ config: s.config }), sameFields);
  const engine: "chrome" | "agent-browser" = state.config?.browserEngine?.engine === "agent-browser"
    ? "agent-browser"
    : state.config?.browserEngine?.engine === "chrome"
      ? "chrome"
      : window.ogb?.browserPane ? "chrome" : "agent-browser";
  const { saving, error, save } = useConfigSave();

  return (
    <div data-testid="new-browser-settings" className="contents">
      <SettingRow
        title={t("settings.browser.engineTitle")}
        subtitle={<MoreText short={t("settings.browser.engineShort")} long={t("settings.browser.engineDetail", { app: productName() })} />}
        message={error ? <span role="alert" className="text-danger">{error}</span> : undefined}
      >
        <Segmented<"chrome" | "agent-browser">
          value={engine}
          label={t("settings.browser.engineAria")}
          disabled={saving}
          options={[
            { value: "chrome", label: t("settings.browser.engineChrome") },
            { value: "agent-browser", label: t("settings.browser.engineAgentBrowser") },
          ]}
          onChange={(next) => {
            if (next !== engine) void save({ browserEngine: { engine: next } });
          }}
        />
      </SettingRow>
    </div>
  );
}

type BrowserWorkerChoice = "auto" | "qwenApi" | "deepseek" | "openaiCompat" | "openrouter" | "off";

/** Selects the fast API provider for `agent_browser_delegate` isolated multi-step browser tasks. */
export function BrowserWorkerModelRow() {
  const state = useStoreSelector((s) => ({ config: s.config }), sameFields);
  const { saving, error, save } = useConfigSave();
  if (!builtInBrowserEnabled(state.config)) return null;

  const worker = state.config?.browserEngine?.worker;
  const choice: BrowserWorkerChoice = worker?.enabled === false
    ? "off"
    : (worker?.provider === "qwenApi"
      || worker?.provider === "deepseek"
      || worker?.provider === "openaiCompat"
      || worker?.provider === "openrouter"
      ? worker.provider
      : "auto");

  return (
    <SettingRow
      title={t("settings.browser.workerTitle")}
      subtitle={t("settings.browser.workerSubtitle")}
      message={error ? <span role="alert" className="text-danger">{error}</span> : undefined}
    >
      <Select
        aria-label={t("settings.browser.workerAria")}
        value={choice}
        disabled={saving}
        onChange={(event) => {
          const next = event.target.value as BrowserWorkerChoice;
          if (next === "off") {
            void save({ browserEngine: { worker: { enabled: false } } });
          } else {
            void save({ browserEngine: { worker: { enabled: true, provider: next } } });
          }
        }}
      >
        <option value="auto">{t("settings.browser.workerAuto")}</option>
        <option value="qwenApi">Qwen API</option>
        <option value="deepseek">DeepSeek</option>
        <option value="openaiCompat">{t("settings.browser.workerOpenaiCompat")}</option>
        <option value="openrouter">OpenRouter</option>
        <option value="off">{t("settings.browser.workerOff")}</option>
      </Select>
    </SettingRow>
  );
}
