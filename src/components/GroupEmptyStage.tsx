import { Crown, Plus, Settings2, Users } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { Bot, Group } from "@/state/store";
import { BotAvatar } from "./Avatar";

function GroupWallpaperCanvas() {
  return (
    <div aria-hidden="true" data-group-empty-wallpaper="" className="pointer-events-none absolute inset-0 overflow-hidden select-none">
      <div className="group-wallpaper-mesh absolute inset-0" />
      <div className="home-orb group-orb-a" />
      <div className="home-orb group-orb-b" />
      <div className="home-orb group-orb-c" />
      <div className="group-dot-field absolute inset-0" />
      <div className="home-wallpaper-grain absolute inset-0" />
    </div>
  );
}

function memberRoleSummary(bot: Bot): { title: string | null; detail: string } {
  const title = bot.title?.trim() || null;
  const description = bot.description?.trim() || "";
  if (title && description && description !== title) {
    return { title, detail: description };
  }
  if (title) return { title: null, detail: title };
  if (description) return { title: null, detail: description };
  return { title: null, detail: t("groupEmpty.noRole") };
}

function rosterGridClass(count: number): string {
  if (count <= 1) return "max-w-[300px] grid-cols-1";
  if (count === 2 || count === 4) return "max-w-[580px] grid-cols-1 sm:grid-cols-2";
  return "max-w-[680px] grid-cols-1 sm:grid-cols-2 lg:grid-cols-3";
}

export function GroupEmptyStage({
  group,
  members,
  remoteClient,
  composer,
  onOpenMembers,
  onOpenSettings,
  onMentionBot,
}: {
  group: Group;
  members: readonly Bot[];
  remoteClient: boolean;
  composer: ReactNode;
  onOpenMembers: () => void;
  onOpenSettings: (anchor: HTMLButtonElement) => void;
  onMentionBot: (bot: Bot) => void;
}) {
  const canManage = !remoteClient && !group.dm;

  return (
    <div
      data-group-empty-stage=""
      className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden"
    >
      <GroupWallpaperCanvas />

      <div className="relative z-[2] flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-6 pb-12 pt-14">
        <div className="flex w-full max-w-[680px] flex-col items-center">
          <div className="flex flex-col items-center text-center">
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-group-empty-title=""
                onClick={(event) => onOpenSettings(event.currentTarget)}
                title={t("room.panel.open")}
                aria-label={t("room.panel.openAria", { name: group.name })}
                className="group inline-flex items-center gap-2 rounded-2xl px-3 py-1 transition-colors hover:bg-ink/[0.045] focus-visible:outline-2 focus-visible:outline-focus"
              >
                <h1 dir="auto" className="text-[26px] font-medium leading-[1.25] tracking-[-0.025em] text-ink">
                  {group.name}
                </h1>
                <Settings2
                  size={15}
                  aria-hidden="true"
                  className="shrink-0 text-ink-tertiary opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                />
              </button>
            </div>

            {group.description?.trim() && (
              <p dir="auto" className="mt-1.5 max-w-[480px] text-[13px] leading-5 text-ink-secondary">
                {group.description.trim()}
              </p>
            )}

            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              <span
                data-group-member-count={members.length}
                className="inline-flex h-7 items-center gap-1.5 rounded-full bg-composer/75 px-3 text-[12px] font-medium text-ink-secondary shadow-[0_1px_3px_rgb(60_50_40/0.05)] backdrop-blur-md"
              >
                <Users size={12.5} aria-hidden="true" className="text-ink-tertiary" />
                {t("groupEmpty.memberCount", { count: members.length })}
              </span>
              {canManage && (
                <button
                  type="button"
                  data-group-manage-members=""
                  onClick={onOpenMembers}
                  className="inline-flex h-7 items-center gap-1 rounded-full bg-ink/[0.055] px-3 text-[12px] font-medium text-ink-secondary transition-colors hover:bg-ink/[0.1] hover:text-ink focus-visible:outline-2 focus-visible:outline-focus"
                >
                  <Plus size={12.5} aria-hidden="true" />
                  {t("groupEmpty.manageMembers")}
                </button>
              )}
            </div>
          </div>

          {members.length > 0 ? (
            <div
              data-group-member-roster=""
              className={cn("mt-6 grid w-full gap-2.5", rosterGridClass(members.length))}
            >
              {members.map((member) => {
                const { title, detail } = memberRoleSummary(member);
                return (
                  <button
                    key={member.id}
                    type="button"
                    data-group-member-card={member.id}
                    onClick={() => onMentionBot(member)}
                    title={t("groupEmpty.mentionTitle", { name: member.name })}
                    className="group relative flex flex-col gap-2 rounded-[16px] bg-composer/80 p-3.5 text-left shadow-[0_2px_10px_-3px_rgb(60_50_40/0.06)] backdrop-blur-md transition-all duration-150 hover:-translate-y-[1px] hover:bg-composer hover:shadow-[0_8px_24px_-6px_rgb(60_50_40/0.11)] focus-visible:outline-2 focus-visible:outline-focus motion-reduce:transition-none"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="relative flex shrink-0">
                        <BotAvatar bot={member} state="idle" size={34} motion="none" motionKey={0} animated={false} />
                        {member.chiefOfStaff && (
                          <span className="absolute -bottom-0.5 -end-0.5 flex size-4 items-center justify-center rounded-full bg-[#E8993A] text-white ring-[1.5px] ring-composer">
                            <Crown size={9} strokeWidth={2} fill="currentColor" aria-hidden="true" />
                          </span>
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span dir="auto" className="truncate text-[14px] font-semibold leading-5 text-ink">
                            {member.name}
                          </span>
                          <span className="ms-auto shrink-0 text-[11px] font-medium text-ink-tertiary opacity-0 transition-opacity group-hover:opacity-100">
                            @
                          </span>
                        </div>
                        {title && (
                          <div dir="auto" className="truncate text-[11.5px] leading-4 text-ink-tertiary">
                            {title}
                          </div>
                        )}
                      </div>
                    </div>
                    <p dir="auto" className="line-clamp-2 text-[12px] leading-[1.45] text-ink-secondary">
                      {detail}
                    </p>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="mt-6 flex w-full max-w-[360px] flex-col items-center gap-3 rounded-[18px] bg-composer/80 px-6 py-6 text-center shadow-[0_2px_10px_-3px_rgb(60_50_40/0.06)] backdrop-blur-md">
              <span className="flex size-10 items-center justify-center rounded-full bg-ink/[0.06] text-ink-secondary">
                <Users size={18} aria-hidden="true" />
              </span>
              <p className="text-[13.5px] text-ink-secondary">{t("groupEmpty.noMembers")}</p>
              {canManage && (
                <button
                  type="button"
                  onClick={onOpenMembers}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-medium text-app transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-focus"
                >
                  <Plus size={13.5} aria-hidden="true" />
                  {t("groupEmpty.addMembers")}
                </button>
              )}
            </div>
          )}

          <div data-group-empty-composer="" className="mt-7 w-full max-w-[640px]">
            {composer}
          </div>
        </div>
      </div>
    </div>
  );
}
