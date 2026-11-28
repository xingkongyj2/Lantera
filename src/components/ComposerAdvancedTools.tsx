import { approvalModeFor } from "../../shared/approval-mode";
import { personPin, type Place } from "@/lib/place";
import type { Bot, Task } from "@/state/store";
import { ApprovalChip, GoalToggle } from "./ComposerPlusMenu";
import { ModelPicker } from "./ModelPicker";
import { PhonePlus } from "./PhonePlus";
import { PlaceChip } from "./PlaceChip";
import type { ApprovalChoice } from "./thread-approval";

export function ComposerAdvancedTools({ profile, bot, task, locked, remoteClient, onAttach, goal, teach, approval, onPin }: {
  profile?: Bot;
  bot?: Bot;
  task?: Pick<Task, "surface" | "surfaceAuto"> | null;
  locked: boolean;
  remoteClient: boolean;
  onAttach: () => void;
  goal?: { on: boolean; onToggle: () => void; solo?: boolean };
  teach?: () => void;
  approval?: ApprovalChoice;
  onPin: (surface: Place | null) => void;
}) {
  const place = bot && !remoteClient ? { bot, task, disabled: Boolean(bot.busy), onPin } : undefined;
  const ownLevel = approval && profile && bot && approvalModeFor(bot) !== approvalModeFor(profile);
  return (
    <div data-composer-tools className="flex min-w-0 flex-wrap items-center gap-1">
      {!locked && (
        <PhonePlus quiet onAttach={onAttach} goal={goal} teach={teach}
          approval={approval && bot && { name: bot.name, choice: approval }} place={place} />
      )}
      {bot && <ModelPicker key={bot.threadId} bot={bot} threadId={bot.threadId} quiet />}
      {!locked && goal?.on && <GoalToggle {...goal} />}
      {!locked && ownLevel && <ApprovalChip choice={approval} quiet />}
      {!locked && place && personPin(task) && <PlaceChip bot={place.bot} task={task} live={place.disabled} disabled={place.disabled} onPin={onPin} />}
    </div>
  );
}
