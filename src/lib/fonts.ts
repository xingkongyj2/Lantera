import { FONT_IDS } from "../../shared/app-settings";
import { windowPrefChanged } from "./window-pref-changes";

export { FONT_IDS };
export type FontId = (typeof FONT_IDS)[number];

export const DEFAULT_FONT: FontId = "skin";

export const FONT_KEY = "omb-font";

function isFontId(value: unknown): value is FontId {
  return FONT_IDS.includes(value as FontId);
}

function getStore(): Storage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

export function readFont(): FontId {
  try {
    const stored = getStore()?.getItem(FONT_KEY);
    return isFontId(stored) ? stored : DEFAULT_FONT;
  } catch {
    return DEFAULT_FONT;
  }
}

let interLoaded = false;
let geistLoaded = false;

export function ensureGeistFont(): void {
  if (geistLoaded || typeof document === "undefined") return;
  geistLoaded = true;
  void import("@fontsource-variable/geist").catch(() => { geistLoaded = false; });
}

function ensureInterFont(): void {
  if (interLoaded || typeof document === "undefined") return;
  interLoaded = true;
  void import("@fontsource-variable/inter").catch(() => { interLoaded = false; });
}

export function applyFont(id: FontId): void {
  if (id === DEFAULT_FONT) delete document.documentElement.dataset.font;
  else document.documentElement.dataset.font = id;
  if (id === "inter") ensureInterFont();
  try {
    getStore()?.setItem(FONT_KEY, id);
  } catch {
  }
  windowPrefChanged();
}
