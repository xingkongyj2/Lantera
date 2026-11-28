/**
 * Personal IP "小团子 (墨墨家族)" body ids accepted by both client renderers and server profile validation.
 * Prefixed with `tuanzi-` so none collide with legacy shape/object/festival body ids.
 */

export const TUANZI_BODY_PREFIX = "tuanzi-" as const;

export const SPROUT_TUANZI_KEYS = [
  "blob",
  "sprout-laugh",
  "sprout-cool",
  "sprout-star",
  "sprout-tongue",
  "sprout-dizzy",
  "sprout-deadpan",
  "sprout-sleepy",
  "sprout-bandaid",
] as const;

export const PARTY_TUANZI_KEYS = [
  "ink-party",
  "party-wink",
  "party-shock",
  "party-whistle",
  "party-money",
  "party-cool",
  "party-teary",
  "party-love",
  "party-xd",
] as const;

export const CREAM_TUANZI_KEYS = [
  "cream-shy",
  "cream-cross",
  "cream-monocle",
  "cream-question",
  "cream-sweat",
  "cream-pixel",
  "cream-drool",
  "cream-kiss",
  "cream-faint",
] as const;

export const INDIGO_TUANZI_KEYS = [
  "indigo-eureka",
  "indigo-nerd",
  "indigo-steam",
  "indigo-lollipop",
  "indigo-side",
  "indigo-overload",
  "indigo-drowsy",
  "indigo-chill",
  "indigo-hum",
] as const;

export const OAT_TUANZI_KEYS = [
  "oat-cozy",
  "oat-sir",
  "oat-yawn",
  "oat-crave",
  "oat-awkward",
  "oat-grumpy",
  "oat-coolpop",
  "oat-derp",
  "oat-smooch",
] as const;

export const SAGE_TUANZI_KEYS = [
  "sage-leaf",
  "sage-huh",
  "sage-grit",
  "sage-scholar",
  "sage-judge",
  "sage-touched",
  "sage-blep",
  "sage-nap",
  "sage-hype",
] as const;

export const MIST_TUANZI_KEYS = [
  "mist-shiny",
  "mist-blank",
  "mist-confused",
  "mist-boss",
  "mist-sob",
  "mist-tune",
  "mist-ko",
  "mist-candy",
  "mist-focus",
] as const;

export const PEACH_TUANZI_KEYS = [
  "peach-cheer",
  "peach-blush",
  "peach-rage",
  "peach-yummy",
  "peach-cheeky",
  "peach-doze",
  "peach-sassy",
  "peach-spook",
  "peach-dapper",
] as const;

export const TARO_TUANZI_KEYS = [
  "taro-dream",
  "taro-coolcat",
  "taro-flirt",
  "taro-bubblecat",
  "taro-curious",
  "taro-sweet",
  "taro-effort",
  "taro-dizzyx",
  "taro-noble",
] as const;

export const ROSE_TUANZI_KEYS = [
  "rose-sweetie",
  "rose-bashful",
  "rose-adore",
  "rose-melody",
  "rose-feisty",
  "rose-wail",
  "rose-geek",
  "rose-gasp",
  "rose-silly",
] as const;

export const LEGACY_TUANZI_KEYS = [
  "ink-cat",
  "ink-glasses",
  "ink-headphones",
  "ink-ninja",
  "ink-halo",
  "ink-flower",
  "ink-bowtie",
  "briefcase",
  "beret",
  "folder",
  "book",
  "mint",
  "puzzle",
  "megaphone",
  "crown",
  "rocket",
] as const;

export const TUANZI_VARIANT_KEYS = [
  ...SPROUT_TUANZI_KEYS,
  ...PARTY_TUANZI_KEYS,
  ...CREAM_TUANZI_KEYS,
  ...INDIGO_TUANZI_KEYS,
  ...OAT_TUANZI_KEYS,
  ...SAGE_TUANZI_KEYS,
  ...MIST_TUANZI_KEYS,
  ...PEACH_TUANZI_KEYS,
  ...TARO_TUANZI_KEYS,
  ...ROSE_TUANZI_KEYS,
  ...LEGACY_TUANZI_KEYS,
] as const;

export type TuanziVariantKey = (typeof TUANZI_VARIANT_KEYS)[number];
export type TuanziBodyId = `${typeof TUANZI_BODY_PREFIX}${TuanziVariantKey}`;

export const TUANZI_BODY_IDS = TUANZI_VARIANT_KEYS.map(
  (key) => `${TUANZI_BODY_PREFIX}${key}` as TuanziBodyId,
) as unknown as readonly [TuanziBodyId, ...TuanziBodyId[]];

const TUANZI_BODY_SET = new Set<string>(TUANZI_BODY_IDS);

export function isTuanziBody(value: unknown): value is TuanziBodyId {
  return typeof value === "string" && TUANZI_BODY_SET.has(value);
}

export function tuanziBodyId(key: TuanziVariantKey): TuanziBodyId {
  return `${TUANZI_BODY_PREFIX}${key}`;
}

export function tuanziVariantFromBodyId(bodyId: unknown): TuanziVariantKey | null {
  if (!isTuanziBody(bodyId)) return null;
  return bodyId.slice(TUANZI_BODY_PREFIX.length) as TuanziVariantKey;
}
