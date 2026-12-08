import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// Only persistent bot partitions are backed up; temporary guest partitions (`omb-pane-<hash>-<nonce>`) stay ephemeral.
const PERSISTENT_PARTITION = /^persist:(omb-pane-[0-9a-f]{24})$/;
const KEY_FILE = "vault.key";
const VAULT_SUFFIX = ".json.enc";
const VAULT_VERSION = 1;
const DEFAULT_SESSION_TTL_SEC = 30 * 24 * 60 * 60;
const DEFAULT_DEBOUNCE_MS = 300;
const SAME_SITE_VALUES = new Set(["unspecified", "no_restriction", "lax", "strict"]);

export function persistentPartitionId(partition) {
  if (typeof partition !== "string") return null;
  return PERSISTENT_PARTITION.exec(partition)?.[1] ?? null;
}

function isHostOnly(cookie) {
  if (typeof cookie?.hostOnly === "boolean") return cookie.hostOnly;
  return typeof cookie?.domain === "string" && cookie.domain.length > 0 && !cookie.domain.startsWith(".");
}

function canonicalPath(cookiePath) {
  return typeof cookiePath === "string" && cookiePath.startsWith("/") ? cookiePath : "/";
}

function canonicalSameSite(sameSite) {
  return SAME_SITE_VALUES.has(sameSite) ? sameSite : "unspecified";
}

function cookieHost(cookie) {
  return String(cookie?.domain ?? "").replace(/^\.+/u, "").toLowerCase();
}

function cookieMatchesSite(cookie, site) {
  const host = cookieHost(cookie);
  if (!host) return false;
  if (!site) return true;
  const target = site.toLowerCase();
  return host === target || host.endsWith(`.${target}`);
}

function urlForCookie(cookie) {
  const rawHost = String(cookie?.domain ?? "").replace(/^\.+/u, "");
  if (!rawHost) return null;
  const host = rawHost.includes(":") && !rawHost.startsWith("[") ? `[${rawHost}]` : rawHost;
  const cookiePath = canonicalPath(cookie.path);
  const name = String(cookie.name ?? "");
  const sameSite = canonicalSameSite(cookie.sameSite);
  const secure = Boolean(cookie.secure) || name.startsWith("__Host-") || name.startsWith("__Secure-") || sameSite === "no_restriction";
  return `${secure ? "https" : "http"}://${host}${cookiePath}`;
}

export function exportableCookie(cookie) {
  const hostOnly = isHostOnly(cookie);
  const persistent = cookie.session === false && typeof cookie.expirationDate === "number" && Number.isFinite(cookie.expirationDate);
  return {
    name: String(cookie.name ?? ""),
    value: String(cookie.value ?? ""),
    domain: String(cookie.domain ?? ""),
    path: canonicalPath(cookie.path),
    hostOnly,
    secure: Boolean(cookie.secure),
    httpOnly: Boolean(cookie.httpOnly),
    sameSite: canonicalSameSite(cookie.sameSite),
    session: !persistent,
    ...(persistent ? { expirationDate: cookie.expirationDate } : {}),
  };
}

function cookieKey(cookie) {
  const hostOnly = isHostOnly(cookie) ? "1" : "0";
  const pk = cookie?.partitionKey === undefined ? "" : JSON.stringify(cookie.partitionKey);
  return `${String(cookie?.name ?? "")}\0${String(cookie?.domain ?? "")}\0${canonicalPath(cookie?.path)}\0${hostOnly}\0${pk}`;
}

function toStoredRecord(cookie, nowSec, sessionTtlSec) {
  if (!cookie || typeof cookie.name !== "string" || typeof cookie.domain !== "string" || !cookie.domain) return null;
  const hostOnly = isHostOnly(cookie);
  const pathValue = canonicalPath(cookie.path);
  const sameSite = canonicalSameSite(cookie.sameSite);
  const persistent = cookie.session === false && typeof cookie.expirationDate === "number" && Number.isFinite(cookie.expirationDate);
  if (persistent) {
    if (cookie.expirationDate <= nowSec) return null;
    return {
      name: cookie.name,
      value: String(cookie.value ?? ""),
      domain: cookie.domain,
      path: pathValue,
      hostOnly,
      secure: Boolean(cookie.secure),
      httpOnly: Boolean(cookie.httpOnly),
      sameSite,
      session: false,
      expirationDate: cookie.expirationDate,
    };
  }
  return {
    name: cookie.name,
    value: String(cookie.value ?? ""),
    domain: cookie.domain,
    path: pathValue,
    hostOnly,
    secure: Boolean(cookie.secure),
    httpOnly: Boolean(cookie.httpOnly),
    sameSite,
    session: true,
    sessionExpiresAt: nowSec + sessionTtlSec,
  };
}

function recordActive(record, nowSec) {
  if (!record || typeof record.name !== "string" || typeof record.domain !== "string" || !record.domain) return false;
  if (!record.session) {
    return typeof record.expirationDate === "number" && Number.isFinite(record.expirationDate) && record.expirationDate > nowSec;
  }
  return typeof record.sessionExpiresAt === "number" && Number.isFinite(record.sessionExpiresAt) && record.sessionExpiresAt > nowSec;
}

function recordMatchesLive(record, live) {
  if (!live) return false;
  if (String(live.value ?? "") !== String(record.value ?? "")) return false;
  if (Boolean(live.secure) !== Boolean(record.secure)) return false;
  if (Boolean(live.httpOnly) !== Boolean(record.httpOnly)) return false;
  if (canonicalSameSite(live.sameSite) !== canonicalSameSite(record.sameSite)) return false;
  if (record.session) return true;
  if (live.session) return false;
  return typeof live.expirationDate === "number" && Math.abs(live.expirationDate - record.expirationDate) < 1;
}

/**
 * Reconstructs Electron `session.cookies.set` details from a stored cookie.
 * Host-only and `__Host-` cookies must omit `domain`, and `SameSite=None` requires `secure: true`.
 */
export function toCookieSetDetails(record) {
  const rawHost = String(record?.domain ?? "").replace(/^\.+/, "");
  const url = urlForCookie(record);
  if (!rawHost || !url) return null;
  const cookiePath = canonicalPath(record.path);
  const name = String(record.name ?? "");
  const sameSite = canonicalSameSite(record.sameSite);
  const secure = Boolean(record.secure) || name.startsWith("__Host-") || name.startsWith("__Secure-") || sameSite === "no_restriction";
  const details = {
    url,
    name,
    value: String(record.value ?? ""),
    path: cookiePath,
    secure,
    httpOnly: Boolean(record.httpOnly),
    sameSite,
  };
  if (!isHostOnly(record)) {
    details.domain = record.domain.startsWith(".") ? record.domain : `.${rawHost}`;
  }
  if (!record.session && typeof record.expirationDate === "number" && Number.isFinite(record.expirationDate)) {
    details.expirationDate = record.expirationDate;
  }
  return details;
}

function writeAtomic(file, content) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const temp = path.join(dir, `.${path.basename(file)}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`);
  try {
    fs.writeFileSync(temp, content, { mode: 0o600 });
    fs.renameSync(temp, file);
  } catch (error) {
    try { fs.unlinkSync(temp); } catch {}
    throw error;
  }
}

function readExistingVaultKey(dir) {
  const keyPath = path.join(dir, KEY_FILE);
  try {
    const hex = fs.readFileSync(keyPath, "utf8").trim();
    return /^[0-9a-f]{64}$/u.test(hex) ? Buffer.from(hex, "hex") : null;
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

function readOrCreateVaultKey(dir) {
  const existingKey = readExistingVaultKey(dir);
  if (existingKey) return existingKey;
  const keyPath = path.join(dir, KEY_FILE);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const hex = randomBytes(32).toString("hex");
  try {
    fs.writeFileSync(keyPath, `${hex}\n`, { mode: 0o600, flag: "wx" });
    return Buffer.from(hex, "hex");
  } catch (error) {
    if (error?.code === "EEXIST") {
      const concurrent = readExistingVaultKey(dir);
      if (concurrent) return concurrent;
    }
    throw error;
  }
}

function decryptVaultRecords(dir, id, key, nowSec, log) {
  if (!dir || !id) return { exists: false, cookies: [] };
  const file = path.join(dir, `${id}${VAULT_SUFFIX}`);
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") return { exists: false, cookies: [] };
    log(`browser pane cookie store: could not read ${id}: ${error?.message ?? error}`);
    return { exists: false, cookies: [] };
  }
  try {
    const envelope = JSON.parse(raw);
    if (!key || !envelope || envelope.v !== VAULT_VERSION) return { exists: true, cookies: [] };
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(envelope.iv, "base64"));
    decipher.setAAD(Buffer.from(id, "utf8"));
    decipher.setAuthTag(Buffer.from(envelope.tag, "base64"));
    const plain = Buffer.concat([decipher.update(Buffer.from(envelope.data, "base64")), decipher.final()]).toString("utf8");
    const parsed = JSON.parse(plain);
    const list = Array.isArray(parsed?.cookies) ? parsed.cookies.filter((record) => recordActive(record, nowSec)) : [];
    return { exists: true, cookies: list };
  } catch (error) {
    log(`browser pane cookie store: could not decrypt ${id}: ${error?.message ?? error}`);
    return { exists: true, cookies: [] };
  }
}

function writeVaultRecords(dir, id, key, records) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(id, "utf8"));
  const plain = JSON.stringify({ cookies: records });
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const envelope = {
    v: VAULT_VERSION,
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    data: encrypted.toString("base64"),
  };
  writeAtomic(path.join(dir, `${id}${VAULT_SUFFIX}`), JSON.stringify(envelope));
}

export function hasPaneCookieVault(dir, partition) {
  const id = persistentPartitionId(partition);
  if (!dir || !id) return false;
  return fs.existsSync(path.join(dir, `${id}${VAULT_SUFFIX}`));
}

export function readPaneCookieVault(dir, partition, { now = Date.now, log = () => {} } = {}) {
  const id = persistentPartitionId(partition);
  if (!dir || !id) return [];
  const key = readExistingVaultKey(dir);
  if (!key) return [];
  const { cookies } = decryptVaultRecords(dir, id, key, Math.floor(now() / 1000), log);
  return cookies.map(exportableCookie);
}

export function clearPaneCookieVault(dir, partition, site = null, { now = Date.now, log = () => {} } = {}) {
  const id = persistentPartitionId(partition);
  if (!dir || !id) return [];
  const file = path.join(dir, `${id}${VAULT_SUFFIX}`);
  if (!site) {
    try { fs.unlinkSync(file); } catch (error) {
      if (error?.code !== "ENOENT") log(`browser pane cookie store: could not delete ${id}: ${error?.message ?? error}`);
    }
    return [];
  }
  const key = readExistingVaultKey(dir);
  if (!key) return [];
  const { exists, cookies } = decryptVaultRecords(dir, id, key, Math.floor(now() / 1000), log);
  if (!exists) return [];
  const remaining = cookies.filter((record) => !cookieMatchesSite(record, site));
  if (remaining.length === 0) {
    try { fs.unlinkSync(file); } catch {}
    return [];
  }
  if (remaining.length !== cookies.length) {
    writeVaultRecords(dir, id, key, remaining);
  }
  return remaining.map(exportableCookie);
}

/**
 * Merges incoming cookies into the encrypted disk vault for a persistent pane partition
 * (used for cross-engine cookie migration when no Electron pane window is currently open).
 */
export function mergePaneCookieVault(dir, partition, incoming, { now = Date.now, sessionTtlSec = DEFAULT_SESSION_TTL_SEC, log = () => {} } = {}) {
  const id = persistentPartitionId(partition);
  if (!dir || !id || !Array.isArray(incoming) || incoming.length === 0) return { written: 0, total: 0 };
  const key = readOrCreateVaultKey(dir);
  const nowSec = Math.floor(now() / 1000);
  const { cookies: existing } = decryptVaultRecords(dir, id, key, nowSec, log);
  const byKey = new Map();
  for (const record of existing) {
    byKey.set(cookieKey(record), record);
  }
  let written = 0;
  for (const cookie of incoming) {
    const record = toStoredRecord(cookie, nowSec, sessionTtlSec);
    if (!record) continue;
    byKey.set(cookieKey(record), record);
    written++;
  }
  if (written > 0) {
    writeVaultRecords(dir, id, key, [...byKey.values()]);
  }
  return { written, total: byKey.size };
}

/**
 * Mirrors persistent pane partition cookies on disk (encrypted at rest under the shared data dir)
 * so logins survive macOS Keychain mismatches across dev/packaged rebuilds, ad-hoc CDHash changes,
 * and Electron discarding session-only cookies (`cookie.session`) on app restart.
 */
export function createBrowserPaneCookieStore(options = {}) {
  const dir = typeof options.dir === "string" && options.dir ? options.dir : null;
  const sessionTtlSec = Number.isFinite(options.sessionTtlSec) && options.sessionTtlSec > 0 ? options.sessionTtlSec : DEFAULT_SESSION_TTL_SEC;
  const debounceMs = Number.isFinite(options.debounceMs) && options.debounceMs >= 0 ? options.debounceMs : DEFAULT_DEBOUNCE_MS;
  const nowMs = typeof options.now === "function" ? options.now : () => Date.now();
  const log = typeof options.log === "function" ? options.log : () => {};

  let cachedKey = null;
  const entries = new Map();
  const listenerSessions = new WeakSet();

  const nowSec = () => Math.floor(nowMs() / 1000);

  function vaultKey() {
    if (!dir) return null;
    if (!cachedKey) cachedKey = readOrCreateVaultKey(dir);
    return cachedKey;
  }

  function vaultPath(id) {
    return path.join(dir, `${id}${VAULT_SUFFIX}`);
  }

  function entryFor(partition) {
    const id = persistentPartitionId(partition);
    if (!id) return null;
    let entry = entries.get(id);
    if (!entry) {
      entry = {
        id,
        partition,
        session: null,
        cookies: new Map(),
        hydrated: false,
        dirty: false,
        timer: null,
        readyPromise: null,
        gen: 0,
      };
      entries.set(id, entry);
    }
    return entry;
  }

  function clearTimer(entry) {
    if (!entry.timer) return;
    clearTimeout(entry.timer);
    entry.timer = null;
  }

  function readPartitionDisk(id) {
    if (!dir) return { exists: false, cookies: [] };
    try {
      return decryptVaultRecords(dir, id, vaultKey(), nowSec(), log);
    } catch (error) {
      log(`browser pane cookie store: could not read ${id}: ${error?.message ?? error}`);
      return { exists: false, cookies: [] };
    }
  }

  function writeEntrySync(entry) {
    if (!dir) {
      entry.dirty = false;
      return;
    }
    clearTimer(entry);
    const t = nowSec();
    const active = [];
    for (const [key, record] of entry.cookies) {
      if (recordActive(record, t)) active.push(record);
      else entry.cookies.delete(key);
    }
    try {
      writeVaultRecords(dir, entry.id, vaultKey(), active);
      entry.dirty = false;
    } catch (error) {
      log(`browser pane cookie store: could not save ${entry.id}: ${error?.message ?? error}`);
    }
  }

  function scheduleSave(entry) {
    entry.dirty = true;
    if (!dir) return;
    if (entry.timer) clearTimeout(entry.timer);
    if (debounceMs === 0) {
      writeEntrySync(entry);
      return;
    }
    entry.timer = setTimeout(() => {
      entry.timer = null;
      if (entry.dirty) writeEntrySync(entry);
    }, debounceMs);
    entry.timer.unref?.();
  }

  function attachCookieListener(entry, session) {
    if (!session?.cookies || typeof session.cookies.on !== "function") return;
    if (listenerSessions.has(session)) return;
    listenerSessions.add(session);
    session.cookies.on("changed", (_event, cookie, cause, removed) => {
      const current = entries.get(entry.id);
      if (!current || current.session !== session || !current.hydrated) return;
      const key = cookieKey(cookie);
      if (removed) {
        // Chromium emits `removed: true, cause: "overwrite"` right before inserting the replacement cookie.
        if (cause === "overwrite") return;
        if (current.cookies.delete(key)) scheduleSave(current);
        return;
      }
      const record = toStoredRecord(cookie, nowSec(), sessionTtlSec);
      if (!record) {
        if (current.cookies.delete(key)) scheduleSave(current);
        return;
      }
      current.cookies.set(key, record);
      scheduleSave(current);
    });
  }

  function reconcileFromLive(entry, liveCookies) {
    const t = nowSec();
    const seenKeys = new Set();
    let changed = false;
    for (const cookie of liveCookies) {
      const key = cookieKey(cookie);
      const record = toStoredRecord(cookie, t, sessionTtlSec);
      if (!record) {
        if (entry.cookies.delete(key)) changed = true;
        continue;
      }
      seenKeys.add(key);
      const prev = entry.cookies.get(key);
      if (
        !prev
        || prev.value !== record.value
        || prev.session !== record.session
        || prev.expirationDate !== record.expirationDate
        || prev.sessionExpiresAt !== record.sessionExpiresAt
        || prev.secure !== record.secure
        || prev.httpOnly !== record.httpOnly
        || prev.sameSite !== record.sameSite
      ) {
        changed = true;
      }
      entry.cookies.set(key, record);
    }
    for (const key of entry.cookies.keys()) {
      if (!seenKeys.has(key)) {
        entry.cookies.delete(key);
        changed = true;
      }
    }
    return changed;
  }

  async function hydrate(entry, session) {
    const gen = entry.gen;
    entry.session = session;
    const { exists, cookies: diskCookies } = readPartitionDisk(entry.id);
    if (entry.gen !== gen) return { restored: 0, migrated: 0 };

    entry.cookies.clear();
    for (const record of diskCookies) {
      entry.cookies.set(cookieKey(record), record);
    }

    let restored = 0;
    let migrated = 0;
    const canRead = typeof session?.cookies?.get === "function";
    const canWrite = typeof session?.cookies?.set === "function";

    if (canRead && canWrite) {
      let liveCookies = [];
      try {
        liveCookies = await session.cookies.get({});
      } catch (error) {
        log(`browser pane cookie store: could not read session cookies for ${entry.id}: ${error?.message ?? error}`);
      }
      if (entry.gen !== gen) return { restored: 0, migrated: 0 };

      const liveByKey = new Map();
      for (const cookie of liveCookies) {
        liveByKey.set(cookieKey(cookie), cookie);
      }

      const t = nowSec();
      for (const [key, record] of entry.cookies) {
        const live = liveByKey.get(key);
        if (live) {
          // Never overwrite a newer live Chromium cookie with a potentially stale disk-vault copy.
          if (!recordMatchesLive(record, live)) {
            const refreshed = toStoredRecord(live, t, sessionTtlSec);
            if (refreshed) {
              entry.cookies.set(key, refreshed);
              migrated++;
            }
          }
          continue;
        }
        const details = toCookieSetDetails(record);
        if (!details) continue;
        try {
          await session.cookies.set(details);
          restored++;
        } catch {}
        if (entry.gen !== gen) return { restored, migrated };
      }

      for (const cookie of liveCookies) {
        const key = cookieKey(cookie);
        if (entry.cookies.has(key)) continue;
        const record = toStoredRecord(cookie, t, sessionTtlSec);
        if (!record) continue;
        entry.cookies.set(key, record);
        migrated++;
      }
    }

    if (entry.gen !== gen) return { restored, migrated };
    entry.hydrated = true;
    attachCookieListener(entry, session);

    if (migrated > 0 || (!exists && entry.cookies.size > 0)) {
      writeEntrySync(entry);
    }
    if (restored > 0 && typeof session?.cookies?.flushStore === "function") {
      void session.cookies.flushStore().catch(() => {});
    }
    return { restored, migrated };
  }

  return {
    async ensureReady(partition, session) {
      const entry = entryFor(partition);
      if (!entry) return { restored: 0, migrated: 0 };
      if (entry.session === session && entry.hydrated) return { restored: 0, migrated: 0 };
      if (entry.readyPromise && entry.session === session) return entry.readyPromise;
      const promise = hydrate(entry, session).finally(() => {
        if (entry.readyPromise === promise) entry.readyPromise = null;
      });
      entry.readyPromise = promise;
      return promise;
    },

    async flush(partition, sessionOverride) {
      const entry = entryFor(partition);
      if (!entry) return;
      const gen = entry.gen;
      if (entry.readyPromise) {
        try { await entry.readyPromise; } catch {}
      }
      if (entry.gen !== gen) return;
      const session = sessionOverride ?? entry.session;
      if (session && entry.hydrated && typeof session?.cookies?.get === "function") {
        try {
          const liveCookies = await session.cookies.get({});
          if (entry.gen !== gen) return;
          if (reconcileFromLive(entry, liveCookies)) entry.dirty = true;
        } catch {}
      }
      if (entry.gen !== gen) return;
      if (entry.dirty) writeEntrySync(entry);
      if (typeof session?.flushStorageData === "function") {
        try { session.flushStorageData(); } catch {}
      }
      if (typeof session?.cookies?.flushStore === "function") {
        try { await session.cookies.flushStore(); } catch {}
      }
    },

    flushSync(partition, sessionOverride) {
      const entry = entryFor(partition);
      if (!entry) return;
      if (entry.dirty || entry.timer) writeEntrySync(entry);
      const session = sessionOverride ?? entry.session;
      if (typeof session?.flushStorageData === "function") {
        try { session.flushStorageData(); } catch {}
      }
    },

    async flushAll(sessions = []) {
      const jobs = [];
      const seenPartitions = new Set();
      for (const entry of entries.values()) {
        seenPartitions.add(entry.partition);
        jobs.push(this.flush(entry.partition, entry.session));
      }
      for (const item of sessions) {
        if (!item?.session) continue;
        if (item.partition && seenPartitions.has(item.partition)) continue;
        jobs.push((async () => {
          try { item.session.flushStorageData?.(); } catch {}
          if (typeof item.session.cookies?.flushStore === "function") {
            try { await item.session.cookies.flushStore(); } catch {}
          }
        })());
      }
      await Promise.all(jobs);
    },

    flushAllSync(sessions = []) {
      for (const entry of entries.values()) {
        this.flushSync(entry.partition, entry.session);
      }
      for (const item of sessions) {
        try { item?.session?.flushStorageData?.(); } catch {}
      }
    },

    async getCookies(partition, session) {
      const entry = entryFor(partition);
      if (entry) await this.ensureReady(partition, session);
      const t = nowSec();
      if (typeof session?.cookies?.get === "function") {
        try {
          const live = await session.cookies.get({});
          return live
            .filter((cookie) => cookie.session !== false || typeof cookie.expirationDate !== "number" || cookie.expirationDate > t)
            .map(exportableCookie);
        } catch {}
      }
      if (!entry) return [];
      return [...entry.cookies.values()].filter((record) => recordActive(record, t)).map(exportableCookie);
    },

    async clearSiteCookies(partition, session, site = null) {
      const entry = entryFor(partition);
      if (!site) {
        if (typeof session?.clearStorageData === "function") {
          try { await session.clearStorageData(); } catch {}
        }
        if (typeof session?.clearCache === "function") {
          try { await session.clearCache(); } catch {}
        }
        await this.erase(partition);
        return [];
      }
      if (entry) await this.ensureReady(partition, session);
      const hosts = new Set();
      if (typeof session?.cookies?.get === "function") {
        try {
          const live = await session.cookies.get({});
          for (const cookie of live) {
            if (!cookieMatchesSite(cookie, site)) continue;
            const host = cookieHost(cookie);
            if (host) hosts.add(host);
            const url = urlForCookie(cookie);
            if (url && typeof session.cookies.remove === "function") {
              try { await session.cookies.remove(url, cookie.name); } catch {}
            }
          }
        } catch {}
      }
      if (entry) {
        for (const [key, record] of entry.cookies) {
          if (!cookieMatchesSite(record, site)) continue;
          const host = cookieHost(record);
          if (host) hosts.add(host);
          entry.cookies.delete(key);
          entry.dirty = true;
        }
      }
      if (typeof session?.clearStorageData === "function" && hosts.size > 0) {
        const storages = ["localstorage", "indexdb", "serviceworkers", "cachestorage", "websql", "filesystem"];
        for (const host of hosts) {
          const originHost = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
          for (const scheme of ["https", "http"]) {
            try { await session.clearStorageData({ origin: `${scheme}://${originHost}`, storages }); } catch {}
          }
        }
      }
      if (entry) await this.flush(partition, session);
      return this.getCookies(partition, session);
    },

    async erase(partition) {
      const entry = entryFor(partition);
      if (!entry) return;
      entry.gen++;
      clearTimer(entry);
      entry.cookies.clear();
      entry.hydrated = false;
      entry.dirty = false;
      entry.readyPromise = null;
      if (!dir) return;
      try {
        await fs.promises.unlink(vaultPath(entry.id));
      } catch (error) {
        if (error?.code !== "ENOENT") log(`browser pane cookie store: could not delete ${entry.id}: ${error?.message ?? error}`);
      }
    },
  };
}
