import { cn } from "@/lib/cn";

export function SidePanelIcon({ size = 18, open = false, className }: {
  size?: number;
  open?: boolean;
  className?: string;
}) {
  return (
    <svg
      data-side-panel-icon={open ? "open" : "closed"}
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.65}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("shrink-0 rtl:-scale-x-100", className)}
    >
      <rect x="2.5" y="3.75" width="19" height="16.5" rx="3.75" />
      <rect
        x="13.75"
        y="6.75"
        width="4.75"
        height="10.5"
        rx="1.25"
        fill="currentColor"
        fillOpacity={open ? 1 : 0.16}
        strokeWidth={1.25}
        strokeOpacity={open ? 1 : 0.72}
        className="transition-[fill-opacity,stroke-opacity] duration-150 motion-reduce:transition-none"
      />
    </svg>
  );
}

export type SidebarMode = "single" | "split" | "collapsed";

export function SidebarModeIcon({ size = 17, split = false, mode, className }: {
  size?: number;
  split?: boolean;
  mode?: SidebarMode;
  className?: string;
}) {
  const resolved: SidebarMode = mode ?? (split ? "split" : "single");
  const isSplit = resolved === "split";
  const isCollapsed = resolved === "collapsed";
  return (
    <svg
      data-sidebar-mode-icon={resolved}
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.65}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("shrink-0 rtl:-scale-x-100", className)}
    >
      <rect x="2.5" y="3.75" width="19" height="16.5" rx="3.75" />
      <rect
        x="5.5"
        y="6.75"
        width={isCollapsed ? "2.75" : isSplit ? "3.25" : "4.75"}
        height="10.5"
        rx={isCollapsed ? "1.1" : "1.25"}
        fill="currentColor"
        fillOpacity={isSplit ? 1 : isCollapsed ? 0.35 : 0.16}
        strokeWidth={1.25}
        strokeOpacity={isSplit ? 1 : isCollapsed ? 0.85 : 0.72}
        className="transition-[width,fill-opacity,stroke-opacity] duration-150 motion-reduce:transition-none"
      />
      {isSplit && <path d="M12.25 7.25v9.5" strokeWidth={1.4} strokeOpacity={0.6} />}
      {isCollapsed && <path d="M11.75 9.25 14.5 12l-2.75 2.75" strokeWidth={1.65} strokeOpacity={0.9} />}
    </svg>
  );
}
