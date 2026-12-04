import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { onPrivateNetwork, parseJdxbAddress } from "./private-network.mjs";

/** `companion-settings.json` in the app's user data: each way into this computer and whether the person turned it on.
 * `wifi` is Same Wi-Fi (the device port on the LAN, and Bonjour), `relay` is Anywhere, `jdxb` is 节点小宝 private
 * network (with `address` holding a private virtual/subnet IP or HTTPS tunnel origin, `computers` when the person's
 * other computers may open this one's server over it, and `forShare` when turning that share on is what turned this
 * route on), `https` is the HTTPS address. `notices` lists routes kept on by an update that the person has not seen yet. */
export const COMPANION_SETTINGS_VERSION = 2;
export const ROUTES = Object.freeze(["wifi", "relay", "jdxb", "https"]);
/** A device seen this recently counts as using its routes. */
export const RECENT_DEVICE_MS = 30 * 24 * 60 * 60 * 1_000;

const off = () => ({ on: false, since: null });

export function defaultCompanionSettings() {
  return { version: COMPANION_SETTINGS_VERSION, keepAwake: false, routes: Object.fromEntries(ROUTES.map((route) => [route, off()])), notices: [] };
}

function readRoute(value, route) {
  if (!value || typeof value !== "object" || value.on !== true) return off();
  const since = Number.isSafeInteger(value.since) ? value.since : null;
  if (route === "jdxb") {
    const raw = typeof value.address === "string" ? value.address : typeof value.name === "string" ? value.name : null;
    const parsed = raw ? parseJdxbAddress(raw) : null;
    return {
      on: true,
      since,
      address: parsed ? parsed.address : null,
      ...(parsed?.https ? { https: true } : {}),
      ...(value.computers === true ? { computers: true } : {}),
      ...(value.forShare === true ? { forShare: true } : {}),
    };
  }
  return { on: true, since };
}

/**
 * Settings before version 2 had one flag that started everything at launch. The update keeps a route on only where a
 * paired device seen in the last 30 days could be using it, and lists each kept route as a notice.
 * Anything unreadable is "off": these flags open network listeners.
 */
export function readCompanionSettings(raw, facts = {}) {
  const parsed = raw && typeof raw === "object" ? raw : {};
  const keepAwake = parsed.keepAwake === true;
  if (parsed.version === COMPANION_SETTINGS_VERSION) {
    const routes = Object.fromEntries(ROUTES.map((route) => [route, readRoute(parsed.routes?.[route], route)]));
    const notices = Array.isArray(parsed.notices) ? ROUTES.filter((route) => parsed.notices.includes(route) && routes[route].on) : [];
    return { version: COMPANION_SETTINGS_VERSION, keepAwake, routes, notices };
  }
  const settings = { ...defaultCompanionSettings(), keepAwake };
  if (parsed.enabled !== true) return settings;
  const now = facts.now ?? Date.now();
  const recent = (Array.isArray(facts.devices) ? facts.devices : []).filter((device) => Number.isFinite(device?.lastSeenAt) && now - device.lastSeenAt <= RECENT_DEVICE_MS);
  if (recent.length === 0) return settings;
  const away = recent.filter((device) => device.routes !== "local");
  const kept = {
    wifi: true,
    relay: away.some((device) => Number.isSafeInteger(device.e2eAt)),
    jdxb: facts.privateNetworkAddress === true,
    https: away.length > 0 && facts.managedAddress === true,
  };
  for (const route of ROUTES) if (kept[route]) settings.routes[route] = route === "jdxb" ? { on: true, since: now, address: null } : { on: true, since: now };
  settings.notices = ROUTES.filter((route) => kept[route]);
  return settings;
}

export const anyRouteOn = (settings) => ROUTES.some((route) => settings?.routes?.[route]?.on === true);

/** Same Wi-Fi and 节点小宝 are what the sidecar itself listens for; the relay and the HTTPS address reach it otherwise. */
export const directRoutesOn = (settings) => ({ wifi: settings?.routes?.wifi?.on === true, jdxb: settings?.routes?.jdxb?.on === true });

export function setRoute(settings, route, on, { now = Date.now(), address, computers, forShare } = {}) {
  if (!ROUTES.includes(route)) return settings;
  const current = settings.routes[route];
  if (!on) {
    return { ...settings, routes: { ...settings.routes, [route]: off() }, notices: settings.notices.filter((notice) => notice !== route) };
  }
  let next;
  if (route === "jdxb") {
    const chosen = address !== undefined ? address : current.address ?? null;
    const parsed = chosen ? parseJdxbAddress(chosen) : null;
    next = {
      on: true,
      since: current.on ? current.since : now,
      address: parsed ? parsed.address : null,
      ...(parsed?.https ? { https: true } : {}),
      ...((computers ?? current.computers) === true ? { computers: true } : {}),
      ...((forShare ?? current.forShare) === true ? { forShare: true } : {}),
    };
  } else {
    next = { on: true, since: current.on ? current.since : now };
  }
  return { ...settings, routes: { ...settings.routes, [route]: next }, notices: settings.notices };
}

/**
 * The phone link's sidecar runs only for a computer that runs its own server, has a way in turned on and has a device
 * paired with it (or a pairing code open, which the dialog asks for). Never for a desktop that is only a client of
 * another computer.
 */
export function phoneLinkStartsAtLaunch({ remoteClient, serverReady, settings, pairedPhones }) {
  return !remoteClient && serverReady === true && anyRouteOn(settings) && (pairedPhones ?? 0) > 0;
}

/** A running sidecar with nothing paired and no code open goes back to sleep; its routes stay as set. */
export const phoneLinkShouldSleep = (state) =>
  state?.enabled === true && !state.error && state.devicesUnreadable !== true && Array.isArray(state.devices) && state.devices.length === 0 && !state.pairing;

export const companionDevicesFile = (env = process.env, home = os.homedir()) =>
  path.join(env.OMB_COMPANION_DIR ?? path.join(home, ".openmausbot-companion"), "devices.json");

/** Paired devices in the companion's own store; null when the file exists but cannot be read. */
export function readPairedDevices(file = companionDevicesFile()) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (error) {
    return error?.code === "ENOENT" ? [] : null;
  }
  try {
    const devices = JSON.parse(text)?.devices;
    return Array.isArray(devices) ? devices : null;
  } catch {
    return null;
  }
}

export const countPairedPhones = (file) => readPairedDevices(file)?.length ?? null;

/** Takes one device out of the companion's own store while its sidecar is not running, the store it loads when it
 * starts. False when nothing matched. Throws when the store cannot be read or saved. */
export function removePairedDeviceAtRest(id, file = companionDevicesFile()) {
  const devices = readPairedDevices(file);
  if (devices === null) throw new Error("the paired devices could not be read");
  const kept = devices.filter((device) => device?.id !== id);
  if (kept.length === devices.length) return false;
  const temporary = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temporary, JSON.stringify({ devices: kept }, null, 2), { mode: 0o600 });
    fs.renameSync(temporary, file);
  } catch (error) {
    fs.rmSync(temporary, { force: true });
    throw error;
  }
  return true;
}

/** True when this computer currently has a virtual private-network interface address (节点小宝 / TUN). */
export function hasPrivateNetworkAddress(interfaces = os.networkInterfaces()) {
  return onPrivateNetwork(interfaces);
}
