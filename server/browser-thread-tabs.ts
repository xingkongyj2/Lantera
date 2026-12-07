// Tracks which conversation (threadId) owns each tab inside a shared agent-browser session so
// conversations of the same bot keep isolated pages while sharing the session's login cookies.
export interface BrowserThreadTabInfo {
  tabId: string;
  title: string;
  url: string;
  active: boolean;
}

const TAB_ID_RE = /^t[1-9]\d{0,8}$/;
const RECLAIM_BLANK_THRESHOLD = 6;

interface SessionTabs {
  owners: Map<string, string | null>;
  activeByThread: Map<string, string>;
  tabs: BrowserThreadTabInfo[];
  daemonActive: string | null;
  pendingNewOwner: string | null | undefined;
}

export function isBlankTabUrl(url: string): boolean {
  return !url || url === "about:blank" || url.startsWith("about:blank#") || url.startsWith("about:blank?");
}

export function parseTabList(data: Record<string, unknown> | null | undefined): BrowserThreadTabInfo[] | null {
  if (!data || !Array.isArray(data.tabs)) return null;
  const tabs: BrowserThreadTabInfo[] = [];
  for (const item of data.tabs) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    if (typeof record.tabId !== "string" || !TAB_ID_RE.test(record.tabId)) continue;
    tabs.push({
      tabId: record.tabId,
      title: typeof record.title === "string" ? record.title.slice(0, 512) : "",
      url: typeof record.url === "string" ? record.url : "",
      active: record.active === true,
    });
  }
  return tabs;
}

export function tabIdFromResult(data: Record<string, unknown> | null | undefined): string | null {
  const candidate = data?.tabId;
  return typeof candidate === "string" && TAB_ID_RE.test(candidate) ? candidate : null;
}

export class BrowserThreadTabs {
  readonly #sessions = new Map<string, SessionTabs>();

  #session(session: string): SessionTabs {
    let state = this.#sessions.get(session);
    if (!state) {
      state = { owners: new Map(), activeByThread: new Map(), tabs: [], daemonActive: null, pendingNewOwner: undefined };
      this.#sessions.set(session, state);
    }
    return state;
  }

  beginNewTab(session: string, threadId: string | null): void {
    this.#session(session).pendingNewOwner = threadId;
  }

  endNewTab(session: string): void {
    const state = this.#sessions.get(session);
    if (state) state.pendingNewOwner = undefined;
  }

  reconcile(session: string, tabs: readonly BrowserThreadTabInfo[]): BrowserThreadTabInfo[] {
    const state = this.#session(session);
    const hadTabs = state.owners.size > 0;
    const prevActiveOwner = state.daemonActive ? (state.owners.get(state.daemonActive) ?? null) : null;
    const live = new Set(tabs.map((tab) => tab.tabId));

    for (const tabId of state.owners.keys()) {
      if (!live.has(tabId)) state.owners.delete(tabId);
    }
    for (const [threadId, activeId] of state.activeByThread.entries()) {
      if (!live.has(activeId) || state.owners.get(activeId) !== threadId) {
        state.activeByThread.delete(threadId);
      }
    }

    for (const tab of tabs) {
      if (!state.owners.has(tab.tabId)) {
        const owner = state.pendingNewOwner !== undefined
          ? state.pendingNewOwner
          : hadTabs && prevActiveOwner !== null
            ? prevActiveOwner
            : null;
        state.owners.set(tab.tabId, owner);
        if (owner !== null) state.activeByThread.set(owner, tab.tabId);
      }
    }

    state.tabs = tabs.map((tab) => ({ ...tab }));
    const daemonActive = tabs.find((tab) => tab.active)?.tabId ?? tabs.at(-1)?.tabId ?? null;
    state.daemonActive = daemonActive;
    if (daemonActive) {
      const owner = state.owners.get(daemonActive) ?? null;
      if (owner !== null) state.activeByThread.set(owner, daemonActive);
    }
    return state.tabs;
  }

  assign(session: string, tabId: string, threadId: string | null): void {
    if (!TAB_ID_RE.test(tabId)) return;
    const state = this.#session(session);
    const previous = state.owners.get(tabId) ?? null;
    if (previous !== null && previous !== threadId && state.activeByThread.get(previous) === tabId) {
      state.activeByThread.delete(previous);
    }
    state.owners.set(tabId, threadId);
    if (threadId !== null) state.activeByThread.set(threadId, tabId);
  }

  setActive(session: string, threadId: string, tabId: string): void {
    const state = this.#session(session);
    if (state.owners.get(tabId) === threadId) {
      state.activeByThread.set(threadId, tabId);
    }
    state.daemonActive = tabId;
  }

  updateActiveUrl(session: string, threadId: string | null, url: string): void {
    if (!url) return;
    const state = this.#sessions.get(session);
    if (!state) return;
    const tabId = threadId ? this.activeTabFor(session, threadId) : state.daemonActive;
    if (!tabId) return;
    const existing = state.tabs.find((tab) => tab.tabId === tabId);
    if (existing) existing.url = url;
    else state.tabs.push({ tabId, title: "", url, active: tabId === state.daemonActive });
  }

  removeTab(session: string, tabId: string): void {
    const state = this.#sessions.get(session);
    if (!state) return;
    const owner = state.owners.get(tabId) ?? null;
    state.owners.delete(tabId);
    state.tabs = state.tabs.filter((tab) => tab.tabId !== tabId);
    if (owner !== null && state.activeByThread.get(owner) === tabId) {
      state.activeByThread.delete(owner);
      const fallback = this.tabsOfThread(session, owner).at(-1);
      if (fallback) state.activeByThread.set(owner, fallback);
    }
    if (state.daemonActive === tabId) {
      state.daemonActive = state.tabs.find((tab) => tab.active)?.tabId ?? state.tabs.at(-1)?.tabId ?? null;
    }
  }

  ownsTab(session: string, threadId: string, tabId: string): boolean {
    return this.#sessions.get(session)?.owners.get(tabId) === threadId;
  }

  ownerOf(session: string, tabId: string): string | null {
    return this.#sessions.get(session)?.owners.get(tabId) ?? null;
  }

  tabsOfThread(session: string, threadId: string): string[] {
    const state = this.#sessions.get(session);
    if (!state) return [];
    const out: string[] = [];
    for (const [tabId, owner] of state.owners.entries()) {
      if (owner === threadId) out.push(tabId);
    }
    return out;
  }

  activeTabFor(session: string, threadId: string): string | null {
    const state = this.#sessions.get(session);
    if (!state) return null;
    const saved = state.activeByThread.get(threadId);
    if (saved && state.owners.get(saved) === threadId) return saved;
    const fallback = this.tabsOfThread(session, threadId).at(-1) ?? null;
    if (fallback) state.activeByThread.set(threadId, fallback);
    return fallback;
  }

  daemonActiveTab(session: string): string | null {
    return this.#sessions.get(session)?.daemonActive ?? null;
  }

  tabsFor(session: string, tabs: readonly BrowserThreadTabInfo[], threadId: string | null | undefined): BrowserThreadTabInfo[] {
    if (!threadId) return tabs.map((tab) => ({ ...tab }));
    const state = this.#sessions.get(session);
    if (!state) return [];
    const owned = tabs.filter((tab) => state.owners.get(tab.tabId) === threadId);
    const activeId = this.activeTabFor(session, threadId) ?? owned.at(-1)?.tabId ?? null;
    return owned.map((tab) => ({ ...tab, active: tab.tabId === activeId }));
  }

  currentTabsFor(session: string, threadId: string | null | undefined): BrowserThreadTabInfo[] {
    const state = this.#sessions.get(session);
    if (!state) return [];
    return this.tabsFor(session, state.tabs, threadId);
  }

  unassignedBlankTab(session: string, tabs: readonly BrowserThreadTabInfo[]): string | null {
    const state = this.#sessions.get(session);
    for (const tab of tabs) {
      const owner = state?.owners.get(tab.tabId) ?? null;
      if (owner === null && isBlankTabUrl(tab.url)) return tab.tabId;
    }
    return null;
  }

  reclaimableBlankTab(
    session: string,
    tabs: readonly BrowserThreadTabInfo[],
    excludeThreadId: string,
    isWatched?: (threadId: string) => boolean,
  ): string | null {
    if (tabs.length < RECLAIM_BLANK_THRESHOLD) return null;
    const state = this.#sessions.get(session);
    if (!state) return null;
    const counts = new Map<string, number>();
    for (const tab of tabs) {
      const owner = state.owners.get(tab.tabId) ?? null;
      if (owner !== null) counts.set(owner, (counts.get(owner) ?? 0) + 1);
    }
    for (const tab of tabs) {
      const owner = state.owners.get(tab.tabId) ?? null;
      if (owner === null || owner === excludeThreadId) continue;
      if ((counts.get(owner) ?? 0) !== 1) continue;
      if (!isBlankTabUrl(tab.url)) continue;
      if (isWatched?.(owner)) continue;
      return tab.tabId;
    }
    return null;
  }

  hasOtherThreads(session: string, threadId: string): boolean {
    const state = this.#sessions.get(session);
    if (!state) return false;
    for (const tab of state.tabs) {
      const owner = state.owners.get(tab.tabId) ?? null;
      if (owner !== null && owner !== threadId) return true;
      if (owner === null && !isBlankTabUrl(tab.url)) return true;
    }
    return false;
  }

  hasRealPage(session: string, threadId: string): boolean {
    const state = this.#sessions.get(session);
    if (!state) return false;
    return state.tabs.some((tab) => state.owners.get(tab.tabId) === threadId && !isBlankTabUrl(tab.url));
  }

  hasAnyTab(session: string, threadId: string): boolean {
    return this.tabsOfThread(session, threadId).length > 0;
  }

  removeThread(session: string, threadId: string): string[] {
    const state = this.#sessions.get(session);
    if (!state) return [];
    const owned = this.tabsOfThread(session, threadId);
    for (const tabId of owned) this.removeTab(session, tabId);
    state.activeByThread.delete(threadId);
    return owned;
  }

  forgetSession(session: string): void {
    this.#sessions.delete(session);
  }
}
