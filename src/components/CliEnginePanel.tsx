import { useEffect, useRef, useState } from "react";
import { Check, Copy, Download, LogIn, LogOut, RefreshCw, TerminalSquare, Trash2, X } from "lucide-react";
import { api, useStore, type InstanceInfo } from "@/state/store";
import {
  dismissEngineInstallError,
  installCommandFor,
  isEngineJobActive,
  startEngineInstall,
  startEngineUninstall,
  syncEngineInstallJobs,
  useEngineInstallJob,
  type EngineInstallJob,
} from "@/state/engine-install";
import { useShowInstances } from "@/state/use-show-instances";
import { cn } from "@/lib/cn";
import { copyText } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import { DeviceSignIn, deviceSignInProvider } from "./DeviceSignIn";
import { StatusDot } from "./SettingsPrimitives";

const CLI_COMMAND_BY_DRIVER: Partial<Record<string, "claude" | "codex" | "kimi" | "qwen">> = {
  claudeAgent: "claude",
  codex: "codex",
  kimiAgent: "kimi",
  qwenAgent: "qwen",
};

export function cliCommandForDriver(driverKind: string): "claude" | "codex" | "kimi" | "qwen" | null {
  return CLI_COMMAND_BY_DRIVER[driverKind] ?? null;
}

export function cliPhaseLabel(phase: EngineInstallJob["phase"]): string {
  switch (phase) {
    case "queued": return t("cliPanel.phase.queued");
    case "downloading": return t("cliPanel.phase.downloading");
    case "extracting": return t("cliPanel.phase.extracting");
    case "verifying": return t("cliPanel.phase.verifying");
    case "uninstalling": return t("cliPanel.phase.uninstalling");
    default: return t("cliPanel.phase.downloading");
  }
}

export function CliProgressBar({ job }: { job: EngineInstallJob }) {
  const label = cliPhaseLabel(job.phase);
  const percent = Math.max(0, Math.min(100, Math.round(job.percent)));
  return (
    <div
      data-cli-progress={job.instanceId}
      data-cli-operation={job.operation}
      data-cli-phase={job.phase}
      className="flex flex-col gap-2 rounded-xl bg-ink/[0.03] px-4 py-3 shadow-[inset_0_0_0_0.5px_var(--settings-edge)]"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="truncate text-[13px] font-medium leading-[18px] text-ink">{label}</span>
        <span className="shrink-0 font-mono text-[12px] leading-4 tabular-nums text-ink-secondary">{percent}%</span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-1.5 w-full overflow-hidden rounded-full bg-ink/[0.08]"
      >
        <div
          className="h-full rounded-full bg-ink transition-[width] duration-300 ease-out motion-reduce:transition-none"
          style={{ width: `${Math.max(4, percent)}%` }}
        />
      </div>
    </div>
  );
}

function isLocalDesktop(): boolean {
  return typeof window !== "undefined" && window.ogb?.remoteClient?.active !== true;
}

function OpenTerminalButton({
  cliCommand,
  fallbackCommand,
  primary = false,
  onOpened,
}: {
  cliCommand: "claude" | "codex" | "kimi" | "qwen";
  fallbackCommand?: string;
  primary?: boolean;
  onOpened?: () => void;
}) {
  const [feedback, setFeedback] = useState<"opened" | "copied" | null>(null);
  const timerRef = useRef<number | null>(null);
  const local = isLocalDesktop();
  const canLaunchDirectly = local && Boolean(window.ogb?.openCliTerminal);
  const canLaunchBlank = local && Boolean(window.ogb?.openInstallTerminal);

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  const flash = (next: "opened" | "copied") => {
    setFeedback(next);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setFeedback(null), 2200);
  };

  const handleClick = async () => {
    if (canLaunchDirectly) {
      const opened = await window.ogb!.openCliTerminal!(cliCommand);
      if (opened) {
        flash("opened");
        onOpened?.();
        return;
      }
    }
    const text = fallbackCommand ?? cliCommand;
    if (canLaunchBlank) {
      const opened = await window.ogb!.openInstallTerminal!(text);
      flash(opened ? "opened" : "copied");
      if (opened) onOpened?.();
      return;
    }
    const result = await copyText(text);
    if (result === "copied") flash("copied");
  };

  return (
    <button
      type="button"
      data-cli-open-terminal={cliCommand}
      onClick={() => void handleClick()}
      className={cn(
        "ui-button ui-button-md cursor-pointer rounded-full",
        primary && "ui-button-primary",
      )}
    >
      {feedback ? <Check size={14} aria-hidden="true" /> : <TerminalSquare size={14} aria-hidden="true" />}
      {feedback === "opened"
        ? t("cliPanel.terminalOpened")
        : feedback === "copied"
          ? t("engineSetup.copied")
          : t("cliPanel.openTerminal")}
    </button>
  );
}

function UninstallButton({
  instanceId,
  disabled = false,
  onConfirm,
}: {
  instanceId: string;
  disabled?: boolean;
  onConfirm: () => void;
}) {
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!confirming) return;
    const timer = window.setTimeout(() => setConfirming(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirming]);

  if (confirming) {
    return (
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <button
          type="button"
          data-cli-uninstall-confirm={instanceId}
          disabled={disabled}
          onClick={() => {
            setConfirming(false);
            onConfirm();
          }}
          className="ui-button ui-button-sm cursor-pointer rounded-full bg-danger/10 text-danger hover:bg-danger/15 disabled:opacity-40"
        >
          {t("cliPanel.confirmUninstall")}
        </button>
        <button
          type="button"
          onClick={() => setConfirming(false)}
          className="ui-button ui-button-sm cursor-pointer rounded-full text-ink-secondary"
        >
          {t("common.cancel")}
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      data-cli-uninstall={instanceId}
      disabled={disabled}
      onClick={() => setConfirming(true)}
      className="ui-button ui-button-md ml-auto shrink-0 cursor-pointer rounded-full text-ink-secondary hover:bg-danger/10 hover:text-danger disabled:opacity-40"
    >
      <Trash2 size={14} aria-hidden="true" />
      {t("cliPanel.uninstall")}
    </button>
  );
}

function FallbackCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    const result = await copyText(command);
    if (result !== "copied") return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-xl bg-ink/[0.03] px-3 py-2 shadow-[inset_0_0_0_0.5px_var(--settings-edge)]">
      <code className="min-w-0 flex-1 truncate font-mono text-[12px] leading-4 text-ink-secondary" title={command}>
        {command}
      </code>
      <button
        type="button"
        onClick={() => void copy()}
        aria-label={t("engineSetup.copyCommand")}
        className="ui-icon-button size-7 shrink-0 cursor-pointer rounded-full text-ink-secondary hover:bg-menu-hover hover:text-ink"
      >
        {copied ? <Check size={13} aria-hidden="true" className="text-success" /> : <Copy size={13} aria-hidden="true" />}
      </button>
    </div>
  );
}

/** Compact CLI actions strip (open terminal / uninstall / live progress) embedded under multi-account cards. */
export function CliQuickBar({ instance }: { instance: InstanceInfo }) {
  const { refreshInstances } = useStore();
  const job = useEngineInstallJob(instance.instanceId);
  const activeJob = isEngineJobActive(job) ? job : undefined;
  const failedJob = job?.phase === "failed" ? job : undefined;
  const waitingReturnRef = useRef(false);
  const cliCommand = cliCommandForDriver(instance.driverKind);
  const canUninstall = instance.install?.installedByApp === true;

  useEffect(() => {
    const onFocus = () => {
      if (!waitingReturnRef.current) return;
      waitingReturnRef.current = false;
      void refreshInstances().catch(() => {});
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refreshInstances]);

  if (!activeJob && !failedJob && !cliCommand && !canUninstall) return null;

  return (
    <div data-cli-quick-bar={instance.instanceId} className="mt-3 flex flex-col gap-2">
      {activeJob ? (
        <CliProgressBar job={activeJob} />
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {cliCommand && (
            <OpenTerminalButton
              cliCommand={cliCommand}
              fallbackCommand={instance.install?.signInCommand ?? cliCommand}
              onOpened={() => { waitingReturnRef.current = true; }}
            />
          )}
          {canUninstall && (
            <UninstallButton
              instanceId={instance.instanceId}
              onConfirm={() => { void startEngineUninstall(instance.instanceId, api).catch(() => {}); }}
            />
          )}
        </div>
      )}
      {failedJob?.error && (
        <div role="alert" className="flex items-start justify-between gap-2 text-[12px] leading-4 text-danger">
          <span className="min-w-0 flex-1 break-words">{failedJob.error}</span>
          <button
            type="button"
            aria-label={t("common.close")}
            onClick={() => dismissEngineInstallError(instance.instanceId, api)}
            className="shrink-0 cursor-pointer text-ink-tertiary hover:text-ink"
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

/** Minimalist CLI install, login status, terminal launch, and uninstall view inside Settings → AI. */
export function CliEnginePanel({ instance }: { instance: InstanceInfo }) {
  const { dispatch, refreshInstances, refreshModels } = useStore();
  const showInstances = useShowInstances();
  const job = useEngineInstallJob(instance.instanceId);
  const activeJob = isEngineJobActive(job) ? job : undefined;
  const failedJob = job?.phase === "failed" ? job : undefined;

  const [refreshing, setRefreshing] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [showBrowserSignIn, setShowBrowserSignIn] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const waitingReturnRef = useRef(false);

  const installed = instance.snapshot.state === "available";
  const signedIn = installed && (
    instance.snapshot.authenticated === true
    || (instance.snapshot.authenticated !== false && instance.snapshot.unverified !== true)
  );
  const notSignedIn = installed && instance.snapshot.authenticated === false;
  const cliCommand = cliCommandForDriver(instance.driverKind);
  const canServerInstall = Boolean(instance.install?.server || instance.install?.managed);
  const canUninstall = instance.install?.installedByApp === true;
  const canUpdate = installed && Boolean(instance.snapshot.update?.command && instance.install?.server && instance.snapshot.update.serverInstall !== false);
  const supportsDeviceSignIn = notSignedIn && (
    instance.authentication?.method === "device-code" || instance.authentication?.method === "browser-pkce"
  );
  const canSignOut = signedIn && instance.authentication?.signOut === true && instance.snapshot.account?.method !== "api-key";
  const version = instance.snapshot.version?.match(/\d+\.\d+(?:\.\d+)?(?:[-+][\w.-]+)?/)?.[0];
  const accountEmail = signedIn && instance.snapshot.account?.method !== "api-key"
    ? instance.snapshot.account?.email
    : undefined;
  const fallbackInstallCommand = installCommandFor(instance.install);

  useEffect(() => {
    void syncEngineInstallJobs(api);
  }, []);

  useEffect(() => {
    if (signedIn) setShowBrowserSignIn(false);
  }, [signedIn]);

  useEffect(() => {
    const onFocus = () => {
      if (!waitingReturnRef.current) return;
      waitingReturnRef.current = false;
      void refreshInstances().catch(() => {});
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refreshInstances]);

  const handleInstall = async () => {
    setActionError(null);
    try {
      const response = await startEngineInstall(instance.instanceId, api);
      if (Array.isArray(response.instances)) {
        dispatch({ type: "instances", instances: response.instances as InstanceInfo[] });
        await refreshModels(instance.instanceId).catch(() => {});
      }
    } catch {
      // Failed state is persisted in the job store and rendered inline below.
    }
  };

  const handleUninstall = async () => {
    setActionError(null);
    setShowBrowserSignIn(false);
    try {
      const response = await startEngineUninstall(instance.instanceId, api);
      if (Array.isArray(response.instances)) {
        dispatch({ type: "instances", instances: response.instances as InstanceInfo[] });
      }
    } catch {
      // Failed state is persisted in the job store and rendered inline below.
    }
  };

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    setActionError(null);
    try {
      await refreshInstances({ reportErrors: true });
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setRefreshing(false);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setActionError(null);
    try {
      const result = await api(`/api/instances/${encodeURIComponent(instance.instanceId)}/auth/sign-out`, { method: "POST" });
      await showInstances(result);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSigningOut(false);
    }
  };

  const statusTone: "success" | "warning" | null = signedIn ? "success" : notSignedIn ? "warning" : null;
  const statusState = !installed ? "not-installed" : signedIn ? "signed-in" : notSignedIn ? "signed-out" : "installed";
  const statusText = !installed
    ? t("cliPanel.notInstalled")
    : signedIn
      ? t("cliPanel.signedIn")
      : notSignedIn
        ? t("cliPanel.notSignedIn")
        : t("cliPanel.installed");

  const errorText = actionError ?? failedJob?.error ?? null;

  return (
    <div data-engine-card={instance.instanceId} data-cli-panel={instance.instanceId} className="flex flex-col gap-3">
      {activeJob ? (
        <CliProgressBar job={activeJob} />
      ) : (
        <>
          <div className="flex items-center justify-between gap-3 rounded-xl bg-ink/[0.03] px-4 py-3 shadow-[inset_0_0_0_0.5px_var(--settings-edge)]">
            <div className="flex min-w-0 flex-col gap-0.5">
              <div className="flex items-center gap-2">
                <span
                  data-cli-auth-status={statusState}
                  className="flex items-center text-[14px] font-medium leading-5 text-ink"
                >
                  <StatusDot tone={statusTone} />
                  {statusText}
                </span>
                {installed && version && (
                  <span className="font-mono text-[12px] leading-4 tabular-nums text-ink-tertiary">
                    v{version}
                  </span>
                )}
              </div>
              {accountEmail && (
                <span className="truncate text-[12px] leading-4 text-ink-secondary" title={accountEmail}>
                  {accountEmail}
                </span>
              )}
            </div>
            <button
              type="button"
              data-cli-refresh={instance.instanceId}
              disabled={refreshing}
              onClick={() => void handleRefresh()}
              aria-label={t("cliPanel.refresh")}
              title={t("cliPanel.refresh")}
              className="ui-icon-button size-8 shrink-0 cursor-pointer rounded-full text-ink-secondary hover:bg-menu-hover hover:text-ink disabled:opacity-40"
            >
              <RefreshCw size={14} aria-hidden="true" className={cn(refreshing && "animate-spin")} />
            </button>
          </div>

          {!installed ? (
            canServerInstall ? (
              <button
                type="button"
                data-cli-install={instance.instanceId}
                onClick={() => void handleInstall()}
                className="ui-button ui-button-md ui-button-primary w-full cursor-pointer rounded-full"
              >
                <Download size={14} aria-hidden="true" />
                {t("cliPanel.install")}
              </button>
            ) : fallbackInstallCommand ? (
              <FallbackCommand command={fallbackInstallCommand} />
            ) : null
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {cliCommand && (
                <OpenTerminalButton
                  cliCommand={cliCommand}
                  fallbackCommand={instance.install?.signInCommand ?? cliCommand}
                  primary={notSignedIn && !showBrowserSignIn}
                  onOpened={() => { waitingReturnRef.current = true; }}
                />
              )}
              {supportsDeviceSignIn && (
                <button
                  type="button"
                  data-cli-browser-signin={instance.instanceId}
                  onClick={() => setShowBrowserSignIn((open) => !open)}
                  className="ui-button ui-button-md cursor-pointer rounded-full"
                >
                  <LogIn size={14} aria-hidden="true" />
                  {t("cliPanel.browserSignIn")}
                </button>
              )}
              {canUpdate && (
                <button
                  type="button"
                  data-cli-update={instance.instanceId}
                  onClick={() => void handleInstall()}
                  className="ui-button ui-button-md cursor-pointer rounded-full"
                >
                  <Download size={14} aria-hidden="true" />
                  {t("cliPanel.update")}
                </button>
              )}
              {canSignOut && (
                <button
                  type="button"
                  data-cli-sign-out={instance.instanceId}
                  disabled={signingOut}
                  onClick={() => void handleSignOut()}
                  className="ui-button ui-button-md cursor-pointer rounded-full text-ink-secondary hover:text-ink disabled:opacity-40"
                >
                  <LogOut size={14} aria-hidden="true" />
                  {t("accounts.signOut")}
                </button>
              )}
              {canUninstall && (
                <UninstallButton
                  instanceId={instance.instanceId}
                  onConfirm={() => { void handleUninstall(); }}
                />
              )}
            </div>
          )}

          {showBrowserSignIn && supportsDeviceSignIn && (
            <DeviceSignIn
              instanceId={instance.instanceId}
              provider={deviceSignInProvider(instance.driverKind)}
              browserPkce={instance.authentication?.method === "browser-pkce"}
              autoStart
              simple
              onDone={() => setShowBrowserSignIn(false)}
            />
          )}
        </>
      )}

      {errorText && (
        <div role="alert" className="flex items-start justify-between gap-2 text-[12px] leading-4 text-danger">
          <span className="min-w-0 flex-1 break-words">{errorText}</span>
          <button
            type="button"
            aria-label={t("common.close")}
            onClick={() => {
              setActionError(null);
              if (failedJob) dismissEngineInstallError(instance.instanceId, api);
            }}
            className="shrink-0 cursor-pointer text-ink-tertiary hover:text-ink"
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
