import type { StoredPaneCookie } from "./browser-pane-wire.mjs";

export function persistentPartitionId(partition: string): string | null;
export function hasPaneCookieVault(dir: string, partition: string): boolean;
export function readPaneCookieVault(
  dir: string,
  partition: string,
  options?: { now?: () => number; log?: (line: string) => void },
): StoredPaneCookie[];
export function clearPaneCookieVault(
  dir: string,
  partition: string,
  site?: string | null,
  options?: { now?: () => number; log?: (line: string) => void },
): StoredPaneCookie[];
