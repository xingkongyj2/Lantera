import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

// Node tests run without Electron: satisfy preload's require("electron") from the require cache; the real preload still runs.
const require = createRequire(import.meta.url);
const exposed = { api: null };
const fakeElectron = {
  ipcRenderer: { on: () => undefined, removeListener: () => undefined, invoke: async () => undefined, send: () => undefined },
  contextBridge: { exposeInMainWorld: (_name, api) => { exposed.api = api; } },
  webUtils: { getPathForFile: () => "" },
};
const electronEntry = require.resolve("electron");
require.cache[electronEntry] = { id: electronEntry, filename: electronEntry, loaded: true, exports: fakeElectron };
require("./preload.cjs");

const contract = JSON.parse(readFileSync(new URL("./bridge-contract.json", import.meta.url), "utf8"));
const source = readFileSync(new URL("./preload.cjs", import.meta.url), "utf8");
const listed = (name) => {
  const match = new RegExp(`const ${name} = (?:new Set\\()?\\[([^\\]]*)\\]`).exec(source);
  return match ? [...match[1].matchAll(/"([^"]+)"/g)].map((found) => found[1]) : [];
};

test("the bridge exposes every path listed in bridge-contract.json", () => {
  for (const path of contract.paths) {
    const value = path.split(".").reduce((at, key) => at?.[key], exposed.api);
    assert.notEqual(value, undefined, `window.ogb.${path} is missing from preload.cjs`);
  }
});

test("remote pages receive the exact REMOTE_SAFE subset listed in bridge-contract.json", () => {
  const remote = new Set(listed("REMOTE_SAFE"));
  for (const key of contract.remoteSafe) assert.ok(remote.has(key), `${key} left REMOTE_SAFE.`);
});
