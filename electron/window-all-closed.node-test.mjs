import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";

import { createAllWindowsClosedQuit, installMainWindowClose } from "./window-all-closed.mjs";

function harness({ platform = "linux", windows = [] } = {}) {
  const listeners = new Map();
  const app = {
    on: (event, fn) => listeners.set(event, fn),
    quit: () => app.quitCalls.push(1),
    quitCalls: [],
  };
  const quit = createAllWindowsClosedQuit({ app, platform, allWindows: () => windows });
  return { app, quit, windows, emit: (event) => listeners.get(event)?.() };
}

test("an empty window set during startup does not quit", () => {
  const { app, emit } = harness();
  emit("window-all-closed");
  assert.equal(app.quitCalls.length, 0);
});

test("a drain that fired during startup still quits once startup settles", () => {
  const { app, quit, emit } = harness();
  // The splash fallback destroyed the only window mid-boot: the gated event will not fire again.
  emit("window-all-closed");
  quit.settleStartup();
  assert.equal(app.quitCalls.length, 1);
});

test("startup that settles with a live window stays up, then quits on the last close", () => {
  const windows = [{}];
  const { app, quit, emit } = harness({ windows });
  quit.settleStartup();
  assert.equal(app.quitCalls.length, 0);
  windows.length = 0;
  emit("window-all-closed");
  assert.equal(app.quitCalls.length, 1);
});

test("macOS never quits on the window drain, before or after startup", () => {
  const { app, quit, emit } = harness({ platform: "darwin" });
  emit("window-all-closed");
  quit.settleStartup();
  emit("window-all-closed");
  assert.equal(app.quitCalls.length, 0);
});

test("a boot drained mid-startup recovers into the main window instead of exiting (#2028)", () => {
  const windows = [];
  const { app, quit, emit } = harness({ windows });
  // The splash fallback destroyed the only window; boot is still running.
  emit("window-all-closed");
  assert.equal(app.quitCalls.length, 0);
  windows.push({});
  quit.settleStartup();
  assert.equal(app.quitCalls.length, 0);
  windows.length = 0;
  emit("window-all-closed");
  assert.equal(app.quitCalls.length, 1);
});

function fakeMainWindow({ fullScreen = false } = {}) {
  const win = Object.assign(new EventEmitter(), {
    destroyed: false,
    fullScreen,
    hidden: 0,
    setFullScreenCalls: [],
    isDestroyed() { return this.destroyed; },
    isFullScreen() { return this.fullScreen; },
    setFullScreen(value) { this.setFullScreenCalls.push(value); this.fullScreen = value; },
    hide() { this.hidden += 1; },
  });
  return win;
}

test("macOS main window close hides without destroying, and quits normally during shutdown", () => {
  let quitting = false;
  const win = fakeMainWindow();
  installMainWindowClose(win, { platform: "darwin", isQuitting: () => quitting });

  let prevented = false;
  win.emit("close", { preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(win.hidden, 1);

  quitting = true;
  prevented = false;
  win.emit("close", { preventDefault() { prevented = true; } });
  assert.equal(prevented, false);
  assert.equal(win.hidden, 1);
});

test("macOS fullscreen close exits fullscreen before hiding, and Dock activate cancels pending hide", () => {
  const win = fakeMainWindow({ fullScreen: true });
  const control = installMainWindowClose(win, { platform: "darwin", isQuitting: () => false });

  let prevented = false;
  win.emit("close", { preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.deepEqual(win.setFullScreenCalls, [false]);
  assert.equal(win.hidden, 0);

  win.emit("leave-full-screen");
  assert.equal(win.hidden, 1);

  // If the person re-activates the app mid-transition, the pending hide is cancelled.
  win.fullScreen = true;
  win.emit("close", { preventDefault() {} });
  control.cancelPendingHide();
  win.emit("leave-full-screen");
  assert.equal(win.hidden, 1);
});

test("Windows close hides to tray when available, while Linux and smoke tests close normally", () => {
  const winWin = fakeMainWindow();
  let trayHidden = 0;
  installMainWindowClose(winWin, { platform: "win32", hideToTray: () => { trayHidden += 1; } });
  let prevented = false;
  winWin.emit("close", { preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(trayHidden, 1);

  for (const opts of [{ platform: "linux" }, { platform: "darwin", isSmokeTest: true }]) {
    const win = fakeMainWindow();
    installMainWindowClose(win, opts);
    let stopped = false;
    win.emit("close", { preventDefault() { stopped = true; } });
    assert.equal(stopped, false);
    assert.equal(win.hidden, 0);
  }
});
