import { TUANZI_BODY_IDS, type TuanziBodyId } from "../shared/tuanzi-bodies.ts";
import { MAUS_COLOR_NAMES, type MausColor } from "../shared/wire.ts";

export const STARTER_COLORS: readonly MausColor[] = MAUS_COLOR_NAMES.filter((color) => color !== "silver" && color !== "chrome");
const ROTATION: readonly MausColor[] = ["green", "blue", "red", "orange", "purple", "cyan", "pink", "yellow", "teal", "coral"];

/** The colour of the bot made `index`-th when nothing else picks one. */
export const rotationColor = (index: number): MausColor => ROTATION[index % ROTATION.length]!;

function colorForTuanziBody(body: TuanziBodyId, fallback: MausColor): MausColor {
  if (body.startsWith("tuanzi-sage-")) return "green";
  if (body.startsWith("tuanzi-mist-")) return "blue";
  if (body.startsWith("tuanzi-indigo-") || body.startsWith("tuanzi-taro-")) return "purple";
  if (body.startsWith("tuanzi-oat-")) return "yellow";
  if (body.startsWith("tuanzi-peach-")) return "orange";
  if (body.startsWith("tuanzi-rose-")) return "pink";
  return fallback;
}

/** A new bot's first look: a random 小团子 character no bot here wears yet when one is left, paired with a matching colour. */
export function freshLook(
  bots: ReadonlyArray<{ color: MausColor; mascotBody?: string | null }>,
  random: () => number = Math.random,
): { color: MausColor; mascotBody: TuanziBodyId } {
  const unwornBodies = TUANZI_BODY_IDS.filter((body) => !bots.some((bot) => bot.mascotBody === body));
  const bodyPool = unwornBodies.length ? unwornBodies : TUANZI_BODY_IDS;
  const mascotBody = bodyPool[Math.min(bodyPool.length - 1, Math.floor(random() * bodyPool.length))]!;
  const unwornColors = STARTER_COLORS.filter((color) => !bots.some((bot) => bot.color === color));
  const colorPool = unwornColors.length ? unwornColors : STARTER_COLORS;
  const fallbackColor = colorPool[Math.min(colorPool.length - 1, Math.floor(random() * colorPool.length))]!;
  return { color: colorForTuanziBody(mascotBody, fallbackColor), mascotBody };
}
