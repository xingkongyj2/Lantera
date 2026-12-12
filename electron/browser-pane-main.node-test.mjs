import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { createBrowserPanes, fromAppWindow } from "./browser-pane-main.mjs";
import { createBrowserPaneOverlay, pillOverlayBounds } from "./browser-pane-overlay.mjs";
import { PANE_TABS_PER_BROWSER } from "./browser-pane-wire.mjs";

const PARTITION = "persist:omb-pane-0123456789abcdef01234567";
const MSG = "lantera:browser-pane";
const DOWNLOADS = "/tmp/omb-pane-downloads";
const tick = () => new Promise((resolve) => setImmediate(resolve));

function fakeElectron(hints = null) {
  const views = [];
  const sessions = new Map();
  const window = {
    webContents: new EventEmitter(),
    destroyed: false,
    children: [],
    isDestroyed() { return this.destroyed; },
    getContentSize: () => [1400, 900],
    contentView: {
      addChildView(view) { window.children = window.children.filter((child) => child !== view).concat(view); },
      removeChildView(view) { window.children = window.children.filter((child) => child !== view); },
    },
  };
  const createView = (options) => {
    const debuggerEvents = new EventEmitter();
    const sent = [];
    const contents = Object.assign(options.webContents ?? new EventEmitter(), {
      url: "about:blank",
      // A guest Electron made for a popup loads its own document.
      loaded: options.webContents ? ["(popup)"] : [],
      closed: false,
      openHandler: null,
      webrtc: null,
      setWebRTCIPHandlingPolicy(policy) { this.webrtc = policy; },
      getURL() { return this.url; },
      getTitle: () => "",
      loadURL(url) { this.loaded.push(url); return Promise.resolve(); },
      setWindowOpenHandler(handler) { this.openHandler = handler; },
      isDestroyed() { return this.closed; },
      close() { this.closed = true; },
      devtoolsClosed: 0,
      closeDevTools() { this.devtoolsClosed++; },
      agent: null,
      setUserAgent(agent) { this.agent = agent; },
      zoomFactor: 1,
      setZoomFactor(factor) { this.zoomFactor = factor; },
      getZoomFactor() { return this.zoomFactor; },
      captured: 0,
      async capturePage() { this.captured++; return { isEmpty: () => false, getSize: () => ({ width: 2, height: 2 }), toPNG: () => Buffer.from("parked"), toJPEG: () => Buffer.from("parked") }; },
    });
    let attached = false;
    contents.debugger = Object.assign(debuggerEvents, {
      sent,
      attach(version) { assert.equal(version, "1.3"); attached = true; },
      detach() { attached = false; },
      isAttached: () => attached,
      async sendCommand(method, params, sessionId) {
        sent.push({ method, params, sessionId });
        // Electron 43: a webContents that never loaded a document answers no debugger command.
        if (!contents.loaded.length) return new Promise(() => {});
        if (method === "Page.getFrameTree") return { frameTree: { frame: { id: `FRAME${views.length}` } } };
        if (method === "Runtime.evaluate" && hints) return { result: { value: hints } };
        if (method === "DOM.fail") throw Object.assign(new Error("No node with given id found"), { code: -32000 });
        if (method === "Page.captureScreenshot") return contents.neverDraws ? new Promise(() => {}) : { data: "x", visibleDuring: view.visible };
        return {};
      },
    });
    const view = { options, webContents: contents, bounds: null, visible: null, setBounds(bounds) { this.bounds = bounds; }, setVisible(visible) { this.visible = visible; } };
    views.push(view);
    return view;
  };
  const fromPartition = (name) => {
    if (!sessions.has(name)) {
      const jar = new Map();
      const cookieKey = (details) => `${details.name}\0${details.domain ?? new URL(details.url).hostname}\0${details.path ?? "/"}`;
      const cookies = Object.assign(new EventEmitter(), {
        flushed: 0,
        async get() { return [...jar.values()].map((cookie) => ({ ...cookie })); },
        async set(details) {
          if (details.name === "refuse") throw new Error(`Failed to set cookie ${details.value}`);
          const sessionObj = sessions.get(name);
          sessionObj.written.push(details);
          const hostOnly = !details.domain;
          const domain = hostOnly ? new URL(details.url).hostname : (details.domain.startsWith(".") ? details.domain : `.${details.domain}`);
          const record = {
            name: details.name ?? "",
            value: details.value ?? "",
            domain,
            path: details.path ?? "/",
            hostOnly,
            secure: Boolean(details.secure),
            httpOnly: Boolean(details.httpOnly),
            sameSite: details.sameSite ?? "lax",
            session: details.expirationDate === undefined,
            ...(details.expirationDate !== undefined ? { expirationDate: details.expirationDate } : {}),
          };
          const key = cookieKey({ ...record, url: details.url });
          const prev = jar.get(key);
          if (prev) cookies.emit("changed", {}, prev, "overwrite", true);
          jar.set(key, record);
          cookies.emit("changed", {}, record, "inserted", false);
        },
        async remove(url, cookieName) {
          const host = new URL(url).hostname;
          for (const [key, entry] of jar.entries()) {
            if (entry.name === cookieName && entry.domain.replace(/^\.+/, "") === host) {
              jar.delete(key);
              cookies.emit("changed", {}, entry, "explicit", true);
            }
          }
        },
        async flushStore() { this.flushed++; },
      });
      sessions.set(name, Object.assign(new EventEmitter(), {
        agent: "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Lantera/0.1.175 Chrome/146.0.7680.0 Electron/43.7.9 Safari/537.36",
        erased: 0,
        clearedOrigins: [],
        storageFlushed: 0,
        getUserAgent() { return this.agent; },
        setUserAgent(agent) { this.agent = agent; },
        setPermissionRequestHandler(handler) { this.request = handler; },
        setPermissionCheckHandler(handler) { this.check = handler; },
        async clearStorageData(options) {
          if (options?.origin) {
            this.clearedOrigins.push(options.origin);
            return;
          }
          jar.clear();
          this.erased++;
        },
        async clearCache() {},
        flushStorageData() { this.storageFlushed++; },
        async setProxy(config) { this.proxy = config; },
        written: [],
        cookies,
        webRequest: { onBeforeSendHeaders(handler) { sessions.get(name).headers = handler; } },
      }));
    }
    return sessions.get(name);
  };
  const popups = [];
  const createPopup = (options) => {
    const contents = options.webContents ?? new EventEmitter();
    const popup = Object.assign(new EventEmitter(), {
      options, focused: 0, destroyed: false, title: "",
      focus() { this.focused++; }, isDestroyed() { return this.destroyed; }, close() { this.destroyed = true; this.emit("closed"); }, setTitle(title) { this.title = title; },
    });
    // The window's contents get the same fake surface a view's would.
    popup.webContents = createView({ webContents: contents, webPreferences: options.webPreferences }).webContents;
    views.pop();
    popups.push(popup);
    return popup;
  };
  return { views, sessions, window, createView, createPopup, popups, fromPartition };
}

function fakeWindow() {
  const window = {
    destroyed: false,
    children: [],
    isDestroyed() { return this.destroyed; },
    destroy() { this.destroyed = true; },
    contentView: {
      addChildView(view) { window.children = window.children.filter((child) => child !== view).concat(view); },
      removeChildView(view) { window.children = window.children.filter((child) => child !== view); },
    },
  };
  return window;
}

function setup({ captureMs, keepsRunning = false, hints = null, quitting = () => false, cookieDir = null, platform, overlay = null } = {}) {
  const electron = fakeElectron(hints);
  let clock = 0;
  const logged = [];
  const parkings = [];
  const createParking = () => { const window = fakeWindow(); parkings.push(window); return window; };
  electron.windowsMade = () => parkings.length + electron.popups.length + electron.views.length;
  const panes = createBrowserPanes({ createView: electron.createView, createPopup: electron.createPopup, createParking, keepsRunning: () => keepsRunning, quitting, fromPartition: electron.fromPartition, owner: () => (electron.window.destroyed ? null : electron.window), chromeVersion: "146.0.7680.0", now: () => clock, log: (line) => logged.push(line), ...(overlay ? { overlay } : {}), ...(platform ? { platform } : {}), ...(captureMs ? { captureMs } : {}), ...(cookieDir ? { cookieDir } : {}) });
  electron.parkings = parkings;
  const posted = [];
  const server = { postMessage: (message) => posted.push(message) };
  panes.attach(server);
  const send = (message) => panes.receive(server, { type: MSG, ...message });
  const last = (op) => posted.filter((message) => message.op === op).at(-1);
  return { electron, panes, server, posted, send, last, logged, advance: (ms) => { clock += ms; } };
}

test("says hello to the server it starts, again when that server asks, and ignores any other process", () => {
  const { panes, posted, send } = setup();
  assert.deepEqual(posted[0], { type: MSG, op: "hello" });
  send({ op: "hello" });
  assert.deepEqual(posted[1], { type: MSG, op: "hello" });
  posted.length = 1;
  assert.equal(panes.receive({ postMessage() {} }, { type: MSG, op: "open", browser: "bot:a", partition: PARTITION }), true);
  assert.equal(posted.length, 1);
  assert.equal(panes.receive({}, { type: "something-else" }), false);
});

test("opens a profile on its partition, behind its egress gate, as Electron's own Chromium without the app's token", async () => {
  const { send, last, electron } = setup();
  send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "native" });
  await tick();
  const opened = last("opened");
  assert.equal(opened.version, "146.0.7680.0");
  assert.equal(opened.userAgent, "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.7680.0 Electron/43.7.9 Safari/537.36");
  const session = electron.sessions.get(PARTITION);
  assert.deepEqual(session.proxy, { proxyRules: "socks5://127.0.0.1:41000", proxyBypassRules: "<-loopback>" });
  let granted = null;
  session.request(null, "geolocation", (value) => { granted = value; });
  assert.equal(granted, false);
  assert.equal(session.check(null, "fullscreen"), true);
  assert.equal(session.check(null, "notifications"), false);
  const headers = (url, requestHeaders) => {
    let sent = null;
    session.headers({ url, referrer: "", resourceType: "mainFrame", requestHeaders }, (answer) => { sent = answer; });
    return sent.requestHeaders;
  };
  const hints = { "sec-ch-ua": '"Chromium";v="146", "Not-A.Brand";v="24"', "sec-ch-ua-platform": '"macOS"' };
  assert.deepEqual(headers("https://example.com/", { "User-Agent": opened.userAgent, ...hints }), { "User-Agent": opened.userAgent, ...hints });
  // Teams' request header alone drops Electron's token; Chromium's client hints are never touched.
  assert.deepEqual(headers("https://teams.microsoft.com/v2/", { "user-agent": opened.userAgent, ...hints }), {
    "user-agent": "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.7680.0 Safari/537.36", ...hints,
  });
});

test("cleaned identity on request: Electron's token off everywhere but Google's sign-in, which keeps Electron's own UA", async () => {
  const { send, last, electron } = setup();
  send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "cleaned" });
  await tick();
  assert.equal(last("opened").userAgent, "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.7680.0 Safari/537.36");
  const session = electron.sessions.get(PARTITION);
  let sent = null;
  session.headers({ url: "https://accounts.google.com/v3/signin/identifier", referrer: "", resourceType: "mainFrame", requestHeaders: { "User-Agent": last("opened").userAgent } }, (answer) => { sent = answer; });
  assert.equal(sent.requestHeaders["User-Agent"], "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.7680.0 Electron/43.7.9 Safari/537.36");
  // Opened again as native, the same partition goes back to Electron's token.
  send({ op: "close", browser: "bot:a" });
  send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "native" });
  await tick();
  assert.match(last("opened").userAgent, / Electron\/43\.7\.9 /);
});

test("refuses a partition outside the pane pattern, and a profile without an egress gate", async () => {
  const { send, posted, electron } = setup();
  send({ op: "open", browser: "bot:a", partition: "persist:lantera-app", egress: 41000, downloads: DOWNLOADS, identity: "native" });
  send({ op: "open", browser: "bot:a", partition: PARTITION });
  await tick();
  assert.equal(posted.length, 1);
  assert.equal(electron.sessions.size, 0);
});

test("creates a sandboxed view per tab, attaches its debugger and relays its CDP both ways", async () => {
  const { send, last, electron, posted } = setup();
  send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "native" });
  await tick();
  send({ op: "create", browser: "bot:a", req: 1, url: "https://example.com/" });
  await tick();
  const created = last("created");
  assert.deepEqual({ tab: created.tab, target: created.target, req: created.req }, { tab: "p1", target: "FRAME1", req: 1 });
  const [view] = electron.views;
  assert.equal(view.options.webPreferences.partition, PARTITION);
  assert.equal(view.options.webPreferences.sandbox, true);
  assert.equal(view.options.webPreferences.nodeIntegration, false);
  assert.equal(view.options.webPreferences.devTools, false);
  assert.deepEqual(view.webContents.loaded, ["about:blank", "https://example.com/"]);
  const order = view.webContents.debugger.sent.map((command) => command.method);
  assert.deepEqual(order.slice(0, 3), ["Page.addScriptToEvaluateOnNewDocument", "Runtime.evaluate", "Page.getFrameTree"]);
  assert.equal(view.webContents.debugger.sent[0].params.worldName, undefined);
  assert.equal(view.webContents.webrtc, "disable_non_proxied_udp");
  assert.deepEqual(view.bounds, { x: 0, y: 0, width: 1280, height: 800 });
  assert.equal(view.visible, false);

  send({ op: "cdp", browser: "bot:a", req: 2, tab: "p1", method: "Runtime.evaluate", params: { expression: "1" }, session: "CHILD1" });
  await tick();
  assert.deepEqual(view.webContents.debugger.sent.at(-1), { method: "Runtime.evaluate", params: { expression: "1" }, sessionId: "CHILD1" });
  assert.deepEqual(last("answer"), { type: MSG, op: "answer", browser: "bot:a", req: 2, result: {} });
  send({ op: "cdp", browser: "bot:a", req: 3, tab: "p1", method: "DOM.fail", params: {} });
  await tick();
  assert.deepEqual(last("answer").error, { message: "No node with given id found", code: -32000 });
  send({ op: "cdp", browser: "bot:a", req: 4, tab: "p9", method: "Page.enable", params: {} });
  await tick();
  assert.deepEqual(last("answer").error, { message: "Target closed" });

  view.webContents.debugger.emit("message", {}, "Page.loadEventFired", { timestamp: 1 }, "");
  view.webContents.debugger.emit("message", {}, "Page.frameNavigated", { frame: {} }, "CHILD1");
  const events = posted.filter((message) => message.op === "event");
  assert.deepEqual(events.map(({ method, session }) => [method, session]), [["Page.loadEventFired", undefined], ["Page.frameNavigated", "CHILD1"]]);
});

test("shows the bot's tab in front over the panel's rectangle and hides it under an overlay", async () => {
  const { send, panes, posted, electron } = setup();
  send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "native" });
  await tick();
  send({ op: "create", browser: "bot:a", req: 1, url: "about:blank" });
  send({ op: "create", browser: "bot:a", req: 2, url: "about:blank", background: true });
  await tick();
  const showing = panes.show({ botId: "a", threadId: null, bounds: { x: 300, y: 120, width: 900, height: 700 }, visible: true });
  const which = posted.find((message) => message.op === "which");
  assert.deepEqual({ botId: which.botId, threadId: which.threadId }, { botId: "a", threadId: null });
  send({ op: "resolved", req: which.req, browser: "bot:a" });
  assert.deepEqual(await showing, { shown: true });
  const [front, back] = electron.views;
  assert.equal(front.visible, true);
  assert.deepEqual(front.bounds, { x: 300, y: 120, width: 900, height: 700 });
  assert.equal(back.visible, false);
  assert.equal(electron.window.children.at(-1), front);

  send({ op: "front", browser: "bot:a", tab: "p2" });
  await tick();
  assert.equal(front.visible, false);
  assert.equal(back.visible, true);

  assert.deepEqual(await panes.show({ botId: "a", threadId: null, bounds: { x: 300, y: 120, width: 900, height: 700 }, visible: false }), { shown: false });
  assert.equal(back.visible, false);
  assert.deepEqual(back.bounds, { x: 300, y: 120, width: 900, height: 700 });

  // Unmounting the Browser panel clears panel bounds and restores the standard 1280x800 hidden viewport for Screen previews.
  assert.deepEqual(await panes.show({ botId: "a", threadId: null, bounds: null, visible: false }), { shown: false });
  assert.equal(back.visible, false);
  assert.deepEqual(back.bounds, { x: 0, y: 0, width: 1280, height: 800 });
  await assert.rejects(panes.show({ botId: "../a", visible: true }), /invalid/);
});

test("makes a page's popup another tab of the same profile, with its opener", async () => {
  const { send, last, electron } = setup();
  send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "native" });
  await tick();
  send({ op: "create", browser: "bot:a", req: 1, url: "about:blank" });
  await tick();
  const opener = electron.views[0].webContents;
  const answer = opener.openHandler({ url: "https://accounts.example/" });
  assert.equal(answer.action, "allow");
  const guest = new EventEmitter();
  const popup = answer.createWindow({ webContents: guest });
  assert.equal(popup, guest);
  await tick();
  const tab = last("tab");
  assert.deepEqual({ tab: tab.tab, opener: tab.opener, target: tab.target }, { tab: "p2", opener: "p1", target: "FRAME2" });
  assert.equal(electron.views[1].options.webContents, guest);
  assert.equal(electron.views[1].options.webPreferences.partition, PARTITION);
});

test("tells the server when the person uses a pane, at most four times a second", async () => {
  const { send, posted, electron, advance } = setup();
  send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "native" });
  await tick();
  send({ op: "create", browser: "bot:a", req: 1, url: "about:blank" });
  await tick();
  const contents = electron.views[0].webContents;
  contents.emit("input-event", {}, { type: "mouseMove" });
  contents.emit("input-event", {}, { type: "mouseDown" });
  contents.emit("input-event", {}, { type: "keyDown" });
  advance(300);
  contents.emit("input-event", {}, { type: "char" });
  const pings = posted.filter((message) => message.op === "input");
  assert.equal(pings.length, 2);
  assert.equal(pings[0].tab, "p1");
});

test("draws a hidden pane for a screenshot, then hides it again", async () => {
  const { send, last, electron } = setup();
  send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "native" });
  await tick();
  send({ op: "create", browser: "bot:a", req: 1, url: "about:blank" });
  await tick();
  send({ op: "cdp", browser: "bot:a", req: 2, tab: "p1", method: "Page.captureScreenshot", params: {} });
  await tick();
  assert.equal(last("answer").result.visibleDuring, true);
  assert.equal(electron.views[0].visible, false);
  assert.deepEqual(electron.views[0].bounds, { x: 0, y: 0, width: 1280, height: 800 });
});

test("closes a profile's views, detaches their debuggers, erases a partition and drops everything for a new server", async () => {
  const { send, panes, last, electron, posted } = setup();
  send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "native" });
  await tick();
  send({ op: "create", browser: "bot:a", req: 1, url: "about:blank" });
  await tick();
  const [view] = electron.views;
  send({ op: "close", browser: "bot:a" });
  assert.equal(view.webContents.closed, true);
  assert.equal(view.webContents.debugger.isAttached(), false);
  assert.equal(electron.window.children.length, 0);
  assert.equal(last("tab-gone").tab, "p1");
  assert.equal(last("closed").browser, "bot:a");
  send({ op: "erase", partition: PARTITION });
  await tick();
  assert.equal(electron.sessions.get(PARTITION).erased, 1);

  send({ op: "open", browser: "bot:b", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "native" });
  await tick();
  send({ op: "create", browser: "bot:b", req: 2, url: "about:blank" });
  await tick();
  const next = { postMessage: (message) => posted.push(message) };
  panes.attach(next);
  assert.equal(electron.views[1].webContents.closed, true);
  assert.deepEqual(posted.at(-1), { type: MSG, op: "hello" });
});

test("a crashed page or a detached debugger is a tab gone", async () => {
  const { send, last, electron } = setup();
  send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "native" });
  await tick();
  send({ op: "create", browser: "bot:a", req: 1, url: "about:blank" });
  await tick();
  electron.views[0].webContents.emit("render-process-gone", {}, { reason: "crashed" });
  assert.deepEqual(last("tab-gone"), { type: MSG, op: "tab-gone", browser: "bot:a", tab: "p1", crashed: true });
});

test("hides the shown pane when the app's page reloads or its renderer crashes", async () => {
  const { send, panes, posted, electron } = setup();
  send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "native" });
  await tick();
  send({ op: "create", browser: "bot:a", req: 1, url: "about:blank" });
  await tick();
  const showing = panes.show({ botId: "a", threadId: null, bounds: { x: 0, y: 0, width: 800, height: 600 }, visible: true });
  send({ op: "resolved", req: posted.find((message) => message.op === "which").req, browser: "bot:a" });
  await showing;
  assert.equal(electron.views[0].visible, true);
  electron.window.webContents.emit("did-start-navigation", {}, "http://127.0.0.1/", false, true);
  assert.equal(electron.views[0].visible, false);
});

async function opened(options) {
  const context = setup(options);
  context.send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "native" });
  await tick();
  context.send({ op: "create", browser: "bot:a", req: 1, url: "about:blank" });
  await tick();
  return context;
}

test("says no window can host a pane while the app window is closed", async () => {
  const { send, last, electron } = setup();
  electron.window.destroyed = true;
  send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "native" });
  await tick();
  assert.deepEqual(last("failed"), { type: MSG, op: "failed", browser: "bot:a", error: "The app window is closed.", reason: "no-window" });
  assert.equal(electron.sessions.size, 0);
});

test("keeps a browser to the per-browser tab cap, popups included, and says why", async () => {
  const { send, last, electron } = await opened();
  for (let req = 2; req <= PANE_TABS_PER_BROWSER; req++) send({ op: "create", browser: "bot:a", req, url: "about:blank" });
  await tick();
  assert.equal(electron.views.length, PANE_TABS_PER_BROWSER);
  send({ op: "create", browser: "bot:a", req: PANE_TABS_PER_BROWSER + 1, url: "about:blank" });
  await tick();
  assert.match(last("answer").error.message, new RegExp(`already has ${PANE_TABS_PER_BROWSER} tabs open`));
  assert.deepEqual(electron.views[0].webContents.openHandler({ url: "https://x.example/" }), { action: "deny" });
});

test("saves every download into the profile's folder without a dialog, reports it, and cancels on request", async () => {
  const { send, posted, electron } = await opened();
  const contents = electron.views[0].webContents;
  const item = Object.assign(new EventEmitter(), {
    savePath: null, cancelled: false,
    setSavePath(file) { this.savePath = file; }, cancel() { this.cancelled = true; },
    getURL: () => "https://example.com/a.csv", getFilename: () => "a.csv", getReceivedBytes: () => 3, getTotalBytes: () => 3,
  });
  electron.sessions.get(PARTITION).emit("will-download", {}, item, contents);
  assert.equal(path.dirname(item.savePath), path.join(DOWNLOADS));
  item.emit("updated", {}, "progressing");
  item.emit("done", {}, "completed");
  const downloads = posted.filter((message) => message.op === "download");
  assert.deepEqual(downloads.map(({ state }) => state), ["begin", "inProgress", "completed"]);
  assert.equal(downloads[0].name, "a.csv");
  assert.equal(downloads[2].path, item.savePath);

  const second = Object.assign(new EventEmitter(), { ...item, savePath: null, cancelled: false, setSavePath(file) { this.savePath = file; }, cancel() { this.cancelled = true; } });
  electron.sessions.get(PARTITION).emit("will-download", {}, second, contents);
  send({ op: "cancel-download", browser: "bot:a", guid: posted.filter((message) => message.op === "download").at(-1).guid });
  assert.equal(second.cancelled, true);

  const stray = Object.assign(new EventEmitter(), { ...item, cancelled: false, setSavePath() { throw new Error("never asked"); }, cancel() { this.cancelled = true; } });
  electron.sessions.get(PARTITION).emit("will-download", {}, stray, new EventEmitter());
  assert.equal(stray.cancelled, true);
});

test("does not count the bot's own input as the person's, should Electron report it", async () => {
  const { send, posted, electron, advance } = await opened();
  const contents = electron.views[0].webContents;
  const debug = contents.debugger;
  let finish;
  debug.sendCommand = (method) => (method === "Input.dispatchMouseEvent" ? new Promise((resolve) => { finish = resolve; }) : Promise.resolve({}));
  send({ op: "cdp", browser: "bot:a", req: 2, tab: "p1", method: "Input.dispatchMouseEvent", params: { type: "mousePressed", x: 1, y: 1 } });
  contents.emit("input-event", {}, { type: "mouseDown" });
  finish({});
  await tick();
  contents.emit("input-event", {}, { type: "mouseDown" });
  advance(200);
  contents.emit("input-event", {}, { type: "mouseDown" });
  assert.equal(posted.filter((message) => message.op === "input").length, 1);
});

test("answers a screenshot of a page that never draws with an error instead of waiting for good", async () => {
  const { send, last, electron } = await opened({ captureMs: 20 });
  electron.views[0].webContents.neverDraws = true;
  send({ op: "cdp", browser: "bot:a", req: 2, tab: "p1", method: "Page.captureScreenshot", params: {} });
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.match(last("answer").error.message, /did not draw/);
  assert.equal(electron.views[0].visible, false);
});

test("asks again which browser a panel shows: after no answer, when a browser opens, and when the bot's profile changes", async () => {
  const { send, panes, posted } = setup();
  const whiches = () => posted.filter((message) => message.op === "which");
  const area = { x: 0, y: 0, width: 800, height: 600 };
  const first = panes.show({ botId: "a", threadId: null, profile: null, bounds: area, visible: true });
  send({ op: "resolved", req: whiches().at(-1).req, browser: null });
  assert.deepEqual(await first, { shown: false });
  const again = panes.show({ botId: "a", threadId: null, profile: null, bounds: area, visible: true });
  assert.equal(whiches().length, 2);
  send({ op: "resolved", req: whiches().at(-1).req, browser: "bot:a" });
  await again;
  send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "native" });
  await tick();
  assert.equal(whiches().length, 3);
  send({ op: "resolved", req: whiches().at(-1).req, browser: "bot:a" });
  send({ op: "create", browser: "bot:a", req: 1, url: "about:blank" });
  await tick();
  const changed = panes.show({ botId: "a", threadId: null, profile: "work", bounds: area, visible: true });
  assert.equal(whiches().length, 4);
  send({ op: "resolved", req: whiches().at(-1).req, browser: "shared:work" });
  assert.deepEqual(await changed, { shown: false });
});

test("closes every pane when the app window closes", async () => {
  const { panes, last, electron } = await opened();
  panes.closeAll();
  assert.equal(electron.views[0].webContents.closed, true);
  assert.equal(last("closed").browser, "bot:a");
});

test("a tab on a site with a page-level rule reports that site's UA in the page too, and its own UA again after", async () => {
  const { electron } = await opened();
  const contents = electron.views[0].webContents;
  contents.emit("did-start-navigation", {}, "https://www.chase.com/", false, true);
  assert.equal(contents.agent, "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.7680.0 Safari/537.36");
  contents.emit("did-start-navigation", {}, "https://example.com/", false, true);
  assert.equal(contents.agent, "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.7680.0 Electron/43.7.9 Safari/537.36");
});

test("a sign-in popup the person opened is a real child window on the pane's session, its opener kept, one per opener", async () => {
  const { posted, electron, advance } = await opened();
  advance(5_000);
  const opener = electron.views[0].webContents;
  opener.emit("input-event", {}, { type: "mouseDown" });
  opener.debugger.emit("message", {}, "Page.windowOpen", { url: "https://accounts.example/o/oauth2", windowName: "", windowFeatures: [], userGesture: true }, "");
  const answer = opener.openHandler({ url: "https://accounts.example/o/oauth2", disposition: "new-window" });
  assert.equal(answer.action, "allow");
  const guest = new EventEmitter();
  // Electron makes the guest the opener's child before createWindow: adopting it is what keeps window.opener.
  assert.equal(answer.createWindow({ webContents: guest, webPreferences: {} }), guest);
  const [popup] = electron.popups;
  assert.equal(popup.options.parent, electron.window);
  assert.equal(popup.options.webContents, guest);
  assert.equal(popup.options.webPreferences.partition, PARTITION);
  assert.equal(popup.options.webPreferences.sandbox, true);
  await tick();
  const tab = posted.filter((message) => message.op === "tab").at(-1);
  assert.deepEqual({ tab: tab.tab, opener: tab.opener }, { tab: "p2", opener: "p1" });
  assert.equal(electron.window.children.includes(popup), false);
  guest.url = "https://accounts.example/o/oauth2";
  popup.emit("page-title-updated", { preventDefault() {} }, "Sign in");
  assert.equal(popup.title, "https://accounts.example");

  opener.debugger.emit("message", {}, "Page.windowOpen", { url: "https://accounts.example/again", userGesture: true }, "");
  assert.deepEqual(opener.openHandler({ url: "https://accounts.example/again" }), { action: "deny" });
  assert.equal(popup.focused, 1);
  popup.close();
  assert.equal(posted.filter((message) => message.op === "tab-gone").at(-1).tab, "p2");
});

test("a popup the bot's click opened stays a tab, its opener kept", async () => {
  const { send, posted, electron, advance } = await opened();
  advance(5_000);
  const opener = electron.views[0].webContents;
  let finish;
  opener.debugger.sendCommand = (method) => (method === "Input.dispatchMouseEvent" ? new Promise((resolve) => { finish = resolve; }) : Promise.resolve({ frameTree: { frame: { id: "FRAME9" } } }));
  send({ op: "cdp", browser: "bot:a", req: 2, tab: "p1", method: "Input.dispatchMouseEvent", params: { type: "mousePressed", x: 1, y: 1 } });
  opener.debugger.emit("message", {}, "Page.windowOpen", { url: "https://accounts.example/o/oauth2", userGesture: true }, "");
  const answer = opener.openHandler({ url: "https://accounts.example/o/oauth2" });
  const guest = new EventEmitter();
  answer.createWindow({ webContents: guest });
  finish({});
  await tick();
  assert.equal(electron.popups.length, 0);
  assert.equal(electron.views.at(-1).options.webContents, guest);
  assert.equal(posted.filter((message) => message.op === "tab").at(-1).opener, "p1");
});

test("writes an import's cookies into the pane partition and counts what Chromium refused, naming none", async () => {
  const { send, last, electron, logged, posted } = setup();
  const cookie = { url: "https://github.com/", name: "user_session", value: "fixture-value", domain: ".github.com", path: "/", secure: true, httpOnly: true, sameSite: "lax", expirationDate: 2_000_000_000 };
  send({ op: "set-cookies", req: 7, partition: PARTITION, cookies: [cookie, { ...cookie, name: "refuse", value: "never-logged" }] });
  await tick();
  assert.deepEqual(last("cookies-set"), { type: MSG, op: "cookies-set", req: 7, written: 1, refused: 1 });
  assert.deepEqual(electron.sessions.get(PARTITION).written, [cookie]);
  // A cookie Chromium would not hold, or another partition, never reaches cookies.set.
  send({ op: "set-cookies", req: 8, partition: "persist:someone-else", cookies: [cookie] });
  send({ op: "set-cookies", req: 9, partition: PARTITION, cookies: [{ ...cookie, value: "x".repeat(5000) }] });
  await tick();
  assert.equal(last("cookies-set").req, 7);
  const said = JSON.stringify([logged, posted.filter((message) => message.op !== "set-cookies")]);
  assert.ok(!said.includes("fixture-value") && !said.includes("never-logged"));
  assert.ok(logged.length > 0);
});

test("relays the person's import requests to the server and brings back counts only", async () => {
  const { panes, send, posted } = setup();
  const sources = panes.cookieSources();
  const asked = posted.at(-1);
  assert.equal(asked.op, "cookie-sources");
  send({ op: "cookie-sources-result", req: asked.req, sources: [{ id: "chrome", name: "Google Chrome", engine: "chromium", profiles: [{ id: "Default", name: "Person" }] }] });
  assert.deepEqual(await sources, [{ id: "chrome", name: "Google Chrome", engine: "chromium", profiles: [{ id: "Default", name: "Person" }] }]);
  const imported = panes.importCookies({ botId: "a", threadId: null, site: "github.com", source: "chrome", profile: "Default" });
  const request = posted.at(-1);
  assert.deepEqual({ op: request.op, botId: request.botId, site: request.site, source: request.source, profile: request.profile }, { op: "cookie-import", botId: "a", site: "github.com", source: "chrome", profile: "Default" });
  send({ op: "cookie-import-result", req: request.req, result: { ok: true, site: "github.com", imported: 3, sessionOnly: 0, skipped: {} } });
  assert.deepEqual(await imported, { ok: true, site: "github.com", imported: 3, sessionOnly: 0, skipped: {} });
  const offered = panes.cookieOffer({ botId: "a", threadId: null, site: "google.com" });
  send({ op: "cookie-offer-result", req: posted.at(-1).req, offered: false, reason: "google" });
  assert.deepEqual(await offered, { offered: false, reason: "google" });
  await assert.rejects(panes.importCookies({ botId: "a", site: "x.com", source: "../chrome", profile: "Default" }), /invalid/);
  await assert.rejects(panes.cookieOffer({ botId: "../a", site: "x.com" }), /invalid/);
});

test("takes an import request only from the app window's own top page", () => {
  const mainFrame = {};
  const window = { webContents: { mainFrame }, isDestroyed: () => false };
  fromAppWindow({ sender: window.webContents, senderFrame: mainFrame }, window);
  assert.throws(() => fromAppWindow({ sender: window.webContents, senderFrame: {} }, window), /main app window/);
  assert.throws(() => fromAppWindow({ sender: { mainFrame }, senderFrame: mainFrame }, window), /main app window/);
  assert.throws(() => fromAppWindow({ sender: window.webContents, senderFrame: mainFrame }, null), /main app window/);
});

async function openedWith(options) {
  const context = setup(options);
  context.send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "native" });
  await tick();
  context.send({ op: "create", browser: "bot:a", req: 1, url: "about:blank" });
  await tick();
  await tick();
  return context;
}

test("gives each pane its user agent with Chromium's own client hints, so navigations and fetches carry the same", async () => {
  const hints = { brands: [{ brand: "Not;A=Brand", version: "8" }, { brand: "Chromium", version: "150" }], mobile: false, platform: "macOS", platformVersion: "15.6.0", architecture: "arm", bitness: "64", model: "", wow64: false, fullVersionList: [{ brand: "Chromium", version: "150.0.7871.250" }] };
  const { electron } = await openedWith({ hints });
  const contents = electron.views[0].webContents;
  const override = contents.debugger.sent.find((command) => command.method === "Emulation.setUserAgentOverride");
  assert.equal(override.params.userAgent, "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.7680.0 Electron/43.7.9 Safari/537.36");
  assert.deepEqual(override.params.userAgentMetadata.brands, hints.brands);
  assert.equal(override.params.userAgentMetadata.platformVersion, "15.6.0");
  // A site with a whole-tab rule gets its user agent with the same hints.
  contents.emit("did-start-navigation", {}, "https://www.chase.com/", false, true);
  await tick();
  const overrides = contents.debugger.sent.filter((command) => command.method === "Emulation.setUserAgentOverride");
  assert.equal(overrides.length, 2);
  assert.equal(overrides[1].params.userAgent, "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.7680.0 Safari/537.36");
  assert.deepEqual(overrides[1].params.userAgentMetadata, overrides[0].params.userAgentMetadata);
});

test("keeps the panes running in a window never shown while the app window is closed, where the app keeps running", async () => {
  const { electron, panes, posted } = await openedWith({ keepsRunning: true });
  const [view] = electron.views;
  electron.window.destroyed = true;
  panes.windowClosed(electron.window);
  assert.equal(electron.parkings.length, 1);
  assert.equal(electron.parkings[0].children[0], view);
  assert.equal(panes.ownsWindow(electron.parkings[0]), true);
  assert.equal(panes.ownsWindow(electron.window), false);
  assert.equal(view.webContents.closed, false);
  assert.equal(posted.some((message) => message.op === "closed"), false);

  // Reopening the app window (e.g. macOS Dock activate) moves parked panes back and destroys the parking window.
  const reopened = fakeWindow();
  reopened.getContentSize = () => [1400, 900];
  electron.window = reopened;
  panes.windowOpened(reopened);
  assert.equal(electron.parkings[0].destroyed, true);
  assert.equal(panes.ownsWindow(electron.parkings[0]), false);
  assert.equal(reopened.children[0], view);
  assert.equal(view.visible, false);
  assert.equal(view.webContents.closed, false);
});

test("closes the panes with the window where the app quits with its last window", async () => {
  const { electron, panes, last } = await openedWith({ keepsRunning: false });
  electron.window.destroyed = true;
  panes.windowClosed(electron.window);
  assert.equal(electron.parkings.length, 0);
  assert.equal(electron.views[0].webContents.closed, true);
  assert.equal(last("closed").browser, "bot:a");
});

test("a person's key right after the bot's click is the person's; the bot's own echo is not", async () => {
  const { send, posted, electron, advance } = await openedWith();
  advance(5_000);
  const contents = electron.views[0].webContents;
  let finish;
  contents.debugger.sendCommand = (method) => (method === "Input.dispatchMouseEvent" ? new Promise((resolve) => { finish = resolve; }) : Promise.resolve({}));
  send({ op: "cdp", browser: "bot:a", req: 2, tab: "p1", method: "Input.dispatchMouseEvent", params: { type: "mousePressed", x: 10, y: 20 } });
  contents.emit("input-event", {}, { type: "mouseDown", x: 10, y: 20 });
  finish({});
  await tick();
  advance(22);
  contents.emit("input-event", {}, { type: "keyDown" });
  const pings = posted.filter((message) => message.op === "input");
  assert.equal(pings.length, 1);
});

test("asks the server to hold the tab the panel shows, and lets every hold go when the window closes", async () => {
  const { electron, panes, send, posted } = await openedWith({ keepsRunning: true });
  // No panel shows this bot: there is no tab to hold.
  assert.deepEqual(await panes.hold({ botId: "a", threadId: null, held: true }), { held: false });
  const showing = panes.show({ botId: "a", threadId: null, bounds: { x: 0, y: 0, width: 800, height: 600 }, visible: true });
  send({ op: "resolved", req: posted.find((message) => message.op === "which").req, browser: "bot:a" });
  await showing;
  const held = panes.hold({ botId: "a", threadId: null, held: true });
  const asked = posted.at(-1);
  assert.deepEqual({ op: asked.op, botId: asked.botId, threadId: asked.threadId, browser: asked.browser, tab: asked.tab, held: asked.held }, { op: "hold", botId: "a", threadId: null, browser: "bot:a", tab: "p1", held: true });
  send({ op: "hold-result", req: asked.req, held: true });
  assert.deepEqual(await held, { held: true });
  await assert.rejects(panes.hold({ botId: "a", threadId: null, held: "yes" }), /invalid/);
  electron.window.destroyed = true;
  panes.windowClosed(electron.window);
  assert.equal(posted.some((message) => message.op === "let-go"), true);
});

test("quits with the pane setting off: no pane was ever opened, so closing the window makes no window", () => {
  let quitting = false;
  const { electron, panes } = setup({ keepsRunning: true, quitting: () => quitting });
  electron.window.destroyed = true;
  panes.windowClosed(electron.window);
  quitting = true;
  panes.closeAll();
  panes.windowClosed(electron.window);
  assert.equal(electron.windowsMade(), 0);
});

test("quits with panes open: the panes close with the window and nothing is parked", async () => {
  let quitting = false;
  const { electron, panes, last } = await openedWith({ keepsRunning: true, quitting: () => quitting });
  quitting = true;
  panes.closeAll();
  electron.window.destroyed = true;
  panes.windowClosed(electron.window);
  assert.equal(electron.parkings.length, 0);
  assert.equal(electron.views[0].webContents.closed, true);
  assert.equal(last("closed").browser, "bot:a");
});

test("quits with panes parked: the parking window is destroyed with them", async () => {
  let quitting = false;
  const { electron, panes } = await openedWith({ keepsRunning: true, quitting: () => quitting });
  electron.window.destroyed = true;
  panes.windowClosed(electron.window);
  assert.equal(electron.parkings.length, 1);
  quitting = true;
  panes.closeAll();
  assert.equal(electron.parkings[0].destroyed, true);
  assert.equal(electron.views[0].webContents.closed, true);
  assert.equal(electron.parkings.length, 1);
});

test("a window closed as the app quits never parks: the quit is not cancelled by a new window", async () => {
  let quitting = false;
  const { electron, panes } = await openedWith({ keepsRunning: true, quitting: () => quitting });
  quitting = true;
  electron.window.destroyed = true;
  panes.windowClosed(electron.window);
  assert.equal(electron.parkings.length, 0);
  assert.equal(electron.views[0].webContents.closed, true);
});

test("a bot's scroll never reads as the person's", async () => {
  const { send, posted, electron, advance } = await openedWith();
  advance(5_000);
  const contents = electron.views[0].webContents;
  let finish;
  contents.debugger.sendCommand = (method) => (method === "Input.dispatchMouseEvent" ? new Promise((resolve) => { finish = resolve; }) : Promise.resolve({}));
  for (let scroll = 0; scroll < 25; scroll++) {
    send({ op: "cdp", browser: "bot:a", req: 10 + scroll, tab: "p1", method: "Input.dispatchMouseEvent", params: { type: "mouseWheel", x: 200, y: 300, deltaX: 0, deltaY: 400 } });
    for (const type of ["mouseWheel", "mouseWheel", "gestureScrollBegin", "gestureScrollUpdate"]) contents.emit("input-event", {}, { type, x: 200, y: 300 });
    finish({});
    await tick();
    // Measured: every echo at most 1 ms after the answer.
    advance(1);
    contents.emit("input-event", {}, { type: "gestureScrollEnd", x: 200, y: 300 });
    advance(1_000);
  }
  assert.equal(posted.filter((message) => message.op === "input").length, 0);
  contents.emit("input-event", {}, { type: "mouseWheel", x: 20, y: 30 });
  assert.equal(posted.filter((message) => message.op === "input").length, 1);
});

test("takes a parked pane's screenshot although its window never draws", async () => {
  const { electron, panes, send, last } = await openedWith({ keepsRunning: true });
  const contents = electron.views[0].webContents;
  contents.neverDraws = true;
  electron.window.destroyed = true;
  panes.windowClosed(electron.window);
  send({ op: "cdp", browser: "bot:a", req: 7, tab: "p1", method: "Page.captureScreenshot", params: { format: "png" } });
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.deepEqual(last("answer").result, { data: Buffer.from("parked").toString("base64") });
  // One capture to make the page draw, one of the fresh frame.
  assert.equal(contents.captured, 2);
  // Nothing was shown for it.
  assert.notEqual(electron.views[0].visible, true);
});

test("the bot leaving a page dismisses the alert it left open first, so the navigation is never held", async () => {
  const { electron, send, last } = await openedWith();
  const contents = electron.views[0].webContents;
  const answers = [];
  contents.emit("-run-dialog", { dialogType: "alert", messageText: "Hi" }, (ok) => answers.push(ok));
  contents.debugger.emit("message", {}, "Page.javascriptDialogOpening", { type: "alert", message: "Hi" });
  contents.debugger.sent.length = 0;
  send({ op: "cdp", browser: "bot:a", req: 9, tab: "p1", method: "Page.navigate", params: { url: "https://example.com/next" } });
  await tick();
  await tick();
  assert.deepEqual(contents.debugger.sent.map((command) => command.method), ["Page.handleJavaScriptDialog", "Page.navigate"]);
  assert.deepEqual(contents.debugger.sent[0].params, { accept: false });
  assert.equal(last("answer").req, 9);
  // CDP closed it, and Electron's own callback is spent with it.
  contents.debugger.emit("message", {}, "Page.javascriptDialogClosed", {});
  assert.deepEqual(answers, []);
  // One CDP never reported is let go as a dismissed box.
  contents.emit("-run-dialog", { dialogType: "alert", messageText: "Again" }, (ok) => answers.push(ok));
  contents.debugger.sent.length = 0;
  send({ op: "cdp", browser: "bot:a", req: 10, tab: "p1", method: "Page.reload", params: {} });
  await tick();
  await tick();
  assert.deepEqual(answers, [false]);
  assert.deepEqual(contents.debugger.sent.map((command) => command.method), ["Page.reload"]);
});

test("a dialog that opens under the bot's click and its page read never holds them: both are answered at once", async () => {
  const { electron, send, posted } = await openedWith();
  const contents = electron.views[0].webContents;
  const original = contents.debugger.sendCommand.bind(contents.debugger);
  // Electron holds input and scripts while the page's alert is up; the answer to the dialog goes through.
  contents.debugger.sendCommand = (method, params, session) => (/^(?:Input\.|Runtime\.)/.test(method) ? new Promise(() => {}) : original(method, params, session));
  const answer = (req) => posted.find((message) => message.op === "answer" && message.req === req);
  // The order seen live: the click's release, the driver's read of the page, then the alert opening.
  send({ op: "cdp", browser: "bot:a", req: 20, tab: "p1", method: "Input.dispatchMouseEvent", params: { type: "mouseReleased", x: 10, y: 10, button: "left", clickCount: 1 } });
  send({ op: "cdp", browser: "bot:a", req: 21, tab: "p1", method: "Runtime.callFunctionOn", params: { functionDeclaration: "function () { return document.title; }", objectId: "o" } });
  await tick();
  assert.equal(answer(20), undefined);
  assert.equal(answer(21), undefined);
  contents.debugger.emit("message", {}, "Page.javascriptDialogOpening", { type: "alert", message: "hello alert" });
  await tick();
  assert.deepEqual(answer(20).result, {});
  assert.match(answer(21).error.message, /dialog is open/);
  // A read sent while it is open is answered at once too, and the dialog's own answer is never held.
  send({ op: "cdp", browser: "bot:a", req: 22, tab: "p1", method: "Runtime.evaluate", params: { expression: "1" } });
  send({ op: "cdp", browser: "bot:a", req: 23, tab: "p1", method: "Page.handleJavaScriptDialog", params: { accept: false } });
  await tick();
  await tick();
  assert.match(answer(22).error.message, /dialog is open/);
  assert.deepEqual(answer(23).result, {});
  // The driver's other reads of the page are answered too, not held for the link's timeout.
  for (const [req, method] of [[24, "DOM.getBoxModel"], [25, "Accessibility.getFullAXTree"], [26, "Page.getLayoutMetrics"]]) {
    send({ op: "cdp", browser: "bot:a", req, tab: "p1", method, params: {} });
    await tick();
    assert.match(answer(req).error.message, /dialog is open/, method);
  }
  // Leaving the page clears it, should the close event go missing.
  contents.emit("did-start-navigation", {}, "https://example.com/next", false, true);
  contents.debugger.sendCommand = original;
  send({ op: "cdp", browser: "bot:a", req: 27, tab: "p1", method: "Runtime.evaluate", params: { expression: "1" } });
  await tick();
  await tick();
  assert.deepEqual(answer(27).result, {});
});

test("takes a screenshot of a pane whose app window is minimised or hidden as it does a parked one", async () => {
  const { electron, send, last } = await openedWith();
  const contents = electron.views[0].webContents;
  contents.neverDraws = true;
  for (const [state, req] of [[{ isMinimized: () => true, isVisible: () => true }, 30], [{ isMinimized: () => false, isVisible: () => false }, 31]]) {
    Object.assign(electron.window, state);
    contents.captured = 0;
    send({ op: "cdp", browser: "bot:a", req, tab: "p1", method: "Page.captureScreenshot", params: { format: "png" } });
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.deepEqual(last("answer").result, { data: Buffer.from("parked").toString("base64") });
    assert.equal(contents.captured, 2);
  }
});

test("a turn's preview tick under an open alert never holds the bot's navigate: the live wire's order", async () => {
  const { electron, send, posted } = await openedWith();
  const contents = electron.views[0].webContents;
  const original = contents.debugger.sendCommand.bind(contents.debugger);
  let open = false;
  // Under the alert the page answers no screencast change, script, read or capture.
  contents.debugger.sendCommand = (method, params, session) => {
    if (method === "Page.handleJavaScriptDialog") open = false;
    return open && !/^(?:Page\.(?:handleJavaScriptDialog|navigate)|Page\.getNavigationHistory)/.test(method) ? new Promise(() => {}) : original(method, params, session);
  };
  const answer = (req) => posted.find((message) => message.op === "answer" && message.req === req);
  send({ op: "cdp", browser: "bot:a", req: 40, tab: "p1", method: "Input.dispatchMouseEvent", params: { type: "mouseReleased", x: 44, y: 97, button: "left", clickCount: 1 } });
  open = true;
  contents.debugger.emit("message", {}, "Page.javascriptDialogOpening", { type: "alert", message: "hello alert" });
  // The preview tick: pause the panel's screencast, capture, resume.
  send({ op: "cdp", browser: "bot:a", req: 41, tab: "p1", method: "Page.stopScreencast", params: {} });
  send({ op: "cdp", browser: "bot:a", req: 42, tab: "p1", method: "Page.getLayoutMetrics", params: {} });
  send({ op: "cdp", browser: "bot:a", req: 43, tab: "p1", method: "Page.captureScreenshot", params: { format: "jpeg" } });
  send({ op: "cdp", browser: "bot:a", req: 44, tab: "p1", method: "Page.stopScreencast", params: {} });
  send({ op: "cdp", browser: "bot:a", req: 45, tab: "p1", method: "Page.startScreencast", params: { format: "jpeg", quality: 70, maxWidth: 730, maxHeight: 1156 } });
  await tick();
  await tick();
  assert.deepEqual(answer(40).result, {});
  assert.deepEqual(answer(41).result, {});
  assert.match(answer(42).error.message, /dialog is open/);
  assert.match(answer(43).error.message, /dialog is open/);
  assert.deepEqual(answer(44).result, {});
  assert.deepEqual(answer(45).result, {});
  // Then the bot navigates: the alert is dismissed, the page leaves, and the screencast the panel wanted starts again.
  contents.debugger.sent.length = 0;
  send({ op: "cdp", browser: "bot:a", req: 46, tab: "p1", method: "Page.navigate", params: { url: "https://example.com/next" } });
  await tick();
  contents.debugger.emit("message", {}, "Page.javascriptDialogClosed", { result: false });
  await tick();
  await tick();
  assert.ok(answer(46).result);
  const methods = contents.debugger.sent.map((command) => command.method);
  assert.deepEqual(methods.slice(0, 2), ["Page.handleJavaScriptDialog", "Page.navigate"]);
  assert.ok(methods.includes("Page.startScreencast"));
});

test("keeps desktop fit zoom synced with view bounds across temporary hides, paintHold, and unmount", async () => {
  const { send, panes, posted, electron } = setup();
  send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "native" });
  await tick();
  send({ op: "create", browser: "bot:a", req: 1, url: "about:blank" });
  await tick();
  const [view] = electron.views;
  const showing = panes.show({ botId: "a", threadId: null, bounds: { x: 900, y: 200, width: 340, height: 212 }, visible: true });
  send({ op: "resolved", req: posted.find((message) => message.op === "which").req, browser: "bot:a" });
  await showing;
  const expectedZoom = Math.min(1, 340 / 1280, 212 / 800);
  assert.equal(view.webContents.zoomFactor, expectedZoom);

  // Temporarily covering the panel (e.g. an open menu) keeps bounds and matching fit zoom so the page never reflows to mobile width.
  await panes.show({ botId: "a", threadId: null, bounds: { x: 900, y: 200, width: 340, height: 212 }, visible: false });
  assert.equal(view.visible, false);
  assert.equal(view.webContents.zoomFactor, expectedZoom);

  // Capturing while temporarily hidden keeps fit zoom during paintHold too.
  send({ op: "cdp", browser: "bot:a", req: 2, tab: "p1", method: "Page.captureScreenshot", params: {} });
  await tick();
  assert.equal(view.webContents.zoomFactor, expectedZoom);

  // Unmounting the panel restores 1280x800 bounds and 1:1 zoom.
  await panes.show({ botId: "a", threadId: null, bounds: null, visible: false });
  assert.deepEqual(view.bounds, { x: 0, y: 0, width: 1280, height: 800 });
  assert.equal(view.webContents.zoomFactor, 1);
});

test("keeps all tabs in one browser partition on unified layout and zoom, isolates other bots, and syncs hidden bounds before metrics", async () => {
  const { send, panes, posted, electron } = setup();
  const PARTITION_B = "persist:omb-pane-fedcba9876543210fedcba98";
  send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "native" });
  send({ op: "open", browser: "bot:b", partition: PARTITION_B, egress: 41001, downloads: DOWNLOADS, identity: "native" });
  await tick();
  send({ op: "create", browser: "bot:a", req: 1, url: "https://v.qq.com/biu/u/history/" });
  send({ op: "create", browser: "bot:a", req: 2, url: "https://v.qq.com/" });
  send({ op: "create", browser: "bot:b", req: 3, url: "https://example.com/" });
  await tick();
  await tick();

  const [tabA1, tabA2, tabB1] = electron.views;
  const orderA1 = [];
  const origSetBounds = tabA1.setBounds.bind(tabA1);
  const origSetZoom = tabA1.webContents.setZoomFactor.bind(tabA1.webContents);
  tabA1.setBounds = (b) => { orderA1.push({ kind: "bounds", width: b.width, height: b.height, x: b.x, y: b.y }); origSetBounds(b); };
  tabA1.webContents.setZoomFactor = (z) => { orderA1.push({ kind: "zoom", z }); origSetZoom(z); };

  send({ op: "front", browser: "bot:a", tab: "p1" });
  const showing = panes.show({ botId: "a", threadId: null, bounds: { x: 900, y: 200, width: 340, height: 212 }, visible: true });
  send({ op: "resolved", req: posted.find((message) => message.op === "which").req, browser: "bot:a" });
  await showing;

  const expectedZoom = Math.min(1, 340 / 1280, 212 / 800);
  // Both tabs in bot:a share the panel's fit size and zoom so Chromium's Session HostZoomMap never fights.
  assert.equal(tabA1.visible, true);
  assert.equal(tabA2.visible, false);
  assert.equal(tabA1.webContents.zoomFactor, expectedZoom);
  assert.equal(tabA2.webContents.zoomFactor, expectedZoom);
  assert.deepEqual({ width: tabA2.bounds.width, height: tabA2.bounds.height }, { width: 340, height: 212 });
  // Another bot stays at 1280x800 @ 1.
  assert.equal(tabB1.webContents.zoomFactor, 1);
  assert.deepEqual(tabB1.bounds, { x: 0, y: 0, width: 1280, height: 800 });

  // Persisted per-origin zoom restored by Chromium on navigation is overridden back to the browser's target zoom.
  tabA2.webContents.zoomFactor = 1;
  tabA2.webContents.emit("did-finish-load");
  assert.equal(tabA2.webContents.zoomFactor, expectedZoom);

  // Hiding/unmounting restores zoom=1 BEFORE enlarging bounds to 1280x800, committing at the 1px corner while visible.
  orderA1.length = 0;
  await panes.show({ botId: "a", threadId: null, bounds: null, visible: false });
  const zoomIdx = orderA1.findIndex((step) => step.kind === "zoom" && step.z === 1);
  const enlargeIdx = orderA1.findIndex((step) => step.kind === "bounds" && step.width === 1280 && step.height === 800);
  assert.ok(zoomIdx >= 0 && enlargeIdx > zoomIdx, `expected zoom=1 before 1280x800 bounds, got ${JSON.stringify(orderA1)}`);
  assert.deepEqual(tabA1.bounds, { x: 0, y: 0, width: 1280, height: 800 });
  assert.deepEqual(tabA2.bounds, { x: 0, y: 0, width: 1280, height: 800 });
  assert.equal(tabA1.webContents.zoomFactor, 1);
  assert.equal(tabA2.webContents.zoomFactor, 1);

  // Hidden tabA2 had its target size changed while hidden (boundsDirty), so Page.getLayoutMetrics briefly paints it to flush bounds.
  let visibleDuringMetrics = null;
  const origSend = tabA2.webContents.debugger.sendCommand.bind(tabA2.webContents.debugger);
  tabA2.webContents.debugger.sendCommand = async (method, params, sessionId) => {
    if (method === "Page.getLayoutMetrics") visibleDuringMetrics = { visible: tabA2.visible, bounds: { ...tabA2.bounds } };
    return origSend(method, params, sessionId);
  };
  send({ op: "cdp", browser: "bot:a", req: 55, tab: "p2", method: "Page.getLayoutMetrics", params: {} });
  await tick();
  await tick();
  assert.equal(visibleDuringMetrics?.visible, true);
  assert.deepEqual({ width: visibleDuringMetrics?.bounds.width, height: visibleDuringMetrics?.bounds.height }, { width: 1280, height: 800 });
  assert.equal(tabA2.visible, false);
});

test("restores session and persistent cookies across app restart/rebuild, flushes stores on quit, and clears vault on erase", async () => {
  const cookieDir = fs.mkdtempSync(path.join(os.tmpdir(), "lantera-panes-cookies-"));
  try {
    const first = setup({ cookieDir });
    first.send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "native" });
    await tick();

    const firstSession = first.electron.sessions.get(PARTITION);
    await firstSession.cookies.set({
      url: "https://v.qq.com/",
      name: "vqq_vusession",
      value: "svip-session",
      domain: ".v.qq.com",
      path: "/",
      secure: true,
      httpOnly: true,
      sameSite: "no_restriction",
    });
    await firstSession.cookies.set({
      url: "https://qq.com/",
      name: "pgv_pvid",
      value: "persist-id",
      domain: ".qq.com",
      path: "/",
      expirationDate: 2_000_000_000,
    });
    await first.panes.flushCookies();
    first.panes.closeAll();
    assert.ok(firstSession.cookies.flushed >= 1);
    assert.ok(firstSession.storageFlushed >= 1);

    // Fresh Electron process with empty in-memory jar recovers both cookies before emitting opened.
    const second = setup({ cookieDir });
    second.send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41001, downloads: DOWNLOADS, identity: "native" });
    await tick();
    await tick();
    assert.equal(second.last("opened")?.browser, "bot:a");

    const secondSession = second.electron.sessions.get(PARTITION);
    const live = await secondSession.cookies.get({});
    const map = Object.fromEntries(live.map((cookie) => [cookie.name, cookie]));
    assert.equal(map.vqq_vusession?.value, "svip-session");
    assert.equal(map.vqq_vusession?.session, true);
    assert.equal(map.pgv_pvid?.value, "persist-id");
    assert.equal(map.pgv_pvid?.expirationDate, 2_000_000_000);

    // Erase deletes both Electron partition storage and encrypted cookie vault.
    second.send({ op: "erase", partition: PARTITION });
    await tick();
    assert.equal(secondSession.erased, 1);

    const third = setup({ cookieDir });
    third.send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41002, downloads: DOWNLOADS, identity: "native" });
    await tick();
    await tick();
    assert.deepEqual(await third.electron.sessions.get(PARTITION).cookies.get({}), []);
  } finally {
    fs.rmSync(cookieDir, { recursive: true, force: true });
  }
});

test("answers get-cookies and clear-cookies requests for signed-in sites and CK export", async () => {
  const cookieDir = fs.mkdtempSync(path.join(os.tmpdir(), "lantera-panes-site-export-"));
  try {
    const first = setup({ cookieDir });
    first.send({ op: "set-cookies", req: 1, partition: PARTITION, cookies: [
      { url: "https://mail.qq.com/", name: "qm_sid", value: "mail-cookie", domain: ".mail.qq.com", path: "/", secure: true, httpOnly: true, sameSite: "lax" },
      { url: "https://github.com/", name: "logged_in", value: "yes", domain: ".github.com", path: "/", secure: true, httpOnly: false, sameSite: "lax", expirationDate: 2_000_000_000 },
    ] });
    await tick();
    await tick();
    assert.equal(first.last("cookies-set")?.written, 2);

    first.send({ op: "get-cookies", req: 2, partition: PARTITION });
    await tick();
    await tick();
    const got = first.last("cookies-got");
    assert.equal(got?.req, 2);
    assert.deepEqual(got?.cookies.map((c) => `${c.name}=${c.value}`).sort(), ["logged_in=yes", "qm_sid=mail-cookie"]);

    first.send({ op: "clear-cookies", req: 3, partition: PARTITION, site: "qq.com" });
    await tick();
    await tick();
    const cleared = first.last("cookies-cleared");
    assert.equal(cleared?.req, 3);
    assert.deepEqual(cleared?.cookies.map((c) => c.name), ["logged_in"]);
    assert.ok(first.electron.sessions.get(PARTITION).clearedOrigins.includes("https://mail.qq.com"));
  } finally {
    fs.rmSync(cookieDir, { recursive: true, force: true });
  }
});

test("Windows anti-flicker: skips redundant view setters, uses non-flashing capturePage, and avoids overlay z-order churn", async () => {
  const overlayOps = [];
  const overlayViews = [];
  const overlay = createBrowserPaneOverlay({
    createView: (options) => {
      const contents = Object.assign(new EventEmitter(), {
        sent: [],
        destroyed: false,
        isDestroyed() { return this.destroyed; },
        close() { this.destroyed = true; },
        loadURL() { return Promise.resolve(); },
        send(channel, payload) { this.sent.push({ channel, payload }); },
      });
      const view = {
        options,
        webContents: contents,
        bounds: null,
        visible: null,
        radius: null,
        setBackgroundColor() {},
        setBounds(b) { overlayOps.push(["bounds", b]); this.bounds = b; },
        setVisible(v) { overlayOps.push(["visible", v]); this.visible = v; },
        setBorderRadius(r) { overlayOps.push(["radius", r]); this.radius = r; },
      };
      overlayViews.push(view);
      return view;
    },
    preload: "/tmp/preload.cjs",
    url: () => "http://127.0.0.1:4100/browser-overlay",
  });

  const { send, panes, posted, last, electron } = setup({ platform: "win32", overlay });
  // Track contentView add/remove calls on the host window.
  const childOps = [];
  const origAdd = electron.window.contentView.addChildView;
  const origRemove = electron.window.contentView.removeChildView;
  electron.window.contentView.addChildView = (v) => { childOps.push(["add", v]); origAdd(v); };
  electron.window.contentView.removeChildView = (v) => { childOps.push(["remove", v]); origRemove(v); };
  // Provide children getter on contentView matching Electron's real WebContentsView API.
  Object.defineProperty(electron.window.contentView, "children", { get: () => electron.window.children });

  send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "native" });
  await tick();
  send({ op: "create", browser: "bot:a", req: 1, url: "https://example.com/" });
  await tick();
  const [paneView] = electron.views;
  const paneOps = [];
  const origSetBounds = paneView.setBounds.bind(paneView);
  const origSetVisible = paneView.setVisible.bind(paneView);
  const origSetZoom = paneView.webContents.setZoomFactor.bind(paneView.webContents);
  paneView.setBounds = (b) => { paneOps.push(["bounds", b]); origSetBounds(b); };
  paneView.setVisible = (v) => { paneOps.push(["visible", v]); origSetVisible(v); };
  paneView.setBorderRadius = (r) => { paneOps.push(["radius", r]); };
  paneView.setBackgroundColor = (c) => { paneOps.push(["bg", c]); };
  paneView.webContents.setZoomFactor = (z) => { paneOps.push(["zoom", z]); origSetZoom(z); };

  const activeOverlay = { active: true, showParticles: true, showBanner: false, variant: "ai", title: "Bot", subtitle: "", stopLabel: "Take", stopDisabled: false };
  const showing = panes.show({ botId: "a", threadId: null, bounds: { x: 300, y: 120, width: 900, height: 700 }, visible: true, borderRadius: 10, overlay: activeOverlay });
  send({ op: "resolved", req: posted.find((m) => m.op === "which").req, browser: "bot:a" });
  await showing;

  // Overlay stays hidden until did-finish-load so Windows never flashes an unrendered overlay surface.
  assert.equal(overlayViews.length, 1);
  assert.equal(overlayViews[0].visible, false);
  overlayViews[0].webContents.emit("did-finish-load");
  assert.equal(overlayViews[0].visible, true);

  // Repeated identical show() and redundant front on already-active tab must not mutate pane or overlay views.
  paneOps.length = 0;
  overlayOps.length = 0;
  childOps.length = 0;
  await panes.show({ botId: "a", threadId: null, bounds: { x: 300, y: 120, width: 900, height: 700 }, visible: true, borderRadius: 10, overlay: activeOverlay });
  send({ op: "front", browser: "bot:a", tab: "p1" });
  assert.deepEqual(paneOps, []);
  assert.deepEqual(overlayOps, []);
  assert.deepEqual(childOps, []);

  // Toggling overlay state off detaches cleanly so hidden transparent views never retain stale frames on next show.
  await panes.show({ botId: "a", threadId: null, bounds: { x: 300, y: 120, width: 900, height: 700 }, visible: true, borderRadius: 10, overlay: null });
  assert.equal(overlayViews[0].visible, false);
  assert.deepEqual(childOps, [["remove", overlayViews[0]]]);
  childOps.length = 0;
  await panes.show({ botId: "a", threadId: null, bounds: { x: 300, y: 120, width: 900, height: 700 }, visible: true, borderRadius: 10, overlay: activeOverlay });
  assert.equal(overlayViews[0].visible, true);
  assert.deepEqual(childOps, [["add", overlayViews[0]]]);

  // Visible clipped screenshot on Windows uses capturePage readback instead of CDP Page.captureScreenshot.
  const makeFakeImage = (w, h) => ({
    isEmpty: () => false,
    getSize: () => ({ width: w, height: h }),
    resize: ({ width, height }) => makeFakeImage(width, height),
    toPNG: () => Buffer.from(`png:${w}x${h}`),
    toJPEG: () => Buffer.from(`jpeg:${w}x${h}`),
  });
  paneView.webContents.capturePage = async (rect) => {
    paneView.webContents.captured++;
    return makeFakeImage(rect?.width ?? 900, rect?.height ?? 700);
  };
  const origSendCmd = paneView.webContents.debugger.sendCommand.bind(paneView.webContents.debugger);
  paneView.webContents.debugger.sendCommand = async (method, params, sessionId) => {
    if (method === "Page.getLayoutMetrics") {
      return {
        cssVisualViewport: { pageX: 0, pageY: 0, clientWidth: 1280, clientHeight: 800, zoom: paneView.webContents.zoomFactor },
        visualViewport: { clientWidth: 1280 * paneView.webContents.zoomFactor, clientHeight: 800 * paneView.webContents.zoomFactor },
      };
    }
    if (method === "Runtime.evaluate") return { result: { value: paneView.webContents.zoomFactor } };
    return origSendCmd(method, params, sessionId);
  };
  const cdpShotsBefore = paneView.webContents.debugger.sent.filter((c) => c.method === "Page.captureScreenshot").length;
  send({ op: "cdp", browser: "bot:a", req: 90, tab: "p1", method: "Page.captureScreenshot", params: { format: "png", clip: { x: 0, y: 0, width: 100, height: 100, scale: 1 } } });
  await tick();
  await tick();
  assert.equal(last("answer")?.req, 90);
  assert.equal(paneView.webContents.captured, 1);
  assert.equal(paneView.webContents.debugger.sent.filter((c) => c.method === "Page.captureScreenshot").length, cdpShotsBefore);

  // Hiding with changed size on Windows hides BEFORE resizing (never flashes at the bottom-right corner).
  paneOps.length = 0;
  await panes.show({ botId: "a", threadId: null, bounds: null, visible: false });
  const hideIdx = paneOps.findIndex(([kind, val]) => kind === "visible" && val === false);
  const resizeIdx = paneOps.findIndex(([kind]) => kind === "bounds");
  assert.ok(hideIdx >= 0 && resizeIdx > hideIdx, `expected hide before resize on Windows, got ${JSON.stringify(paneOps)}`);

  // Hidden screenshot on Windows uses capturePage without making the hidden view visible.
  let showedDuringHiddenShot = false;
  paneView.setVisible = (v) => { if (v) showedDuringHiddenShot = true; origSetVisible(v); };
  send({ op: "cdp", browser: "bot:a", req: 91, tab: "p1", method: "Page.captureScreenshot", params: { format: "png" } });
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(last("answer")?.req, 91);
  assert.equal(showedDuringHiddenShot, false);
  assert.equal(paneView.visible, false);
});

test("re-applies desktop fit zoom unconditionally on navigation events and hidden-to-visible transitions on both macOS and Windows", async () => {
  for (const platform of ["darwin", "win32"]) {
    const { send, panes, posted, electron } = setup({ platform });
    send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "native" });
    await tick();
    send({ op: "create", browser: "bot:a", req: 1, url: "about:blank" });
    await tick();
    const [view] = electron.views;
    const zoomCalls = [];
    const boundsCalls = [];
    const origSetZoom = view.webContents.setZoomFactor.bind(view.webContents);
    const origSetBounds = view.setBounds.bind(view);
    view.webContents.setZoomFactor = (z) => { zoomCalls.push(z); origSetZoom(z); };
    view.setBounds = (b) => { boundsCalls.push({ ...b }); origSetBounds(b); };

    const bounds = { x: 900, y: 200, width: 340, height: 212 };
    const showing = panes.show({ botId: "a", threadId: null, bounds, visible: true });
    send({ op: "resolved", req: posted.find((m) => m.op === "which").req, browser: "bot:a" });
    await showing;

    const expectedZoom = Math.min(1, 340 / 1280, 212 / 800);
    assert.equal(view.webContents.zoomFactor, expectedZoom);

    // Even when getZoomFactor() still reports expectedZoom (as Electron 43 does across origins while HostZoomMap resets to 1.0),
    // did-navigate, dom-ready, and did-finish-load must unconditionally call setZoomFactor(expectedZoom).
    zoomCalls.length = 0;
    for (const event of ["did-navigate", "dom-ready", "did-finish-load"]) {
      view.webContents.emit(event);
    }
    assert.deepEqual(zoomCalls, [expectedZoom, expectedZoom, expectedZoom], `expected unconditional zoom re-apply on ${platform}`);

    // Temporary hide -> re-show with identical bounds must force-reapply zoom on both platforms (and bounds on macOS).
    await panes.show({ botId: "a", threadId: null, bounds, visible: false });
    assert.equal(view.visible, false);
    zoomCalls.length = 0;
    boundsCalls.length = 0;
    await panes.show({ botId: "a", threadId: null, bounds, visible: true });
    assert.equal(view.visible, true);
    assert.deepEqual(zoomCalls, [expectedZoom], `expected zoom re-apply on hidden->visible for ${platform}`);
    if (platform === "darwin") {
      assert.ok(boundsCalls.length >= 1, "expected setBounds re-apply on hidden->visible for darwin");
    }
  }
});

test("Windows Screen tab flushes hidden 1280x800 layout before metrics, screencast, and capture without flashing inside the app window", async () => {
  for (const requireOffWindowFlush of [false, true]) {
    const { send, panes, posted, electron } = setup({ platform: "win32" });
    send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "native" });
    await tick();
    send({ op: "create", browser: "bot:a", req: 1, url: "https://example.com" });
    await tick();
    const tabId = posted.find((m) => m.op === "created")?.tab;
    assert.ok(tabId, "expected created tab id");

    const [view] = electron.views;
    const shownBounds = [];
    let layoutSize = { width: 380, height: 238 };
    const origSetVisible = view.setVisible.bind(view);
    const origSetBounds = view.setBounds.bind(view);
    let trackingHide = false;
    view.setVisible = (v) => {
      origSetVisible(v);
      if (trackingHide && v) shownBounds.push({ ...view.bounds });
      if (!requireOffWindowFlush && trackingHide && v) assert.fail("should not show view when capturePage wake already commits resize");
    };
    view.setBounds = (b) => {
      origSetBounds(b);
      if (trackingHide && view.visible) shownBounds.push({ ...b });
    };
    view.webContents.capturePage = async () => {
      view.webContents.captured++;
      if (trackingHide && !requireOffWindowFlush && view.bounds?.width === 1280 && view.bounds?.height === 800) {
        layoutSize = { width: 1280, height: 800 };
      }
      if (trackingHide && requireOffWindowFlush && view.visible && view.bounds?.width === 1280 && view.bounds?.height === 800) {
        layoutSize = { width: 1280, height: 800 };
      }
      return {
        isEmpty: () => false,
        getSize: () => ({ ...layoutSize }),
        resize: ({ width, height }) => ({
          isEmpty: () => false,
          getSize: () => ({ width, height }),
          toPNG: () => Buffer.from(`${width}x${height}`),
          toJPEG: () => Buffer.from(`${width}x${height}`),
        }),
        toPNG: () => Buffer.from(`${layoutSize.width}x${layoutSize.height}`),
        toJPEG: () => Buffer.from(`${layoutSize.width}x${layoutSize.height}`),
      };
    };
    const origSendCommand = view.webContents.debugger.sendCommand.bind(view.webContents.debugger);
    view.webContents.debugger.sendCommand = async (method, params, sessionId) => {
      if (method === "Page.getLayoutMetrics") {
        return {
          cssVisualViewport: { clientWidth: layoutSize.width, clientHeight: layoutSize.height, zoom: 1, pageX: 0, pageY: 0 },
          visualViewport: { clientWidth: layoutSize.width },
        };
      }
      if (method === "Runtime.evaluate") return { result: { value: 1 } };
      return origSendCommand(method, params, sessionId);
    };

    const panelBounds = { x: 900, y: 200, width: 380, height: 238 };
    const showing = panes.show({ botId: "a", threadId: null, bounds: panelBounds, visible: true });
    send({ op: "resolved", req: posted.find((m) => m.op === "which").req, browser: "bot:a" });
    await showing;
    assert.equal(view.visible, true);
    assert.deepEqual(view.bounds, panelBounds);

    trackingHide = true;
    await panes.show({ botId: "a", threadId: null, bounds: null, visible: false });
    assert.equal(view.visible, false);

    // Passive Screen preview flow: startScreencast + getLayoutMetrics + captureScreenshot.
    send({ op: "cdp", browser: "bot:a", req: 10, tab: tabId, method: "Page.startScreencast", params: { format: "jpeg" } });
    send({ op: "cdp", browser: "bot:a", req: 11, tab: tabId, method: "Page.getLayoutMetrics", params: {} });
    await new Promise((r) => setTimeout(r, requireOffWindowFlush ? 260 : 60));

    const metricsAns = posted.findLast((m) => m.op === "answer" && m.req === 11);
    assert.equal(metricsAns?.result?.cssVisualViewport?.clientWidth, 1280, `requireOffWindowFlush=${requireOffWindowFlush}`);
    assert.equal(metricsAns?.result?.cssVisualViewport?.clientHeight, 800, `requireOffWindowFlush=${requireOffWindowFlush}`);

    send({ op: "cdp", browser: "bot:a", req: 12, tab: tabId, method: "Page.captureScreenshot", params: { format: "png" } });
    await new Promise((r) => setTimeout(r, 90));
    const shotAns = posted.findLast((m) => m.op === "answer" && m.req === 12);
    assert.equal(Buffer.from(shotAns?.result?.data ?? "", "base64").toString(), "1280x800");
    assert.equal(view.visible, false);
    assert.deepEqual(view.bounds, { x: 0, y: 0, width: 1280, height: 800 });
    for (const b of shownBounds) {
      assert.ok(b.x >= 1400 && b.y >= 900, `expected zero overlap with window [0..1400, 0..900], got ${JSON.stringify(b)}`);
    }
  }
});

test("macOS anti-flicker: uses capturePage for visible clipped screenshots, waits for zoom+bounds on show/hide, and drops transitional screencast frames", async () => {
  const { send, panes, posted, last, electron } = setup({ platform: "darwin" });
  send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "native" });
  await tick();
  send({ op: "create", browser: "bot:a", req: 1, url: "https://wx.mail.qq.com/home/in" });
  await tick();
  const [view] = electron.views;
  const panelBounds = { x: 960, y: 180, width: 420, height: 262 };
  const panelZoom = Math.min(1, panelBounds.width / 1280, panelBounds.height / 800);

  // Track simulated renderer layout metrics: lags behind setBounds/setZoomFactor until invalidated.
  let layout = { cssWidth: 1280, cssHeight: 800, zoom: 1 };
  let pendingLayout = null;
  let metricsCalls = 0;
  let rafCalls = 0;
  const origSetBounds = view.setBounds.bind(view);
  const origSetZoom = view.webContents.setZoomFactor.bind(view.webContents);
  const visibleBoundsOverPanel = [];
  view.setBounds = (b) => {
    origSetBounds(b);
    if (view.visible && b.x === panelBounds.x && b.y === panelBounds.y) {
      visibleBoundsOverPanel.push({ ...layout });
    }
    if (view.visible) {
      pendingLayout = { cssWidth: Math.round(b.width / view.webContents.zoomFactor), cssHeight: Math.round(b.height / view.webContents.zoomFactor), zoom: view.webContents.zoomFactor };
    }
  };
  view.webContents.setZoomFactor = (z) => {
    origSetZoom(z);
    if (view.visible && view.bounds) {
      pendingLayout = { cssWidth: Math.round(view.bounds.width / z), cssHeight: Math.round(view.bounds.height / z), zoom: z };
    }
  };
  view.webContents.invalidate = () => {
    if (pendingLayout) {
      layout = pendingLayout;
      pendingLayout = null;
    }
  };
  const makeFakeImage = (w, h) => ({
    isEmpty: () => false,
    getSize: () => ({ width: w, height: h }),
    resize: ({ width, height }) => makeFakeImage(width, height),
    toPNG: () => Buffer.from(`png:${w}x${h}`),
    toJPEG: () => Buffer.from(`jpeg:${w}x${h}`),
  });
  view.webContents.capturePage = async (rect) => {
    view.webContents.captured++;
    return makeFakeImage(rect?.width ?? Math.round(layout.cssWidth * layout.zoom), rect?.height ?? Math.round(layout.cssHeight * layout.zoom));
  };
  const origSendCmd = view.webContents.debugger.sendCommand.bind(view.webContents.debugger);
  view.webContents.debugger.sendCommand = async (method, params, sessionId) => {
    if (method === "Page.getLayoutMetrics") {
      metricsCalls += 1;
      return {
        cssVisualViewport: { pageX: 0, pageY: 0, clientWidth: layout.cssWidth, clientHeight: layout.cssHeight, zoom: layout.zoom },
        visualViewport: { clientWidth: layout.cssWidth * layout.zoom, clientHeight: layout.cssHeight * layout.zoom },
      };
    }
    if (method === "Runtime.evaluate") {
      if (String(params?.expression ?? "").includes("requestAnimationFrame")) {
        rafCalls += 1;
        return { result: { value: 1 } };
      }
      return { result: { value: layout.zoom } };
    }
    return origSendCmd(method, params, sessionId);
  };

  // Show on macOS: must NOT land over panelBounds while renderer is still at 1280x800 @ zoom=1!
  const showing = panes.show({ botId: "a", threadId: null, bounds: panelBounds, visible: true });
  send({ op: "resolved", req: posted.find((m) => m.op === "which").req, browser: "bot:a" });
  await showing;
  assert.equal(view.visible, true);
  assert.deepEqual(view.bounds, panelBounds);
  assert.ok(metricsCalls >= 2, `expected primeShow to wait past stale zoom=1 metrics, got ${metricsCalls}`);
  assert.ok(rafCalls >= 1, "expected primeShow to wait for compositor frame commit before landing");
  assert.equal(visibleBoundsOverPanel.length, 1);
  assert.ok(Math.abs(visibleBoundsOverPanel[0].zoom - panelZoom) < 0.001, `pane landed over panel at wrong zoom: ${JSON.stringify(visibleBoundsOverPanel[0])}`);

  // Visible clipped screenshot on macOS must use capturePage readback instead of CDP Page.captureScreenshot (no zoom flash).
  const cdpShotsBefore = view.webContents.debugger.sent.filter((c) => c.method === "Page.captureScreenshot").length;
  const capturedBefore = view.webContents.captured;
  send({
    op: "cdp",
    browser: "bot:a",
    req: 95,
    tab: "p1",
    method: "Page.captureScreenshot",
    params: { format: "jpeg", quality: 92, clip: { x: 0, y: 0, width: panelBounds.width, height: panelBounds.height, scale: 1 / panelZoom } },
  });
  await tick();
  await tick();
  assert.equal(last("answer")?.req, 95);
  assert.equal(view.webContents.captured, capturedBefore + 1);
  assert.equal(view.webContents.debugger.sent.filter((c) => c.method === "Page.captureScreenshot").length, cdpShotsBefore);

  // Hiding on macOS (Browser -> Screen): parks at 1px corner, drops/acks transitional screencast frames, settles 1280x800 @ zoom=1 before hiding, and holds captureScreenshot until settled.
  layout = { cssWidth: 420, cssHeight: 262, zoom: 1 }; // Simulate zoomed-in mid-transition state before invalidate!
  const hiding = panes.show({ botId: "a", threadId: null, bounds: null, visible: false });
  // Emit a stale 420x262 screencast frame mid-transition: it must be acked and NOT forwarded to viewers.
  const eventsBefore = posted.filter((m) => m.op === "event" && m.method === "Page.screencastFrame").length;
  view.webContents.debugger.emit("message", {}, "Page.screencastFrame", {
    sessionId: 77,
    data: "stale",
    metadata: { deviceWidth: 420, deviceHeight: 262, offsetTop: 0, pageScaleFactor: 1, scrollOffsetX: 0, scrollOffsetY: 0 },
  });
  // Request layout metrics mid-hide: must wait until primeHide finishes settling 1280x800 @ zoom=1.
  send({ op: "cdp", browser: "bot:a", req: 96, tab: "p1", method: "Page.getLayoutMetrics", params: {} });
  await hiding;
  await tick();
  assert.equal(view.visible, false);
  assert.deepEqual(view.bounds, { x: 0, y: 0, width: 1280, height: 800 });
  assert.equal(posted.filter((m) => m.op === "event" && m.method === "Page.screencastFrame").length, eventsBefore);
  assert.ok(view.webContents.debugger.sent.some((c) => c.method === "Page.screencastFrameAck" && c.params?.sessionId === 77));
  const settledMetrics = posted.findLast((m) => m.op === "answer" && m.req === 96)?.result?.cssVisualViewport;
  assert.equal(settledMetrics?.clientWidth, 1280);
  assert.equal(settledMetrics?.clientHeight, 800);
  assert.equal(settledMetrics?.zoom, 1);

  // Even after hiding finishes, any stray stale 420x262 screencast frame while hidden target is 1280x800 @ zoom=1 is dropped and acked.
  view.webContents.debugger.emit("message", {}, "Page.screencastFrame", {
    sessionId: 78,
    data: "stale2",
    metadata: { deviceWidth: 420, deviceHeight: 262, offsetTop: 0, pageScaleFactor: 1, scrollOffsetX: 0, scrollOffsetY: 0 },
  });
  assert.equal(posted.filter((m) => m.op === "event" && m.method === "Page.screencastFrame").length, eventsBefore);
  assert.ok(view.webContents.debugger.sent.some((c) => c.method === "Page.screencastFrameAck" && c.params?.sessionId === 78));
});

test("Windows primeShow stages strictly off-window until zoom+bounds settle, handles zoom-only hide, and drops transitional frames during hidden flush", async () => {
  const { send, panes, posted, electron } = setup({ platform: "win32" });
  send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "native" });
  await tick();
  send({ op: "create", browser: "bot:a", req: 1, url: "https://mail.qq.com/" });
  await tick();
  const [view] = electron.views;
  const panelBounds = { x: 960, y: 180, width: 420, height: 262 };
  const panelZoom = Math.min(1, panelBounds.width / 1280, panelBounds.height / 800);

  let layout = { cssWidth: 1280, cssHeight: 800, zoom: 1 };
  let pendingLayout = null;
  let metricsCalls = 0;
  let rafCalls = 0;
  const visibleStageBounds = [];
  const visibleBoundsOverPanel = [];
  const ops = [];
  const origSetBounds = view.setBounds.bind(view);
  const origSetVisible = view.setVisible.bind(view);
  const origSetZoom = view.webContents.setZoomFactor.bind(view.webContents);

  view.setVisible = (v) => {
    ops.push(["visible", v]);
    origSetVisible(v);
    if (v && view.bounds && !(view.bounds.x === panelBounds.x && view.bounds.y === panelBounds.y)) {
      visibleStageBounds.push({ ...view.bounds });
    }
  };
  view.setBounds = (b) => {
    ops.push(["bounds", { ...b }]);
    origSetBounds(b);
    if (view.visible) {
      if (b.x === panelBounds.x && b.y === panelBounds.y) {
        visibleBoundsOverPanel.push({ ...layout });
      } else {
        visibleStageBounds.push({ ...b });
      }
      pendingLayout = { cssWidth: Math.round(b.width / view.webContents.zoomFactor), cssHeight: Math.round(b.height / view.webContents.zoomFactor), zoom: view.webContents.zoomFactor };
    }
  };
  view.webContents.setZoomFactor = (z) => {
    ops.push(["zoom", z]);
    origSetZoom(z);
    if (view.visible && view.bounds) {
      pendingLayout = { cssWidth: Math.round(view.bounds.width / z), cssHeight: Math.round(view.bounds.height / z), zoom: z };
    }
  };
  view.webContents.invalidate = () => {
    if (pendingLayout) {
      layout = pendingLayout;
      pendingLayout = null;
    }
  };
  view.webContents.capturePage = async () => {
    view.webContents.captured++;
    return {
      isEmpty: () => false,
      getSize: () => ({ width: Math.round(layout.cssWidth * layout.zoom), height: Math.round(layout.cssHeight * layout.zoom) }),
      resize: ({ width, height }) => ({
        isEmpty: () => false,
        getSize: () => ({ width, height }),
        toPNG: () => Buffer.from(`${width}x${height}`),
        toJPEG: () => Buffer.from(`${width}x${height}`),
      }),
      toPNG: () => Buffer.from(`${layout.cssWidth}x${layout.cssHeight}`),
      toJPEG: () => Buffer.from(`${layout.cssWidth}x${layout.cssHeight}`),
    };
  };
  const origSendCmd = view.webContents.debugger.sendCommand.bind(view.webContents.debugger);
  view.webContents.debugger.sendCommand = async (method, params, sessionId) => {
    if (method === "Page.getLayoutMetrics") {
      metricsCalls += 1;
      return {
        cssVisualViewport: { pageX: 0, pageY: 0, clientWidth: layout.cssWidth, clientHeight: layout.cssHeight, zoom: layout.zoom },
        visualViewport: { clientWidth: layout.cssWidth * layout.zoom, clientHeight: layout.cssHeight * layout.zoom },
      };
    }
    if (method === "Runtime.evaluate") {
      if (String(params?.expression ?? "").includes("requestAnimationFrame")) {
        rafCalls += 1;
        return { result: { value: 1 } };
      }
      return { result: { value: layout.zoom } };
    }
    return origSendCmd(method, params, sessionId);
  };

  // 1. primeShow on Windows stages strictly off-window (0px overlap) and lands on panelBounds only after zoom+rAF settle.
  const showing = panes.show({ botId: "a", threadId: null, bounds: panelBounds, visible: true });
  send({ op: "resolved", req: posted.find((m) => m.op === "which").req, browser: "bot:a" });
  await tick();
  const eventsBefore = posted.filter((m) => m.op === "event" && m.method === "Page.screencastFrame").length;
  view.webContents.debugger.emit("message", {}, "Page.screencastFrame", {
    sessionId: 81,
    data: "priming-frame",
    metadata: { deviceWidth: 1280, deviceHeight: 800, offsetTop: 0, pageScaleFactor: 1, scrollOffsetX: 0, scrollOffsetY: 0 },
  });
  await showing;
  assert.equal(view.visible, true);
  assert.deepEqual(view.bounds, panelBounds);
  assert.ok(metricsCalls >= 2, `expected Windows primeShow to wait past stale zoom=1 metrics, got ${metricsCalls}`);
  assert.ok(rafCalls >= 1, "expected Windows primeShow to wait for compositor frame commit");
  assert.equal(visibleBoundsOverPanel.length, 1);
  assert.ok(Math.abs(visibleBoundsOverPanel[0].zoom - panelZoom) < 0.001, `Windows pane landed at wrong zoom: ${JSON.stringify(visibleBoundsOverPanel[0])}`);
  assert.ok(visibleStageBounds.length >= 1, "expected off-window staging bounds on Windows");
  for (const b of visibleStageBounds) {
    assert.ok(b.x >= 1400 && b.y >= 900, `expected zero overlap with 1400x900 window during Windows primeShow, got ${JSON.stringify(b)}`);
  }
  assert.equal(posted.filter((m) => m.op === "event" && m.method === "Page.screencastFrame").length, eventsBefore);
  assert.ok(view.webContents.debugger.sent.some((c) => c.method === "Page.screencastFrameAck" && c.params?.sessionId === 81));

  // 2. Switching Browser -> Screen on Windows hides first, then hidden flush settles 1280x800 @ zoom=1 off-window, drops transitional frames, and commits rAF.
  visibleStageBounds.length = 0;
  const rafBeforeFlush = rafCalls;
  await panes.show({ botId: "a", threadId: null, bounds: null, visible: false });
  assert.equal(view.visible, false);
  // Simulate Aura holding the old zoomed layout while hidden until the off-window visible flush runs.
  layout = { cssWidth: 420, cssHeight: 262, zoom: 1 };
  send({ op: "cdp", browser: "bot:a", req: 101, tab: "p1", method: "Page.getLayoutMetrics", params: {} });
  await tick();
  view.webContents.debugger.emit("message", {}, "Page.screencastFrame", {
    sessionId: 82,
    data: "flush-frame",
    metadata: { deviceWidth: 420, deviceHeight: 262, offsetTop: 0, pageScaleFactor: 1, scrollOffsetX: 0, scrollOffsetY: 0 },
  });
  await new Promise((r) => setTimeout(r, 260));
  const flushedMetrics = posted.findLast((m) => m.op === "answer" && m.req === 101)?.result?.cssVisualViewport;
  assert.equal(flushedMetrics?.clientWidth, 1280);
  assert.equal(flushedMetrics?.clientHeight, 800);
  assert.equal(flushedMetrics?.zoom, 1);
  assert.ok(rafCalls > rafBeforeFlush, "expected Windows hidden flush to commit compositor frame before returning");
  assert.equal(posted.filter((m) => m.op === "event" && m.method === "Page.screencastFrame").length, eventsBefore);
  assert.ok(view.webContents.debugger.sent.some((c) => c.method === "Page.screencastFrameAck" && c.params?.sessionId === 82));
  for (const b of visibleStageBounds) {
    assert.ok(b.x >= 1400 && b.y >= 900, `expected zero overlap with 1400x900 window during Windows hidden flush, got ${JSON.stringify(b)}`);
  }

  // 3. Zoom-only hide on Windows (same 1280x800 size, custom zoom 1.5 -> 1) hides BEFORE re-zooming and marks boundsDirty.
  const fullBounds = { x: 0, y: 0, width: 1280, height: 800 };
  await panes.show({ botId: "a", threadId: null, bounds: fullBounds, visible: true, zoom: 1.5 });
  assert.equal(view.webContents.zoomFactor, 1.5);
  ops.length = 0;
  await panes.show({ botId: "a", threadId: null, bounds: null, visible: false });
  const hideIdx = ops.findIndex(([kind, val]) => kind === "visible" && val === false);
  const rezoomIdx = ops.findIndex(([kind, val]) => kind === "zoom" && val === 1);
  assert.ok(hideIdx >= 0 && rezoomIdx > hideIdx, `expected hide before re-zoom on zoom-only hide, got ${JSON.stringify(ops)}`);
  send({ op: "cdp", browser: "bot:a", req: 102, tab: "p1", method: "Page.getLayoutMetrics", params: {} });
  await new Promise((r) => setTimeout(r, 260));
  const postZoomHideMetrics = posted.findLast((m) => m.op === "answer" && m.req === 102)?.result?.cssVisualViewport;
  assert.equal(postZoomHideMetrics?.clientWidth, 1280);
  assert.equal(postZoomHideMetrics?.clientHeight, 800);
  assert.equal(postZoomHideMetrics?.zoom, 1);
});

test("primeShow waits through a slow heavy-SPA Page.getLayoutMetrics response (>80ms) and hidden navigation marks boundsDirty", async () => {
  for (const platform of ["darwin", "win32"]) {
    const { send, panes, posted, electron } = setup({ platform });
    send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "native" });
    await tick();
    send({ op: "create", browser: "bot:a", req: 1, url: "https://v.qq.com/biu/u/history/" });
    await tick();
    const [view] = electron.views;
    const panelBounds = { x: 960, y: 180, width: 420, height: 262 };
    const panelZoom = Math.min(1, panelBounds.width / 1280, panelBounds.height / 800);

    let metricsDelayMs = 110;
    let rafCompleted = false;
    let landedAfterRaf = false;
    let layout = { cssWidth: 1280, cssHeight: 800, zoom: 1 };
    const origSetBounds = view.setBounds.bind(view);
    view.setBounds = (b) => {
      origSetBounds(b);
      if (view.visible && b.x === panelBounds.x && b.y === panelBounds.y) {
        landedAfterRaf = rafCompleted;
      }
      if (view.visible) {
        layout = { cssWidth: Math.round(b.width / view.webContents.zoomFactor), cssHeight: Math.round(b.height / view.webContents.zoomFactor), zoom: view.webContents.zoomFactor };
      }
    };
    const origSendCmd = view.webContents.debugger.sendCommand.bind(view.webContents.debugger);
    view.webContents.debugger.sendCommand = async (method, params, sessionId) => {
      if (method === "Page.getLayoutMetrics") {
        if (metricsDelayMs > 0) await new Promise((r) => setTimeout(r, metricsDelayMs));
        return {
          cssVisualViewport: { pageX: 0, pageY: 0, clientWidth: layout.cssWidth, clientHeight: layout.cssHeight, zoom: layout.zoom },
          visualViewport: { clientWidth: layout.cssWidth * layout.zoom, clientHeight: layout.cssHeight * layout.zoom },
        };
      }
      if (method === "Runtime.evaluate" && String(params?.expression ?? "").includes("requestAnimationFrame")) {
        await new Promise((r) => setTimeout(r, 70));
        rafCompleted = true;
        return { result: { value: 1 } };
      }
      return origSendCmd(method, params, sessionId);
    };

    const showing = panes.show({ botId: "a", threadId: null, bounds: panelBounds, visible: true });
    send({ op: "resolved", req: posted.find((m) => m.op === "which").req, browser: "bot:a" });
    await showing;
    assert.equal(landedAfterRaf, true, `expected ${platform} primeShow to wait through 110ms metrics and 70ms rAF before landing`);
    assert.ok(Math.abs(layout.zoom - panelZoom) < 0.001);

    // Hide cleanly, then simulate a hidden cross-origin navigation inheriting stale 420x262 @ zoom=1 bounds.
    metricsDelayMs = 0;
    await panes.show({ botId: "a", threadId: null, bounds: null, visible: false });
    layout = { cssWidth: 420, cssHeight: 262, zoom: 1 };
    view.webContents.emit("did-navigate");
    send({ op: "cdp", browser: "bot:a", req: 201, tab: "p1", method: "Page.getLayoutMetrics", params: {} });
    await new Promise((r) => setTimeout(r, 260));
    const afterNav = posted.findLast((m) => m.op === "answer" && m.req === 201)?.result?.cssVisualViewport;
    assert.equal(afterNav?.clientWidth, 1280, `expected ${platform} hidden did-navigate to flush 1280x800`);
    assert.equal(afterNav?.clientHeight, 800, `expected ${platform} hidden did-navigate to flush 1280x800`);
    assert.equal(afterNav?.zoom, 1);
  }
});

test("show({ visible: false, captureSnapshot: true }) returns a JPEG data URL captured before hiding without changing default return shape", async () => {
  const { send, panes, posted, electron } = setup({ platform: "darwin" });
  send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "native" });
  await tick();
  send({ op: "create", browser: "bot:a", req: 1, url: "https://v.qq.com/" });
  await tick();
  const [view] = electron.views;
  let capturedWhileVisible = false;
  view.webContents.capturePage = async () => {
    capturedWhileVisible = view.visible === true;
    return {
      isEmpty: () => false,
      toJPEG: () => Buffer.from("fake-jpeg"),
    };
  };

  const showing = panes.show({ botId: "a", threadId: null, bounds: { x: 800, y: 120, width: 420, height: 262 }, visible: true });
  send({ op: "resolved", req: posted.find((m) => m.op === "which").req, browser: "bot:a" });
  await showing;

  const hidden = await panes.show({ botId: "a", threadId: null, bounds: null, visible: false, captureSnapshot: true });
  assert.equal(capturedWhileVisible, true);
  assert.equal(hidden.shown, false);
  assert.equal(hidden.snapshot, `data:image/jpeg;base64,${Buffer.from("fake-jpeg").toString("base64")}`);

  // Calling hide again without captureSnapshot keeps the exact { shown: false } return object.
  assert.deepEqual(await panes.show({ botId: "a", threadId: null, bounds: null, visible: false }), { shown: false });
});

test("view-only pane keeps full-bounds input shield, blocks keyboard/input pings, blurs focus on lock, and unlocks only when interactive:true on macOS and Windows", async () => {
  for (const platform of ["darwin", "win32"]) {
    const overlayViews = [];
    const overlay = createBrowserPaneOverlay({
      createView: (options) => {
        const contents = Object.assign(new EventEmitter(), {
          sent: [],
          destroyed: false,
          isDestroyed() { return this.destroyed; },
          close() { this.destroyed = true; },
          loadURL() { return Promise.resolve(); },
          send(channel, payload) { this.sent.push({ channel, payload }); },
        });
        const view = {
          options,
          webContents: contents,
          bounds: null,
          visible: null,
          radius: null,
          setBackgroundColor() {},
          setBounds(b) { this.bounds = { ...b }; },
          setVisible(v) { this.visible = v; },
          setBorderRadius(r) { this.radius = r; },
        };
        overlayViews.push(view);
        return view;
      },
      preload: "/tmp/preload.cjs",
      url: () => "http://127.0.0.1:4100/browser-overlay",
    });

    const { send, panes, posted, electron } = setup({ platform, overlay });
    Object.defineProperty(electron.window.contentView, "children", { get: () => electron.window.children });
    let hostFocusCalls = 0;
    electron.window.webContents.isDestroyed = () => false;
    electron.window.webContents.focus = () => { hostFocusCalls += 1; };

    // Pre-warming creates and loads the overlay detached before the first pane show.
    overlay.warm();
    assert.equal(overlayViews.length, 1);
    assert.equal(overlayViews[0].visible, false);
    overlayViews[0].webContents.emit("did-finish-load");

    // Context menu on the overlay is always prevented.
    let overlayCtxPrevented = false;
    overlayViews[0].webContents.emit("context-menu", { preventDefault() { overlayCtxPrevented = true; } });
    assert.equal(overlayCtxPrevented, true);

    send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "native" });
    await tick();
    send({ op: "create", browser: "bot:a", req: 1, url: "https://wx.mail.qq.com/" });
    await tick();
    const [paneView] = electron.views;
    let paneFocused = false;
    paneView.webContents.isFocused = () => paneFocused;

    const panelBounds = { x: 300, y: 120, width: 900, height: 700 };

    // 1. Compact idle view-only (no particles, no banner, interactive: false): full-bounds shield stays topmost and visible.
    const showing = panes.show({
      botId: "a",
      threadId: null,
      bounds: panelBounds,
      visible: true,
      borderRadius: 10,
      interactive: false,
      overlay: { active: true, blockInput: true, showParticles: false, showBanner: false, variant: "ai", title: "Bot", subtitle: "", stopLabel: "Take", stopDisabled: false },
    });
    send({ op: "resolved", req: posted.find((m) => m.op === "which").req, browser: "bot:a" });
    await showing;

    assert.equal(overlayViews[0].visible, true);
    assert.deepEqual(overlayViews[0].bounds, panelBounds);
    assert.equal(overlayViews[0].radius, 10);
    assert.equal(electron.window.children.at(-1), overlayViews[0]);

    // Clicking on the blocking overlay returns keyboard focus to the host window so Escape/shortcuts keep working.
    hostFocusCalls = 0;
    overlayViews[0].webContents.emit("input-event", {}, { type: "mouseUp" });
    await tick();
    assert.equal(hostFocusCalls, 1);

    // User keyboard input on the locked pane is prevented by before-input-event, and stray input-event emits no server ping.
    let keyPrevented = false;
    paneView.webContents.emit("before-input-event", { preventDefault() { keyPrevented = true; } }, { type: "keyDown", key: "a" });
    assert.equal(keyPrevented, true);
    const pingsBefore = posted.filter((m) => m.op === "input").length;
    paneView.webContents.emit("input-event", {}, { type: "mouseDown" });
    assert.equal(posted.filter((m) => m.op === "input").length, pingsBefore);

    // 2. Expanded idle view-only (showBanner: true, showParticles: false, blockInput: true): MUST remain full bounds, never pillOnly!
    await panes.show({
      botId: "a",
      threadId: null,
      bounds: panelBounds,
      visible: true,
      borderRadius: 0,
      interactive: false,
      overlay: { active: true, blockInput: true, showParticles: false, showBanner: true, variant: "ai", title: "Bot", subtitle: "", stopLabel: "Take", stopDisabled: false },
    });
    assert.equal(overlayViews[0].visible, true);
    assert.deepEqual(overlayViews[0].bounds, panelBounds);

    // 3. Expanded interactive (after Take control): shrinks to pillOnly bounds and allows pane keyboard input + pings.
    await panes.show({
      botId: "a",
      threadId: null,
      bounds: panelBounds,
      visible: true,
      borderRadius: 0,
      interactive: true,
      overlay: { active: true, blockInput: false, showParticles: false, showBanner: true, variant: "user", title: "You", subtitle: "", stopLabel: "Hand back", stopDisabled: false },
    });
    assert.equal(overlayViews[0].visible, true);
    assert.deepEqual(overlayViews[0].bounds, pillOverlayBounds(panelBounds));

    keyPrevented = false;
    paneView.webContents.emit("before-input-event", { preventDefault() { keyPrevented = true; } }, { type: "keyDown", key: "a" });
    assert.equal(keyPrevented, false);
    paneView.webContents.emit("input-event", {}, { type: "mouseDown" });
    assert.equal(posted.filter((m) => m.op === "input").length, pingsBefore + 1);

    // 4. Compact interactive: detaches overlay completely.
    await panes.show({
      botId: "a",
      threadId: null,
      bounds: panelBounds,
      visible: true,
      borderRadius: 10,
      interactive: true,
      overlay: null,
    });
    assert.equal(overlayViews[0].visible, false);
    assert.equal(electron.window.children.includes(overlayViews[0]), false);

    // 5. Handing back (interactive: false even with overlay: null) immediately blurs focused pane and re-attaches full-bounds shield.
    paneFocused = true;
    hostFocusCalls = 0;
    await panes.show({
      botId: "a",
      threadId: null,
      bounds: panelBounds,
      visible: true,
      borderRadius: 10,
      interactive: false,
      overlay: null,
    });
    assert.equal(hostFocusCalls, 1, `expected focused pane to blur back to host window on ${platform}`);
    assert.equal(overlayViews[0].visible, true);
    assert.deepEqual(overlayViews[0].bounds, panelBounds);
    assert.equal(electron.window.children.at(-1), overlayViews[0]);

    keyPrevented = false;
    paneView.webContents.emit("before-input-event", { preventDefault() { keyPrevented = true; } }, { type: "keyDown", key: "b" });
    assert.equal(keyPrevented, true);
  }
});

test("show({ visible: false, captureSnapshot: true }) gates concurrent Screen metrics/captures until primeHide settles 1280x800 @ 1x", async () => {
  const { send, panes, posted, electron } = setup({ platform: "darwin" });
  send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "native" });
  await tick();
  send({ op: "create", browser: "bot:a", req: 1, url: "https://wx.mail.qq.com/" });
  await tick();
  const [view] = electron.views;

  let resolveSnapshotCapture;
  let holdSnapshotCapture = false;
  view.webContents.capturePage = () => {
    if (holdSnapshotCapture) {
      holdSnapshotCapture = false;
      return new Promise((resolve) => {
        resolveSnapshotCapture = () => resolve({ isEmpty: () => false, toJPEG: () => Buffer.from("snap") });
      });
    }
    return Promise.resolve({ isEmpty: () => false, toJPEG: () => Buffer.from("settled") });
  };
  const origSendCmd = view.webContents.debugger.sendCommand.bind(view.webContents.debugger);
  view.webContents.debugger.sendCommand = async (method, params, sessionId) => {
    if (method === "Page.getLayoutMetrics") {
      const w = view.bounds?.width ?? 1280;
      const h = view.bounds?.height ?? 800;
      const z = view.webContents.zoomFactor || 1;
      return {
        cssVisualViewport: { pageX: 0, pageY: 0, clientWidth: w / z, clientHeight: h / z, zoom: z },
        visualViewport: { clientWidth: w * 2, clientHeight: h * 2 },
      };
    }
    if (method === "Runtime.evaluate") return { result: { value: 1 } };
    return origSendCmd(method, params, sessionId);
  };

  const panelBounds = { x: 800, y: 120, width: 369, height: 229 };
  const showing = panes.show({ botId: "a", threadId: null, bounds: panelBounds, visible: true });
  send({ op: "resolved", req: posted.find((m) => m.op === "which").req, browser: "bot:a" });
  await showing;

  // Start hiding with captureSnapshot: true while Screen immediately asks for metrics and a screenshot.
  holdSnapshotCapture = true;
  const hiding = panes.show({ botId: "a", threadId: null, bounds: null, visible: false, captureSnapshot: true });
  await tick();
  send({ op: "cdp", browser: "bot:a", req: 501, tab: "p1", method: "Page.getLayoutMetrics", params: {} });
  await tick();
  // Must NOT answer with the panel's 0.288 zoom while captureSnapshot + primeHide are in flight.
  assert.equal(posted.some((m) => m.op === "answer" && m.req === 501), false);

  resolveSnapshotCapture();
  await hiding;
  await tick();
  await tick();
  const metricsAnswer = posted.find((m) => m.op === "answer" && m.req === 501);
  assert.ok(metricsAnswer, "expected metrics to resolve once primeHide settled");
  assert.equal(metricsAnswer.result.cssVisualViewport.clientWidth, 1280);
  assert.equal(metricsAnswer.result.cssVisualViewport.clientHeight, 800);
  assert.equal(metricsAnswer.result.cssVisualViewport.zoom, 1);
});

test("serializes concurrent Page.captureScreenshot calls per tab, uses capturePage for hidden macOS clips, self-heals DeviceMetricsOverride, and scales bounds by app zoom", async () => {
  for (const platform of ["darwin", "win32"]) {
    const { send, panes, posted, electron } = setup({ platform });
    send({ op: "open", browser: "bot:a", partition: PARTITION, egress: 41000, downloads: DOWNLOADS, identity: "native" });
    await tick();
    send({ op: "create", browser: "bot:a", req: 1, url: "https://github.com/login" });
    await tick();
    const [view] = electron.views;

    let activeCaptures = 0;
    let maxActiveCaptures = 0;
    let dmoLeaked = true;
    let clearDmoCalls = 0;
    const origSendCmd = view.webContents.debugger.sendCommand.bind(view.webContents.debugger);
    view.webContents.capturePage = async () => {
      activeCaptures += 1;
      maxActiveCaptures = Math.max(maxActiveCaptures, activeCaptures);
      await new Promise((r) => setTimeout(r, 20));
      activeCaptures -= 1;
      view.webContents.captured += 1;
      return {
        isEmpty: () => false,
        getSize: () => ({ width: 2560, height: 1600 }),
        resize: ({ width, height }) => ({
          isEmpty: () => false,
          getSize: () => ({ width, height }),
          toPNG: () => Buffer.from(`${width}x${height}`),
          toJPEG: () => Buffer.from(`${width}x${height}`),
        }),
        toPNG: () => Buffer.from("2560x1600"),
        toJPEG: () => Buffer.from("2560x1600"),
      };
    };
    view.webContents.debugger.sendCommand = async (method, params, sessionId) => {
      if (method === "Emulation.clearDeviceMetricsOverride") {
        clearDmoCalls += 1;
        dmoLeaked = false;
        return {};
      }
      if (method === "Page.getLayoutMetrics") {
        const w = dmoLeaked ? 1280 : (view.bounds?.width ?? 1280);
        const h = dmoLeaked ? 800 : (view.bounds?.height ?? 800);
        const z = view.webContents.zoomFactor || 1;
        return {
          cssVisualViewport: { pageX: 0, pageY: 0, clientWidth: w / z, clientHeight: h / z, zoom: z },
          visualViewport: { clientWidth: w * 2, clientHeight: h * 2 },
        };
      }
      if (method === "Runtime.evaluate") {
        return { result: { value: String(params?.expression ?? "").includes("devicePixelRatio") ? 2 * (view.webContents.zoomFactor || 1) : 1 } };
      }
      if (method === "Page.captureScreenshot") {
        activeCaptures += 1;
        maxActiveCaptures = Math.max(maxActiveCaptures, activeCaptures);
        await new Promise((r) => setTimeout(r, 20));
        activeCaptures -= 1;
        return { data: Buffer.from("cdp-shot").toString("base64") };
      }
      return origSendCmd(method, params, sessionId);
    };

    // 1. Concurrent clipped bot screenshot + unclipped Screen still on hidden pane MUST serialize strictly (maxActiveCaptures === 1).
    const cdpShotsBefore = view.webContents.debugger.sent.filter((c) => c.method === "Page.captureScreenshot").length;
    send({ op: "cdp", browser: "bot:a", req: 601, tab: "p1", method: "Page.captureScreenshot", params: { format: "png", clip: { x: 0, y: 0, width: 1280, height: 800, scale: 0.5 } } });
    send({ op: "cdp", browser: "bot:a", req: 602, tab: "p1", method: "Page.captureScreenshot", params: { format: "jpeg", quality: 95 } });
    for (let i = 0; i < 40 && !(posted.some((m) => m.op === "answer" && m.req === 601) && posted.some((m) => m.op === "answer" && m.req === 602)); i += 1) {
      await new Promise((r) => setTimeout(r, 20));
    }
    const ans601 = posted.find((m) => m.op === "answer" && m.req === 601);
    const ans602 = posted.find((m) => m.op === "answer" && m.req === 602);
    assert.ok(ans601 && !ans601.error, `expected req 601 to succeed on ${platform}: ${JSON.stringify(ans601)}`);
    assert.ok(ans602 && !ans602.error, `expected req 602 to succeed on ${platform}: ${JSON.stringify(ans602)}`);
    assert.equal(maxActiveCaptures, 1, `expected strictly serialized captures on ${platform}, got ${maxActiveCaptures}`);
    if (platform === "darwin") {
      // Hidden macOS clipped screenshot used capturePage readback instead of CDP clip override.
      assert.equal(Buffer.from(ans601.result.data, "base64").toString(), "1280x800");
      assert.equal(view.webContents.debugger.sent.filter((c) => c.method === "Page.captureScreenshot").length, cdpShotsBefore);
    }

    // 2. Switching to Browser tab while a DeviceMetricsOverride was leaked heals via Emulation.clearDeviceMetricsOverride and scales bounds by appZoom.
    dmoLeaked = true;
    clearDmoCalls = 0;
    view.setBorderRadius = (r) => { view.borderRadius = r; };
    electron.window.webContents.getZoomFactor = () => 1.25;
    const showing = panes.show({ botId: "a", threadId: null, bounds: { x: 400, y: 100, width: 320, height: 200 }, visible: true, borderRadius: 8 });
    send({ op: "resolved", req: posted.find((m) => m.op === "which").req, browser: "bot:a" });
    await showing;
    assert.ok(clearDmoCalls >= 1, `expected settleViewport to clear leaked DeviceMetricsOverride on ${platform}`);
    assert.deepEqual(view.bounds, { x: 500, y: 125, width: 400, height: 250 });
    assert.equal(view.borderRadius, 10);

    // 3. Even while zoomed (< 1), size-mismatched screencast frames (e.g. stale 1280x800) are dropped and acked.
    const scEventsBefore = posted.filter((m) => m.op === "event" && m.method === "Page.screencastFrame").length;
    view.webContents.debugger.emit("message", {}, "Page.screencastFrame", {
      sessionId: 91,
      data: "stale-1280",
      metadata: { deviceWidth: 1280, deviceHeight: 800, offsetTop: 0, pageScaleFactor: 1, scrollOffsetX: 0, scrollOffsetY: 0 },
    });
    assert.equal(posted.filter((m) => m.op === "event" && m.method === "Page.screencastFrame").length, scEventsBefore);
    assert.ok(view.webContents.debugger.sent.some((c) => c.method === "Page.screencastFrameAck" && c.params?.sessionId === 91));
  }
});

test("macOS fullscreen opens person-triggered sign-in popups as in-panel tabs and returns to the opener on window.close()", async () => {
  const { panes, send, posted, electron, advance } = await opened({ platform: "darwin" });
  electron.window.isFullScreen = () => true;
  const showing = panes.show({ botId: "a", threadId: null, bounds: { x: 400, y: 80, width: 640, height: 480 }, visible: true, interactive: true });
  send({ op: "resolved", req: posted.find((m) => m.op === "which").req, browser: "bot:a" });
  await showing;

  // Add a second unrelated tab so closing the popup must restore the opener (p1), not the last tab (p2).
  send({ op: "create", browser: "bot:a", req: 20, url: "https://other.example/", background: true });
  await tick();
  assert.equal(electron.views.length, 2);

  advance(5_000);
  const opener = electron.views[0].webContents;
  opener.emit("input-event", {}, { type: "mouseDown" });
  opener.debugger.emit("message", {}, "Page.windowOpen", { url: "https://open.weixin.qq.com/connect/qrconnect", windowName: "wx", windowFeatures: [], userGesture: true }, "");
  const answer = opener.openHandler({ url: "https://open.weixin.qq.com/connect/qrconnect", disposition: "new-window" });
  assert.equal(answer.action, "allow");
  const guest = new EventEmitter();
  assert.equal(answer.createWindow({ webContents: guest, webPreferences: {} }), guest);
  await tick();

  // No separate BrowserWindow popup was spawned while macOS host is fullscreen.
  assert.equal(electron.popups.length, 0);
  assert.equal(electron.views.length, 3);
  const popupView = electron.views[2];
  assert.equal(popupView.options.webContents, guest);
  assert.equal(popupView.visible, true);
  assert.equal(electron.views[0].visible, false);
  const popupTab = posted.filter((message) => message.op === "tab").at(-1);
  assert.deepEqual({ tab: popupTab.tab, opener: popupTab.opener }, { tab: "p3", opener: "p1" });

  // Simulate WeChat OAuth callback calling window.close(): debugger detaches, popup view removes, opener p1 comes back.
  popupView.webContents.debugger.emit("detach", {}, "target closed");
  await tick();
  assert.equal(posted.filter((message) => message.op === "tab-gone").at(-1).tab, "p3");
  assert.equal(electron.views[0].visible, true);
  assert.equal(electron.views[1].visible, false);
});

test("windowed sign-in popups disable fullscreenable, keep the opener visible on front, and exit macOS fullscreen before closing", async () => {
  const { panes, send, posted, electron, advance } = await opened({ platform: "darwin" });
  electron.window.isFullScreen = () => false;
  const showing = panes.show({ botId: "a", threadId: null, bounds: { x: 400, y: 80, width: 640, height: 480 }, visible: true, interactive: true });
  send({ op: "resolved", req: posted.find((m) => m.op === "which").req, browser: "bot:a" });
  await showing;

  advance(5_000);
  const opener = electron.views[0].webContents;
  opener.emit("input-event", {}, { type: "mouseDown" });
  opener.debugger.emit("message", {}, "Page.windowOpen", { url: "https://open.weixin.qq.com/connect/qrconnect", windowName: "wx", windowFeatures: [], userGesture: true }, "");
  const answer = opener.openHandler({ url: "https://open.weixin.qq.com/connect/qrconnect", disposition: "new-window" });
  const guest = new EventEmitter();
  answer.createWindow({ webContents: guest, webPreferences: {} });
  await tick();

  assert.equal(electron.popups.length, 1);
  const [popup] = electron.popups;
  assert.equal(popup.options.fullscreenable, false);

  // Fronting the popup tab focuses the popup window without hiding the opener WebContentsView.
  send({ op: "front", browser: "bot:a", tab: "p2" });
  assert.equal(popup.focused, 1);
  assert.equal(electron.views[0].visible, true);

  // Defense-in-depth: if a popup is somehow in macOS fullscreen when window.close() detaches it,
  // exit fullscreen before closing the BrowserWindow and its webContents.
  let fullScreen = true;
  const setFullScreenCalls = [];
  let closeCalls = 0;
  popup.isFullScreen = () => fullScreen;
  popup.setFullScreen = (value) => {
    setFullScreenCalls.push(value);
    fullScreen = value;
  };
  popup.close = () => {
    closeCalls += 1;
    popup.destroyed = true;
    popup.emit("closed");
  };

  popup.webContents.debugger.emit("detach", {}, "target closed");
  assert.deepEqual(setFullScreenCalls, [false]);
  assert.equal(closeCalls, 0);
  assert.equal(popup.webContents.closed, false);

  popup.emit("leave-full-screen");
  assert.equal(closeCalls, 1);
  assert.equal(popup.destroyed, true);
  assert.equal(popup.webContents.closed, true);
});
