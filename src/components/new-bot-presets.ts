import { tuanziBodyId, tuanziVariantFromBodyId, type TuanziBodyId, type TuanziVariantKey } from "../../shared/tuanzi-bodies";
import type { MausColor } from "../../shared/wire";
import { activeLocale, t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import {
  EXTRA_SERIES,
  MASCOT_KEYS,
  PARTY_MASCOTS,
  SPROUT_MASCOTS,
  mascotStyle,
} from "./tuanzi/mascots";

export interface TuanziSeriesOption {
  id: string;
  label: string;
  swatch: string;
  dotAccent?: string;
  lightSwatch?: boolean;
  color: MausColor;
  keys: TuanziVariantKey[];
}

const SERIES_COLOR: Record<string, MausColor> = {
  sprout: "green",
  party: "blue",
  cream: "silver",
  indigo: "purple",
  oat: "yellow",
  sage: "green",
  mist: "blue",
  peach: "orange",
  taro: "purple",
  rose: "pink",
};

export const TUANZI_SERIES: readonly TuanziSeriesOption[] = [
  {
    id: "sprout",
    label: "经典墨墨",
    swatch: mascotStyle("blob").body,
    dotAccent: mascotStyle("blob").accent,
    color: SERIES_COLOR.sprout!,
    keys: Object.keys(SPROUT_MASCOTS) as TuanziVariantKey[],
  },
  {
    id: "party",
    label: "蓝帽派对",
    swatch: mascotStyle("ink-party").body,
    dotAccent: mascotStyle("ink-party").accent,
    color: SERIES_COLOR.party!,
    keys: Object.keys(PARTY_MASCOTS) as TuanziVariantKey[],
  },
  ...EXTRA_SERIES.map((series) => {
    const keys = Object.keys(series.items) as TuanziVariantKey[];
    const sample = mascotStyle(keys[0]);
    return {
      id: series.id,
      label: series.label,
      swatch: sample.body,
      lightSwatch: series.id === "cream",
      color: SERIES_COLOR[series.id] ?? "chrome",
      keys,
    };
  }),
];

export function colorForTuanziVariant(variant: TuanziVariantKey): MausColor {
  const found = TUANZI_SERIES.find((series) => series.keys.includes(variant));
  return found?.color ?? "chrome";
}

export function seriesIndexForVariant(variant: TuanziVariantKey): number {
  const index = TUANZI_SERIES.findIndex((series) => series.keys.includes(variant));
  return index >= 0 ? index : 0;
}

export function pickFreshTuanzi(
  existingBodies: ReadonlyArray<string | null | undefined>,
  avoid?: TuanziVariantKey,
  random: () => number = Math.random,
): { variant: TuanziVariantKey; bodyId: TuanziBodyId; color: MausColor; seriesIndex: number } {
  const worn = new Set(existingBodies.map((body) => (body ? tuanziVariantFromBodyId(body) : null)).filter(Boolean));
  if (avoid) worn.add(avoid);
  const fresh = MASCOT_KEYS.filter((key) => !worn.has(key));
  const pool = fresh.length ? fresh : MASCOT_KEYS.filter((key) => key !== avoid);
  const variant = pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))] ?? MASCOT_KEYS[0]!;
  return {
    variant,
    bodyId: tuanziBodyId(variant),
    color: colorForTuanziVariant(variant),
    seriesIndex: seriesIndexForVariant(variant),
  };
}

const ZH_NAMES = [
  "望舒", "松间月", "青瓷", "知微", "清欢", "听雨", "墨韵", "栖霞",
  "白露", "扶光", "星河", "疏影", "知秋", "枕书", "微澜", "云岫",
  "松雪", "云帆", "素雪", "晚晴", "青莲", "鹤鸣", "明月", "南山",
  "采薇", "景行", "清扬", "含章", "竹影君", "听雪客", "观星客", "拾光者",
];

const EN_NAMES = [
  "Wren", "Scout", "Quill", "Sage", "Atlas", "Echo", "Vera", "Lens",
  "Fern", "Milo", "Cora", "Theo", "Iris", "Nora", "Juno", "Owen",
];

export function pickRandomBotName(
  existingNames: readonly string[],
  currentName = "",
  random: () => number = Math.random,
): string {
  const pool = activeLocale().startsWith("zh") ? ZH_NAMES : EN_NAMES;
  const taken = new Set(existingNames.map((n) => n.trim().toLowerCase()));
  if (currentName.trim()) taken.add(currentName.trim().toLowerCase());
  const free = pool.filter((candidate) => !taken.has(candidate.toLowerCase()));
  const candidates = free.length ? free : pool.filter((candidate) => candidate.toLowerCase() !== currentName.trim().toLowerCase());
  return candidates[Math.min(candidates.length - 1, Math.floor(random() * candidates.length))] ?? pool[0]!;
}

export const ROLE_STARTER_IDS = ["general", "research", "writer", "coder", "analyst", "ops"] as const;
export type RoleStarterId = (typeof ROLE_STARTER_IDS)[number];

export interface RoleStarter {
  id: RoleStarterId;
  label: string;
  title: string;
  soul: string;
}

export function roleStarters(): RoleStarter[] {
  return ROLE_STARTER_IDS.map((id) => ({
    id,
    label: t(`newBot.setup.preset.${id}.label` as LocaleKey),
    title: t(`newBot.setup.preset.${id}.title` as LocaleKey),
    soul: t(`newBot.setup.preset.${id}.soul` as LocaleKey),
  }));
}
