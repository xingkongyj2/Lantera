// Desktop preferences kept across ports and pages: language, skin, rail visibility, and window frame.
import fs from "node:fs";
import path from "node:path";
import nativeText from "./native-text.cjs";
import skinOverlay from "./skin-overlay.cjs";
import { accountFullName } from "./system-name.mjs";

const { isKnownSkin } = skinOverlay;

export { DESKTOP_PORTS } from "./desktop-ports.mjs";

/** A locale code such as "de" or "pt-br", or "" for following the system. */
const LANGUAGE = /^(?:[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,2})?$/i;
const isLanguage = value => typeof value === "string" && value.length <= 24 && LANGUAGE.test(value);

/** Security: a write that fails (a full disk, a kill mid-write) leaves the last whole record.
 * A file another tool saved with a byte-order mark (Notepad on Windows) still reads. */
export function jsonFile(file, files = fs) {
  return {
    read: () => JSON.parse(files.readFileSync(file, "utf8").replace(/^\uFEFF/, "")),
    write: value => {
      const temporary = `${file}.${process.pid}.tmp`;
      try {
        files.writeFileSync(temporary, JSON.stringify(value), { mode: 0o600 });
        files.renameSync(temporary, file);
      } catch (error) {
        try { files.rmSync(temporary, { force: true }); } catch {}
        throw error;
      }
    },
  };
}

function parse(raw) {
  const record = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  return {
    ...(isLanguage(record.language) ? { language: record.language } : {}),
    ...(typeof record.skin === "string" && isKnownSkin(record.skin) ? { skin: record.skin } : {}),
    ...(typeof record.railHidden === "boolean" ? { railHidden: record.railHidden } : {}),
    ...(typeof record.windowFrame === "boolean" ? { windowFrame: record.windowFrame } : {}),
  };
}

/** Main's own words in the language this desktop's record keeps, with that record as `prefs`. Electron knows the
 * system's language only once the app is ready. */
export function createDesktopText(app, prefs = createDesktopPrefs(jsonFile(path.join(app.getPath("userData"), "desktop-prefs.json")))) {
  return Object.assign(nativeText.createNativeText({ saved: prefs.language(), system: () => (app.isReady() ? app.getLocale() : "") }), { prefs });
}

export function relabelDesktop({ menu, trays, window, title, badge }) {
  menu();
  for (const tray of trays) tray?.relabel();
  if (window && !window.isDestroyed()) window.setTitle(title());
  badge();
}

/** A record that cannot be written is still kept for this launch. */
export function createDesktopPrefs({ read, write }) {
  let record = null;
  const current = () => {
    if (record) return record;
    let raw = null;
    try { raw = read(); } catch {}
    return (record = parse(raw));
  };
  const save = next => { record = next; try { write(next); } catch {} };
  return {
    /** null until a language is picked; "" is a pick too: follow the system. */
    language: () => current().language ?? null,
    setLanguage(language) {
      if (!isLanguage(language)) return false;
      if (current().language !== language) save({ ...current(), language });
      return true;
    },
    /** null until a skin is painted by the renderer. */
    skin: () => current().skin ?? null,
    setSkin(skin) {
      if (typeof skin !== "string" || !isKnownSkin(skin)) return false;
      if (current().skin !== skin) save({ ...current(), skin });
      return true;
    },
    /** The window's rail of places is shown until the person hides it. */
    railHidden: () => current().railHidden === true,
    setRailHidden(hidden) {
      const railHidden = hidden === true;
      if ((current().railHidden === true) !== railHidden) save({ ...current(), railHidden });
    },
    /** Off by default so sidebar and content run to the top edge of the window. */
    windowFrame: () => current().windowFrame === true,
    setWindowFrame(on) {
      const windowFrame = on === true;
      if ((current().windowFrame === true) !== windowFrame) save({ ...current(), windowFrame });
    },
    reset() {
      record = {};
    },
  };
}

/**
 * `page(event)`: "local" for this computer's page, "server" for another saved server open in this desktop's window,
 * null for anything else. `languageChanged(language, sender)`: tells this desktop's other pages the language picked on
 * one of them; `onLanguage(language)`: tells main, which draws its menus, tray and dialogs in it.
 * `onShown(language, sender)`: the language a page of the window shows, which main's words follow while nothing is picked.
 */
export function registerDesktopPrefs({ prefs: given, ipcMain, read, write, page, languageChanged = () => {}, onLanguage = () => {}, onShown = () => {}, frame = null, systemName = accountFullName }) {
  let prefs = given ?? null;
  const store = () => prefs ??= createDesktopPrefs({ read, write });
  const from = (channel, pages, handler) => (event, ...args) => {
    const asking = page(event);
    if (!pages.includes(asking)) throw new Error(`${channel} is only available in this app's window`);
    return handler(asking, ...args);
  };
  const ANY = ["local", "server"];
  // A first run's default name for the profile: this computer's own page only, never a server's.
  ipcMain.handle("desktop-profile:system-name", from("desktop-profile:system-name", ["local"], () => systemName()));
  ipcMain.on("desktop-language:read", event => {
    try { event.returnValue = page(event) ? store().language() : null; } catch { event.returnValue = null; }
  });
  const setLanguage = from("desktop-language:set", ANY, (_, language) => {
    const before = store().language();
    return store().setLanguage(language) && before !== language;
  });
  ipcMain.handle("desktop-language:set", (event, language) => {
    if (setLanguage(event, language)) {
      try { languageChanged(language, event.sender); } catch {}
      try { onLanguage(language); } catch {}
    }
    return store().language() === language;
  });
  ipcMain.on("desktop-language:shown", (event, language) => {
    try { if (page(event) && isLanguage(language) && language) onShown(language, event.sender); } catch {}
  });
  // Every page of this desktop's window reads and sets the frame; a server's page sets it only from the person's click,
  // which the preload checks.
  const frameState = () => ({ on: store().windowFrame(), restart: Boolean(frame?.restarts) && frame.made() !== null && frame.made() !== store().windowFrame() });
  ipcMain.handle("window-frame:state", from("window-frame:state", ANY, () => frameState()));
  ipcMain.handle("window-frame:set", from("window-frame:set", ANY, (_, on) => {
    store().setWindowFrame(on === true);
    try { frame?.changed(); } catch {}
    return frameState();
  }));
}
