// Which direct ways in are on: Same Wi-Fi (this computer's LAN addresses and Bonjour) and 节点小宝 (its virtual IP or
// HTTPS tunnel address). The desktop app decides; a sidecar standing alone serves Same Wi-Fi unless told otherwise.
import { isIP } from "node:net";
import { networkInterfaces } from "node:os";

import { lanAddresses, setJdxbAddress } from "./listener.ts";

export interface DirectRoutes {
  wifi: boolean;
  jdxb: boolean;
  jdxbAddress: string | null;
}

const JDXB_INTERFACE = /jdxb|owjdxb|iepose|nodesmall|节点小宝/i;
const TUNNEL_INTERFACE = /^(?:utun|tun|tap|wg|wintun)\d*$|wintun|wireguard/i;
const DOMAIN_NAME = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

let current: DirectRoutes = { wifi: true, jdxb: false, jdxbAddress: null };

export function directRoutes(): DirectRoutes {
  return current;
}

const bare = (address: string): string =>
  (address.startsWith("::ffff:") ? address.slice(7) : address).replace(/^\[|\]$/g, "").replace(/%.*$/, "").toLowerCase();

/** RFC 1918, CGNAT 100.64.0.0/10, and IPv6 ULA fc00::/7 (excludes proxy Fake-IP 198.18/15 and loopback). */
export function inPrivateNetworkRange(address: string): boolean {
  const value = bare(address);
  if (isIP(value) === 4) {
    const [a, b] = value.split(".").map(Number);
    return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  return /^f[cd][0-9a-f]{2}:/i.test(value);
}

function normalizeJdxbAddress(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const raw = value.trim();
  if (!raw || /[\s\\]/.test(raw)) return undefined;
  const cleaned = bare(raw);
  if (inPrivateNetworkRange(cleaned)) return cleaned;
  try {
    const parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (parsed.username || parsed.password || (parsed.pathname !== "/" && parsed.pathname !== "") || parsed.search || parsed.hash) return undefined;
    const host = bare(parsed.hostname);
    if (parsed.protocol === "https:" && (inPrivateNetworkRange(host) || (DOMAIN_NAME.test(host) && !/^[0-9.]+$/.test(host)))) {
      return parsed.origin;
    }
    if (parsed.protocol === "http:" && inPrivateNetworkRange(host)) return host;
  } catch {
  }
  return undefined;
}

/** Unknown input keeps the field as it was; an address is kept only if it is a private IP or HTTPS origin. */
export function setDirectRoutes(next: { wifi?: unknown; jdxb?: unknown; jdxbAddress?: unknown }): DirectRoutes {
  const normalized = normalizeJdxbAddress(next.jdxbAddress);
  const address = normalized !== undefined ? normalized : current.jdxbAddress;
  current = {
    wifi: typeof next.wifi === "boolean" ? next.wifi : current.wifi,
    jdxb: typeof next.jdxb === "boolean" ? next.jdxb : current.jdxb,
    jdxbAddress: address,
  };
  setJdxbAddress(current.jdxb ? current.jdxbAddress : null);
  return current;
}

/** `OMB_COMPANION_ROUTES` is a comma list of `wifi` and `jdxb` (empty for neither); unset means Same Wi-Fi. */
export function directRoutesFromEnv(env: NodeJS.ProcessEnv): DirectRoutes {
  const listed = env.OMB_COMPANION_ROUTES;
  const names = listed === undefined ? ["wifi"] : listed.split(",").map((part) => part.trim().toLowerCase());
  return setDirectRoutes({
    wifi: names.includes("wifi"),
    jdxb: names.includes("jdxb"),
    jdxbAddress: env.OMB_COMPANION_JDXB_ADDRESS ?? null,
  });
}

export const anyDirectRoute = (routes = current): boolean => routes.wifi || routes.jdxb;

/** Virtual private-network addresses on this computer: explicit 节点小宝 interfaces, TUN interfaces carrying private IPs
 * (excluding proxy Fake-IP 198.18/15), and the configured 节点小宝 IP when set. */
export function jdxbInterfaceAddresses(
  interfaces: ReturnType<typeof networkInterfaces> = networkInterfaces(),
  configured: string | null = current.jdxbAddress,
): Set<string> {
  const found = new Set<string>();
  if (configured && !/^https?:\/\//i.test(configured) && inPrivateNetworkRange(configured)) {
    found.add(bare(configured));
  }
  for (const [name, entries] of Object.entries(interfaces)) {
    const list = entries ?? [];
    if (!JDXB_INTERFACE.test(name) && !TUNNEL_INTERFACE.test(name)) continue;
    for (const entry of list) {
      if (entry.internal) continue;
      const addr = bare(entry.address);
      if (inPrivateNetworkRange(addr)) found.add(addr);
    }
  }
  return found;
}

export function isJdxbAddress(address: string | undefined, jdxb: Set<string> = jdxbInterfaceAddresses()): boolean {
  return Boolean(address) && jdxb.has(bare(address!));
}

/** Loopback, RFC 1918, link-local, or fd00::/8. */
export function isPrivateLanAddress(address: string | undefined): boolean {
  if (!address) return false;
  const value = bare(address);
  if (isIP(value) === 4) {
    const [a, b] = value.split(".").map(Number);
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  return value === "::1" || /^fe[89ab][0-9a-f]:/i.test(value) || /^fd[0-9a-f]{2}:/i.test(value);
}

const isLoopback = (address: string) => address === "127.0.0.1" || address === "::1" || address.startsWith("::ffff:127.");

/** The addresses this computer offers devices: the 节点小宝 one only with 节点小宝 on, the rest only with Same Wi-Fi. */
export function routedAddresses(addresses: string[] = lanAddresses(), routes = current, jdxb = jdxbInterfaceAddresses()): string[] {
  return addresses.filter((address) => (isJdxbAddress(address, jdxb) ? routes.jdxb : routes.wifi && isPrivateLanAddress(address)));
}

/**
 * Security: the device port binds every interface, so a connection is answered only when both ends are private and it
 * arrived on a way in that is on: on a 节点小宝 private address from a private-network peer with 节点小宝 on, or on a
 * private LAN address from a private LAN peer with Same Wi-Fi on. A public peer is refused on any way in.
 */
export function acceptsConnection(localAddress: string | undefined, remoteAddress: string | undefined, routes = current, jdxb = jdxbInterfaceAddresses()): boolean {
  if (!localAddress || !remoteAddress) return false;
  const local = bare(localAddress);
  const remote = bare(remoteAddress);
  if (isLoopback(local)) return isLoopback(remote);
  if (isJdxbAddress(local, jdxb)) return routes.jdxb && (inPrivateNetworkRange(remote) || remote === local);
  return routes.wifi && isPrivateLanAddress(local) && isPrivateLanAddress(remote) && !isLoopback(remote);
}
