import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { REPLY_STYLES, type ReplyStyle } from "../../../shared/reply-style";
import { settingsCardCls, settingsSectionTitleCls } from "./field";
import type { BotPatch } from "./useBotSettingsDerived";

export const REPLY_STYLE_LABELS = {
  default: ["botSettings.replyStyle.default", "botSettings.replyStyle.defaultHint"],
  conversational: ["botSettings.replyStyle.conversational", "botSettings.replyStyle.conversationalHint"],
} as const satisfies Record<ReplyStyle, readonly [string, string]>;

export function ReplyStyleField({ bot, patch }: { bot: Bot; patch: (patch: BotPatch) => void }) {
  const current: ReplyStyle = bot.replyStyle ?? "default";
  return (
    <div className={cn(settingsCardCls, "flex flex-col gap-3")} data-reply-style>
      <div>
        <div className={settingsSectionTitleCls}>{t("botSettings.replyStyle.title")}</div>
        <div className="mt-0.5 text-[12.5px] text-ink-secondary">{t("botSettings.replyStyle.subtitle")}</div>
      </div>
      <div role="radiogroup" aria-label={t("botSettings.replyStyle.title")} className="flex flex-col gap-2">
        {REPLY_STYLES.map((style) => (
          <label
            key={style}
            className={cn(
              "flex cursor-pointer items-start gap-2.5 rounded-xl px-3 py-2 text-[13px] text-ink transition-colors",
              current === style ? "bg-ink/[0.055] ring-1 ring-inset ring-ink/15" : "hover:bg-ink/[0.03]",
            )}
          >
            <input
              type="radio"
              className="mt-1 accent-ink"
              name={`reply-style-${bot.id}`}
              value={style}
              checked={current === style}
              onChange={() => patch({ replyStyle: style })}
            />
            <span>
              <span className="font-medium">{t(REPLY_STYLE_LABELS[style][0])}</span>
              <span className="mt-0.5 block text-[12px] text-ink-secondary">{t(REPLY_STYLE_LABELS[style][1])}</span>
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}
