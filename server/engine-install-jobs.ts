import {
  clampInstallPercent,
  type EngineInstallJob,
  type EngineInstallProgressReporter,
} from "../shared/engine-install-progress.ts";

const BROADCAST_MIN_INTERVAL_MS = 180;

export interface EngineInstallJobsDeps {
  broadcast(payload: Record<string, unknown>): void;
  onSettled?(instanceId: string, operation: "install" | "uninstall", outcome: "succeeded" | "failed"): Promise<void> | void;
  now?: () => number;
}

export interface StartedEngineJob<T> {
  started: boolean;
  job: EngineInstallJob;
  promise: Promise<T>;
}

/** Tracks CLI install/uninstall runs independently of any open UI window or HTTP request. */
export class EngineInstallJobs {
  private readonly jobs = new Map<string, EngineInstallJob>();
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private readonly lastBroadcastAt = new Map<string, number>();
  private readonly deps: EngineInstallJobsDeps;
  private readonly now: () => number;

  constructor(deps: EngineInstallJobsDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
  }

  get(instanceId: string): EngineInstallJob | undefined {
    const job = this.jobs.get(instanceId);
    return job ? { ...job } : undefined;
  }

  all(): Record<string, EngineInstallJob> {
    const out: Record<string, EngineInstallJob> = {};
    for (const [id, job] of this.jobs) out[id] = { ...job };
    return out;
  }

  isRunning(instanceId: string): boolean {
    return this.inFlight.has(instanceId);
  }

  clearError(instanceId: string): boolean {
    const current = this.jobs.get(instanceId);
    if (!current || current.phase !== "failed") return false;
    this.jobs.delete(instanceId);
    this.lastBroadcastAt.delete(instanceId);
    this.emit(instanceId, null);
    return true;
  }

  start<T>(
    instanceId: string,
    operation: "install" | "uninstall",
    work: (report: EngineInstallProgressReporter) => Promise<T>,
  ): StartedEngineJob<T> {
    const existing = this.inFlight.get(instanceId);
    if (existing) {
      return {
        started: false,
        job: this.get(instanceId)!,
        promise: existing as Promise<T>,
      };
    }

    const startedAt = this.now();
    let current: EngineInstallJob = {
      instanceId,
      operation,
      phase: operation === "uninstall" ? "uninstalling" : "queued",
      percent: operation === "uninstall" ? 12 : 0,
      startedAt,
      updatedAt: startedAt,
    };
    this.jobs.set(instanceId, current);
    this.lastBroadcastAt.set(instanceId, startedAt);
    this.emit(instanceId, current);

    let active = true;
    const report: EngineInstallProgressReporter = (progress) => {
      if (!active) return;
      const at = this.now();
      const nextPercent = Math.max(current.percent, Math.min(99, clampInstallPercent(progress.percent)));
      const phaseChanged = progress.phase !== current.phase;
      if (!phaseChanged && nextPercent === current.percent) return;
      current = {
        ...current,
        phase: progress.phase,
        percent: nextPercent,
        updatedAt: at,
      };
      this.jobs.set(instanceId, current);
      const last = this.lastBroadcastAt.get(instanceId) ?? 0;
      if (phaseChanged || at - last >= BROADCAST_MIN_INTERVAL_MS) {
        this.lastBroadcastAt.set(instanceId, at);
        this.emit(instanceId, current);
      }
    };

    const promise = Promise.resolve().then(async () => {
      try {
        const result = await work(report);
        active = false;
        current = { ...current, percent: 100, updatedAt: this.now() };
        this.jobs.set(instanceId, current);
        this.emit(instanceId, current);
        await this.deps.onSettled?.(instanceId, operation, "succeeded");
        this.inFlight.delete(instanceId);
        this.jobs.delete(instanceId);
        this.lastBroadcastAt.delete(instanceId);
        this.emit(instanceId, null);
        return result;
      } catch (error) {
        active = false;
        this.inFlight.delete(instanceId);
        const message = error instanceof Error ? error.message : String(error);
        const failed: EngineInstallJob = {
          ...current,
          phase: "failed",
          updatedAt: this.now(),
          error: message,
        };
        this.jobs.set(instanceId, failed);
        this.lastBroadcastAt.delete(instanceId);
        this.emit(instanceId, failed);
        await this.deps.onSettled?.(instanceId, operation, "failed");
        throw error;
      }
    });

    // Prevent unhandled rejections when callers detach in background mode.
    promise.catch(() => {});
    this.inFlight.set(instanceId, promise);
    return { started: true, job: { ...current }, promise };
  }

  private emit(instanceId: string, job: EngineInstallJob | null): void {
    this.deps.broadcast({
      kind: "engine.install",
      instanceId,
      job: job ? { ...job } : null,
    });
  }
}
