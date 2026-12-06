import { useEffect, useState } from "react";
import { ChevronRight, Check } from "lucide-react";
import type { Message } from "@/state/store";
import { describeRun } from "@/lib/activity-runs";
import { t } from "@/lib/i18n";
import { useAdvancedMode } from "@/lib/interface-mode";
import { toolStepLabel } from "@/lib/tool-step-label";
import { CHAT_REPLY_BOX } from "./chat-card";

export function ActivityRun({
  messages,
  forceOpen = false,
  children,
}: {
  messages: Message[];
  forceOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(forceOpen);
  const advanced = useAdvancedMode();
  const summary = advanced ? describeRun(messages) : describeRun(messages, toolStepLabel);
  useEffect(() => {
    if (forceOpen) setOpen(true);
  }, [forceOpen]);
  if (open) {
    return (
      <div className={`${CHAT_REPLY_BOX} flex flex-col gap-1`}>
        <div className="flex min-w-0 justify-start">
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-expanded
            className="flex min-w-0 max-w-full items-center gap-2 rounded-full bg-composer px-3 py-1.5 text-[13px] text-ink-secondary shadow-(--shadow-float) ring-1 ring-inset ring-ink/[0.07] transition-colors hover:bg-ink/[0.04] hover:text-ink"
          >
            <ChevronRight size={13} className="shrink-0 rotate-90" />
            <span className="min-w-0 truncate font-medium leading-5">{summary}</span>
          </button>
        </div>
        {children}
      </div>
    );
  }
  return (
    <div className={`${CHAT_REPLY_BOX} flex min-w-0 justify-start`}>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-expanded={false}
        title={t("chat.run.showSteps")}
        className="flex min-w-0 max-w-full items-center gap-2 rounded-full bg-composer px-3 py-1.5 text-[13px] text-ink-secondary shadow-(--shadow-float) ring-1 ring-inset ring-ink/[0.07] transition-colors hover:bg-ink/[0.04] hover:text-ink"
      >
        <Check size={13} className="shrink-0 text-success" />
        <span className="min-w-0 max-w-[480px] truncate font-medium leading-5">{summary}</span>
        <ChevronRight size={13} className="shrink-0" />
      </button>
    </div>
  );
}
