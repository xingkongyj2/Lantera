import nativeText from "./native-text.cjs";

// Retain the Windows notification-area identity across app restarts.
export function createSystemTray({
  Tray,
  Menu,
  nativeImage,
  iconPath,
  badgeIconPath = null,
  fallbackIconPath = null,
  log = null,
  getWindow,
  onQuit,
  t = nativeText.englishText.t,
}) {
  const tryLoad = (file) => {
    const image = nativeImage.createFromPath(file);
    if (!image || (typeof image.isEmpty === "function" && image.isEmpty())) return null;
    return file.endsWith(".ico") ? image : image.resize({ width: 20, height: 20 });
  };
  const load = (file) => {
    const primary = tryLoad(file);
    if (primary) return primary;
    log?.(`tray icon loaded empty from ${file}`);
    if (fallbackIconPath && fallbackIconPath !== file) {
      const fallback = tryLoad(fallbackIconPath);
      if (fallback) {
        log?.(`tray icon fallback succeeded via ${fallbackIconPath}`);
        return fallback;
      }
    }
    const raw = nativeImage.createFromPath(file);
    return file.endsWith(".ico") ? raw : raw.resize({ width: 20, height: 20 });
  };
  const normalImage = load(iconPath);
  const badgeImage = badgeIconPath ? load(badgeIconPath) : null;
  const tray = new Tray(normalImage, "889af657-21b5-4ec9-b5d0-cb798cbdfd30");
  let hidden = false, lent = false, unread = 0, unreadLabel = "";
  const tooltipText = () => (unread > 0 && unreadLabel ? `${t("native.appName")} · ${unreadLabel}` : t("native.appName"));
  const show = () => {
    const win = getWindow();
    if (!win || win.isDestroyed()) return false;
    hidden = false;
    win.setSkipTaskbar(false);
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    return true;
  };
  const label = () => {
    if (lent) return;
    tray.setToolTip(tooltipText());
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: t("native.tray.open"), click: show },
      { type: "separator" },
      { label: t("native.tray.quit"), click: onQuit },
    ]));
  };
  tray.setToolTip(tooltipText());
  label();
  tray.on("click", show);
  tray.on("double-click", show);
  return {
    show,
    hide(win) { hidden = true; win.setSkipTaskbar(true); win.hide(); },
    isHidden() { return hidden; },
    windowShown(win) { hidden = false; win.setSkipTaskbar(false); },
    relabel() { if (!tray.isDestroyed()) label(); },
    setUnread(count, description = "") {
      unread = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
      unreadLabel = unread > 0 ? String(description || "") : "";
      if (tray.isDestroyed()) return;
      if (badgeImage && typeof tray.setImage === "function") tray.setImage(unread > 0 ? badgeImage : normalImage);
      if (!lent) tray.setToolTip(tooltipText());
    },
    /**
     * Linux gives StatusNotifierItem to the first tray only; a second one falls back to GtkStatusIcon, which GNOME and
     * KDE on Wayland never show. So the lending indicator borrows this icon while it has something to say, and its
     * destroy() hands the icon back with Open and Quit. Clicks stay this tray's: they open the window.
     */
    borrow() {
      lent = true;
      let returned = false;
      return {
        setToolTip: value => tray.setToolTip(value),
        setTitle: value => tray.setTitle?.(value),
        setContextMenu: menu => tray.setContextMenu(menu),
        popUpContextMenu: () => tray.popUpContextMenu?.(),
        on() {},
        isDestroyed: () => returned || tray.isDestroyed(),
        destroy() {
          if (returned) return;
          returned = true; lent = false;
          if (tray.isDestroyed()) return;
          tray.setToolTip(tooltipText());
          label();
        },
      };
    },
    /** A Tray class for the lending indicator: constructing one borrows this icon instead of making a second. */
    get Borrowed() { const owner = this; return class { constructor() { return owner.borrow(); } }; },
    destroy() { if (!tray.isDestroyed()) tray.destroy(); },
  };
}
