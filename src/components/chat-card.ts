import { cn } from "@/lib/cn";
import { ELEVATED_CARD } from "./elevated";

/** Matches the chat transcript column width across standard (39.5rem), wide (80rem), and full (100%) modes. */
export const CHAT_CARD_WIDTH = "w-full max-w-[min(var(--chat-bubble-max),var(--chat-card-pct))]";

/** Elevated primary surface for structured cards in chat (SheetMate lifts borderless white via styles.css). */
export const CHAT_CARD_SURFACE = `${CHAT_CARD_WIDTH} rounded-[18px] text-start ${ELEVATED_CARD}`;

/** Quiet tinted surface for contextual notes and non-blocking system notices so active cards keep hierarchy. */
export const CHAT_CARD_QUIET_SURFACE = `${CHAT_CARD_WIDTH} rounded-[16px] bg-panel ring-[0.5px] ring-inset ring-ink/[0.08] text-start`;

const CARD_BTN_FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:opacity-45";

const CARD_BTN_BASE =
  `inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[13px] font-medium leading-none transition-colors duration-[120ms] motion-reduce:transition-none [&>svg]:shrink-0 pointer-coarse:h-10 ${CARD_BTN_FOCUS}`;

const CARD_BTN_COMPACT_BASE =
  `inline-flex h-7 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[12px] font-medium leading-none transition-colors duration-[120ms] motion-reduce:transition-none [&>svg]:shrink-0 pointer-coarse:h-9 ${CARD_BTN_FOCUS}`;

/** High-emphasis card CTA: follows skin primary pill (ink-black on SheetMate, light pill on Midnight). */
export const CHAT_CARD_BTN_PRIMARY = `${CARD_BTN_BASE} ui-button-primary bg-accent text-accent-ink hover:brightness-110`;

/** Clear, tactile secondary button inside a chat card. */
export const CHAT_CARD_BTN_SECONDARY =
  `${CARD_BTN_BASE} bg-ink/[0.06] text-ink ring-1 ring-inset ring-ink/[0.09] enabled:hover:bg-ink/[0.11] enabled:active:bg-ink/[0.15]`;

/** Distinct accent-tinted secondary button for undo / confirm-adjacent card actions. */
export const CHAT_CARD_BTN_ACCENT =
  `${CARD_BTN_BASE} bg-accent/10 text-accent-text ring-1 ring-inset ring-accent/20 enabled:hover:bg-accent/16 enabled:active:bg-accent/22`;

/** Clear semantic warning button for attention-needed actions (e.g. review a waiting run). */
export const CHAT_CARD_BTN_WARNING =
  `${CARD_BTN_BASE} bg-warning/14 text-warning ring-1 ring-inset ring-warning/25 enabled:hover:bg-warning/22 enabled:active:bg-warning/28`;

/** Clear semantic danger button for destructive or stop/cancel actions. */
export const CHAT_CARD_BTN_DANGER =
  `${CARD_BTN_BASE} bg-danger/10 text-danger ring-1 ring-inset ring-danger/22 enabled:hover:bg-danger/16 enabled:active:bg-danger/22`;

/** Compact tactile button for single-line event capsules and inline notices. */
export const CHAT_CARD_BTN_COMPACT =
  `${CARD_BTN_COMPACT_BASE} bg-ink/[0.06] text-ink ring-1 ring-inset ring-ink/[0.09] enabled:hover:bg-ink/[0.11] enabled:active:bg-ink/[0.15]`;

/** Compact accent pill button (e.g. Undo / Share on an applied change row). */
export const CHAT_CARD_BTN_COMPACT_ACCENT =
  `${CARD_BTN_COMPACT_BASE} bg-accent/10 text-accent-text ring-1 ring-inset ring-accent/20 enabled:hover:bg-accent/16 enabled:active:bg-accent/22`;

export type ChatCardTone = "neutral" | "accent" | "success" | "warning" | "danger";

const ICON_BADGE_TONE: Record<ChatCardTone, string> = {
  neutral: "bg-ink/[0.06] text-ink-secondary ring-ink/[0.07]",
  accent: "bg-accent/12 text-accent-text ring-accent/20",
  success: "bg-success/12 text-success ring-success/20",
  warning: "bg-warning/14 text-warning ring-warning/22",
  danger: "bg-danger/12 text-danger ring-danger/22",
};

const STATUS_PILL_TONE: Record<ChatCardTone, string> = {
  neutral: "bg-ink/[0.06] text-ink-secondary",
  accent: "bg-accent/12 text-accent-text",
  success: "bg-success/12 text-success",
  warning: "bg-warning/14 text-warning",
  danger: "bg-danger/12 text-danger",
};

export function chatCardIconBadge(tone: ChatCardTone, className?: string): string {
  return cn("flex size-8 shrink-0 items-center justify-center rounded-[10px] ring-1 ring-inset", ICON_BADGE_TONE[tone], className);
}

export function chatCardStatusPill(tone: ChatCardTone, className?: string): string {
  return cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-medium leading-4", STATUS_PILL_TONE[tone], className);
}
