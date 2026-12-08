import { api } from "@/state/store";

export async function clearBrowserStorage(): Promise<void> {
  try {
    localStorage.clear();
  } catch {}
  try {
    sessionStorage.clear();
  } catch {}
  try {
    const idb = typeof indexedDB === "undefined" ? undefined : indexedDB;
    if (idb && typeof idb.databases === "function") {
      const dbs = await Promise.race([
        idb.databases(),
        new Promise<Array<{ name?: string }>>((resolve) => setTimeout(() => resolve([]), 1_000)),
      ]);
      await Promise.all(
        dbs.map((db) => {
          const name = db?.name;
          if (!name) return Promise.resolve();
          return new Promise<void>((resolve) => {
            try {
              const req = idb.deleteDatabase(name);
              const timer = setTimeout(resolve, 500);
              req.onsuccess = () => { clearTimeout(timer); resolve(); };
              req.onerror = () => { clearTimeout(timer); resolve(); };
              req.onblocked = () => { clearTimeout(timer); resolve(); };
            } catch {
              resolve();
            }
          });
        }),
      );
    }
  } catch {}
  try {
    const cacheStorage = typeof caches === "undefined" ? undefined : caches;
    if (cacheStorage) {
      const keys = await cacheStorage.keys();
      await Promise.all(keys.map((key) => cacheStorage.delete(key).catch(() => false)));
    }
  } catch {}
}

export async function waitForRestartedServer(options: {
  url?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  intervalMs?: number;
  initialDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
} = {}): Promise<boolean> {
  const {
    url = "/api/config",
    fetchImpl = fetch,
    timeoutMs = 30_000,
    intervalMs = 200,
    initialDelayMs = 150,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = options;
  if (initialDelayMs > 0) await sleep(initialDelayMs);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetchImpl(url, { cache: "no-store", credentials: "same-origin" });
      if (response.status === 200 || response.status === 401) return true;
    } catch {}
    await sleep(intervalMs);
  }
  return false;
}

export async function executeWorkspaceReset(options: {
  ogb?: Window["ogb"];
  clearStorage?: () => Promise<void>;
  requestReset?: () => Promise<unknown>;
  waitForServer?: () => Promise<boolean>;
  reload?: () => void;
  timeoutErrorMessage?: string;
} = {}): Promise<void> {
  const ogb = options.ogb ?? (typeof window !== "undefined" ? window.ogb : undefined);
  const clearStorage = options.clearStorage ?? clearBrowserStorage;
  const requestReset = options.requestReset ?? (() => api("/api/data/reset", {
    method: "POST",
    body: JSON.stringify({ confirmation: "CLEAR" }),
    timeoutMs: 15_000,
  }));
  const waitForServer = options.waitForServer ?? waitForRestartedServer;
  const reload = options.reload ?? (() => {
    if (typeof window !== "undefined") window.location.replace("/");
  });

  if (ogb?.remoteClient?.active !== true && typeof ogb?.resetAllData === "function") {
    await ogb.resetAllData();
    await clearStorage();
    return;
  }

  await requestReset();
  await clearStorage();
  const ready = await waitForServer();
  if (!ready) {
    throw new Error(options.timeoutErrorMessage ?? "Timed out waiting for the local server to restart.");
  }
  reload();
}
