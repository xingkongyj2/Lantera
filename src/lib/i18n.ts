import { productName, setBrandLocale } from "@/lib/brand";
import { loadLocalePack, localeChoices, localePacks, locales, type LocaleKey, type LocalePack } from "@/locales";

export function resolveLocale(tag: string | undefined, available: ReadonlySet<string>): string {
  if (!tag) return "en";
  let candidate = tag.toLowerCase();
  while (candidate) {
    if (available.has(candidate)) return candidate;
    const separator = candidate.lastIndexOf("-");
    if (separator < 0) break;
    candidate = candidate.slice(0, separator);
  }
  return "en";
}

const RTL_LANGUAGES = new Set(["ar", "fa", "he", "ur"]);

/** Every tag a pack is shown for, loaded or not. */
export function knownLocales(): Set<string> {
  return new Set([...Object.keys(localePacks), ...Object.keys(locales)]);
}

/** Shows `tag`'s language when its pack is loaded (loadLocale), English otherwise; returns the locale that took effect. */
export function setLocale(tag: string | undefined): string {
  switches += 1;
  return show(resolveLocale(tag, new Set(Object.keys(locales))));
}

/** Loads `tag`'s pack and shows it, unless another language was asked for meanwhile; until then the page keeps the
 * language it shows. Resolves to the locale shown. */
export async function loadLocale(tag: string | undefined): Promise<string> {
  const asked = ++switches;
  await loadLocalePack(resolveLocale(tag, knownLocales())).catch(() => undefined);
  return asked === switches ? show(resolveLocale(tag, new Set(Object.keys(locales)))) : active;
}

const DEFAULT_BRAND_TITLES = new Set(["", "Lantera", "兰台", "MausBot"]);

function fallbackPack(): LocalePack {
  return locales.en ?? {};
}

function show(resolved: string): string {
  const nextPack = locales[resolved] ?? fallbackPack();
  const changed = resolved !== active || nextPack !== activePack;
  activePack = nextPack;
  activePackFilled = Object.keys(nextPack).length > 0;
  active = resolved;
  setBrandLocale(resolved);
  // Screen readers choose pronunciation from <html lang>, and index.html ships "en".
  const root = typeof document === "undefined" ? undefined : document?.documentElement;
  if (root) {
    root.lang = documentLanguage(resolved);
    root.dir = RTL_LANGUAGES.has(root.lang.split("-")[0]!) ? "rtl" : "ltr";
  }
  if (typeof document !== "undefined" && DEFAULT_BRAND_TITLES.has(document.title)) {
    document.title = productName();
  }
  if (changed) for (const listener of localeListeners) listener();
  return resolved;
}

export function documentLanguage(code: string): string {
  const pack = localePacks[code];
  const shown = (pack && localeChoices.find((choice) => localePacks[choice.code] === pack)?.code) || code;
  return shown
    .split("-")
    .map((part, index) =>
      index === 0 ? part.toLowerCase()
        : part.length === 2 ? part.toUpperCase()
          : part.length === 4 ? part[0]!.toUpperCase() + part.slice(1).toLowerCase()
            : part.toLowerCase())
    .join("-");
}

/** React cannot see the module variable t() reads, so memoized subtrees take this as a prop. */
export function activeLocale(): string {
  return active;
}

const localeListeners = new Set<() => void>();

/** Calls `listener` each time the page shows another language; for useActiveLocale. */
export function subscribeLocale(listener: () => void): () => void {
  localeListeners.add(listener);
  return () => { localeListeners.delete(listener); };
}

export function intlLocale(system: string | undefined = globalThis.navigator?.language): string {
  const tag = documentLanguage(active);
  if (tag.includes("-") || !system) return tag;
  let canonical: string | undefined;
  try {
    canonical = Intl.getCanonicalLocales(system)[0];
  } catch {
    return tag;
  }
  return canonical?.toLowerCase().split("-")[0] === tag ? canonical : tag;
}

let active = "en";
let activePack: LocalePack = {};
/** Whether `activePack` has any key, kept beside it: a lookup must not walk a pack of thousands of keys. */
let activePackFilled = false;
let switches = 0;

function currentPack(): LocalePack {
  return activePackFilled ? activePack : (locales[active] ?? fallbackPack());
}

export function hasLocaleKey(key: string): key is LocaleKey {
  const pack = currentPack();
  return Object.hasOwn(pack, key) || Object.hasOwn(fallbackPack(), key);
}

export function tFromServer(key: string | undefined, fallback: string, params?: Record<string, string | number>): string;
export function tFromServer(key: string | undefined, fallback: string | undefined, params?: Record<string, string | number>): string | undefined;
export function tFromServer(key: string | undefined, fallback: string | undefined, params?: Record<string, string | number>): string | undefined {
  if (!key || !hasLocaleKey(key)) return fallback;
  const template = currentPack()[key as LocaleKey] ?? fallbackPack()[key as LocaleKey];
  if (template === undefined) return fallback;
  const unfilled = [...template.matchAll(/\{(\w+)\}/g)].some(([, name]) => !params || !Object.hasOwn(params, name!));
  return unfilled ? fallback : t(key as LocaleKey, params);
}

export function activePackComplete(): boolean {
  const enPack = locales.en;
  const pack = currentPack();
  if (!enPack) return active !== "en" && Object.keys(pack).length > 0;
  return pack !== enPack && Object.keys(enPack).every((key) => Object.hasOwn(pack, key));
}

/** `{app}` is the product's name as a person reads it (productName) unless `params` names it. */
export function t(key: LocaleKey, params?: Record<string, string | number>): string {
  const template = currentPack()[key] ?? fallbackPack()[key] ?? key;
  if (!params && !template.includes("{app}")) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    params && name in params ? String(params[name]) : name === "app" ? productName() : match,
  );
}
