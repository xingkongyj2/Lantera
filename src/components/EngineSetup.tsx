import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Copy, Download, ExternalLink, KeyRound, Loader2, LogIn, TerminalSquare, X } from "lucide-react";
import { api, ApiError, type InstanceInfo, useStore } from "@/state/store";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { engineDisplayName } from "@/lib/engine-name";
import { copyText } from "@/lib/copy-text";
import { DEVICE_SIGN_IN_COPY, DeviceSignIn, deviceSignInProvider } from "./DeviceSignIn";
import { EngineBrowserSignIn } from "./EngineBrowserSignIn";
import { ClaudeSignIn } from "./ClaudeSignIn";
import { RefreshEngines } from "./EngineLibrary";
import { AppCopyNotice, AppCopySetup } from "./EngineAppCopy";
import { CliProgressBar } from "./CliEnginePanel";
import {
  installCommandFor,
  isEngineJobActive,
  noteAppCopySwitch,
  startEngineInstall,
  useEngineInstallJob,
} from "@/state/engine-install";

export { installCommandFor };
import { keyEntry, type KeyId } from "./keys/key-catalog";
import { keyForInstance, openKeysFor } from "./keys/key-focus";
import { KeyRow } from "./keys/KeyRow";
import { apiKeySetup, hasSavedApiKey, isApiKeyEngine, needsCli, needsSignIn, offersSignIn } from "@/lib/engine-sign-in";

export { hasSavedApiKey, isApiKeyEngine, needsCli, needsSignIn, offersSignIn, openKeysFor };

export function serverTerminal(cloudHome: boolean): boolean {
  return Boolean(window.ogb?.openInstallTerminal) && window.ogb?.remoteClient?.active !== true && !cloudHome;
}

export function CommandRow({
  command,
  actionLabel,
  compact = false,
  allowTerminal = true,
}: {
  command: string;
  actionLabel: string;
  compact?: boolean;
  allowTerminal?: boolean;
}) {
  const [status, setStatus] = useState<"copied" | "failed" | "opened" | null>(null);
  const canOpen = typeof window !== "undefined" && allowTerminal && serverTerminal(false);

  const settle = (next: "copied" | "failed" | "opened") => {
    setStatus(next);
    window.setTimeout(() => setStatus(null), 2200);
  };

  const copy = async () => {
    const result = await copyText(command);
    if (result !== "empty") settle(result);
  };
  const copyIcon = (size: number) => status === "copied" ? <Check size={size} className="text-success" />
    : status === "failed" ? <X size={size} className="text-danger" /> : <Copy size={size} />;

  const openTerminal = async () => {
    const opened = await window.ogb!.openInstallTerminal!(command);
    settle(opened ? "opened" : "copied");
  };

  if (compact) {
    return (
      <div className="mt-2 flex min-w-0 items-center gap-1.5 rounded-lg border border-hairline/50 bg-app px-2 py-1.5">
        <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink-secondary" title={command}>
          {command}
        </code>
        <button
          type="button"
          onClick={() => void copy()}
          aria-label={t("engineSetup.copyCommand")}
          title={t("engineSetup.copyCommand")}
          className="flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-ink-secondary hover:bg-control hover:text-ink"
        >
          {copyIcon(12)}
          {t(status === "copied" ? "engineSetup.copied" : status === "failed" ? "common.copyFailed" : "engineSetup.copy")}
        </button>
        {canOpen && (
          <button
            type="button"
            onClick={() => void openTerminal()}
            aria-label={actionLabel}
            title={actionLabel}
            className="ui-button ui-button-sm ui-button-primary shrink-0"
          >
            {status === "opened" ? <Check size={12} /> : <TerminalSquare size={12} />}
            {status === "opened" ? t("engineSetup.opened") : t("engineSetup.terminal")}
          </button>
        )}
        <span aria-live="polite" className="sr-only">
          {status === "opened" ? t("engineSetup.openedHint") : ""}
        </span>
      </div>
    );
  }

  return (
    <div className="mt-3">
      <div className="flex min-w-0 items-center gap-2 rounded-lg border border-hairline/50 bg-app px-2.5 py-2">
        <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-ink-secondary" title={command}>
          {command}
        </code>
        {canOpen && (
          <button
            type="button"
            onClick={() => void copy()}
            aria-label={t("engineSetup.copyCommand")}
            title={t("engineSetup.copyCommand")}
            className="flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-[12px] font-medium text-ink-secondary hover:bg-control hover:text-ink"
          >
            {copyIcon(12)}
            {t(status === "copied" ? "engineSetup.copied" : status === "failed" ? "common.copyFailed" : "engineSetup.copy")}
          </button>
        )}
      </div>

      {canOpen ? (
        <>
          <button
            type="button"
            onClick={() => void openTerminal()}
            className="ui-button ui-button-primary mt-2 w-full whitespace-nowrap"
          >
            {status === "opened" ? <Check size={14} /> : <TerminalSquare size={14} />}
            {status === "opened" ? t("engineSetup.terminalOpened") : actionLabel}
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={() => void copy()}
          className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-control px-3 py-2 text-[13px] font-semibold text-ink hover:bg-raised-hover"
        >
          {copyIcon(14)}
          {t(status === "copied" ? "engineSetup.commandCopied" : status === "failed" ? "common.copyFailed" : "engineSetup.copyCommand")}
        </button>
      )}
    </div>
  );
}

function ServerEngineInstall({ instance, mode, command, quiet = false, simple = false }: { instance: InstanceInfo; mode: "install" | "update"; command: string | null; quiet?: boolean; simple?: boolean }) {
  const { dispatch, refreshModels } = useStore();
  const job = useEngineInstallJob(instance.instanceId);
  const activeJob = isEngineJobActive(job) ? job : undefined;
  const failedJob = job?.phase === "failed" ? job : undefined;
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const standalone = instance.install?.server?.standalone;
  // The app installs its own build without npm; the npm command only helps when the server has npm.
  const terminalCommand = standalone && !instance.install?.server?.package ? null : command;

  const run = async () => {
    if (busy || activeJob) return;
    setError(null);
    if (simple) {
      try {
        const response = await startEngineInstall(instance.instanceId, api);
        if (Array.isArray(response.instances)) {
          noteAppCopySwitch(instance.instanceId, response.usingAppCopy === true);
          dispatch({ type: "instances", instances: response.instances as InstanceInfo[] });
          await refreshModels(instance.instanceId).catch(() => {});
        }
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      }
      return;
    }
    setBusy(true);
    setDone(false);
    try {
      const { instances, usingAppCopy } = await api(`/api/instances/${encodeURIComponent(instance.instanceId)}/install`, { method: "POST" });
      noteAppCopySwitch(instance.instanceId, usingAppCopy === true);
      const installed = (instances as InstanceInfo[] | undefined)?.find((candidate) => candidate.instanceId === instance.instanceId);
      if (instances) dispatch({ type: "instances", instances });
      if (installed?.snapshot.state !== "available") {
        throw new Error(t("engineSetup.installNotVerified", { reason: installed?.snapshot.reason ?? t("engineSetup.noReason") }));
      }
      setDone(true);
      await refreshModels(instance.instanceId).catch(() => {});
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  if (activeJob) {
    return <div className="mt-3"><CliProgressBar job={activeJob} /></div>;
  }

  const shownError = error ?? (simple ? failedJob?.error : null);
  return (
    <div className="mt-3 space-y-2">
      <button
        type="button"
        disabled={busy}
        onClick={() => void run()}
        className={cn("ui-button w-full disabled:cursor-wait",
          !quiet && "ui-button-primary")}
      >
        {busy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
        {busy
          ? t("engineSetup.serverInstalling")
          : t(mode === "update" ? "engineSetup.serverUpdate" : "engineSetup.serverInstall", { name: engineDisplayName(instance) })}
      </button>
      {standalone && mode === "install" && !busy && !done && !simple && (
        <p className="text-center text-[11px] text-ink-tertiary">
          {/* Decimal megabytes, as macOS and Windows show file sizes. */}
          {t("engineSetup.standaloneDownloadNote", { mb: Math.max(1, Math.round(standalone.downloadBytes / 1_000_000)) })}
        </p>
      )}
      {done && !busy && <p role="status" className="text-center text-[11px] text-success">{t("engineSetup.installVerified")}</p>}
      {!busy && !simple && <AppCopyNotice instance={instance} />}
      {shownError && <p role="alert" className="whitespace-pre-wrap text-[12px] leading-relaxed text-danger">{shownError}</p>}
      {terminalCommand && !simple && (
        <details className="rounded-lg border border-hairline/50 bg-app px-2.5 py-2 text-[12px] text-ink-secondary">
          <summary className="cursor-pointer select-none">{t("engineSetup.preferTerminal")}</summary>
          <CommandRow command={terminalCommand} actionLabel={t(mode === "update" ? "engineSetup.openUpdate" : "engineSetup.openInstall")} compact allowTerminal />
        </details>
      )}
    </div>
  );
}

/** `quiet` keeps an optional update from competing with a card's main action (Sign in). */
export function EngineUpdateNotice({
  update,
  instance,
  className,
  quiet = false,
  simple = false,
}: {
  update: NonNullable<InstanceInfo["snapshot"]["update"]>;
  instance?: InstanceInfo;
  className?: string;
  quiet?: boolean;
  simple?: boolean;
}) {
  if (simple) {
    return update.command && instance?.install?.server && update.serverInstall !== false
      ? <ServerEngineInstall instance={instance} mode="update" command={update.command} quiet simple />
      : null;
  }
  return (
    <div
      data-engine-update-notice
      className={cn("rounded-xl border border-warning/25 bg-warning/5 p-2.5", className)}
    >
      <div className="flex items-start gap-2">
        <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warning" aria-hidden="true" />
        <div className="min-w-0">
          <div className="text-[13px] font-semibold text-ink">{update.title}</div>
          <p className="mt-0.5 text-[12px] leading-relaxed text-ink-secondary">{update.message}</p>
        </div>
      </div>
      {update.command && (instance?.install?.server && update.serverInstall !== false
        ? <ServerEngineInstall instance={instance} mode="update" command={update.command} quiet={quiet} />
        : <CommandRow command={update.command} actionLabel={t("engineSetup.openUpdate")} compact />)}
    </div>
  );
}

export function EngineWarningNotice({
  warning,
  className,
}: {
  warning: NonNullable<InstanceInfo["snapshot"]["warning"]>;
  className?: string;
}) {
  return (
    <div
      data-engine-warning-notice
      className={cn("rounded-xl border border-warning/25 bg-warning/5 p-2.5", className)}
    >
      <div className="flex items-start gap-2">
        <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warning" aria-hidden="true" />
        <div className="min-w-0">
          <div className="text-[13px] font-semibold text-ink">{warning.title}</div>
          <p className="mt-0.5 text-[12px] leading-relaxed text-ink-secondary">{warning.message}</p>
        </div>
      </div>
    </div>
  );
}

/** An Antigravity account on Google's native CLI: the one it runs, or, while it runs none, the one its path names. */
export function runsAntigravityCli(instance: InstanceInfo): boolean {
  if (instance.driverKind !== "antigravityAgent") return false;
  if (instance.snapshot.state === "available") return instance.snapshot.nativeCli === true;
  return /(?:^|[\\/])antigravity(?:\.exe)?$/iu.test(instance.cli?.trim() ?? "");
}

/** A path that does not ask for the pinned runtime alone takes the Antigravity CLI when the app installs one. */
function installsAntigravityCli(instance: InstanceInfo): boolean {
  return instance.driverKind === "antigravityAgent" && !/^agy_acp_server$/iu.test(instance.cli?.trim() ?? "");
}

export function AntigravitySignIn({ instance, simple = false, onDone }: { instance: InstanceInfo; simple?: boolean; onDone: () => void }) {
  return instance.install?.managed ? <ManagedEngineSetup instance={instance} signInOnly autoStart simple={simple} onDone={onDone} /> : <EngineSetup instance={instance} unframed simple={simple} />;
}

type GoogleStart = { auth: { phase: string; flowId?: string; authorizationUrl?: string; kind?: string } };
type GoogleFlow = { flowId: string; authorizationUrl: string; pastedCode: boolean };
const googleFlow = (auth: GoogleStart["auth"]): GoogleFlow | null =>
  auth.flowId && auth.authorizationUrl ? { flowId: auth.flowId, authorizationUrl: auth.authorizationUrl, pastedCode: auth.kind === "pasted-code" } : null;

function ManagedEngineSetup({ instance, signInOnly, autoStart = false, simple = false, onDone }: {
  instance: InstanceInfo;
  signInOnly: boolean;
  autoStart?: boolean;
  simple?: boolean;
  onDone?: () => void;
}) {
  const { refreshInstances, refreshModels } = useStore();
  const job = useEngineInstallJob(instance.instanceId);
  const activeJob = isEngineJobActive(job) ? job : undefined;
  const failedJob = job?.phase === "failed" ? job : undefined;
  const [busy, setBusy] = useState<"install" | "signin" | "complete" | "check" | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flow, setFlow] = useState<GoogleFlow | null>(null);
  const [callbackUrl, setCallbackUrl] = useState("");
  const managed = instance.install!.managed!;
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; }, [onDone]);

  const flowId = flow?.flowId;
  useEffect(() => {
    if (!flowId || instance.snapshot.authenticated) return;
    let live = true;
    const ended = (line: string | null) => {
      if (!live) return;
      setFlow((current) => current?.flowId === flowId ? null : current);
      if (line) setError(line);
    };
    const check = async () => {
      try {
        const { auth } = await api(`/api/instances/${encodeURIComponent(instance.instanceId)}/auth/status?flowId=${encodeURIComponent(flowId)}`);
        if (!live || auth.phase === "waiting" || auth.phase === "verifying") return;
        if (auth.phase !== "succeeded") return ended(auth.phase === "expired" ? t("engineSetup.googleExpired") : auth.message ?? t("engineSetup.googleFailed"));
        if (done.current) {
          await refreshInstances().catch(() => {});
          ended(null);
          done.current?.();
          void refreshModels(instance.instanceId).catch(() => {});
          return;
        }
        await refreshInstances();
        await refreshModels(instance.instanceId);
        ended(null);
      } catch (cause) {
        // 404: this sign-in is gone on the server (finished through the pasted redirect, or its session ended).
        if (cause instanceof ApiError && cause.status === 404) {
          await refreshInstances().catch(() => {});
          ended(null);
        }
      }
    };
    const timer = window.setInterval(() => void check(), 2_000);
    return () => { live = false; window.clearInterval(timer); };
  }, [flowId, instance.instanceId, instance.snapshot.authenticated, refreshInstances, refreshModels]);

  const run = async (kind: NonNullable<typeof busy>, action: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    try { await action(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(null); }
  };

  const install = () => {
    if (simple) {
      setError(null);
      return startEngineInstall(instance.instanceId, api).catch((cause) => {
        setError(cause instanceof Error ? cause.message : String(cause));
      });
    }
    return run("install", async () => {
      try {
        await api(`/api/instances/${encodeURIComponent(instance.instanceId)}/install`, { method: "POST" });
      } finally {
        await refreshInstances().catch(() => {});
      }
    });
  };

  const openLink = async (link: string) => {
    if (window.ogb?.openExternal) await window.ogb.openExternal(link);
    else window.open(link, "_blank", "noopener,noreferrer");
  };

  const signedIn = async () => {
    if (!done.current) {
      await refreshInstances();
      await refreshModels(instance.instanceId);
      return;
    }
    await refreshInstances().catch(() => {});
    done.current?.();
    void refreshModels(instance.instanceId).catch(() => {});
  };

  const starting = useRef<Promise<GoogleStart> | null>(null);
  const cancelledStart = useRef<Promise<GoogleStart> | null>(null);
  const cancelFlow = (id: string) => api(`/api/instances/${encodeURIComponent(instance.instanceId)}/auth/cancel`, { method: "POST", body: JSON.stringify({ flowId: id }) });
  const cancel = async () => {
    setCancelling(true);
    setError(null);
    cancelledStart.current = starting.current;
    const started = flow ?? await cancelledStart.current?.then(({ auth }) => googleFlow(auth), () => null) ?? null;
    try {
      if (started) await cancelFlow(started.flowId);
    } catch (cause) {
      setFlow(started);
      setCancelling(false);
      setError(cause instanceof Error ? cause.message : String(cause));
      return;
    }
    done.current?.();
  };

  const signIn = () => run("signin", async () => {
    if (flow) return openLink(flow.authorizationUrl);
    const start: Promise<GoogleStart> = api(`/api/instances/${encodeURIComponent(instance.instanceId)}/auth/start`, { method: "POST" });
    starting.current = start;
    const { auth } = await start.finally(() => { starting.current = null; });
    if (cancelledStart.current === start) return;
    if (auth.phase === "succeeded") return signedIn();
    const started = googleFlow(auth);
    if (!started) throw new Error(t("engineSetup.googleNoLink"));
    setFlow(started);
    await openLink(started.authorizationUrl);
  });

  const complete = () => run("complete", async () => {
    if (!flow) return;
    await api(`/api/instances/${encodeURIComponent(instance.instanceId)}/auth/complete`, {
      method: "POST",
      body: JSON.stringify({ flowId: flow.flowId, callbackUrl }),
    });
    setCallbackUrl("");
    await signedIn();
  });

  const check = () => run("check", async () => {
    await refreshInstances();
    await refreshModels(instance.instanceId);
  });

  const autoStarted = useRef(false);
  useEffect(() => {
    if (!autoStart || !signInOnly || autoStarted.current) return;
    autoStarted.current = true;
    void signIn();
  }, [autoStart, signInOnly, signIn]);

  if (!signInOnly) {
    if (activeJob) {
      return <div className="mt-3"><CliProgressBar job={activeJob} /></div>;
    }
    // The server installs it on its own too (the engine updater): the card says so and waits for it.
    const installing = busy === "install" || instance.snapshot.installing === true;
    const shownError = error ?? (simple ? failedJob?.error : null);
    return (
      <div className="mt-3">
        <button
          type="button"
          disabled={busy !== null || installing}
          aria-busy={installing}
          onClick={() => void install()}
          className="ui-button ui-button-primary w-full disabled:cursor-wait"
        >
          {installing ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
          {installing ? t("engineSetup.installing") : simple
            ? t("cliPanel.install")
            : instance.driverKind === "antigravityAgent"
              ? t(installsAntigravityCli(instance) ? "engineSetup.installAntigravityCli" : "engineSetup.installClassicRuntime")
              : managed.label}
        </button>
        {!simple && !managed.sizeUnknown && <p className="mt-1.5 text-center text-[11px] text-ink-tertiary">
          {t("engineSetup.downloadNote", { mb: Math.ceil(managed.downloadBytes / 1024 / 1024) })}
        </p>}
        {shownError && <p className="mt-2 text-[12px] text-danger">{shownError}</p>}
      </div>
    );
  }

  const waiting = busy !== null || cancelling;
  return (
    <div className="mt-3 space-y-2">
      <button
        type="button"
        disabled={waiting}
        onClick={() => void signIn()}
        className="ui-button ui-button-primary w-full disabled:cursor-wait"
      >
        {busy === "signin" ? <Loader2 size={14} className="animate-spin" /> : <LogIn size={14} />}
        {busy === "signin"
          ? t("engineSetup.startingGoogle")
          : flow
            ? t("engineSetup.openGoogleAgain")
            : t("engineSetup.signInGoogle")}
      </button>
      {busy === "signin" && !simple && <p role="status" className="text-[12px] text-ink-secondary">{t("engineSetup.antigravitySlow")}</p>}
      {flow?.pastedCode && (
        <div data-code-paste className="rounded-lg border border-hairline/50 bg-app px-2.5 py-2 text-[12px] text-ink-secondary">
          {!simple && <p className="leading-relaxed">{t("engineSetup.pasteCodeHint")}</p>}
          <input
            value={callbackUrl}
            onChange={(event) => setCallbackUrl(event.target.value)}
            disabled={cancelling}
            aria-label={t("engineSetup.pasteCodeLabel")}
            placeholder={t("engineSetup.pasteCodePlaceholder")}
            autoComplete="off"
            spellCheck={false}
            className="mt-2 w-full rounded-md border border-hairline bg-inset px-2 py-1.5 text-[11px] text-ink outline-none focus:border-accent disabled:opacity-50"
          />
          <button
            type="button"
            disabled={!callbackUrl.trim() || waiting}
            onClick={() => void complete()}
            className="mt-2 w-full rounded-md bg-control px-2 py-1.5 font-medium text-ink disabled:opacity-50"
          >
            {busy === "complete" ? t("engineSetup.sending") : t("engineSetup.sendCode")}
          </button>
        </div>
      )}
      {flow && !flow.pastedCode && (
        <>
          <button type="button" disabled={waiting} onClick={() => void check()} className="w-full rounded-lg bg-control px-3 py-2 text-[12px] font-semibold text-ink hover:bg-raised-hover disabled:opacity-50">
            {busy === "check" ? t("common.checking") : t("engineSetup.finishedSignIn")}
          </button>
          <div data-redirect-paste className="rounded-lg border border-hairline/50 bg-app px-2.5 py-2 text-[12px] text-ink-secondary">
            {!simple && <><p>{t("engineSetup.otherComputer")}</p>
            <p className="mt-2 leading-relaxed">{t("engineSetup.otherComputerHint")}</p></>}
            <input
              value={callbackUrl}
              onChange={(event) => setCallbackUrl(event.target.value)}
              disabled={cancelling}
              aria-label={t("engineSetup.otherComputerUrl")}
              placeholder="http://127.0.0.1:…/?code=…"
              className="mt-2 w-full rounded-md border border-hairline bg-inset px-2 py-1.5 text-[11px] text-ink outline-none focus:border-accent disabled:opacity-50"
            />
            <button
              type="button"
              disabled={!callbackUrl.trim() || waiting}
              onClick={() => void complete()}
              className="mt-2 w-full rounded-md bg-control px-2 py-1.5 font-medium text-ink disabled:opacity-50"
            >
              {busy === "complete" ? t("engineSetup.sending") : t("engineSetup.sendRedirect")}
            </button>
          </div>
        </>
      )}
      {error && <p role="alert" className="text-[12px] text-danger">{error}</p>}
      {onDone && <button type="button" aria-disabled={busy === "complete" || cancelling || undefined} aria-busy={cancelling || undefined}
        onClick={busy === "complete" || cancelling ? undefined : () => void cancel()}
        className="ui-button ui-button-md aria-disabled:opacity-50">{t("common.cancel")}</button>}
    </div>
  );
}

function inlineKey(instance: InstanceInfo): KeyId | undefined {
  const key = keyForInstance(instance.instanceId);
  return key && keyEntry(key).kind === "key" && key !== "openaiCompat" ? key : undefined;
}

function ApiKeyEngineSetup({ instance, className, unframed, configured = false }: { instance: InstanceInfo; className?: string; unframed: boolean; configured?: boolean }) {
  const { dispatch } = useStore();
  const remote = window.ogb?.remoteClient?.active === true;
  const inline = remote ? undefined : inlineKey(instance);
  const copy = configured
    ? { title: "engineSetup.apiKey.configuredTitle", description: remote ? "engineSetup.apiKey.configuredRemote" : inline ? null : "engineSetup.apiKey.configuredDescription", action: "engineSetup.apiKey.change" } as const
    : { title: "engineSetup.apiKey.title", description: remote ? "engineSetup.apiKey.remote" : inline ? "engineSetup.apiKey.inline" : "engineSetup.apiKey.description", action: "engineSetup.apiKey.open" } as const;
  return (
    <div data-engine-setup-api-key={configured ? "configured" : ""} className={cn(!unframed && "rounded-xl border border-hairline/40 bg-control/30 p-3", className)}>
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-inset text-ink-secondary">
          <KeyRound size={14} />
        </span>
        <div className="min-w-0">
          <div className="text-[13px] font-semibold text-ink">{t(copy.title, { name: engineDisplayName(instance) })}</div>
          {copy.description && <p className="mt-0.5 text-[12px] leading-relaxed text-ink-secondary">{t(copy.description)}</p>}
        </div>
      </div>
      {!inline && isApiKeyEngine(instance) && needsSignIn(instance) && (
        <p role="alert" className="mt-2 text-[12px] leading-relaxed text-danger">{t("engineSetup.apiKey.rejected")}</p>
      )}
      {inline ? <KeyRow id={inline} bare via="model_picker" rejected={isApiKeyEngine(instance) && needsSignIn(instance)} className="mt-2 px-0 pb-0" /> : !remote && (
        <button
          type="button"
          onClick={() => dispatch(openKeysFor(instance))}
          className="mt-3 flex items-center gap-1.5 rounded-lg bg-raised px-3 py-1.5 text-[13px] font-medium text-ink hover:bg-raised-hover"
        >
          <KeyRound size={13} aria-hidden="true" />
          {t(copy.action)}
        </button>
      )}
    </div>
  );
}

export function ApiKeyEngineManage({ instance, className }: { instance: InstanceInfo; className?: string }) {
  if (!hasSavedApiKey(instance)) return null;
  return <ApiKeyEngineSetup instance={instance} className={className} unframed={false} configured />;
}

export function EngineSetup({
  instance,
  className,
  intent = "cloud",
  unframed = false,
  description: descriptionOverride,
  quiet = false,
  onHost = false,
  simple = false,
}: {
  instance: InstanceInfo;
  className?: string;
  intent?: "cloud" | "inject";
  unframed?: boolean;
  description?: string;
  quiet?: boolean;
  /** A paired desktop: sign-in and setup happen on the host, whose AIs it uses. */
  onHost?: boolean;
  /** No terminal recipes: only buttons that finish set-up and sign-in here. */
  simple?: boolean;
}) {
  const install = instance.install;
  const installCommand = installCommandFor(install);
  const signInCommand = install?.signInCommand;
  const signInOnly = intent === "cloud" && needsSignIn(instance);
  const deviceSignIn = signInOnly && instance.authentication?.method === "device-code";
  const engineBrowserSignIn = signInOnly && instance.authentication?.method === "browser";
  const browserSignIn = signInOnly && instance.authentication?.method === "browser-pkce";
  const pasteSignIn = signInOnly && instance.authentication?.method === "paste-code";
  const provider = deviceSignInProvider(instance.driverKind);
  const command = signInOnly ? signInCommand : installCommand;
  const title = signInOnly
    ? t("engineSetup.signInTitle", { name: engineDisplayName(instance) })
    : t("engineSetup.setupTitle", { name: engineDisplayName(instance) });
  const description = descriptionOverride ?? (signInOnly
    ? engineBrowserSignIn
      ? t("engineSetup.engineBrowser.description", { name: engineDisplayName(instance) })
      : browserSignIn
      ? t("engineSetup.chatgpt.description")
      : deviceSignIn
      ? t(DEVICE_SIGN_IN_COPY[provider].description)
      : pasteSignIn
      ? t("engineSetup.claude.description")
      : install?.managed
      ? t("engineSetup.managedSignIn")
      : instance.driverKind === "claudeAgent"
      ? t("engineSetup.claude.terminalSignInDesc")
      : instance.driverKind === "codex"
      ? t("engineSetup.codex.terminalSignInDesc")
      : instance.driverKind === "qwenAgent"
      ? t("engineSetup.qwen.signInDesc")
      : t("engineSetup.terminalSignInCheck")
    : intent === "inject"
      ? t("engineSetup.injectDesc")
      : install?.server
        ? t("engineSetup.serverInstallDesc")
      : install?.managed
        ? t(installsAntigravityCli(instance) ? "engineSetup.managedDescCli" : "engineSetup.managedDesc")
      : signInCommand
        ? t("engineSetup.installDescSignIn")
        : t("engineSetup.installDesc"));

  // The host does not open its sign-in and setup calls to a paired desktop, so point the person there instead.
  if (onHost) {
    return (
      <div data-engine-setup-on-host className={cn(!unframed && "rounded-xl border border-hairline/40 bg-control/30 p-3", className)}>
        <div className="text-[13px] font-semibold text-ink">{title}</div>
        <p className="mt-1 text-[12px] leading-relaxed text-ink-secondary">{t("remote.client.setUpOnHost", { name: instance.displayName })}</p>
      </div>
    );
  }

  if (apiKeySetup(instance)) {
    return <ApiKeyEngineSetup instance={instance} className={className} unframed={unframed} />;
  }

  if (!install || instance.snapshot.authenticationUnavailableReason) {
    return (
      <div className={cn(!unframed && "rounded-xl border border-hairline/40 bg-control/30 p-3", className)}>
        {simple ? <p className="text-[12px] text-ink-secondary">{t("settings.ai.notSetUp")}</p> : <>
          <div className="text-[13px] font-semibold text-ink">{t("engineSetup.notReady", { name: engineDisplayName(instance) })}</div>
          <p className="mt-1 text-[12px] leading-relaxed text-ink-secondary">
            {instance.snapshot.authenticationUnavailableReason ?? instance.snapshot.reason ?? t("engineSetup.noReason")}
          </p>
        </>}
      </div>
    );
  }

  // The app's own copy is out of reach of the person's terminal, so its sign-in is finished here.
  if (signInOnly && install.appCopy && !deviceSignIn && !browserSignIn && !engineBrowserSignIn && !pasteSignIn) {
    return <AppCopySetup instance={instance} className={className} unframed={unframed} />;
  }

  return (
    <div className={cn(!unframed && "rounded-xl border border-hairline/40 bg-control/30 p-3", className)}>
      {!simple && (
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-inset text-ink-secondary">
            {signInOnly ? <LogIn size={14} /> : <Download size={14} />}
          </span>
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-ink">{title}</div>
            <p className="mt-0.5 text-[12px] leading-relaxed text-ink-secondary">{description}</p>
          </div>
        </div>
      )}

      {!simple && instance.snapshot.state === "unavailable" && instance.snapshot.reason && (quiet ? (
        <details data-engine-setup-reason className="mt-2 text-[12px] leading-4 text-ink-tertiary">
          <summary className="cursor-pointer select-none hover:text-ink-secondary">{t("engineSetup.details")}</summary>
          <p className="mt-1 whitespace-pre-wrap">{instance.snapshot.reason}</p>
        </details>
      ) : (
        <p role="alert" className="mt-2 text-[12px] leading-relaxed text-danger">
          {instance.snapshot.reason}
        </p>
      ))}

      {engineBrowserSignIn ? (
        <EngineBrowserSignIn key={instance.instanceId} instanceId={instance.instanceId} name={engineDisplayName(instance)} />
      ) : deviceSignIn || browserSignIn ? (
        <>
          <DeviceSignIn key={instance.instanceId} instanceId={instance.instanceId} browserPkce={browserSignIn} provider={provider} simple={simple} />
          {deviceSignIn && provider !== "codex" && signInCommand && !simple && serverTerminal(false) && (
            <details className="mt-2 rounded-lg border border-hairline/50 bg-app px-2.5 py-2 text-[12px] text-ink-secondary">
              <summary className="cursor-pointer select-none">{t("engineSetup.preferTerminal")}</summary>
              <CommandRow command={signInCommand} actionLabel={t("engineSetup.openSignIn")} compact />
            </details>
          )}
        </>
      ) : pasteSignIn ? (
        <ClaudeSignIn key={instance.instanceId} instanceId={instance.instanceId} simple={simple} />
      ) : install.server && !signInOnly ? (
        <ServerEngineInstall instance={instance} mode="install" command={installCommand} simple={simple} />
      ) : install.managed ? (
        <ManagedEngineSetup instance={instance} signInOnly={signInOnly} simple={simple} />
      ) : command && !simple ? (
        <CommandRow
          command={command}
          actionLabel={signInOnly
            ? instance.driverKind === "claudeAgent"
              ? t("engineSetup.claude.openTerminal")
              : instance.driverKind === "codex"
                ? t("engineSetup.codex.openTerminal")
              : instance.driverKind === "qwenAgent"
                ? t("engineSetup.qwen.openTerminal")
                : t("engineSetup.openSignIn")
            : t("engineSetup.openInstall")}
          allowTerminal
        />
      ) : simple ? null : (
        <p className="mt-3 rounded-lg bg-inset px-2.5 py-2 text-[12px] leading-relaxed text-ink-secondary">
          {t("engineSetup.noInstaller")}
        </p>
      )}

      {!simple && !signInOnly && install.needsNode && !install.server && (
        <p className="mt-2 text-[11px] leading-relaxed text-ink-tertiary">
          {t("engineSetup.needsNode").split("{npm}").flatMap((part, index) =>
            index === 0
              ? [part]
              : [<code key="npm" className="font-mono">npm</code>, part],
          )}
        </p>
      )}

      {!simple && (install.command || signInCommand) && !deviceSignIn && !browserSignIn && !pasteSignIn && !install.managed && (
        <div className="mt-3 border-t border-hairline/40 pt-2">
          <RefreshEngines key={instance.instanceId} />
        </div>
      )}

      {!simple && install.docsUrl && (
        <a
          href={install.docsUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-2.5 inline-flex items-center gap-1.5 text-[12px] font-medium text-accent hover:underline"
        >
          <ExternalLink size={12} /> {t("engineSetup.viewGuide")}
        </a>
      )}
    </div>
  );
}
