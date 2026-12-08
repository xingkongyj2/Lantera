export type AutoUpdaterStatus =
  | "idle"
  | "disabled"
  | "checking"
  | "up-to-date"
  | "available"
  | "downloading"
  | "verifying"
  | "ready"
  | "installing"
  | "error";

export type AutoUpdaterInstallStage = "extracting" | "closing" | "relaunching";

export interface AutoUpdaterState {
  supported: boolean;
  packaged: boolean;
  currentVersion: string;
  target: string;
  enabled: boolean;
  autoDownload: boolean;
  autoRestart: boolean;
  feedUrl: string;
  defaultFeedUrl: string;
  feedUrlOverridden: boolean;
  status: AutoUpdaterStatus;
  installStage: AutoUpdaterInstallStage | null;
  justUpdatedFrom: string | null;
  latestVersion: string | null;
  notes: string | null;
  releasedAt: string | null;
  percent: number | null;
  transferred: number;
  total: number;
  autoRestartAt: number | null;
  autoRestartCancelled: boolean;
  lastCheckedAt: number | null;
  error: string | null;
}

export interface AutoUpdaterConfigPatch {
  enabled?: boolean;
  autoDownload?: boolean;
  autoRestart?: boolean;
  feedUrl?: string | null;
}

export interface AutoUpdaterBridge {
  state(): Promise<AutoUpdaterState>;
  check(): Promise<AutoUpdaterState>;
  install(): Promise<{ ok: boolean; state: AutoUpdaterState }>;
  cancelRestart(): Promise<AutoUpdaterState>;
  dismissJustUpdated(): Promise<AutoUpdaterState>;
  configure(patch: AutoUpdaterConfigPatch): Promise<AutoUpdaterState>;
  onState(callback: (state: AutoUpdaterState) => void): () => void;
}
