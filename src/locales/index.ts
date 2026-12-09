import type enShape from "./en.json";

export type LocaleKey = keyof typeof enShape;
export type LocalePack = Partial<Record<LocaleKey, string>>;

const packLoaders = {
  en: () => import("./en.json"),
  zh: () => import("./zh.json"),
} satisfies Record<string, () => Promise<{ default: LocalePack }>>;

export type PackName = keyof typeof packLoaders;

/** Every language tag the app answers to, and the pack it shows. */
export const localePacks: Readonly<Record<string, PackName>> = {
  en: "en",
  zh: "zh",
  "zh-cn": "zh",
  "zh-hans": "zh",
  "zh-sg": "zh",
  "zh-hant": "zh",
  "zh-hk": "zh",
  "zh-mo": "zh",
  "zh-tw": "zh",
};

/** The packs this page has loaded, under every tag that shows them. */
export const locales: Record<string, LocalePack> = {};

export async function loadLocalePack(tag: string): Promise<LocalePack | undefined> {
  const name = localePacks[tag];
  if (locales[tag] || !name) return locales[tag];
  const pack: LocalePack = (await packLoaders[name]()).default;
  for (const [alias, shown] of Object.entries(localePacks)) if (shown === name) locales[alias] ??= pack;
  return pack;
}

export const localeChoices: ReadonlyArray<{ code: string; label: string }> = [
  { code: "zh", label: "简体中文" },
  { code: "en", label: "English" },
];
