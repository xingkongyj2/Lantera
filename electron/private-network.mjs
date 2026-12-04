// Private network address rules and 节点小宝 (JDXB) interface detection. Runs nothing and imports nothing, so the
// renderer bundle can read it too.

export const JDXB_DOWNLOAD_URL = "https://www.iepose.com";
export const JDXB_PC_DOWNLOAD_URL = "https://www.iepose.com/jdxb/pc/";

const ULA_V6 = /^f[cd][0-9a-f]{2}:/i;
const JDXB_INTERFACE = /jdxb|owjdxb|iepose|nodesmall|节点小宝/i;
const TUNNEL_INTERFACE = /^(?:utun|tun|tap|wg|wintun)\d*$|wintun|wireguard/i;
const EXCLUDED_INTERFACE =
  /^(?:docker|br-|veth|virbr|vmnet|vboxnet|bridge\d*|awdl|llw|feth|anpi|lo\d*|cni|flannel|lxc|lxd|ppp|ipsec)|vethernet|vmware|hyper-v|wsl|virtualbox|loopback|bluetooth/i;
const HOST_LABEL = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
const DOMAIN_NAME = new RegExp(`^(?=.{1,253}$)${HOST_LABEL}(?:\\.${HOST_LABEL})+$`);
const JDXB_TUNNEL_SUFFIX = /\.(?:iepose\.cn|iepose\.com|jdxb\.cn)$/i;

/** An address as a socket reports it, without the IPv4-mapped prefix, zone or brackets. */
export const bareAddress = (address) =>
  String(address ?? "").trim().replace(/^\[|\]$/g, "").replace(/^::ffff:(?=\d)/i, "").replace(/%.*$/, "").toLowerCase();

function ipv4(address) {
  const parts = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(address);
  if (!parts) return null;
  const octets = parts.slice(1).map(Number);
  return octets.some((octet) => octet > 255) ? null : octets;
}

/** 198.18.0.0/15 is RFC 2544 benchmark space commonly used by proxy Fake-IP TUN adapters (Clash/Mihomo/Surge). */
export function isFakeIpRange(address) {
  const v4 = ipv4(bareAddress(address));
  return v4 !== null && v4[0] === 198 && (v4[1] === 18 || v4[1] === 19);
}

/** Private ranges used by 节点小宝 virtual/subnet networking: RFC 1918, CGNAT 100.64.0.0/10, and IPv6 ULA fc00::/7. */
export function inPrivateNetworkRange(address) {
  const value = bareAddress(address);
  const v4 = ipv4(value);
  if (v4) {
    const [a, b] = v4;
    return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  return ULA_V6.test(value);
}

export const isJdxbInterfaceName = (name) => JDXB_INTERFACE.test(String(name ?? ""));
export const isTunnelInterfaceName = (name) => TUNNEL_INTERFACE.test(String(name ?? ""));
export const isExcludedVirtualInterface = (name) => EXCLUDED_INTERFACE.test(String(name ?? ""));
export const isJdxbTunnelHost = (host) => JDXB_TUNNEL_SUFFIX.test(bareAddress(host));

const sortAddresses = (list) => [...list].sort((a, b) => Number(a.includes(":")) - Number(b.includes(":")));

/**
 * Classifies local private-network interface addresses into:
 * - `explicit`: interfaces named after 节点小宝 (`jdxb`, `owjdxb`, `iepose`, `节点小宝`)
 * - `tunnel`: generic TUN/Wintun/WireGuard virtual interfaces carrying private IPs (excluding proxy 198.18/15)
 * - `lan`: physical/other local interfaces carrying private IPs (usable with 节点小宝 subnet/gateway mode)
 */
export function jdxbInterfaceAddresses(interfaces) {
  const explicit = [];
  const tunnel = [];
  const lan = [];
  const addUnique = (target, address) => {
    if (!target.includes(address)) target.push(address);
  };
  for (const [name, entries = []] of Object.entries(interfaces ?? {})) {
    const list = entries ?? [];
    const isExplicit = isJdxbInterfaceName(name);
    const isTunnel = !isExplicit && isTunnelInterfaceName(name);
    if (!isExplicit && !isTunnel && isExcludedVirtualInterface(name)) continue;
    for (const entry of list) {
      if (entry?.internal) continue;
      const address = bareAddress(entry?.address);
      if (!address || isFakeIpRange(address) || !inPrivateNetworkRange(address)) continue;
      if (isExplicit) addUnique(explicit, address);
      else if (isTunnel) addUnique(tunnel, address);
      else addUnique(lan, address);
    }
  }
  return {
    explicit: sortAddresses(explicit),
    tunnel: sortAddresses(tunnel),
    lan: sortAddresses(lan),
  };
}

/** Virtual private-network addresses detected on this computer (explicit 节点小宝 adapters first, then TUN adapters). */
export function privateNetworkAddresses(interfaces) {
  const { explicit, tunnel } = jdxbInterfaceAddresses(interfaces);
  return [...explicit, ...tunnel.filter((address) => !explicit.includes(address))];
}

/** All local addresses (virtual + LAN) this computer can bind on for 节点小宝 private-network or subnet-gateway sharing. */
export function allLocalPrivateAddresses(interfaces) {
  const { explicit, tunnel, lan } = jdxbInterfaceAddresses(interfaces);
  const out = [...explicit];
  for (const address of [...tunnel, ...lan]) if (!out.includes(address)) out.push(address);
  return out;
}

export const onPrivateNetwork = (interfaces) => privateNetworkAddresses(interfaces).length > 0;

/**
 * Parses a 节点小宝 target:
 * - a private virtual/subnet IP (`10.20.30.2`, `100.64.0.5`, `172.16.0.2`, `192.168.1.20`, or `http://<ip>[:port]`)
 * - an HTTPS 节点小宝内网穿透 address (`https://my-mac.iepose.cn[:port]` or bare `my-mac.iepose.cn`)
 * Rejects loopback, fake-ip, public plain HTTP, paths, credentials, and malformed input.
 */
export function parseJdxbAddress(input) {
  const raw = String(input ?? "").trim();
  if (!raw || /[\s\\]/.test(raw)) return null;
  const bare = bareAddress(raw);
  if (inPrivateNetworkRange(bare)) {
    return { kind: "ip", host: bare, address: bare, https: false };
  }
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw);
  let url;
  try {
    url = new URL(hasScheme ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (url.username || url.password || (url.pathname !== "/" && url.pathname !== "") || url.search || url.hash) return null;
  const host = bareAddress(url.hostname);
  if (!host || isFakeIpRange(host)) return null;
  if (inPrivateNetworkRange(host)) {
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.protocol === "https:") {
      return { kind: "https", host, origin: url.origin, address: url.origin, https: true };
    }
    return { kind: "ip", host, address: host, https: false };
  }
  if (url.protocol !== "https:") return null;
  if (!DOMAIN_NAME.test(host) || /^[0-9.]+$/.test(host)) return null;
  return { kind: "https", host, origin: url.origin, address: url.origin, https: true };
}

export const isValidJdxbAddress = (input) => parseJdxbAddress(input) !== null;

const authority = (host, port) => (host.includes(":") && !host.startsWith("[") ? `[${host}]` : host) + (port ? `:${port}` : "");

/** The address another computer opens: the configured HTTPS 节点小宝穿透 origin, or `http://<ip>:<port>` over 节点小宝组网. */
export function privateNetOrigin(address, port) {
  const parsed = parseJdxbAddress(address);
  if (!parsed) return null;
  if (parsed.kind === "https") return parsed.origin;
  return `http://${authority(parsed.host, port)}`;
}

/** Short human-readable label for badges and copy (`10.20.30.2` or `my-mac.iepose.cn`). */
export function privateNetDisplayName(address) {
  const parsed = parseJdxbAddress(address);
  if (!parsed) return String(address ?? "").trim() || null;
  return parsed.host;
}

/**
 * Security: the only Host headers a direct private-network listener answers — its configured host and bound addresses,
 * each with its port. A web page that rebinds its own domain to a private IP sends that domain and is refused.
 */
export function privateNetHosts({ name, addresses = [], port }) {
  const hosts = new Set();
  const parsed = parseJdxbAddress(name);
  if (parsed) hosts.add(authority(parsed.host, port));
  for (const address of addresses) {
    const value = bareAddress(address);
    if (value) hosts.add(authority(value, port));
  }
  return hosts;
}
