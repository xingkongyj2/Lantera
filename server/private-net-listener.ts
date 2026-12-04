// This server on the 节点小宝 (JDXB) private network: either 节点小宝 HTTPS tunnel fronts it (nothing extra is bound
// here, the origin goes into links), or it listens directly on the configured private IP address(es).
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { isIP, type Socket } from "node:net";
import { networkInterfaces } from "node:os";

import { IDLE_HTTP_SERVER } from "./due-timer.ts";
import { bareAddress, inPrivateNetworkRange, parseJdxbAddress, privateNetHosts, privateNetOrigin, privateNetworkAddresses } from "../electron/private-network.mjs";

/** `addresses: "interface"` follows whatever virtual private-network interface this computer carries. */
export type PrivateNetShareConfig = { name: string; served: string } | { name: string; addresses: string[] | "interface" };

export interface PrivateNetShareState {
  origin: string | null;
  listening: string[];
  error: string | null;
}

const FOLLOW_MS = 15_000;
const CLOSE_MS = 1_000;

/** A served origin must be `https://<host>[:port]` and nothing more. */
function servedOrigin(name: string, value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    const bare = url.protocol === "https:" && !url.username && !url.password && url.pathname === "/" && !url.search && !url.hash;
    return bare && bareAddress(url.hostname) === bareAddress(name) ? url.origin : null;
  } catch {
    return null;
  }
}

/** Fails closed: anything malformed is no share at all, and every directly bound address must be a private-network IP. */
export function readPrivateNetShare(input: unknown, standIn = process.env.OMB_TEST_PRIVATE_NET_STAND_IN): PrivateNetShareConfig | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Record<string, unknown>;
  const name = typeof raw.name === "string" ? raw.name.trim().toLowerCase().replace(/\.$/, "") : "";
  if (!name) return null;
  if (raw.served !== undefined) {
    const served = servedOrigin(name, raw.served);
    return served ? { name: bareAddress(name), served } : null;
  }
  const parsedName = parseJdxbAddress(name);
  if (!parsedName && bareAddress(name) !== standIn) return null;
  const normalizedName = parsedName ? parsedName.host : bareAddress(name);
  if (raw.addresses === undefined || raw.addresses === "interface") return { name: normalizedName, addresses: "interface" };
  if (!Array.isArray(raw.addresses) || raw.addresses.length === 0 || raw.addresses.length > 8) return null;
  const addresses = raw.addresses.map((address) => bareAddress(String(address)));
  return addresses.every((address) => isIP(address) !== 0 && (inPrivateNetworkRange(address) || address === standIn))
    ? { name: normalizedName, addresses: [...new Set(addresses)] }
    : null;
}

/** `OMB_PRIVATE_NET_NAME`, set by `lantera serve --jdxb`, configures the private-network share. */
export function privateNetShareFromEnv(env: NodeJS.ProcessEnv): PrivateNetShareConfig | null {
  if (!env.OMB_PRIVATE_NET_NAME) return null;
  const addresses = env.OMB_PRIVATE_NET_ADDRESSES?.split(",").map((part) => part.trim()).filter(Boolean);
  return readPrivateNetShare({
    name: env.OMB_PRIVATE_NET_NAME,
    ...(env.OMB_PRIVATE_NET_SERVED ? { served: env.OMB_PRIVATE_NET_SERVED } : {}),
    ...(addresses?.length ? { addresses } : {}),
  });
}

/**
 * Security: a peer is answered only when it is in a private network range (RFC 1918, CGNAT 100.64/10, IPv6 ULA) or
 * this machine itself (loopback / bound address). Public internet clients are refused on the direct listener.
 */
export function privateNetPeerAllowed(remoteAddress: string | undefined, bound: readonly string[]): boolean {
  const remote = bareAddress(remoteAddress);
  return Boolean(remote) && (inPrivateNetworkRange(remote) || bound.includes(remote));
}

export function hostAllowed(host: string | string[] | undefined, allowed: ReadonlySet<string>): boolean {
  const value = (Array.isArray(host) ? host[0] : host)?.trim().toLowerCase();
  return Boolean(value) && allowed.has(value!);
}

type Handle = (req: IncomingMessage, res: ServerResponse) => Promise<unknown>;

export interface PrivateNetShareOptions {
  port: number;
  handle: Handle;
  /** WebSocket upgrades through the same handler. */
  attach: (server: Server, handle: Handle) => void;
  log?: (line: string) => void;
  interfaces?: () => ReturnType<typeof networkInterfaces>;
}

export function createPrivateNetShare(options: PrivateNetShareOptions) {
  const log = options.log ?? (() => {});
  const interfaces = options.interfaces ?? networkInterfaces;
  let started = false;
  let desired: PrivateNetShareConfig | null = null;
  let listeners = new Map<string, Server>();
  const connections = new WeakMap<Server, Set<Socket>>();
  let allowed: ReadonlySet<string> = new Set();
  let error: string | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let applying = Promise.resolve();
  let tellParent: ((answer: object) => void) | null = null;
  let toldParent = "";

  function announce(): void {
    const answer = JSON.stringify(share.state());
    if (!tellParent || answer === toldParent) return;
    toldParent = answer;
    tellParent({ type: "openmausbot:private-net-share-state", ...share.state() });
  }

  const guarded: Handle = async (req, res) => {
    if (!hostAllowed(req.headers.host, allowed)) {
      res.writeHead(421, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify({ error: "misdirected: this listener answers only this computer's private network address" }));
      return;
    }
    return options.handle(req, res);
  };

  /** Node's closeAllConnections skips upgraded sockets and close() waits for them, so an open WebSocket would outlive
   * the share and hold up every later change. */
  const close = (server: Server) => {
    for (const socket of connections.get(server) ?? []) socket.destroy();
    return Promise.race([
      new Promise<void>((resolve) => server.close(() => resolve())),
      new Promise<void>((resolve) => setTimeout(resolve, CLOSE_MS).unref()),
    ]);
  };

  function open(address: string): Promise<Server> {
    const server = createServer(IDLE_HTTP_SERVER, guarded);
    options.attach(server, guarded);
    const held = new Set<Socket>();
    connections.set(server, held);
    server.on("connection", (socket) => {
      if (!privateNetPeerAllowed(socket.remoteAddress, [...listeners.keys()])) return void socket.destroy();
      held.add(socket);
      socket.once("close", () => held.delete(socket));
    });
    return new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen({ port: options.port, host: address, ipv6Only: address.includes(":") }, () => {
        server.off("error", reject);
        server.on("error", (failure) => log(`private-net: ${address} ${failure.message}`));
        resolve(server);
      });
    });
  }

  async function bind(config: PrivateNetShareConfig | null): Promise<void> {
    const wanted = config && "addresses" in config ? (config.addresses === "interface" ? privateNetworkAddresses(interfaces()) : config.addresses) : [];
    for (const [address, server] of listeners) {
      if (!wanted.includes(address)) {
        listeners.delete(address);
        await close(server);
      }
    }
    const failures: string[] = [];
    for (const address of wanted) {
      if (listeners.has(address)) continue;
      try {
        listeners.set(address, await open(address));
        log(`private-net: listening on ${address.includes(":") ? `[${address}]` : address}:${options.port} for ${config!.name}`);
      } catch (failure) {
        failures.push(`${address}: ${(failure as NodeJS.ErrnoException).code ?? (failure as Error).message}`);
      }
    }
    allowed = config ? privateNetHosts({ name: config.name, addresses: [...listeners.keys()], port: options.port }) : new Set();
    error = config && "addresses" in config && listeners.size === 0
      ? failures.length ? `could not listen on the private network (${failures.join("; ")})` : "节点小宝 virtual network interface has no address on this computer"
      : failures.length ? `could not listen on ${failures.join("; ")}` : null;
    if (error) log(`private-net: ${error}`);
  }

  function follow(config: PrivateNetShareConfig | null) {
    if (timer) clearInterval(timer);
    timer = null;
    if (!config || !("addresses" in config) || config.addresses !== "interface") return;
    timer = setInterval(() => void reconcile().then(announce), FOLLOW_MS);
    timer.unref?.();
  }

  const reconcile = () => {
    applying = applying.then(() => (started ? bind(desired) : undefined)).catch((failure: Error) => log(`private-net: ${failure.message}`));
    return applying;
  };

  const share = {
    apply(config: PrivateNetShareConfig | null): Promise<void> {
      desired = config;
      follow(config);
      return reconcile();
    },
    start(env: NodeJS.ProcessEnv = {}): Promise<void> {
      started = true;
      const fromEnv = desired ?? privateNetShareFromEnv(env);
      return (fromEnv ? share.apply(fromEnv) : reconcile()).then(announce);
    },
    origin(): string | null {
      if (!desired) return null;
      if ("served" in desired) return desired.served;
      if (!listeners.size) return null;
      const primary = [...listeners.keys()][0]!;
      return privateNetOrigin(desired.name, options.port) ?? `http://${primary.includes(":") ? `[${primary}]` : primary}:${options.port}`;
    },
    state(): PrivateNetShareState {
      return { origin: share.origin(), listening: [...listeners.keys()], error: desired && "served" in desired ? null : error };
    },
    receive(message: unknown, reply: (answer: object) => void): boolean {
      if (!message || typeof message !== "object" || (message as { type?: unknown }).type !== "openmausbot:private-net-share") return false;
      tellParent = reply;
      const config = readPrivateNetShare((message as { share?: unknown }).share);
      void share.apply(config).then(() => {
        toldParent = JSON.stringify(share.state());
        reply({ type: "openmausbot:private-net-share-state", ...share.state() });
      });
      return true;
    },
    async close(): Promise<void> {
      started = false;
      follow(null);
      await applying;
      const openListeners = [...listeners.values()];
      listeners = new Map();
      allowed = new Set();
      await Promise.all(openListeners.map(close));
    },
  };
  return share;
}
