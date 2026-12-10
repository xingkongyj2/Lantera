import { Loader2 } from "lucide-react";
import { useComputerPanelResize } from "./computer-panel-resize";
import { rememberPanelFrameShown } from "@/lib/computer-panel-frame";
import type { Bot } from "@/state/store";

/** The computer panel's room, up the moment it opens: its chunk has not arrived yet. */
export function ComputerPanelFrame({ bot }: { bot: Bot }) {
  const { panelWidth } = useComputerPanelResize();
  rememberPanelFrameShown(bot.id);
  return (
    <aside
      className="animate-panel-in relative flex h-full shrink-0 flex-col border-l border-hairline/40 bg-panel max-md:absolute max-md:inset-0 max-md:z-40 max-md:w-full!"
      data-computer-panel-frame
      style={{ width: panelWidth }}
    >
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <Loader2 size={22} className="animate-spin text-ink-secondary" />
      </div>
    </aside>
  );
}
