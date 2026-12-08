// The splash can be destroyed mid-boot: during startup an empty window set means boot is still working, not quit.
// `stayOpen()`: the app started at login out of sight, so it runs with no window until the person opens one.
export function createAllWindowsClosedQuit({ app, platform = process.platform, allWindows, stayOpen = () => false }) {
  let startupSettled = false;
  const maybeQuit = () => {
    if (platform === "darwin" || !startupSettled || stayOpen()) return;
    if (allWindows().length > 0) return;
    app.quit();
  };
  app.on("window-all-closed", maybeQuit);
  return {
    // window-all-closed does not repeat for an already-empty set, so the drained check runs here too.
    settleStartup: () => {
      startupSettled = true;
      maybeQuit();
    },
  };
}

/**
 * Keeps the main window alive in the background when closed on macOS (or Windows with a tray) so reopening it from
 * the Dock or tray restores the exact same page, state and running work. Real quits (`isQuitting()`) still close it.
 */
export function installMainWindowClose(win, {
  platform = process.platform,
  isQuitting = () => false,
  isSmokeTest = false,
  hideToTray = null,
} = {}) {
  let pendingHide = false;
  const cancelPendingHide = () => { pendingHide = false; };
  win.on("show", cancelPendingHide);
  win.on("close", (event) => {
    if (isQuitting() || isSmokeTest) return;
    if (platform === "win32" && hideToTray) {
      event.preventDefault();
      hideToTray(win);
      return;
    }
    if (platform !== "darwin") return;
    event.preventDefault();
    // On macOS, hiding a native fullscreen window directly leaves an empty black Space; exit fullscreen first.
    if (win.isFullScreen?.()) {
      if (pendingHide) return;
      pendingHide = true;
      win.once("leave-full-screen", () => {
        const shouldHide = pendingHide;
        pendingHide = false;
        if (shouldHide && !win.isDestroyed() && !isQuitting()) win.hide();
      });
      win.setFullScreen(false);
    } else {
      win.hide();
    }
  });
  return { cancelPendingHide };
}
