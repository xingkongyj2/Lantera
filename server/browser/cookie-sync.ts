import type { ExportedCookie } from "../browser-sites.ts";
import type { WritableCookie } from "./cookies/policy.ts";

function normalizeSameSite(raw: string | undefined): WritableCookie["sameSite"] {
  const lower = (raw ?? "").toLowerCase();
  if (lower === "strict") return "strict";
  if (lower === "lax") return "lax";
  if (lower === "none" || lower === "no_restriction") return "no_restriction";
  return "unspecified";
}

/**
 * Converts exported cookies from one Lantera browser engine (`agent-browser` or `chrome`)
 * into `WritableCookie[]` suitable for Electron `session.cookies.set`, the encrypted pane vault,
 * or CDP `Storage.setCookies`, preserving session-only cookies (`expirationDate: undefined`).
 */
export function exportedToWritableCookies(
  cookies: readonly ExportedCookie[],
  nowSec = Math.floor(Date.now() / 1000),
): WritableCookie[] {
  const out: WritableCookie[] = [];
  for (const cookie of cookies) {
    const rawHost = String(cookie.domain ?? "").replace(/^\.+/u, "").trim();
    if (!rawHost || !cookie.name) continue;
    const isPersistent = cookie.session === false
      && typeof cookie.expirationDate === "number"
      && Number.isFinite(cookie.expirationDate);
    if (isPersistent && cookie.expirationDate! <= nowSec) continue;

    const path = cookie.path && cookie.path.startsWith("/") ? cookie.path : "/";
    const sameSite = normalizeSameSite(cookie.sameSite);
    const secure = Boolean(cookie.secure)
      || sameSite === "no_restriction"
      || cookie.name.startsWith("__Host-")
      || cookie.name.startsWith("__Secure-");
    const hostOnly = cookie.hostOnly === true
      || cookie.name.startsWith("__Host-")
      || !cookie.domain.startsWith(".");
    const urlHost = rawHost.includes(":") && !rawHost.startsWith("[") ? `[${rawHost}]` : rawHost;
    const url = `${secure ? "https" : "http"}://${urlHost}${path}`;

    out.push({
      url,
      name: cookie.name,
      value: String(cookie.value ?? ""),
      ...(!hostOnly ? { domain: cookie.domain.startsWith(".") ? cookie.domain : `.${rawHost}` } : {}),
      path,
      secure,
      httpOnly: Boolean(cookie.httpOnly),
      sameSite,
      ...(isPersistent ? { expirationDate: cookie.expirationDate! } : {}),
    });
  }
  return out;
}
