export type JdxbInstallKind = "app" | "cli" | "none";

export interface JdxbCheckResult {
  state: "ready" | "not-installed" | "not-running" | "needs-address";
  address: string | null;
  https: boolean;
  addresses: string[];
  candidates: string[];
  lanCandidates: string[];
  manual: boolean;
}

export declare const JDXB_CLI_PATHS: readonly string[];
export declare function jdxbInstall(options?: {
  exists?: (path: string) => boolean;
  env?: NodeJS.ProcessEnv;
  home?: string;
  platform?: NodeJS.Platform;
}): JdxbInstallKind;
export declare function checkJdxb(options?: {
  savedAddress?: string | null;
  install?: () => JdxbInstallKind;
  isRunning?: () => Promise<boolean> | boolean;
  isAdminPortOpen?: () => Promise<boolean> | boolean;
  interfaces?: () => NodeJS.Dict<Array<{ address?: string; internal?: boolean; family?: string | number }>>;
}): Promise<JdxbCheckResult>;
