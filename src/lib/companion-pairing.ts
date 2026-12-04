import { qrEndpoints, type CompanionEndpoint } from "../../shared/pairing-link";

export type { CompanionEndpoint, CompanionEndpointKind } from "../../shared/pairing-link";

export type CompanionPairingRouteMode = "automatic" | "local" | "jdxb";

export interface CompanionPairingRouteSource {
  port: number;
  addresses?: string[];
  jdxb?: string;
  jdxbAddress?: string;
  /** The per-route switches from Settings; the sidecar's jdxbAddress can lag them. */
  routes?: { jdxb?: { on: boolean; address?: string | null } };
  lan?: string | null;
  hosts?: string[];
  endpoints?: CompanionEndpoint[];
  discovery?: { advertising: boolean; name: string };
}

export interface CompanionPairingRoute {
  address: string;
  port: number;
  hosts?: string[];
  endpoints?: CompanionEndpoint[];
}

/** Both phone apps read a bare `host:port` as plain HTTP, so HTTPS routes carry their scheme. */
export function companionPairingAddressText(route: CompanionPairingRoute): string {
  const httpsRoute = route.endpoints?.find((endpoint) => {
    if (endpoint.kind !== "hosted" && endpoint.kind !== "jdxb") return false;
    try {
      const parsed = new URL(endpoint.url);
      return parsed.protocol === "https:" && parsed.hostname === route.address;
    } catch {
      return false;
    }
  });
  if (httpsRoute) return new URL(httpsRoute.url).origin;
  return `${route.address}:${route.port}`;
}

export interface CompanionPairingRoutePin {
  route: CompanionPairingRoute;
  protectedEndpoint: CompanionEndpoint | null;
  /** Whether the protected endpoint came from the advertised list, rather than a saved route address. */
  protectedEndpointAdvertised: boolean;
}

const deduplicatedHosts = (hosts: string[]): string[] => {
  const seen = new Set<string>();
  const values: string[] = [];
  for (const host of hosts) {
    const normalized = host.trim();
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    values.push(normalized);
  }
  return values;
};

const jdxbEndpointUrl = (value: string, port: number): string => {
  const trimmed = value.trim();
  if (/^https:\/\//i.test(trimmed)) return trimmed;
  const authority = trimmed.includes(":") && !trimmed.startsWith("[") ? `[${trimmed}]` : trimmed;
  return `http://${authority}:${port}`;
};

const directHTTPOrigin = (host: string, port: number): string => {
  const authority = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
  return `http://${authority}:${port}`;
};

const endpointKey = (value: string): string | undefined => {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`);
    return parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  } catch {
    return trimmed.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  }
};

/** Automatic setup is hosted-HTTPS only; 节点小宝 must be chosen explicitly and never replaces a provisioning hosted route. */
export function companionPairingRoute(
  source: CompanionPairingRouteSource,
  mode: CompanionPairingRouteMode,
): CompanionPairingRoute | null {
  if (mode === "automatic") {
    const hosted = qrEndpoints(source.endpoints).filter((endpoint) => endpoint.kind === "hosted");
    const preferred = hosted[0] ?? null;
    if (!preferred) return null;

    const parsed = new URL(preferred.url);
    const address = parsed.hostname;
    const port = parsed.port ? Number(parsed.port) : 443;
    return {
      address,
      port,
      hosts: deduplicatedHosts([
        address,
        ...hosted.map((endpoint) => new URL(endpoint.url).hostname),
      ]),
      endpoints: hosted,
    };
  }

  const advertised = qrEndpoints(source.endpoints);
  if (mode === "jdxb") {
    if (source.routes?.jdxb?.on === false) return null;
    let preferred: CompanionEndpoint | null = null;
    if (source.routes?.jdxb?.on) {
      const saved = source.routes.jdxb.address?.trim();
      if (saved) {
        preferred = qrEndpoints([{
          url: jdxbEndpointUrl(saved, source.port),
          kind: "jdxb",
          priority: 0,
        }])[0] ?? null;
      }
    }
    preferred ??= advertised.find((endpoint) => endpoint.kind === "jdxb") ?? null;
    if (!preferred && source.jdxbAddress?.trim()) {
      preferred = qrEndpoints([{
        url: jdxbEndpointUrl(source.jdxbAddress.trim(), source.port),
        kind: "jdxb",
        priority: 0,
      }])[0] ?? null;
    }
    if (!preferred) return null;

    const parsed = new URL(preferred.url);
    const address = parsed.hostname.replace(/^\[|\]$/g, "");
    const port = parsed.port ? Number(parsed.port) : parsed.protocol === "https:" ? 443 : 80;
    const protectedRoutes = advertised.filter(
      (endpoint) => endpoint.url !== preferred.url && ["hosted", "jdxb"].includes(endpoint.kind),
    );
    const endpoints = [preferred, ...protectedRoutes].map((endpoint, index) => ({
      ...endpoint,
      priority: index * 100,
    }));
    return {
      address,
      port,
      hosts: deduplicatedHosts([address]),
      endpoints,
    };
  }

  let preferred = advertised.find((endpoint) => endpoint.kind === "lan")
    ?? (source.discovery?.advertising
      ? advertised.find((endpoint) => endpoint.kind === "bonjour")
      : null)
    ?? null;
  if (!preferred) {
    const fallbackHost = source.lan?.trim()
      || (source.discovery?.advertising
        ? source.hosts?.find((host) => host.trim().toLowerCase().endsWith(".local"))
        : null);
    if (!fallbackHost) return null;
    preferred = qrEndpoints([{
      url: directHTTPOrigin(fallbackHost.trim(), source.port),
      kind: fallbackHost.trim().toLowerCase().endsWith(".local") ? "bonjour" : "lan",
      priority: 0,
    }])[0] ?? null;
  }
  if (!preferred) return null;

  const parsed = new URL(preferred.url);
  const address = parsed.hostname.replace(/^\[|\]$/g, "");
  const port = parsed.port ? Number(parsed.port) : 80;
  const protectedRoutes = advertised.filter(
    (endpoint) => endpoint.url !== preferred.url && endpoint.kind === "hosted",
  );
  const otherLocalRoutes = advertised.filter(
    (endpoint) => endpoint.url !== preferred.url && !["hosted", "jdxb"].includes(endpoint.kind),
  );
  const endpoints = [preferred, ...protectedRoutes, ...otherLocalRoutes].map((endpoint, index) => ({
    ...endpoint,
    priority: index * 100,
  }));
  const jdxbHost = source.jdxbAddress ? endpointKey(source.jdxbAddress) : undefined;
  return {
    address,
    port,
    hosts: deduplicatedHosts([
      address,
      ...(source.hosts ?? []).filter((host) => !jdxbHost || endpointKey(host) !== jdxbHost),
    ]),
    endpoints,
  };
}

/** Frozen per QR, so a later refresh cannot reinterpret the one-time credential as another route. */
export function companionPairingRoutePin(
  source: CompanionPairingRouteSource,
  mode: CompanionPairingRouteMode,
): CompanionPairingRoutePin | null {
  const route = companionPairingRoute(source, mode);
  if (!route) return null;

  const endpoints = qrEndpoints(route.endpoints);
  const firstEndpoint = endpoints[0] ?? null;
  const protectedEndpoint = mode === "local"
    ? null
    : mode === "jdxb"
      ? endpoints.find((endpoint) => endpoint.kind === "jdxb") ?? null
      : firstEndpoint?.kind === "hosted"
        ? firstEndpoint
        : null;
  if (mode !== "local" && !protectedEndpoint) return null;

  const advertised = qrEndpoints(source.endpoints);
  return {
    route: { ...route, endpoints },
    protectedEndpoint,
    protectedEndpointAdvertised: protectedEndpoint
      ? advertised.some(
        (endpoint) => endpoint.kind === protectedEndpoint.kind
          && endpoint.url === protectedEndpoint.url,
      )
      : false,
  };
}

/** No silent substitution of another protected endpoint: a new transport needs a fresh pairing credential. */
export function companionPairingRoutePinAvailable(
  source: Pick<CompanionPairingRouteSource, "endpoints" | "routes" | "jdxbAddress">,
  pin: CompanionPairingRoutePin,
): boolean {
  if (!pin.protectedEndpoint) return true;
  const endpointLive = qrEndpoints(source.endpoints).some(
    (endpoint) => endpoint.kind === pin.protectedEndpoint?.kind
      && endpoint.url === pin.protectedEndpoint.url,
  );
  if (pin.protectedEndpoint.kind !== "jdxb") return endpointLive;
  if (source.routes?.jdxb?.on === false) return false;
  const savedHost = source.routes?.jdxb?.on && source.routes.jdxb.address
    ? endpointKey(source.routes.jdxb.address)
    : undefined;
  const pinHost = endpointKey(pin.protectedEndpoint.url);
  if (savedHost && pinHost !== savedHost) return false;
  if (endpointLive) return true;
  if (pin.protectedEndpointAdvertised) return false;
  if (savedHost) return pinHost === savedHost;
  const legacyHost = source.jdxbAddress ? endpointKey(source.jdxbAddress) : undefined;
  return !!legacyHost && pinHost === legacyHost;
}
