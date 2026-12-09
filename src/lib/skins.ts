import { SKIN_IDS } from "../../shared/app-settings";
import { syncBrowserChrome } from "./browser-chrome";
import { ensureGeistFont } from "./fonts";
import { hasPriorRun } from "./prior-run";
import { windowPrefChanged } from "./window-pref-changes";

export { SKIN_IDS };
export type SkinId = (typeof SKIN_IDS)[number];

export type Skin = {
  id: SkinId;
  name: string;
  tagline: string;
};

export const SKINS: readonly Skin[] = [
  { id: "sheetmate", name: "SheetMate", tagline: "Warm light canvas, floating white cards, ink-black accents." },
  { id: "midnight", name: "Midnight", tagline: "The original. Cool and dark." },
];

/** "system" follows the OS between the light and dark skins below; anything else pins one skin. */
export type SkinChoice = SkinId | "system";
export const THEME_SKINS = { light: "sheetmate", dark: "midnight" } as const satisfies Record<"light" | "dark", SkinId>;

export const DEFAULT_SKIN_CHOICE: SkinChoice = "sheetmate";
export const PRIOR_INSTALL_SKIN: SkinId = "sheetmate";

const KEY = "omb-skin";
const BRAND_EPOCH_KEY = "omb-skin-epoch";
const BRAND_EPOCH = "sheetmate-v2";
const DARK_QUERY = "(prefers-color-scheme: dark)";

export function migrateDefaultBrandSkin(): void {
  try {
    const store = getStore();
    if (!store || store.getItem(BRAND_EPOCH_KEY) === BRAND_EPOCH) return;
    store.setItem(BRAND_EPOCH_KEY, BRAND_EPOCH);
    const current = store.getItem(KEY);
    if (!current || current === "system" || current === "midnight" || current === "daylight") {
      store.setItem(KEY, DEFAULT_SKIN_CHOICE);
    }
    if (store.getItem("omb-color-user-bubbles") !== "0") {
      store.setItem("omb-color-user-bubbles", "0");
    }
  } catch {
  }
}

function isSkinId(value: unknown): value is SkinId {
  return SKIN_IDS.includes(value as SkinId);
}

function isSkinChoice(value: unknown): value is SkinChoice {
  return value === "system" || isSkinId(value);
}

function systemPrefersDark(): boolean {
  try {
    return typeof matchMedia === "function" && matchMedia(DARK_QUERY).matches;
  } catch {
    return true;
  }
}

export function resolveSkin(choice: SkinChoice, prefersDark = systemPrefersDark()): SkinId {
  if (choice !== "system") return choice;
  return prefersDark ? THEME_SKINS.dark : THEME_SKINS.light;
}

// With storage blocked the localStorage getter itself throws, and `typeof` alone doesn't shield it.
function getStore(): Storage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

export function readSkinChoice(): SkinChoice {
  try {
    const store = getStore();
    const stored = store?.getItem(KEY);
    if (isSkinChoice(stored)) return stored;
    return hasPriorRun(store) ? PRIOR_INSTALL_SKIN : DEFAULT_SKIN_CHOICE;
  } catch {
    return PRIOR_INSTALL_SKIN;
  }
}

export function readSkin(): SkinId {
  return resolveSkin(readSkinChoice());
}

let followingSystem: { query: MediaQueryList; onChange: () => void } | null = null;
const listeners = new Set<() => void>();

export function subscribeSkin(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function paintSkin(id: SkinId): void {
  document.documentElement.dataset.skin = id;
  if (id === "midnight") ensureGeistFont();
  syncBrowserChrome();
  for (const listener of listeners) listener();
  // On Windows the caption buttons sit in a native overlay the main process paints, out of CSS's reach.
  try {
    void window.ogb?.applySkin?.(id)?.catch(() => undefined);
  } catch {
  }
}

function followSystem(follow: boolean): void {
  if (followingSystem && !follow) {
    followingSystem.query.removeEventListener("change", followingSystem.onChange);
    followingSystem = null;
  }
  if (!follow || followingSystem || typeof matchMedia !== "function") return;
  try {
    const query = matchMedia(DARK_QUERY);
    const onChange = () => paintSkin(resolveSkin("system", query.matches));
    query.addEventListener("change", onChange);
    followingSystem = { query, onChange };
  } catch {
  }
}

/** Wears a skin another page chose, without keeping it as this page's own choice or telling the app (the window's rail
 * wearing the skin of the page beside it). */
export function wearSkin(value: unknown): void {
  if (!isSkinId(value)) return;
  document.documentElement.dataset.skin = value;
  if (value === "midnight") ensureGeistFont();
  syncBrowserChrome();
  for (const listener of listeners) listener();
}

export function applySkinChoice(choice: SkinChoice): void {
  try {
    getStore()?.setItem(KEY, choice);
  } catch {
  }
  followSystem(choice === "system");
  paintSkin(resolveSkin(choice));
  windowPrefChanged();
}

export function applySkin(id: SkinId): void {
  applySkinChoice(id);
}
