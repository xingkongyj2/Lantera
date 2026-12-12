// What the server says about installing an engine on the machine it runs on, what the last install changed,
// and live progress of independent server-side install/uninstall jobs.
import { useSyncExternalStore } from "react";
import type { EngineInstallJob } from "../../shared/engine-install-progress";
import { listenLiveFrames } from "@/lib/live-events";
import { api } from "./api";

export type { EngineInstallJob };

export interface EngineInstall {
  platform?: "darwin" | "win32" | "linux";
  command?: Partial<Record<"darwin" | "win32" | "linux", string>>;
  docsUrl?: string;
  signInCommand?: string;
  needsNode?: boolean;
  managed?: { label: string; downloadBytes: number; sizeUnknown?: true };
  server?: { package?: string; standalone?: { version: string; downloadBytes: number } };
  settings?: "connections";
  /** The CLI runs the copy Lantera installed, which the person's terminal does not reach: set up in the app, not there. */
  appCopy?: boolean;
  /** Lantera installed a copy in its managed tools folder, so Settings can uninstall it cleanly. */
  installedByApp?: boolean;
}

type Platform = NonNullable<EngineInstall["platform"]>;

function hostPlatform(): Platform {
  const platform = typeof window !== "undefined" ? window.ogb?.platform : undefined;
  if (platform === "darwin" || platform === "win32" || platform === "linux") return platform;
  const userAgent = typeof navigator !== "undefined" ? navigator.userAgent : "";
  if (userAgent.includes("Mac")) return "darwin";
  if (userAgent.includes("Win")) return "win32";
  return "linux";
}

/** The command that installs this engine where the server runs, falling back to this computer's platform. */
export function installCommandFor(install: EngineInstall | undefined): string | null {
  return install?.command?.[install.platform ?? hostPlatform()] ?? null;
}

// Engines an install switched to the app's own copy because the copy their CLI found doesn't start. The line saying so
// outlives the setup panel that showed it (the engine turns Ready), until the person dismisses it or leaves Settings.
let switched: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

function publish(next: ReadonlySet<string>): void {
  switched = next;
  for (const listener of listeners) listener();
}

/** The last install of this engine switched it to the app's copy (`true`), or did not. */
export function noteAppCopySwitch(instanceId: string, didSwitch: boolean): void {
  if (switched.has(instanceId) === didSwitch) return;
  const next = new Set(switched);
  if (didSwitch) next.add(instanceId);
  else next.delete(instanceId);
  publish(next);
}

export function dismissAppCopySwitch(instanceId: string): void {
  noteAppCopySwitch(instanceId, false);
}

export function forgetAppCopySwitches(): void {
  if (switched.size) publish(new Set());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useAppCopySwitch(instanceId: string): boolean {
  const read = () => switched.has(instanceId);
  return useSyncExternalStore(subscribe, read, read);
}

// Independent install/uninstall progress: owned by the server and mirrored here so closing and reopening
// Settings dialogs never loses progress.
let installJobs: Readonly<Record<string, EngineInstallJob>> = {};
const jobListeners = new Set<() => void>();
let liveConnected = false;
let syncInFlight: Promise<void> | null = null;

function publishJobs(next: Readonly<Record<string, EngineInstallJob>>): void {
  installJobs = next;
  for (const listener of jobListeners) listener();
}

function ensureLiveSubscription(): void {
  if (liveConnected) return;
  liveConnected = true;
  listenLiveFrames({
    onFrame: (frame) => {
      if (frame.kind !== "engine.install") return;
      setEngineInstallJob(frame.instanceId, frame.job);
    },
    onMissedFrames: () => {
      void syncEngineInstallJobs();
    },
  });
}

export function setEngineInstallJob(instanceId: string, job: EngineInstallJob | null): void {
  const existing = installJobs[instanceId];
  if (job === null) {
    if (!existing) return;
    const next = { ...installJobs };
    delete next[instanceId];
    publishJobs(next);
    return;
  }
  if (
    existing
    && existing.operation === job.operation
    && existing.phase === job.phase
    && existing.percent === job.percent
    && existing.error === job.error
    && existing.updatedAt === job.updatedAt
  ) return;
  publishJobs({ ...installJobs, [instanceId]: job });
}

export function isEngineJobActive(job: EngineInstallJob | undefined): boolean {
  return Boolean(job && job.phase !== "failed");
}

function subscribeJobs(listener: () => void): () => void {
  ensureLiveSubscription();
  jobListeners.add(listener);
  return () => { jobListeners.delete(listener); };
}

const getJobsSnapshot = () => installJobs;

export function useEngineInstallJobs(): Readonly<Record<string, EngineInstallJob>> {
  return useSyncExternalStore(subscribeJobs, getJobsSnapshot, getJobsSnapshot);
}

export function useEngineInstallJob(instanceId: string): EngineInstallJob | undefined {
  return useEngineInstallJobs()[instanceId];
}

export type ApiRequest = typeof api;

export function syncEngineInstallJobs(request: ApiRequest = api): Promise<void> {
  ensureLiveSubscription();
  if (syncInFlight) return syncInFlight;
  syncInFlight = request<{ jobs?: Record<string, EngineInstallJob> }>("/api/instances/install-jobs")
    .then((response) => {
      if (!response || typeof response.jobs !== "object" || response.jobs === null) return;
      publishJobs({ ...response.jobs });
    })
    .catch(() => {})
    .finally(() => {
      syncInFlight = null;
    });
  return syncInFlight;
}

export async function startEngineInstall(
  instanceId: string,
  request: ApiRequest = api,
): Promise<{ accepted?: boolean; job?: EngineInstallJob; instances?: unknown[]; usingAppCopy?: boolean }> {
  ensureLiveSubscription();
  const startedAt = Date.now();
  setEngineInstallJob(instanceId, {
    instanceId,
    operation: "install",
    phase: "queued",
    percent: 0,
    startedAt,
    updatedAt: startedAt,
  });
  try {
    const response = await request<{ accepted?: boolean; job?: EngineInstallJob; instances?: unknown[]; usingAppCopy?: boolean }>(
      `/api/instances/${encodeURIComponent(instanceId)}/install`,
      { method: "POST", body: JSON.stringify({ background: true }) },
    );
    if (response?.job) {
      setEngineInstallJob(instanceId, response.job);
    } else if (response && !response.accepted) {
      setEngineInstallJob(instanceId, null);
    }
    return response ?? {};
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    setEngineInstallJob(instanceId, {
      instanceId,
      operation: "install",
      phase: "failed",
      percent: 0,
      startedAt,
      updatedAt: Date.now(),
      error: message,
    });
    throw cause;
  }
}

export async function startEngineUninstall(
  instanceId: string,
  request: ApiRequest = api,
): Promise<{ accepted?: boolean; job?: EngineInstallJob; instances?: unknown[] }> {
  ensureLiveSubscription();
  const startedAt = Date.now();
  setEngineInstallJob(instanceId, {
    instanceId,
    operation: "uninstall",
    phase: "uninstalling",
    percent: 12,
    startedAt,
    updatedAt: startedAt,
  });
  try {
    const response = await request<{ accepted?: boolean; job?: EngineInstallJob; instances?: unknown[] }>(
      `/api/instances/${encodeURIComponent(instanceId)}/uninstall`,
      { method: "POST", body: JSON.stringify({ background: true }) },
    );
    if (response?.job) {
      setEngineInstallJob(instanceId, response.job);
    } else if (response && !response.accepted) {
      setEngineInstallJob(instanceId, null);
    }
    return response ?? {};
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    setEngineInstallJob(instanceId, {
      instanceId,
      operation: "uninstall",
      phase: "failed",
      percent: 0,
      startedAt,
      updatedAt: Date.now(),
      error: message,
    });
    throw cause;
  }
}

export function dismissEngineInstallError(instanceId: string, request: ApiRequest = api): void {
  const current = installJobs[instanceId];
  if (current?.phase === "failed") setEngineInstallJob(instanceId, null);
  void request(`/api/instances/${encodeURIComponent(instanceId)}/install-clear`, { method: "POST", body: "{}" }).catch(() => {});
}

export function resetEngineInstallJobsForTests(): void {
  publishJobs({});
}
