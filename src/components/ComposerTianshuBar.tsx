import { Square } from "lucide-react";
import type { CSSProperties } from "react";

import { approvalModeFor } from "../../shared/approval-mode";
import type { FollowUp } from "../../shared/follow-up";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { Bot, Task } from "@/state/store";
import { ApprovalChip, ComposerPlusMenu, GoalToggle } from "./ComposerPlusMenu";
import { ComposerSendButton, type FollowUpMenu } from "./ComposerSendButton";
import { ModelPicker } from "./ModelPicker";
import { PlaceMark } from "./PlaceChip";
import { SIMPLE_CONTROL } from "./composer-simple";
import type { ApprovalChoice } from "./thread-approval";

export function ComposerTianshuBar({
  profile,
  bot,
  placeTask,
  locked,
  hasContent,
  stoppable,
  waits,
  disabled,
  sendLabel,
  sendTitle,
  sendLook,
  followUpMenu,
  goal,
  teach,
  approvalChoice,
  onAttach,
  onInterrupt,
  onSend,
  onChooseFollowUp,
}: {
  profile?: Bot;
  bot?: Bot;
  placeTask?: Pick<Task, "surface" | "surfaceAuto"> | null;
  locked: boolean;
  hasContent: boolean;
  stoppable: boolean;
  waits: boolean;
  disabled: boolean;
  sendLabel: string;
  sendTitle: string;
  sendLook: { className: string; style?: CSSProperties };
  followUpMenu?: FollowUpMenu;
  goal?: { on: boolean; onToggle: () => void; solo?: boolean };
  teach?: () => void;
  approvalChoice?: ApprovalChoice;
  onAttach: () => void;
  onInterrupt: () => void;
  onSend: (alternate: boolean) => void;
  onChooseFollowUp: (followUp: FollowUp) => void;
}) {
  return (
    <div data-tianshu-composer-bar="" className="flex flex-wrap items-center gap-1.5 px-3.5 pb-3 pt-1">
      {!locked && <ComposerPlusMenu card onAttach={onAttach} goal={goal} teach={teach} />}
      {!locked && goal?.on && <GoalToggle {...goal} />}
      {!locked && approvalChoice && profile && bot && approvalModeFor(bot) !== approvalModeFor(profile) && (
        <ApprovalChip choice={approvalChoice} quiet />
      )}
      {!locked && bot && <PlaceMark bot={bot} task={placeTask} />}
      <div data-composer-actions className="ms-auto flex items-center gap-2">
        {bot && <ModelPicker key={bot.threadId} bot={bot} threadId={bot.threadId} quiet filled />}
        {stoppable && !locked && (
          <button
            onClick={onInterrupt}
            aria-label={t("chat.stopTurn")}
            data-composer-stop={hasContent ? "beside" : "slot"}
            className={cn(
              "flex shrink-0 items-center justify-center rounded-full",
              hasContent ? SIMPLE_CONTROL : "size-9 bg-ink text-app hover:opacity-90",
            )}
            title={t("chat.stop")}
          >
            <Square size={12} className="fill-current" />
          </button>
        )}
        {!locked && !(stoppable && !hasContent) && (
          <ComposerSendButton
            compact={false}
            prominent
            idle={!hasContent}
            waits={waits}
            label={sendLabel}
            title={sendTitle}
            look={sendLook}
            disabled={disabled}
            onSend={onSend}
            menu={followUpMenu}
            onChoose={onChooseFollowUp}
          />
        )}
      </div>
    </div>
  );
}
