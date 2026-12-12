/** Lifecycle stage of an independent server-side CLI install or uninstall job. */
export type EngineInstallPhase =
  | "queued"
  | "downloading"
  | "extracting"
  | "verifying"
  | "uninstalling"
  | "failed";

/** Public status of an in-flight or recently failed CLI install/uninstall job. */
export interface EngineInstallJob {
  instanceId: string;
  operation: "install" | "uninstall";
  phase: EngineInstallPhase;
  /** Integer percentage in [0, 100]. */
  percent: number;
  startedAt: number;
  updatedAt: number;
  error?: string;
}

export type EngineInstallProgress = {
  phase: Exclude<EngineInstallPhase, "failed">;
  percent: number;
};

export type EngineInstallProgressReporter = (progress: EngineInstallProgress) => void;

export function clampInstallPercent(percent: number): number {
  if (!Number.isFinite(percent)) return 0;
  return Math.max(0, Math.min(100, Math.round(percent)));
}
