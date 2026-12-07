import { ImagePlus, Loader2, RotateCcw, Trash2 } from "lucide-react";

import type { Bot } from "@/state/store";
import { cn } from "@/lib/cn";
import { type MausMotion, type MausState } from "@/lib/mascot";
import { BOT_AVATAR_CROPS } from "../../shared/bot-avatar";
import { BotAvatar } from "./Avatar";
import { TuanziPicker } from "./tuanzi";
import { AvatarImageGenerator } from "./AvatarImageGenerator";
import { AvatarFraming, RESET_MASCOT_PATCH, useAvatarImage, type AvatarPatch } from "./avatar-editing";
import {
  settingsBtnCls,
  settingsCardCls,
  settingsQuietBtnCls,
  settingsSectionTitleCls,
  settingsSegmentedItemCls,
  settingsSegmentedTrackCls,
} from "./bot-settings/field";
import { t } from "@/lib/i18n";

export function BotProfileAvatarCard({
  bot,
  activeState,
  mascotMotion,
  onPatch,
}: {
  bot: Bot;
  activeState: MausState;
  mascotMotion: { kind: Exclude<MausMotion, "none">; nonce: number } | null;
  onPatch: (patch: AvatarPatch) => void;
}) {
  const { fileRef, crop, uploading, generating, busy, error, upload, removeImage, generate } = useAvatarImage(bot, onPatch);

  return (
    <div className={settingsCardCls} data-bot-avatar-card="">
      <div className="flex items-center justify-between gap-2">
        <span className={settingsSectionTitleCls}>{t("botIdentity.avatar")}</span>
        <button
          type="button"
          disabled={busy}
          onClick={() => onPatch(RESET_MASCOT_PATCH)}
          className={settingsQuietBtnCls}
        >
          <RotateCcw size={12} aria-hidden="true" />
          {t("botIdentity.resetMascot")}
        </button>
      </div>

      <div className="mt-3">
        {crop !== "mascot" && bot.avatarUrl ? (
          <AvatarFraming bot={bot} disabled={busy} onPatch={onPatch} />
        ) : (
          <div
            data-screen-empty="true"
            className="computer-screen-frame flex items-center justify-center py-5"
          >
            <BotAvatar
              bot={bot}
              state={activeState}
              size={96}
              motion={mascotMotion?.kind ?? "none"}
              motionKey={mascotMotion?.nonce ?? 0}
            />
          </div>
        )}

        <div className="mt-3 flex items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            className="sr-only"
            onChange={(event) => void upload(event.target.files?.[0])}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            className={cn(settingsBtnCls, "h-9 flex-1 text-[13px]")}
          >
            {uploading ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />}
            {t("botIdentity.uploadImage")}
          </button>
          {bot.avatarUrl && (
            <button
              type="button"
              onClick={removeImage}
              disabled={busy}
              aria-label={t("botIdentity.removeAvatar")}
              title={t("botIdentity.removeImage")}
              className="flex size-9 shrink-0 items-center justify-center rounded-xl text-ink-secondary transition-colors hover:bg-danger/10 hover:text-danger disabled:opacity-50"
            >
              <Trash2 size={14} />
            </button>
          )}
        </div>
        <div className="mt-1.5 text-center text-[11.5px] text-ink-tertiary">{t("botIdentity.imageTypes")}</div>

        <div className="mb-2 mt-4 flex items-center justify-between">
          <span className="text-[12px] font-medium text-ink-secondary">{t("botIdentity.shape")}</span>
        </div>
        <div className={cn(settingsSegmentedTrackCls, "grid grid-cols-4")}>
          {BOT_AVATAR_CROPS.map((candidate) => (
            <button
              key={candidate}
              type="button"
              disabled={busy}
              aria-pressed={crop === candidate}
              onClick={() => onPatch({ avatarCrop: candidate })}
              className={settingsSegmentedItemCls(crop === candidate)}
            >
              {t(`botIdentity.crop.${candidate}` as never)}
            </button>
          ))}
        </div>

        {crop === "mascot" && (
          <div className="mt-3.5 rounded-xl bg-ink/[0.025] p-1.5 ring-1 ring-inset ring-ink/[0.05]">
            <TuanziPicker
              selectedBody={bot.mascotBody ?? null}
              disabled={busy}
              onSelect={(id) => onPatch({ mascotBody: id, avatarCrop: "mascot" })}
            />
          </div>
        )}

        <AvatarImageGenerator
          botLabel={bot.title || bot.name}
          disabled={uploading}
          generating={generating}
          onGenerate={generate}
        />

        {error && <div role="alert" className="mt-3 text-[12px] text-danger">{error}</div>}
      </div>
    </div>
  );
}
