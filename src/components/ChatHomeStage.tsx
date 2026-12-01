import { Crown } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";

import { t } from "@/lib/i18n";
import { MAUS_COLORS } from "@/lib/mascot";
import type { Bot } from "@/state/store";
import { mascotBodyColorSchema } from "../../shared/bot-avatar";
import { isCarvedBody, isTuanziBody } from "../../shared/bot-body";
import { engineBody } from "../../shared/object-bodies";
import { tuanziVariantFromBodyId } from "../../shared/tuanzi-bodies";
import { BotAvatar } from "./Avatar";
import { mascotStyle, tuanziStyleForColor } from "./tuanzi/mascots";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function hexToHsl(hex: string): [number, number, number] {
  const r = Number.parseInt(hex.slice(1, 3), 16) / 255;
  const g = Number.parseInt(hex.slice(3, 5), 16) / 255;
  const b = Number.parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] =
    hue < 60 ? [c, x, 0]
      : hue < 120 ? [x, c, 0]
        : hue < 180 ? [0, c, x]
          : hue < 240 ? [0, x, c]
            : hue < 300 ? [x, 0, c]
              : [c, 0, x];
  const ch = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, "0");
  return `#${ch(r)}${ch(g)}${ch(b)}`;
}

function hueDistance(a: number, b: number): number {
  const diff = Math.abs(((a - b + 540) % 360) - 180);
  return diff;
}

function silkPairFromHue(baseHex: string, companionHex?: string): { primary: string; secondary: string } {
  const [h, s, l] = hexToHsl(baseHex);
  const primary = hslToHex(h, clamp(s, 0.42, 0.82), clamp(l, 0.52, 0.66));

  if (companionHex && /^#[0-9a-f]{6}$/i.test(companionHex)) {
    const [ch, cs, cl] = hexToHsl(companionHex);
    if (cs >= 0.2 && hueDistance(h, ch) <= 48) {
      const secondary = hslToHex(ch, clamp(cs * 0.86, 0.4, 0.78), clamp(cl, 0.62, 0.76));
      if (secondary.toLowerCase() !== primary.toLowerCase()) return { primary, secondary };
    }
  }

  return {
    primary,
    secondary: hslToHex(h + 24, clamp(s * 0.82, 0.38, 0.74), clamp(l + 0.09, 0.62, 0.76)),
  };
}

export function mascotHomePalette(bot: Pick<Bot, "mascotBody" | "mascotBodyColor" | "color">): {
  primary: string;
  secondary: string;
} {
  const bodyId = bot.mascotBody ?? undefined;
  const custom = mascotBodyColorSchema.safeParse(bot.mascotBodyColor).data;

  if (isCarvedBody(bodyId) || (!isTuanziBody(bodyId) && engineBody(bodyId))) {
    const fill = custom ?? MAUS_COLORS[bot.color] ?? MAUS_COLORS.green;
    const [, s, l] = hexToHsl(fill);
    if (s < 0.14 || l < 0.12 || l > 0.92) {
      return { primary: "#7c8596", secondary: "#aeb7c6" };
    }
    return silkPairFromHue(fill);
  }

  const variant = tuanziVariantFromBodyId(bodyId);
  const style = variant ? mascotStyle(variant) : tuanziStyleForColor(bot.color, custom);
  const [, s, l] = hexToHsl(style.body);

  // Dark ink mascots (#111113): pair soft graphite mist with the mascot's own accessory accent (e.g. party blue or sprout green).
  if (l < 0.14) {
    const accent = style.accent || "#22b573";
    const [ah, as, al] = hexToHsl(accent);
    return {
      primary: hslToHex(ah, clamp(as * 0.24, 0.1, 0.2), 0.46),
      secondary: hslToHex(ah, clamp(as, 0.52, 0.8), clamp(al + 0.06, 0.54, 0.68)),
    };
  }

  // Light cream/white mascots (#fffdf8): pair warm shade tone with the mascot's authored blush or accent.
  if (l > 0.9 || s < 0.14) {
    const warmBase = style.shade && hexToHsl(style.shade)[1] >= 0.14 ? style.shade : "#dfd2c0";
    const [wh, ws] = hexToHsl(warmBase);
    const primary = hslToHex(wh, clamp(ws + 0.14, 0.34, 0.52), 0.68);
    const companion = style.blush ?? style.accent ?? "#e8c4b4";
    const [ch, cs, cl] = hexToHsl(companion);
    return {
      primary,
      secondary: hslToHex(ch, clamp(cs * 0.8, 0.44, 0.72), clamp(cl, 0.66, 0.78)),
    };
  }

  return silkPairFromHue(style.body, style.blush);
}

export function ChatHomeStage({
  bot,
  composer,
  onOpenProfile,
}: {
  bot: Bot;
  composer: ReactNode;
  onOpenProfile: () => void;
}) {
  const { primary, secondary } = mascotHomePalette(bot);

  return (
    <div
      data-home-stage=""
      style={{
        "--home-primary": primary,
        "--home-secondary": secondary,
      } as CSSProperties}
      className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-app"
    >
      <div aria-hidden="true" data-home-wallpaper="" className="home-silk-backdrop pointer-events-none absolute inset-0 z-0 select-none">
        <div className="home-silk-glow home-silk-primary" />
        <div className="home-silk-glow home-silk-secondary" />
      </div>

      <div className="relative z-[2] flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-6 pb-12 pt-14">
        <div className="relative flex w-full max-w-[600px] flex-col items-center">
          <button
            type="button"
            data-home-avatar=""
            onClick={onOpenProfile}
            title={t("chat.openBotPanel")}
            aria-label={t("chat.openProfileAria", { name: bot.name })}
            className="home-avatar-orb group relative z-[1] flex size-[106px] cursor-pointer items-center justify-center rounded-full bg-composer/92 backdrop-blur-md transition-transform duration-200 hover:-translate-y-0.5 hover:scale-[1.04] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus motion-reduce:transition-none"
          >
            <BotAvatar bot={bot} state="idle" size={72} motion="none" motionKey={0} />
            {bot.chiefOfStaff && (
              <span className="absolute bottom-1.5 end-1.5 flex size-[22px] items-center justify-center rounded-full bg-[#E8993A] text-white shadow-sm ring-2 ring-composer">
                <Crown size={11} strokeWidth={2} fill="currentColor" aria-hidden="true" />
              </span>
            )}
          </button>

          <h1
            dir="auto"
            className="relative z-[1] mt-5 text-center text-[25px] font-medium leading-[1.25] tracking-[-0.02em] text-ink"
          >
            {bot.name}
          </h1>

          <div data-home-composer="" className="relative z-[1] mt-7 w-full">
            {composer}
          </div>
        </div>
      </div>
    </div>
  );
}
