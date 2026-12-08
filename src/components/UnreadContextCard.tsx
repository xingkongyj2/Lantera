import type { Message } from "@/state/store";
import { activeLocale, t } from "@/lib/i18n";
import { localizedRelativeTime } from "@/lib/relative-time";
import { hasUnreadContextContent, unreadContextCitations, unreadContextContent, type UnreadContextAttachment } from "@/lib/unread-context";

function attachmentLabel(kind: UnreadContextAttachment): string {
  if (kind === "images") return t("chat.unreadContext.images");
  if (kind === "files") return t("chat.unreadContext.files");
  return `${t("chat.unreadContext.images")} / ${t("chat.unreadContext.files")}`;
}

/** The message that started the turn waiting above the unread divider, shown at the top of the conversation. */
export function UnreadContextCard({
  message,
  onJump,
  onClose,
}: {
  message: Message;
  onJump: () => void;
  onClose: () => void;
}) {
  const content = unreadContextContent(message);
  if (!hasUnreadContextContent(content)) return null;
  const { shown: citations, hidden: hiddenCitations } = unreadContextCitations(content.citations);
  return (
    <div
      className="pointer-events-none flex w-full justify-center px-4 pb-2 pt-3.5"
      data-unread-context-card
      data-testid="unread-context-card"
    >
      <div className="chat-find-pill pointer-events-auto w-full max-w-[480px] rounded-2xl bg-composer px-4 py-3">
        <div data-unread-context-header className="flex min-w-0 items-center gap-1.5">
          <span className="shrink-0 text-[12px] font-medium text-ink-secondary">{t("chat.unreadContext.title")}</span>
          <span aria-hidden="true" className="text-[11px] text-ink-tertiary/60">·</span>
          <span className="shrink-0 text-[11px] tabular-nums text-ink-tertiary">{localizedRelativeTime(message.at, activeLocale())}</span>
        </div>
        {/* Each part carries its own line limit, so the card grows to fit them instead of cutting a citation in half. */}
        <div className="mt-1.5" data-unread-context-body>
          {content.text && (
            <div dir="auto" data-unread-context-text className="line-clamp-2 whitespace-pre-wrap [overflow-wrap:anywhere] text-[13.5px] leading-[1.55] text-ink">
              {content.text}
            </div>
          )}
          {citations.map((citation) => (
            <div key={citation.id} className="mt-1.5 rounded-lg border-s-2 border-ink/20 bg-ink/[0.035] px-2.5 py-1.5" data-unread-context-citation>
              <div className="text-[10px] font-medium tracking-wide text-ink-tertiary">{t("chat.citation.quoted")}</div>
              <div dir="auto" data-unread-context-quote className="mt-0.5 line-clamp-2 whitespace-pre-wrap break-words text-[12px] leading-relaxed text-ink">{citation.quote}</div>
              {citation.comment && (
                <div data-unread-context-comment className="mt-1 line-clamp-2 text-[12px] text-ink-secondary">
                  <span className="font-medium text-ink">{t("chat.citation.comment")}</span> {citation.comment}
                </div>
              )}
            </div>
          ))}
          {content.attachment && (
            <div className="mt-1 text-[13px] text-ink-secondary">{attachmentLabel(content.attachment)}</div>
          )}
        </div>
        {hiddenCitations > 0 && (
          <div className="mt-1.5 text-[11px] text-ink-tertiary">{t("chat.unreadContext.moreCitations", { count: hiddenCitations })}</div>
        )}
        <div data-unread-context-actions className="mt-2.5 flex items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={onJump}
            className="ui-button ui-button-sm"
          >
            {t("chat.citation.goToSource")}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="ui-button ui-button-sm ui-button-primary"
          >
            {t("common.close")}
          </button>
        </div>
      </div>
    </div>
  );
}
