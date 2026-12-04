import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import {
  COMPANION_SETTINGS_VERSION, RECENT_DEVICE_MS, anyRouteOn, companionDevicesFile, countPairedPhones, defaultCompanionSettings, directRoutesOn,
  hasPrivateNetworkAddress, phoneLinkShouldSleep, phoneLinkStartsAtLaunch, readCompanionSettings, readPairedDevices, removePairedDeviceAtRest, setRoute,
} from "./companion-settings.mjs";

const NOW = 1_800_000_000_000;
const on = (routes) => routes.reduce((settings, route) => setRoute(settings, route, true, { now: NOW }), defaultCompanionSettings());
const here = { remoteClient: false, serverReady: true, settings: on(["wifi"]), pairedPhones: 1 };

test("every way in is off on a new install", () => {
  const settings = readCompanionSettings(null);
  assert.equal(anyRouteOn(settings), false);
  assert.deepEqual(settings.notices, []);
});

test("the phone link starts at launch only for this computer's own server, with a way in on and a device paired", () => {
  assert.equal(phoneLinkStartsAtLaunch(here), true);
  assert.equal(phoneLinkStartsAtLaunch({ ...here, remoteClient: true }), false);
  assert.equal(phoneLinkStartsAtLaunch({ ...here, serverReady: false }), false);
  assert.equal(phoneLinkStartsAtLaunch({ ...here, settings: defaultCompanionSettings() }), false);
  assert.equal(phoneLinkStartsAtLaunch({ ...here, pairedPhones: 0 }), false);
  assert.equal(phoneLinkStartsAtLaunch({ ...here, pairedPhones: null }), false);
});

test("an empty sidecar sleeps; one with a device or an open code stays", () => {
  assert.equal(phoneLinkShouldSleep({ enabled: true, devices: [], pairing: null }), true);
  assert.equal(phoneLinkShouldSleep({ enabled: true, devices: [{ id: "a" }], pairing: null }), false);
  assert.equal(phoneLinkShouldSleep({ enabled: true, devices: [], pairing: { code: "1" } }), false);
  assert.equal(phoneLinkShouldSleep({ enabled: true, devices: [], pairing: null, devicesUnreadable: true }), false);
  assert.equal(phoneLinkShouldSleep({ enabled: false, devices: [], pairing: null }), false);
});

test("each route is its own switch; turning one off drops its notice", () => {
  let settings = setRoute(defaultCompanionSettings(), "jdxb", true, { now: NOW, address: "10.20.30.2" });
  assert.deepEqual(directRoutesOn(settings), { wifi: false, jdxb: true });
  assert.deepEqual(settings.routes.jdxb, { on: true, since: NOW, address: "10.20.30.2" });
  settings = { ...settings, notices: ["jdxb"] };
  settings = setRoute(settings, "jdxb", false);
  assert.deepEqual(settings.routes.jdxb, { on: false, since: null });
  assert.deepEqual(settings.notices, []);
});

const device = (overrides = {}) => ({ id: "d", lastSeenAt: NOW - 60_000, routes: "any", e2eAt: NOW - 1e9, ...overrides });
const migrate = (facts, raw = { enabled: true, keepAwake: true }) => readCompanionSettings(raw, { now: NOW, ...facts });
const kept = (settings) => Object.entries(settings.routes).filter(([, route]) => route.on).map(([name]) => name);

test("the update turns everything off when nothing was paired, and keeps nothing on silently", () => {
  assert.deepEqual(kept(migrate({ devices: [] })), []);
  assert.deepEqual(kept(migrate({ devices: [device()] }, { enabled: false })), []);
  const stale = migrate({ devices: [device({ lastSeenAt: NOW - RECENT_DEVICE_MS - 1 })], privateNetworkAddress: true, managedAddress: true });
  assert.deepEqual(kept(stale), []);
});

test("the update keeps on what a recently seen device could use, each with a notice", () => {
  const phone = migrate({ devices: [device()], managedAddress: true });
  assert.deepEqual(kept(phone), ["wifi", "relay", "https"]);
  assert.deepEqual(phone.notices, ["wifi", "relay", "https"]);
  assert.equal(phone.keepAwake, true);
  assert.equal(phone.version, COMPANION_SETTINGS_VERSION);

  assert.deepEqual(kept(migrate({ devices: [device({ routes: "local" })], managedAddress: true })), ["wifi"]);
  assert.deepEqual(kept(migrate({ devices: [device({ e2eAt: undefined })] })), ["wifi"]);
  const jdxb = migrate({ devices: [device({ routes: "local" })], privateNetworkAddress: true });
  assert.deepEqual(kept(jdxb), ["wifi", "jdxb"]);
  assert.equal(jdxb.routes.jdxb.address, null);
});

test("settings already in the new shape are read as written, and legacy tailscale entries are ignored cleanly", () => {
  const written = { ...on(["relay"]), notices: ["relay", "wifi"] };
  const read = readCompanionSettings(JSON.parse(JSON.stringify(written)), { devices: [device()], privateNetworkAddress: true });
  assert.deepEqual(kept(read), ["relay"]);
  assert.deepEqual(read.notices, ["relay"]);
  assert.equal(readCompanionSettings({ version: COMPANION_SETTINGS_VERSION, routes: { wifi: { on: "yes" } } }).routes.wifi.on, false);
  const legacy = readCompanionSettings({ version: COMPANION_SETTINGS_VERSION, routes: { tailscale: { on: true, since: 1, name: "mac.tail1.ts.net" } } });
  assert.equal(legacy.routes.jdxb.on, false);
});

test("paired devices are read from the companion's own store", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "omb-companion-settings-"));
  try {
    const file = companionDevicesFile({ OMB_COMPANION_DIR: dir });
    assert.equal(file, path.join(dir, "devices.json"));
    assert.equal(countPairedPhones(file), 0);
    writeFileSync(file, JSON.stringify({ devices: [{ id: "a" }, { id: "b" }] }));
    assert.equal(countPairedPhones(file), 2);
    writeFileSync(file, "{not json");
    assert.equal(countPairedPhones(file), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a paired device is removed from the store while the phone link is asleep", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "omb-companion-settings-"));
  try {
    const file = companionDevicesFile({ OMB_COMPANION_DIR: dir });
    assert.equal(removePairedDeviceAtRest("a", file), false);
    writeFileSync(file, JSON.stringify({ devices: [{ id: "a", tokenHash: "x" }, { id: "b", tokenHash: "y" }] }));
    assert.equal(removePairedDeviceAtRest("a", file), true);
    assert.deepEqual(readPairedDevices(file), [{ id: "b", tokenHash: "y" }]);
    assert.equal(removePairedDeviceAtRest("a", file), false);
    assert.deepEqual(readdirSync(dir), ["devices.json"]);
    if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o777, 0o600);
    writeFileSync(file, "{not json");
    assert.throws(() => removePairedDeviceAtRest("b", file), /could not be read/);
    assert.equal(readFileSync(file, "utf8"), "{not json");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("节点小宝 virtual interfaces are detected while proxy Fake-IP 198.18/15 and plain LAN are excluded", () => {
  assert.equal(hasPrivateNetworkAddress({ en0: [{ family: "IPv4", address: "192.168.1.4" }] }), false);
  assert.equal(hasPrivateNetworkAddress({ utun3: [{ family: "IPv4", address: "198.18.0.1" }] }), false);
  assert.equal(hasPrivateNetworkAddress({ utun4: [{ family: "IPv4", address: "10.20.30.2" }] }), true);
  assert.equal(hasPrivateNetworkAddress({ "节点小宝": [{ family: "IPv4", address: "10.88.0.1" }] }), true);
});

test("the switch for other computers lives on the 节点小宝 route and goes with it", () => {
  const onRoute = setRoute(defaultCompanionSettings(), "jdxb", true, { now: 5, address: "10.20.30.2" });
  assert.equal(onRoute.routes.jdxb.computers, undefined);
  const shared = setRoute(onRoute, "jdxb", true, { now: 6, computers: true });
  assert.deepEqual(shared.routes.jdxb, { on: true, since: 5, address: "10.20.30.2", computers: true });
  assert.equal(setRoute(shared, "jdxb", true, { now: 7, address: "10.20.30.2" }).routes.jdxb.computers, true);
  assert.equal(setRoute(shared, "jdxb", true, { now: 7, computers: false }).routes.jdxb.computers, undefined);
  assert.deepEqual(setRoute(shared, "jdxb", false).routes.jdxb, { on: false, since: null });
  const read = readCompanionSettings({ version: COMPANION_SETTINGS_VERSION, routes: { jdxb: { on: true, since: 5, address: "10.20.30.2", computers: "yes" } } });
  assert.equal(read.routes.jdxb.computers, undefined);
});

test("a 节点小宝 route the share turned on keeps its mark and supports HTTPS tunnel origins", () => {
  const shared = setRoute(defaultCompanionSettings(), "jdxb", true, { now: 5, address: "https://my-mac.iepose.cn", computers: true, forShare: true });
  assert.deepEqual(shared.routes.jdxb, { on: true, since: 5, address: "https://my-mac.iepose.cn", https: true, computers: true, forShare: true });
  assert.equal(setRoute(shared, "jdxb", true, { now: 6, address: "https://my-mac.iepose.cn" }).routes.jdxb.forShare, true);
  assert.equal(setRoute(shared, "jdxb", true, { now: 6, forShare: false }).routes.jdxb.forShare, undefined);
  assert.deepEqual(setRoute(shared, "jdxb", false).routes.jdxb, { on: false, since: null });
  assert.equal(readCompanionSettings({ version: COMPANION_SETTINGS_VERSION, routes: shared.routes }).routes.jdxb.forShare, true);
});
