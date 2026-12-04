import { Crown } from "lucide-react";
import { useId, type CSSProperties, type ReactNode } from "react";

import { brandStatus, productName } from "@/lib/brand";
import { DEFAULT_BOT_NAME } from "@/lib/default-bot";
import { t } from "@/lib/i18n";
import { MAUS_COLORS } from "@/lib/mascot";
import { firstSentence } from "@/lib/soul";
import type { Bot } from "@/state/store";
import { mascotBodyColorSchema } from "../../shared/bot-avatar";
import { isCarvedBody, isTuanziBody } from "../../shared/bot-body";
import { engineBody } from "../../shared/object-bodies";
import { tuanziVariantFromBodyId } from "../../shared/tuanzi-bodies";
import { BotAvatar } from "./Avatar";
import { HomeCausticsBackdrop } from "./HomeCausticsBackdrop";
import { LanteraMark, LanteraWordmark } from "./SidebarSimpleTop";
import { mascotStyle, tuanziStyleForColor } from "./tuanzi/mascots";

export function isTianshuHomeBot(bot: Pick<Bot, "defaultBot" | "chiefOfStaff" | "name">): boolean {
  return Boolean(bot.defaultBot || bot.chiefOfStaff || bot.name.trim() === DEFAULT_BOT_NAME);
}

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

function TianshuRingBackdrop() {
  const uid = useId();
  const outerGradId = `tianshu-arc-outer-${uid}`;
  const midGradId = `tianshu-arc-mid-${uid}`;
  const glowGradId = `tianshu-glow-${uid}`;

  return (
    <div
      aria-hidden="true"
      data-home-wallpaper="tianshu"
      className="tianshu-ring-backdrop pointer-events-none absolute inset-0 z-0 flex select-none items-center justify-center overflow-hidden"
    >
      <svg width="820" height="820" viewBox="0 0 820 820" className="-translate-y-[9%] text-ink">
        <defs>
          <radialGradient id={glowGradId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="currentColor" stopOpacity="0.065" />
            <stop offset="55%" stopColor="currentColor" stopOpacity="0.02" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={outerGradId} x1="197" y1="-252.2" x2="320" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="currentColor" stopOpacity="0" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0.24" />
          </linearGradient>
          <linearGradient id={midGradId} x1="120.5" y1="165.8" x2="205" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="currentColor" stopOpacity="0" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0.22" />
          </linearGradient>
        </defs>

        <g transform="translate(462 358)">
          <circle cx="0" cy="0" r="240" fill={`url(#${glowGradId})`} className="tianshu-ambient-breath" />
        </g>

        <circle cx="410" cy="410" r="320" fill="none" stroke="currentColor" strokeOpacity="0.055" strokeWidth="1" />
        <circle cx="436" cy="384" r="205" fill="none" stroke="currentColor" strokeOpacity="0.055" strokeWidth="0.95" />
        <circle cx="462" cy="358" r="106" fill="none" stroke="currentColor" strokeOpacity="0.055" strokeWidth="0.9" />

        <g transform="translate(410 410)">
          <g className="tianshu-orbit-outer" data-tianshu-orbit="outer">
            <path d="M 197 -252.2 A 320 320 0 0 1 320 0" fill="none" stroke={`url(#${outerGradId})`} strokeWidth="1.25" strokeLinecap="round" />
            <circle cx="320" cy="0" r="6" fill="currentColor" fillOpacity="0.075" />
            <circle cx="320" cy="0" r="2.2" fill="currentColor" fillOpacity="0.34" />
          </g>
        </g>

        <g transform="translate(436 384)">
          <g className="tianshu-orbit-mid" data-tianshu-orbit="mid">
            <path d="M 120.5 165.8 A 205 205 0 0 0 205 0" fill="none" stroke={`url(#${midGradId})`} strokeWidth="1.15" strokeLinecap="round" />
            <circle cx="205" cy="0" r="1.8" fill="currentColor" fillOpacity="0.3" />
          </g>
        </g>

        <g transform="translate(462 358)">
          <g className="tianshu-orbit-inner" data-tianshu-orbit="inner">
            <circle cx="0" cy="0" r="106" fill="none" stroke="currentColor" strokeOpacity="0.085" strokeWidth="0.95" strokeDasharray="1.5 12" />
          </g>
        </g>

        <g transform="translate(484 336)">
          <circle cx="0" cy="0" r="3.5" fill="none" stroke="currentColor" strokeWidth="0.9" className="tianshu-star-pulse" />
          <circle cx="0" cy="0" r="3.5" fill="currentColor" fillOpacity="0.18" className="tianshu-star-core" />
        </g>
      </svg>
    </div>
  );
}

function HomeKeyHints() {
  return (
    <div
      data-home-hints=""
      className="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 text-[12px] leading-4 text-ink-tertiary"
    >
      <span className="inline-flex items-center gap-1.5">
        <kbd className="rounded bg-ink/[0.05] px-1.5 py-0.5 font-mono text-[11px] leading-none text-ink-secondary">/</kbd>
        <span>{t("home.tianshu.hintCommands")}</span>
      </span>
      <span className="inline-flex items-center gap-1.5">
        <kbd className="rounded bg-ink/[0.05] px-1.5 py-0.5 font-mono text-[11px] leading-none text-ink-secondary">@</kbd>
        <span>{t("home.tianshu.hintMention")}</span>
      </span>
    </div>
  );
}

function TianshuHomeStage({
  bot,
  composer,
  onOpenProfile,
}: {
  bot: Bot;
  composer: ReactNode;
  onOpenProfile: () => void;
}) {
  const customBrand = brandStatus().source === "file";
  const brandName = productName("en");
  const roleLabel = bot.chiefOfStaff ? t("sidebar.bot.chiefOfStaff") : bot.title?.trim() || "";
  const subtitle = roleLabel ? `${bot.name} · ${roleLabel}` : bot.name;

  return (
    <div
      data-home-stage="tianshu"
      className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-app"
    >
      <TianshuRingBackdrop />

      <div className="relative z-[2] flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-5 pb-[14vh] pt-10 sm:px-6 sm:pb-[16vh]">
        <div className="relative flex w-full max-w-[680px] flex-col items-center">
          <div className="animate-rise flex flex-col items-center text-center motion-reduce:animate-none">
            <button
              type="button"
              data-home-avatar=""
              onClick={onOpenProfile}
              title={t("chat.openBotPanel")}
              aria-label={t("chat.openProfileAria", { name: bot.name })}
              className="group flex cursor-pointer flex-col items-center rounded-2xl px-4 py-2 text-ink transition-opacity duration-[120ms] hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus motion-reduce:transition-none"
            >
              {!customBrand && (
                <LanteraMark className="mb-4 size-[42px] transition-transform duration-200 group-hover:scale-[1.03] motion-reduce:transition-none" />
              )}
              {customBrand ? (
                <span className="text-[28px] font-semibold uppercase leading-none tracking-[0.08em] text-ink">
                  {brandName}
                </span>
              ) : (
                <LanteraWordmark label={brandName} className="h-[26px]" />
              )}
            </button>

            <div
              data-home-subtitle=""
              className="mt-2 flex items-center gap-2.5 text-[12px] font-medium leading-4 tracking-[0.14em] text-ink-tertiary"
            >
              <span aria-hidden="true" className="h-px w-6 bg-ink/10" />
              <span dir="auto">{subtitle}</span>
              <span aria-hidden="true" className="h-px w-6 bg-ink/10" />
            </div>
          </div>

          <div data-home-composer="tianshu" className="relative z-[1] mt-9 w-full sm:mt-10">
            {composer}
          </div>

          <HomeKeyHints />
        </div>
      </div>
    </div>
  );
}

function cleanSummaryLine(line: string): string {
  return line
    .trim()
    .replace(/^#{1,6}\s+/, "")
    .replace(/^(?:[-*•]|\d+[.)])\s+/, "")
    .replace(/[*_`]+/g, "")
    .trim();
}

export function botHomeSummary(
  bot: Pick<Bot, "name" | "title" | "description" | "soul">,
  excluded: readonly string[] = [],
): string | null {
  const skip = new Set(
    [bot.name, bot.title, ...excluded].map((value) => value?.trim()).filter(Boolean),
  );
  const direct = bot.description?.trim() ?? "";
  if (direct && !skip.has(direct)) return direct;

  const soul = bot.soul?.trim() ?? "";
  if (!soul) return null;

  const rawLines = soul.split(/\r?\n/).map((line) => line.trim()).filter((line) => Boolean(line) && !/^[-*_]{3,}$/.test(line));
  const bodyLine = rawLines.find((line) => !/^#{1,6}\s+/.test(line)) ?? rawLines[0];
  if (!bodyLine) return null;
  const cleaned = firstSentence(cleanSummaryLine(bodyLine), 120);
  return cleaned && !skip.has(cleaned) ? cleaned : null;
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
  if (isTianshuHomeBot(bot)) {
    return <TianshuHomeStage bot={bot} composer={composer} onOpenProfile={onOpenProfile} />;
  }

  const { primary, secondary } = mascotHomePalette(bot);
  const section = bot.section?.trim() ?? "";
  const title = bot.title?.trim() ?? "";
  const roleMeta = section && title && section !== title
    ? `${section} · ${title}`
    : title || section || (bot.chiefOfStaff ? t("sidebar.bot.chiefOfStaff") : t("home.assistant.roleFallback"));
  const caption = botHomeSummary(bot, [roleMeta]);

  return (
    <div
      data-home-stage=""
      style={{
        "--home-primary": primary,
        "--home-secondary": secondary,
      } as CSSProperties}
      className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-app"
    >
      <HomeCausticsBackdrop primaryHex={primary} secondaryHex={secondary} />

      <div className="relative z-[2] flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-5 pb-[14vh] pt-10 sm:px-6 sm:pb-[16vh]">
        <div className="relative flex w-full max-w-[680px] flex-col items-center">
          <div className="animate-rise flex flex-col items-center text-center motion-reduce:animate-none">
            <button
              type="button"
              data-home-avatar=""
              onClick={onOpenProfile}
              title={t("chat.openBotPanel")}
              aria-label={t("chat.openProfileAria", { name: bot.name })}
              className="group flex cursor-pointer flex-col items-center rounded-2xl px-4 py-1.5 text-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus"
            >
              <span className="relative flex size-[104px] items-center justify-center">
                <svg
                  aria-hidden="true"
                  width="104"
                  height="104"
                  viewBox="0 0 104 104"
                  className="pointer-events-none absolute inset-0 text-ink transition-transform duration-500 ease-out group-hover:rotate-[14deg] motion-reduce:transition-none"
                >
                  <circle cx="52" cy="52" r="50.5" fill="none" stroke="currentColor" strokeOpacity="0.1" strokeWidth="1" />
                  <circle cx="53.8" cy="50.2" r="45.5" fill="none" stroke="currentColor" strokeOpacity="0.06" strokeWidth="0.85" />
                  <circle cx="87.7" cy="16.3" r="4.8" fill="var(--color-app)" />
                  <circle cx="87.7" cy="16.3" r="2.8" fill="var(--home-primary)" fillOpacity="0.82" />
                </svg>
                <span className="home-mascot-medallion relative flex size-[80px] items-center justify-center rounded-full transition-transform duration-200 group-hover:scale-[1.03] motion-reduce:transition-none">
                  <BotAvatar bot={bot} state="idle" size={60} motion="none" motionKey={0} />
                </span>
                {bot.chiefOfStaff && (
                  <span className="absolute bottom-2.5 end-2.5 flex size-[22px] items-center justify-center rounded-full bg-[#E8993A] text-white shadow-sm ring-2 ring-app">
                    <Crown size={11} strokeWidth={2} fill="currentColor" aria-hidden="true" />
                  </span>
                )}
              </span>
              <h1
                dir="auto"
                className="mt-3.5 text-[24px] font-semibold leading-[1.2] tracking-[-0.02em] text-ink transition-opacity duration-[120ms] group-hover:opacity-80 motion-reduce:transition-none sm:text-[26px]"
              >
                {bot.name}
              </h1>
            </button>

            <div
              data-home-subtitle=""
              className="mt-1.5 flex items-center gap-2.5 text-[12px] font-medium leading-4 tracking-[0.14em] text-ink-tertiary"
            >
              <span aria-hidden="true" className="h-px w-6 bg-ink/10" />
              <span dir="auto">{roleMeta}</span>
              <span aria-hidden="true" className="h-px w-6 bg-ink/10" />
            </div>

            {caption && (
              <p
                dir="auto"
                data-home-description=""
                className="mt-2.5 max-w-[440px] line-clamp-2 text-[13px] leading-[1.6] text-ink-secondary"
              >
                {caption}
              </p>
            )}
          </div>

          <div
            data-home-composer=""
            className={caption ? "relative z-[1] mt-7 w-full sm:mt-8" : "relative z-[1] mt-8 w-full sm:mt-9"}
          >
            {composer}
          </div>

          <HomeKeyHints />
        </div>
      </div>
    </div>
  );
}
