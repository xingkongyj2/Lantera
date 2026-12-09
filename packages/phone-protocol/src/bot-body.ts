/** Every body ID a bot can hold: the active Tuanzi catalog plus legacy body IDs accepted from older saved state. */

import { z } from "zod";

import { isTuanziBody, TUANZI_BODY_IDS, type TuanziBodyId } from "./tuanzi-bodies.ts";
import type { MausColor } from "./wire.ts";

export const MASCOT_BODY_IDS = ["cursor", "blob", "circle", "squircle", "capsule", "drop", "shield", "hexagon", "diamond", "star"] as const;
export type MascotBodyId = (typeof MASCOT_BODY_IDS)[number];
export const DEFAULT_MASCOT_BODY: MascotBodyId = "cursor";

export const HALLOWEEN_BODY_IDS = ["pumpkin", "ghost", "witch", "bat", "cat", "skull", "monster", "mummy", "vampire", "spider"] as const;
export const DIWALI_BODY_IDS = ["rocket", "anaar", "chakri", "sparkler", "bomb", "laddu", "chakli", "jalebi", "katli", "karanji"] as const;
export const CARVED_BODY_IDS = [...HALLOWEEN_BODY_IDS, ...DIWALI_BODY_IDS] as const;
export type CarvedBodyId = (typeof CARVED_BODY_IDS)[number];

export const OBJECT_BODY_IDS = [
  "obj-controller", "obj-barbell", "obj-mug", "obj-lightbulb", "obj-chat", "obj-sprout",
  "obj-watering-can", "obj-book", "obj-brain", "obj-bull", "obj-bunny", "obj-camera",
  "obj-cat", "obj-cloud", "obj-egg", "obj-ghost", "obj-magnifier", "obj-paint-brush",
  "obj-palette", "obj-rocket", "obj-witch-hat",
] as const;
export type ObjectBodyId = (typeof OBJECT_BODY_IDS)[number];

export const BOT_BODY_IDS = [...TUANZI_BODY_IDS, ...MASCOT_BODY_IDS, ...CARVED_BODY_IDS, ...OBJECT_BODY_IDS] as const;

export type BotBodyId = (typeof BOT_BODY_IDS)[number];
export { isTuanziBody, TUANZI_BODY_IDS, type TuanziBodyId };

export const EVERYDAY_BODY_IDS = [...MASCOT_BODY_IDS, ...OBJECT_BODY_IDS] as const;

export const botBodySchema = z.enum(BOT_BODY_IDS);

/** Runtime-safe read of an untrusted persisted or streamed body id. */
export function botBodyId(value: unknown): BotBodyId {
  return botBodySchema.safeParse(value).data ?? DEFAULT_MASCOT_BODY;
}

export function isCarvedBody(value: unknown): value is CarvedBodyId {
  return (CARVED_BODY_IDS as readonly unknown[]).includes(value);
}

export function isObjectBody(value: unknown): value is ObjectBodyId {
  return (OBJECT_BODY_IDS as readonly unknown[]).includes(value);
}

export type CostumeColor = Exclude<MausColor, "silver" | "chrome">;

const festival = <Id extends CarvedBodyId>(bodies: readonly Id[], costumes: Record<CostumeColor, NoInfer<Id>>) => ({ bodies, costumes });

export const FESTIVALS = {
  halloween: festival(HALLOWEEN_BODY_IDS, {
    orange: "pumpkin",
    purple: "ghost",
    teal: "witch",
    red: "bat",
    blue: "cat",
    cyan: "skull",
    green: "monster",
    yellow: "mummy",
    coral: "vampire",
    pink: "spider",
  }),
  diwali: festival(DIWALI_BODY_IDS, {
    orange: "laddu",
    purple: "chakri",
    teal: "karanji",
    red: "rocket",
    blue: "bomb",
    cyan: "chakli",
    green: "anaar",
    yellow: "katli",
    coral: "jalebi",
    pink: "sparkler",
  }),
};

export type FestivalId = keyof typeof FESTIVALS;

export const FESTIVAL_IDS = Object.keys(FESTIVALS) as FestivalId[];

export function isFestival(value: unknown): value is FestivalId {
  return typeof value === "string" && Object.hasOwn(FESTIVALS, value);
}
