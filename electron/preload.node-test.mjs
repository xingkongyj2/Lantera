import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";

// Node tests run without Electron: satisfy preload's require("electron") from the require cache; the real preload still runs.
const require = createRequire(import.meta.url);

const listeners = new Map();
const exposed = { name: null, api: null };
const invocations = [];
const fakeIpcRenderer = {
  on: (channel, handler) => {
    if (!listeners.has(channel)) listeners.set(channel, new Set());
    listeners.get(channel).add(handler);
  },
  removeListener: (channel, handler) => {
    listeners.get(channel)?.delete(handler);
  },
  invoke: async (...args) => { invocations.push(args); },
  send: () => undefined,
};
const fakeElectron = {
  ipcRenderer: fakeIpcRenderer,
  contextBridge: {
    exposeInMainWorld: (name, api) => {
      exposed.name = name;
      exposed.api = api;
    },
  },
  webUtils: { getPathForFile: () => "" },
};

const electronEntry = require.resolve("electron");
require.cache[electronEntry] = {
  id: electronEntry,
  filename: electronEntry,
  loaded: true,
  exports: fakeElectron,
};
require("./preload.cjs");

const emit = (channel, ...args) => {
  for (const handler of listeners.get(channel) ?? []) handler({}, ...args);
};
const subscriberCount = (channel) => listeners.get(channel)?.size ?? 0;

test("exposes the full local-shell bridge on window.ogb", () => {
  assert.equal(exposed.name, "ogb");
  assert.equal(typeof exposed.api, "object");
  assert.equal(typeof exposed.api.onOpenAppSettings, "function");
});

test("openLogsFolder asks main for its own logs folder and names no path", async () => {
  const before = invocations.length;
  await exposed.api.openLogsFolder("C:\\Windows\\System32");
  assert.deepEqual(invocations.slice(before), [["desktop:open-logs"]]);
});

test("copyText forwards only the text over the explicit clipboard:write-text channel", async () => {
  const before = invocations.length;
  await exposed.api.copyText("hello");
  assert.deepEqual(invocations.slice(before), [["clipboard:write-text", "hello"]]);
  assert.equal("ipcRenderer" in exposed.api, false);
});

test("browser control forwards a separate per-device capability, not the cloud grant", async () => {
  const before = invocations.length;
  await exposed.api.companion.browserControl("phone-1", true);
  await exposed.api.companion.browserControl("phone-1", false);
  assert.deepEqual(invocations.slice(before), [
    ["companion:browser-control", "phone-1", true],
    ["companion:browser-control", "phone-1", false],
  ]);
});

test("appInstall asks main over its own channels with only the fields it understands, and stays off remote pages", async () => {
  const before = invocations.length;
  const icon = new Uint8Array([1, 2, 3]);
  await exposed.api.appInstall.install({ id: "notes", name: "Notes", iconPng: icon, desktopShortcut: "yes", path: "/etc" });
  await exposed.api.appInstall.install({ id: "notes", name: "Notes", iconPng: "not bytes" });
  const view = new DataView(new Uint8Array([9, 8]).buffer);
  await exposed.api.appInstall.install({ id: "notes", name: "Notes", iconPng: view });
  await exposed.api.appInstall.uninstall("notes");
  await exposed.api.appInstall.addToDesktop("notes");
  await exposed.api.appInstall.removeFromDesktop("notes");
  await exposed.api.appInstall.list();
  assert.deepEqual(invocations.slice(before), [
    ["app-install:install", { id: "notes", name: "Notes", iconPng: icon, desktopShortcut: false }],
    ["app-install:install", { id: "notes", name: "Notes", iconPng: undefined, desktopShortcut: false }],
    ["app-install:install", { id: "notes", name: "Notes", iconPng: new Uint8Array([9, 8]), desktopShortcut: false }],
    ["app-install:uninstall", "notes"],
    ["app-install:add-to-desktop", "notes"],
    ["app-install:remove-from-desktop", "notes"],
    ["app-install:list"],
  ]);
  const source = (await import("node:fs")).readFileSync(new URL("./preload.cjs", import.meta.url), "utf8");
  const listed = /const REMOTE_SAFE = new Set\(\[([^\]]*)\]/.exec(source)?.[1] ?? "";
  assert.equal(listed.includes('"appInstall"'), false, "appInstall must stay out of REMOTE_SAFE");
});

test("onOpenAppSettings subscribes to the exact app:open-settings channel, forwards every emit, and unsubscribes cleanly", () => {
  // main.mjs sends "app:open-settings"; a different name would leave the shortcut inert while menu tests still pass.
  const cbCalls = [];
  const unsubscribe = exposed.api.onOpenAppSettings(() => cbCalls.push(1));
  assert.equal(subscriberCount("app:open-settings"), 1);

  emit("app:open-settings");
  emit("app:open-settings");
  assert.equal(cbCalls.length, 2);

  unsubscribe();
  assert.equal(subscriberCount("app:open-settings"), 1, "the preload retains its cold-start listener");
  emit("app:open-settings");
  assert.equal(cbCalls.length, 2);
});

test("a cold-start settings action arriving before React subscriptions is delivered exactly once after mount", async () => {
  emit("app:open-settings", "devices");
  const calls = [];
  const unsubscribe = exposed.api.onOpenAppSettings((section) => calls.push(["app", section]));
  const unsubscribePanel = exposed.api.onOpenAppSettings((section) => calls.push(["panel", section]));
  assert.deepEqual(calls, []);
  await Promise.resolve();
  assert.deepEqual(calls, [["app", "devices"], ["panel", "devices"]]);
  unsubscribe(); unsubscribePanel();
  const late = exposed.api.onOpenAppSettings((section) => calls.push(["late", section]));
  await Promise.resolve();
  assert.equal(calls.length, 2, "later subscriptions must not reopen Settings");
  late();
});

test("a transient subscription cannot consume a cold-start action before the actual mount", async () => {
  emit("app:open-settings", "phone");
  const calls = [];
  exposed.api.onOpenAppSettings((section) => calls.push(section))();
  await Promise.resolve();
  assert.deepEqual(calls, []);
  const unsubscribe = exposed.api.onOpenAppSettings((section) => calls.push(section));
  await Promise.resolve();
  assert.deepEqual(calls, ["phone"]);
  unsubscribe();
});

test("native Settings requests accept only fixed local sections", () => {
  const calls = [];
  const unsubscribe = exposed.api.onOpenAppSettings((section) => calls.push(section));
  emit("app:open-settings", "app");
  emit("app:open-settings", "phone");
  emit("app:open-settings", "organization");
  emit("app:open-settings", "cloud");
  emit("app:open-settings", "https://other.example");
  emit("app:open-settings", { section: "app", url: "https://other.example" });
  emit("app:open-settings", ["app"]);
  assert.deepEqual(calls, ["app", "phone", undefined, undefined, undefined, undefined, undefined]);
  unsubscribe();
});

test("the browser pane bridge asks main over its own channels with only the panel's input", async () => {
  const before = invocations.length;
  const input = { botId: "a", threadId: null, held: true };
  await exposed.api.browserPane.hold(input);
  assert.deepEqual(invocations.slice(before), [["browser-pane:hold", input]]);
});
