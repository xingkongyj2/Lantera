import type { PairingE2EDescriptor } from "../../shared/pairing-link";
import type { CompanionEndpoint } from "./companion-pairing";

export interface CompanionAccountState {
  available: boolean;
  status: "signed-out" | "connecting" | "ready" | "error";
  email?: string;
  endpoint?: string;
  paused?: boolean;
  tunnelRetired?: boolean;
  message?: string;
  problem?: "unconfigured" | "unreachable" | "sign_in" | "busy" | "limit" | "update" | "address" | "failed";
}

export interface PhoneDevice {
  id: string;
  name: string;
  createdAt: number;
  lastSeenAt: number;
  cloudDesktopAccess: boolean;
  /** Absent (older sidecars) means no browser access. */
  browserControlAccess?: boolean;
  /** "local": Wi-Fi and 节点小宝 only. Absent on older sidecars. */
  routes?: "any" | "local";
  /** Its first end-to-end session; a device without one is on the old, unencrypted connection. */
  e2eAt?: number;
  /** Its best live encrypted route right now. */
  route?: "wifi" | "jdxb" | "relay" | null;
}

/** Same Wi-Fi, Anywhere, 节点小宝 private network, and the HTTPS address. */
export type CompanionRoute = "wifi" | "relay" | "jdxb" | "https";

export type JdxbProblem = "not-installed" | "not-running" | "needs-address" | "invalid-address";

export interface PrivateNetShareState {
  on: boolean;
  /** The address another computer opens; null while nothing answers there. */
  origin: string | null;
  /** True when fronted by a 节点小宝 HTTPS tunnel origin; otherwise direct HTTP over the 节点小宝 private network. */
  https: boolean;
  /** Why nothing answers: "not-listening", or the state 节点小宝 reported. */
  problem: string | null;
}

export interface CompanionState {
  enabled: boolean;
  keepAwake: boolean;
  port: number;
  devices: PhoneDevice[];
  connectedDeviceIds?: string[];
  pairing: { code: string; token: string; expiresAt: number } | null;
  addresses?: string[];
  jdxb?: string;
  jdxbAddress?: string;
  /** Detected local virtual private-network IPs (节点小宝 / TUN). */
  jdxbCandidates?: string[];
  /** Detected local LAN IPs (usable with 节点小宝 subnet/gateway mode). */
  jdxbLanCandidates?: string[];
  /** Each way into this computer and whether the person turned it on. Absent on older builds. */
  routes?: Record<CompanionRoute, { on: boolean; since: number | null; address?: string | null; https?: boolean; computers?: boolean }>;
  /** Routes the update kept on that the person has not been told about yet. */
  notices?: CompanionRoute[];
  /** Why 节点小宝 could not be turned on or checked just now. */
  jdxbProblem?: JdxbProblem;
  /** This computer's own server on 节点小宝, for the person's other computers. Absent on older builds. */
  privateNetShare?: PrivateNetShareState;
  lan?: string | null;
  hosts?: string[];
  endpoints?: CompanionEndpoint[];
  secretPublicKey?: string;
  discovery?: { advertising: boolean; name: string };
  /** Windows has that network down as Public, where its firewall drops a phone's connection. */
  publicNetwork?: string;
  /** Linux, while pairing: ufw is on, its rules are readable, and none lets the device port in. */
  hostFirewall?: "ufw";
  /** The end-to-end connection; absent or `enabled: false` until this computer serves it. */
  e2e?: {
    enabled: boolean;
    relay: "connected" | "connecting" | "off";
    node: string | null;
    /** Why the relay connection is not up; null once the relay acknowledged this computer. Absent on older builds. */
    relayProblem?: "no_answer" | "token_refused" | "busy" | "unreachable" | "replaced" | null;
    descriptor: PairingE2EDescriptor | null;
  };
  /** The relay access token's state and last failure code (never the token). Absent on older builds. */
  relayToken?: { state: "off" | "fetching" | "ready" | "failed" | "waiting"; code: "unavailable" | "sign_in" | "busy" | "unreachable" | "failed" | null } | null;
  error?: string;
}

export type CompanionBridge = {
  state: () => Promise<CompanionState>;
  /** Turns on `routes` and starts the phone link. */
  start: (routes?: CompanionRoute[]) => Promise<CompanionState>;
  stop: () => Promise<CompanionState>;
  keepAwake: (enabled: boolean) => Promise<CompanionState>;
  /** Check again: inspects 节点小宝 and refreshes this computer's address without opening the app. */
  refreshJdxb: () => Promise<CompanionState>;
  setJdxb?: (on: boolean, address?: string) => Promise<CompanionState>;
  /** Saves a manually entered 节点小宝 virtual IP or HTTPS tunnel origin (or clears it when empty). */
  setJdxbAddress?: (address: string) => Promise<CompanionState>;
  /** Whether the person's other computers may open this one over 节点小宝. */
  setJdxbComputers?: (on: boolean) => Promise<CompanionState>;
  setRoute?: (route: CompanionRoute, on: boolean) => Promise<CompanionState>;
  dismissNotice?: (route: CompanionRoute) => Promise<CompanionState>;
  pairing: (open: boolean, expectedToken?: string) => Promise<CompanionState>;
  cloudDesktop: (deviceId: string, allowed: boolean) => Promise<CompanionState>;
  browserControl: (deviceId: string, allowed: boolean) => Promise<CompanionState>;
  revoke: (deviceId: string) => Promise<CompanionState>;
  renewPairing?: () => Promise<CompanionState>;
  routes?: (deviceId: string, routes: "any" | "local") => Promise<CompanionState>;
};
