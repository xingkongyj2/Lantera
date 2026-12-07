import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

import { writeFileAtomic } from "../atomic.ts";
import type { ProfileState } from "./service.ts";
import type { Tab } from "./tabs.ts";

/** One persisted browser tab for restoring a conversation's last open page across restarts. */
export interface SavedBrowserTab {
  url: string;
  active: boolean;
}

const DEFAULT_THREAD_KEY = "__default__";
const MAX_URL_LENGTH = 4_096;
const MAX_TABS_PER_THREAD = 8;
const MAX_THREADS_PER_SESSION = 64;
const MAX_SESSIONS = 64;
const FLUSH_DELAY_MS = 250;
const RESTORE_COMMIT_WAIT_MS = 1_500;

interface PersistedShape {
  version: 1;
  sessions: Record<string, Record<string, SavedBrowserTab[]>>;
}

function isTemporarySession(session: string): boolean {
  return !session || session.startsWith("guest-") || session.startsWith("temp:");
}

function threadKey(threadId: string | null | undefined): string {
  const trimmed = threadId?.trim();
  return trimmed ? trimmed : DEFAULT_THREAD_KEY;
}

/** Only http(s) URLs without embedded credentials are persisted for session restore. */
export function persistableBrowserUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

function normalizeTabs(tabs: ReadonlyArray<{ url: string; active?: boolean }>): SavedBrowserTab[] {
  const out: SavedBrowserTab[] = [];
  for (const tab of tabs) {
    const url = persistableBrowserUrl(tab.url);
    if (!url) continue;
    out.push({ url, active: tab.active === true });
    if (out.length >= MAX_TABS_PER_THREAD) break;
  }
  if (out.length === 0) return [];
  let activeIndex = out.findIndex((tab) => tab.active);
  if (activeIndex < 0) activeIndex = out.length - 1;
  return out.map((tab, index) => ({ url: tab.url, active: index === activeIndex }));
}

function sameTabs(a: readonly SavedBrowserTab[] | undefined, b: readonly SavedBrowserTab[]): boolean {
  if (!a || a.length !== b.length) return false;
  return a.every((tab, index) => tab.url === b[index]!.url && tab.active === b[index]!.active);
}

/**
 * Persists each browser session's last open non-blank page(s) per conversation so reopening the
 * browser panel or restarting the desktop app returns to the last page unless the user explicitly closed it.
 */
export class BrowserLastPages {
  readonly #path: string | null;
  readonly #sessions = new Map<string, Map<string, SavedBrowserTab[]>>();
  #timer: ReturnType<typeof setTimeout> | null = null;
  #dirty = false;

  constructor(path: string | null) {
    this.#path = path;
    this.#load();
  }

  get(session: string, threadId?: string | null): SavedBrowserTab[] {
    if (isTemporarySession(session)) return [];
    const saved = this.#sessions.get(session)?.get(threadKey(threadId));
    return saved ? saved.map((tab) => ({ ...tab })) : [];
  }

  all(session: string): Array<{ threadId: string | null; tabs: SavedBrowserTab[] }> {
    if (isTemporarySession(session)) return [];
    const threads = this.#sessions.get(session);
    if (!threads) return [];
    return [...threads.entries()].map(([key, tabs]) => ({
      threadId: key === DEFAULT_THREAD_KEY ? null : key,
      tabs: tabs.map((tab) => ({ ...tab })),
    }));
  }

  save(
    session: string,
    threadId: string | null | undefined,
    tabs: ReadonlyArray<{ url: string; active?: boolean }>,
    { clearIfEmpty = false }: { clearIfEmpty?: boolean } = {},
  ): void {
    if (isTemporarySession(session)) return;
    const normalized = normalizeTabs(tabs);
    const key = threadKey(threadId);
    if (normalized.length === 0) {
      if (clearIfEmpty) this.clearThread(session, threadId);
      return;
    }
    let threads = this.#sessions.get(session);
    if (!threads) {
      threads = new Map();
      this.#sessions.set(session, threads);
      while (this.#sessions.size > MAX_SESSIONS) {
        const oldest = this.#sessions.keys().next().value;
        if (oldest === undefined) break;
        this.#sessions.delete(oldest);
      }
    }
    if (sameTabs(threads.get(key), normalized)) return;
    threads.delete(key);
    threads.set(key, normalized);
    while (threads.size > MAX_THREADS_PER_SESSION) {
      const oldest = threads.keys().next().value;
      if (oldest === undefined) break;
      threads.delete(oldest);
    }
    this.#scheduleWrite();
  }

  clearThread(session: string, threadId?: string | null): void {
    if (isTemporarySession(session)) return;
    const threads = this.#sessions.get(session);
    if (!threads) return;
    const removed = threads.delete(threadKey(threadId));
    if (!removed) return;
    if (threads.size === 0) this.#sessions.delete(session);
    this.#dirty = true;
    this.flush();
  }

  clearSession(session: string): void {
    if (isTemporarySession(session)) return;
    if (!this.#sessions.delete(session)) return;
    this.#dirty = true;
    this.flush();
  }

  flush(): void {
    if (this.#timer) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
    if (!this.#dirty || !this.#path) return;
    this.#dirty = false;
    const payload: PersistedShape = { version: 1, sessions: {} };
    for (const [session, threads] of this.#sessions.entries()) {
      const record: Record<string, SavedBrowserTab[]> = {};
      for (const [key, tabs] of threads.entries()) {
        if (tabs.length > 0) record[key] = tabs;
      }
      if (Object.keys(record).length > 0) payload.sessions[session] = record;
    }
    try {
      mkdirSync(dirname(this.#path), { recursive: true, mode: 0o700 });
      writeFileAtomic(this.#path, JSON.stringify(payload, null, 2), { mode: 0o600 });
    } catch {
      // Best-effort persistence: never break active browsing if disk write fails.
    }
  }

  #scheduleWrite(): void {
    this.#dirty = true;
    if (!this.#path || this.#timer) return;
    this.#timer = setTimeout(() => {
      this.#timer = null;
      this.flush();
    }, FLUSH_DELAY_MS);
    this.#timer.unref?.();
  }

  #load(): void {
    if (!this.#path || !existsSync(this.#path)) return;
    try {
      const raw = JSON.parse(readFileSync(this.#path, "utf8")) as Partial<PersistedShape> | null;
      if (!raw || raw.version !== 1 || !raw.sessions || typeof raw.sessions !== "object") return;
      for (const [session, threads] of Object.entries(raw.sessions)) {
        if (isTemporarySession(session) || !threads || typeof threads !== "object") continue;
        const map = new Map<string, SavedBrowserTab[]>();
        for (const [key, tabs] of Object.entries(threads)) {
          if (!Array.isArray(tabs)) continue;
          const normalized = normalizeTabs(tabs);
          if (normalized.length > 0) map.set(key, normalized);
        }
        if (map.size > 0) this.#sessions.set(session, map);
      }
    } catch {
      // Ignore unreadable or corrupted last-pages cache.
    }
  }
}

/** Records a profile's current open real tabs for `threadId` (or all threads when omitted). */
export function recordProfilePages(
  lastPages: BrowserLastPages,
  profile: ProfileState,
  threadId?: string | null,
  { clearIfEmpty = false, flush = false }: { clearIfEmpty?: boolean; flush?: boolean } = {},
): void {
  if (profile.temporary) return;
  if (threadId !== undefined) {
    const active = profile.active(threadId);
    const tabs = profile.tabsFor(threadId).map((tab) => ({ url: tab.page.url(), active: tab.id === active?.id }));
    lastPages.save(profile.session, threadId, tabs, { clearIfEmpty });
    if (flush) lastPages.flush();
    return;
  }
  const scopes = new Set<string | null>();
  for (const tab of profile.tabs.list()) scopes.add(tab.threadId);
  for (const scope of scopes) {
    const active = profile.active(scope);
    const tabs = profile.tabsFor(scope).map((tab) => ({ url: tab.page.url(), active: tab.id === active?.id }));
    lastPages.save(profile.session, scope, tabs, { clearIfEmpty: false });
  }
  if (flush) lastPages.flush();
}

/** Matches Chrome-restored unassigned tabs back to their saved conversations so reopening does not spawn blank duplicates. */
export function reclaimRestoredProfileTabs(lastPages: BrowserLastPages, profile: ProfileState): void {
  if (profile.temporary) return;
  const saved = lastPages.all(profile.session).filter((entry) => entry.threadId !== null);
  if (saved.length === 0) return;
  const unassigned = profile.tabs.list().filter((tab) => tab.threadId === null && persistableBrowserUrl(tab.page.url()) !== null);
  if (unassigned.length === 0) return;
  const taken = new Set<string>();
  for (const entry of saved) {
    for (const savedTab of entry.tabs) {
      const match = unassigned.find((tab) => !taken.has(tab.id) && persistableBrowserUrl(tab.page.url()) === savedTab.url);
      if (!match) continue;
      taken.add(match.id);
      profile.tabs.assignThread(match, entry.threadId);
      if (savedTab.active) profile.setActive(entry.threadId, match);
    }
  }
}

/** Navigates a thread's initial blank tab(s) back to its saved pages when reopening after close/sleep/app restart. */
export async function restoreSavedProfileTabs(
  lastPages: BrowserLastPages,
  profile: ProfileState,
  threadId: string | null,
  seedTab: Tab,
  openExtraTab: () => Promise<Tab>,
): Promise<Tab> {
  if (profile.temporary || seedTab.page.url() !== "about:blank") return seedTab;
  const saved = lastPages.get(profile.session, threadId);
  if (saved.length === 0) return seedTab;
  let activeTab = seedTab;
  const commits: Array<Promise<unknown>> = [];
  for (let index = 0; index < saved.length; index++) {
    const entry = saved[index]!;
    const tab = index === 0 ? seedTab : await openExtraTab().catch(() => null);
    if (!tab) break;
    const committed = tab.page.lifecycle.nextDocument(RESTORE_COMMIT_WAIT_MS);
    committed.catch(() => undefined);
    const navigated = await tab.page.navigate(entry.url, { readiness: "none", timeoutMs: 15_000 }).catch(() => null);
    if (navigated) commits.push(committed.catch(() => undefined));
    if (entry.active) activeTab = tab;
  }
  await Promise.all(commits);
  if (threadId) profile.setActive(threadId, activeTab);
  await activeTab.page.bringToFront().catch(() => undefined);
  profile.hub.tabsChanged(threadId);
  return activeTab;
}

