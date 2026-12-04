import assert from "node:assert/strict";
import test from "node:test";

import { createPhoneLinkRoutes, PHONE_LINK_SLEEP_GRACE_MS } from "./phone-link-routes.mjs";

function world({ check = async () => ({ state: "ready", address: "10.20.30.2", https: false, candidates: ["10.20.30.2"], lanCandidates: [] }), jdxbOn = false, address = null, sidecar = null } = {}) {
  const w = { routes: { jdxb: jdxbOn }, address, forShare: false, marks: [], addresses: [], computers: [], shares: 0, checks: 0, wakes: 0, sleeps: 0, changed: [], clock: 1_000_000, sidecar, running: sidecar !== null };
  w.links = createPhoneLinkRoutes({
    jdxbRoute: () => ({ on: w.routes.jdxb === true, address: w.address, forShare: w.forShare }),
    rememberRoute: async (route, on, extra) => {
      w.routes[route] = on;
      if (extra?.address !== undefined) { w.address = extra.address; w.addresses.push(extra.address); }
      if (extra?.computers !== undefined) w.computers.push(extra.computers);
      if (route === "jdxb") {
        if (!on) { w.forShare = false; w.address = null; }
        else if (extra?.forShare !== undefined) { w.forShare = extra.forShare; w.marks.push(extra.forShare); }
      }
    },
    shareChanged: async () => { w.shares++; },
    routeOn: (route) => w.routes[route] === true,
    dismissNotice: () => {},
    state: async () => ({ routes: w.routes, ...(w.sidecar ?? { enabled: false }) }),
    running: () => w.running,
    wake: async () => { w.wakes++; },
    sleep: async () => { w.sleeps++; w.running = false; },
    changed: async (route, on) => { w.changed.push([route, on]); },
    check: async (saved) => { w.checks++; return check(saved); },
    now: () => w.clock,
    setTimer: () => ({ unref() {} }),
  });
  return w;
}

test("节点小宝 Turn on checks once, saves the virtual IP, and wakes a link", async () => {
  const w = world();
  await w.links.setJdxb(true);
  assert.equal(w.checks, 1);
  assert.equal(w.routes.jdxb, true);
  assert.deepEqual(w.addresses, ["10.20.30.2"]);
  assert.equal(w.wakes, 1);
});

test("when 节点小宝 is not installed or needs an address, the route stays off and reports why", async () => {
  for (const state of ["not-installed", "not-running", "needs-address"]) {
    const w = world({ check: async () => ({ state, candidates: ["10.20.30.2"], lanCandidates: ["192.168.1.20"] }) });
    const reply = await w.links.setJdxb(true);
    assert.equal(reply.jdxbProblem, state);
    assert.deepEqual(reply.jdxbCandidates, ["10.20.30.2"]);
    assert.equal(w.routes.jdxb, false);
    assert.equal(w.wakes, 0);
  }
});

test("setJdxbAddress validates and saves manual private IPs or HTTPS tunnel URLs", async () => {
  const w = world({
    check: async (saved) => ({ state: "ready", address: saved, https: saved.startsWith("https://"), candidates: [], lanCandidates: [] }),
  });
  const bad = await w.links.setJdxbAddress("http://public.example.com");
  assert.equal(bad.jdxbProblem, "invalid-address");
  assert.equal(w.routes.jdxb, false);

  await w.links.setJdxbAddress("https://my-mac.iepose.cn");
  assert.equal(w.routes.jdxb, true);
  assert.equal(w.address, "https://my-mac.iepose.cn");
  assert.equal(w.shares, 1);
});

test("turning the share on with 节点小宝 off turns the route on as the share's; turning it off turns it off unless a phone is paired", async () => {
  const w = world();
  await w.links.setJdxbComputers(true);
  assert.deepEqual([w.routes.jdxb, w.marks, w.addresses, w.checks, w.wakes, w.shares], [true, [true], ["10.20.30.2"], 1, 0, 1]);
  await w.links.setJdxbComputers(false);
  assert.deepEqual([w.routes.jdxb, w.shares], [false, 2]);

  const paired = world({ sidecar: { enabled: true, devices: [{ id: "a" }], pairing: null } });
  await paired.links.setJdxbComputers(true);
  await paired.links.setJdxbComputers(false);
  assert.deepEqual([paired.routes.jdxb, paired.computers], [true, [true, false]]);
});

test("an empty sidecar goes back to sleep after the grace period", async () => {
  const empty = world({ sidecar: { enabled: true, devices: [], pairing: null } });
  empty.links.touched();
  assert.equal(await empty.links.sleepIfIdle(), false);
  empty.clock += PHONE_LINK_SLEEP_GRACE_MS;
  assert.equal(await empty.links.sleepIfIdle(), true);
  assert.equal(empty.sleeps, 1);
});
