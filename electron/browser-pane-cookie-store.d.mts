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
export function mergePaneCookieVault(
  dir: string,
  partition: string,
  incoming: ReadonlyArray<StoredPaneCookie>,
  options?: { now?: () => number; sessionTtlSec?: number; log?: (line: string) => void },
): { written: number; total: number };
export function createBrowserPaneCookieStore(options?: {
  dir?: string | null;
  sessionTtlSec?: number;
  debounceMs?: number;
  now?: () => number;
  log?: (line: string) => void;
}): {
  ensureReady(partition: string, session: unknown): Promise<{ restored: number; migrated: number }>;
  flush(partition: string, sessionOverride?: unknown): Promise<void>;
  flushSync(partition: string, sessionOverride?: unknown): void;
  flushAll(sessions?: ReadonlyArray<{ partition?: string; session?: unknown }>): Promise<void>;
  flushAllSync(sessions?: ReadonlyArray<{ partition?: string; session?: unknown }>): void;
  getCookies(partition: string, session?: unknown): Promise<StoredPaneCookie[]>;
  clearSiteCookies(partition: string, session?: unknown, site?: string | null): Promise<StoredPaneCookie[]>;
  erase(partition: string): Promise<void>;
};
