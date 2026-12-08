import type { ReactNode, Ref } from "react";
import { ArrowLeft } from "lucide-react";

import { captionChrome, useDesktopCapabilities, windowFramed } from "@/components/DesktopCapabilities";
import { cn } from "@/lib/cn";

// The page a Tools entry opens in place of the chat (Automations and its calendar, Published apps): one header with
// Back, the title and the page's own controls, over the page's body.

export const TOOL_PAGE_TITLE = "mr-1 text-[18px] font-semibold tracking-tight text-ink";

function useMacInset(): boolean {
  return useDesktopCapabilities().capabilities.windowChrome === "mac-inset";
}

export function ToolPage({ label, children }: { label?: string; children: ReactNode }) {
  return <main aria-label={label} className="flex h-full min-w-0 flex-1 flex-col bg-app animate-workspace-in">{children}</main>;
}

/** `besideSidebar` is false while the page has the whole window (the calendar), so the title clears the Mac window
 * buttons instead of the phone's drawer button. */
export function ToolPageHeader({ backLabel, onBack, backRef, besideSidebar = true, children }: {
  backLabel: string;
  onBack: () => void;
  backRef?: Ref<HTMLButtonElement>;
  besideSidebar?: boolean;
  children: ReactNode;
}) {
  const { capabilities } = useDesktopCapabilities();
  const macInset = useMacInset();
  const { dragProps, noDragStyle } = captionChrome(capabilities.windowChrome);
  const winInset = capabilities.windowChrome === "win-caption" && !windowFramed(capabilities) && !besideSidebar;
  return (
    <header
      className={cn(
        "shrink-0 border-b border-ink/[0.06] bg-app py-3",
        winInset ? "pr-[140px]" : "pr-4",
        macInset && !windowFramed(capabilities) && !besideSidebar ? "pl-[86px]" : besideSidebar ? "pl-12 md:pl-4" : "pl-4",
      )}
      {...dragProps}
    >
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" ref={backRef} onClick={onBack} aria-label={backLabel} title={backLabel} className="flex size-8 shrink-0 items-center justify-center rounded-full text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink" style={noDragStyle}><ArrowLeft size={17} /></button>
        {children}
      </div>
    </header>
  );
}

export function ToolPageActions({ children }: { children: ReactNode }) {
  const { capabilities } = useDesktopCapabilities();
  const { noDragStyle } = captionChrome(capabilities.windowChrome);
  return <div className="ml-auto flex items-center gap-3" style={noDragStyle}>{children}</div>;
}
