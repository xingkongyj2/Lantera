import { Users } from "lucide-react";
import { cn } from "@/lib/cn";
import type { MausState } from "@/lib/mascot";
import { BotAvatar, type BotAvatarProps } from "./Avatar";

export type WorkspaceAvatarSize = "xs" | "compact" | "sm" | "rail";

const SIZE_SPEC: Record<
  WorkspaceAvatarSize,
  { box: string; emptyRadius: string; single: number; paired: number; usersIcon: number }
> = {
  xs: { box: "size-5", emptyRadius: "rounded-md", single: 18, paired: 14, usersIcon: 13 },
  compact: { box: "size-6", emptyRadius: "rounded-lg", single: 22, paired: 16, usersIcon: 13 },
  sm: { box: "size-7", emptyRadius: "rounded-[9px]", single: 26, paired: 19, usersIcon: 15 },
  rail: { box: "size-8", emptyRadius: "rounded-[10px]", single: 30, paired: 21, usersIcon: 16 },
};

export function WorkspaceAvatar({
  members,
  size = "sm",
  state = "idle",
}: {
  members: readonly BotAvatarProps["bot"][];
  size?: WorkspaceAvatarSize;
  state?: MausState;
}) {
  const spec = SIZE_SPEC[size];
  if (members.length === 0) {
    return (
      <span
        data-workspace-avatar="empty"
        className={cn("flex shrink-0 items-center justify-center bg-ink/[0.06] text-ink-secondary", spec.box, spec.emptyRadius)}
      >
        <Users size={spec.usersIcon} aria-hidden="true" />
      </span>
    );
  }
  if (members.length === 1) {
    return (
      <span data-workspace-avatar="single" className={cn("relative flex shrink-0 items-center justify-center", spec.box)}>
        <BotAvatar bot={members[0]!} state={state} size={spec.single} motion="none" motionKey={0} animated={false} />
      </span>
    );
  }
  return (
    <span data-workspace-avatar="paired" className={cn("relative flex shrink-0 items-center justify-center", spec.box)}>
      <span className="absolute start-0 top-0">
        <BotAvatar bot={members[0]!} state={state} size={spec.paired} motion="none" motionKey={0} animated={false} />
      </span>
      <span className="absolute bottom-0 end-0 drop-shadow-[0_1px_1.5px_rgb(0_0_0_/_0.14)]">
        <BotAvatar bot={members[1]!} state={state} size={spec.paired} motion="none" motionKey={0} animated={false} />
      </span>
    </span>
  );
}
