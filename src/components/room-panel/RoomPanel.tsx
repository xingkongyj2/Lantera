import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, FileText, Folder, MessagesSquare, Users, X } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { closeRoomPanel } from "@/lib/room-panel";
import { responderShortLabel } from "@/lib/room-responder";
import type { LocaleKey } from "@/locales";
import { useStore, type Bot, type Group } from "@/state/store";
import { BotAvatar } from "../Avatar";
import { useCaptionChrome } from "../DesktopCapabilities";
import { ManageMembersPanel } from "../ManageMembersPanel";
import { useBulletinEditor } from "../RoomBulletin";
import { RoomMoreMenu } from "../RoomMoreMenu";
import { RoomWorkingFolder, roomWorkingFolder } from "../RoomWorkingFolder";
import { Card, NavRow, PageHeader, roundButtonCls, rowCls, RowIcon, RowText } from "../bot-panel/rows";
import { sidePanelCls } from "../bot-panel/side-panel";
import { ResponderPage } from "./ResponderPage";

type RoomPage = "responder" | "folder";

const PAGES: Record<RoomPage, { title: LocaleKey; intro: LocaleKey }> = {
  responder: { title: "room.panel.whoResponds", intro: "room.panel.responder.intro" },
  folder: { title: "room.folder.title", intro: "room.folder.detail" },
};

function RoomHero({ group, members }: { group: Group; members: Bot[] }) {
  return (
    <div className="flex flex-col items-center text-center">
      <div data-room-panel-faces className="mt-0.5 flex -space-x-3">
        {members.slice(0, 3).map((member) => (
          <BotAvatar key={member.id} bot={member} state="happy" size={52} animated={false} />
        ))}
      </div>
      <h2 id="room-panel-title" className="mt-2.5 max-w-full truncate px-1.5 text-[18px] font-semibold text-ink">{group.name}</h2>
      {group.description && <p className="mt-px line-clamp-2 max-w-full text-[13px] text-ink-secondary">{group.description}</p>}
    </div>
  );
}

function InstructionsRow({ group }: { group: Group }) {
  const bulletin = useBulletinEditor(group);
  const editRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const refocus = useRef(false);

  useEffect(() => {
    if (bulletin.open) {
      const textarea = textareaRef.current;
      if (textarea) {
        textarea.focus();
        const end = textarea.value.length;
        textarea.setSelectionRange(end, end);
      }
      return;
    }
    if (!refocus.current) return;
    refocus.current = false;
    editRef.current?.focus();
  }, [bulletin.open]);

  const closeWithCancel = () => {
    refocus.current = true;
    bulletin.cancel();
  };

  const closeWithSave = () => {
    refocus.current = true;
    bulletin.save();
  };

  const onDialogKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeWithCancel();
      return;
    }
    if (event.key === "Tab") {
      const dialog = dialogRef.current;
      if (!dialog) return;
      const controls = [
        ...dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ];
      if (!controls.length) return;
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  };

  const onTextareaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      event.stopPropagation();
      closeWithSave();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeWithCancel();
    }
  };

  return (
    <>
      <button
        ref={editRef}
        type="button"
        data-panel-edit="instructions"
        aria-label={`${t("botSettings.simple.edit")}: ${t("room.panel.instructions")}`}
        onClick={bulletin.start}
        className={cn(rowCls, "w-full text-left hover:bg-ink/[0.03]")}
      >
        <RowIcon icon={FileText} />
        <RowText title={t("room.panel.instructions")} />
        <ChevronRight size={15} className="shrink-0 text-ink-tertiary" aria-hidden="true" />
      </button>

      {bulletin.open && createPortal(
        <div
          data-panel-scrim="instructions"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/28 p-5 backdrop-blur-[4px] sm:p-8"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeWithCancel();
          }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="room-instructions-title"
            data-panel-dialog="instructions"
            data-panel-row="instructions"
            onKeyDown={onDialogKeyDown}
            className="flex h-[min(68vh,540px)] w-full max-w-[660px] flex-col overflow-hidden rounded-[20px] bg-composer shadow-[0_24px_64px_-16px_rgb(0_0_0/0.22),0_2px_8px_rgb(0_0_0/0.06)]"
          >
            <div className="flex shrink-0 items-center justify-between gap-3 px-6 pt-5 pb-2">
              <div className="flex min-w-0 items-baseline gap-2.5">
                <h2 id="room-instructions-title" className="shrink-0 text-[16px] font-semibold tracking-[-0.015em] text-ink">
                  {t("room.panel.instructions")}
                </h2>
                <span dir="auto" className="truncate text-[13px] text-ink-tertiary">
                  {group.name}
                </span>
              </div>
              <button
                type="button"
                data-panel-close="instructions"
                onClick={closeWithCancel}
                aria-label={t("botSettings.simple.close")}
                className="flex size-8 shrink-0 items-center justify-center rounded-full text-ink-tertiary transition-colors hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-2 focus-visible:outline-focus"
              >
                <X size={16} className="pointer-events-none" />
              </button>
            </div>

            <textarea
              ref={textareaRef}
              autoFocus
              dir="auto"
              aria-label={t("room.panel.instructions")}
              value={bulletin.draft}
              onChange={(event) => bulletin.setDraft(event.target.value)}
              onKeyDown={onTextareaKeyDown}
              placeholder={t("room.bulletin.placeholder")}
              className="min-h-0 w-full flex-1 resize-none bg-transparent px-6 py-3 text-[14.5px] leading-[1.8] text-ink outline-none placeholder:text-ink-tertiary"
            />

            <div className="flex shrink-0 items-center justify-end gap-2 px-6 pt-2 pb-5">
              <button
                type="button"
                data-panel-cancel="instructions"
                onClick={closeWithCancel}
                className="inline-flex h-8 items-center justify-center rounded-full px-3.5 text-[13px] text-ink-secondary transition-colors hover:bg-ink/[0.05] hover:text-ink focus-visible:outline-2 focus-visible:outline-focus"
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                data-panel-done="instructions"
                onClick={closeWithSave}
                className="inline-flex h-8 items-center justify-center rounded-full bg-ink px-4 text-[13px] font-medium text-app transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                {t("common.save")}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

export function RoomPanel({ group, overlay = false }: { group: Group; overlay?: boolean }) {
  const { state } = useStore();
  const { dragProps } = useCaptionChrome();
  const [page, setPage] = useState<RoomPage | null>(null);
  const [membersOpen, setMembersOpen] = useState(false);
  const dialogRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const membersRowRef = useRef<HTMLButtonElement>(null);
  const leftPage = useRef<RoomPage | null>(null);
  const members = useMemo(
    () => group.memberIds.map((id) => state.bots.find((bot) => bot.id === id)).filter((bot): bot is Bot => Boolean(bot)),
    [group.memberIds, state.bots],
  );
  const folder = roomWorkingFolder(group);
  const closeMembers = useCallback(() => setMembersOpen(false), []);

  const openPage = (next: RoomPage) => {
    setPage(next);
    bodyRef.current?.scrollTo({ top: 0 });
  };
  const back = () => {
    leftPage.current = page;
    setPage(null);
  };

  // The row or Back button that was pressed is gone with the view it sat in: focus moves to its counterpart, so the
  // next Escape still lands in the panel.
  useEffect(() => {
    if (page !== null) {
      bodyRef.current?.querySelector<HTMLElement>("[data-panel-back]")?.focus();
    } else if (leftPage.current) {
      bodyRef.current?.querySelector<HTMLElement>(`[data-panel-page="${leftPage.current}"]`)?.focus();
      leftPage.current = null;
    }
  }, [page]);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.focus();
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (dialog && event.target instanceof Node && !dialog.contains(event.target)) return;
      event.preventDefault();
      closeRoomPanel({ refocus: true });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || event.defaultPrevented || page === null) return;
    event.preventDefault();
    event.stopPropagation();
    back();
  };

  return (
    <>
      <aside
        ref={dialogRef}
        role="dialog"
        aria-labelledby="room-panel-title"
        tabIndex={-1}
        data-room-panel
        onKeyDown={onKeyDown}
        className={sidePanelCls(overlay, true)}
      >
        <div {...dragProps} className="flex h-[52px] shrink-0 items-center justify-end gap-2 px-3.5">
          <RoomMoreMenu group={group} />
          <button type="button" onClick={() => closeRoomPanel({ refocus: true })} aria-label={t("botSettings.simple.close")} className={roundButtonCls}>
            <X size={16} className="pointer-events-none" />
          </button>
        </div>

        <div ref={bodyRef} className="@container relative min-h-0 flex-1 overflow-y-auto px-5 pb-7">
          {page === null ? (
            <>
              <RoomHero group={group} members={members} />
              <Card>
                <NavRow
                  data-panel-page="responder"
                  icon={MessagesSquare}
                  title={t("room.panel.whoResponds")}
                  value={responderShortLabel(group, members)}
                  onClick={() => openPage("responder")}
                />
                <NavRow
                  data-panel-page="folder"
                  icon={Folder}
                  title={t("room.folder.title")}
                  value={folder?.name ?? t("room.panel.folder.own")}
                  tooltip={folder?.path}
                  onClick={() => openPage("folder")}
                />
                <InstructionsRow group={group} />
                <NavRow
                  ref={membersRowRef}
                  data-panel-row="members"
                  icon={Users}
                  title={t("room.panel.members")}
                  value={String(members.length)}
                  onClick={() => setMembersOpen(true)}
                />
              </Card>
            </>
          ) : (
            <div data-panel-page-view={page}>
              <span id="room-panel-title" className="sr-only">{group.name}</span>
              <PageHeader back={group.name} title={t(PAGES[page].title)} intro={t(PAGES[page].intro)} onBack={back} />
              <div className="mt-4 flex flex-col gap-3">
                {page === "responder" ? <ResponderPage group={group} members={members} /> : <RoomWorkingFolder group={group} heading={false} />}
              </div>
            </div>
          )}
        </div>
      </aside>
      {membersOpen && createPortal(
        <ManageMembersPanel group={group} onClose={closeMembers} triggerRef={membersRowRef} />,
        document.body,
      )}
    </>
  );
}
