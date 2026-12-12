import type { ComponentType } from "react";
import { cn } from "@/lib/cn";

export interface PlaceIconProps {
  size?: number;
  active?: boolean;
  className?: string;
}

export type PlaceIconComponent = ComponentType<PlaceIconProps>;

export function ToolsMarkIcon({ size = 16, active = false, className }: PlaceIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <rect
        x="3.5"
        y="3.5"
        width="7.2"
        height="7.2"
        rx="2.1"
        fill="currentColor"
        fillOpacity={active ? 0.18 : 0.11}
        stroke="currentColor"
        strokeWidth="1.65"
      />
      <rect
        x="3.5"
        y="13.3"
        width="7.2"
        height="7.2"
        rx="2.1"
        stroke="currentColor"
        strokeWidth="1.65"
      />
      <rect
        x="13.3"
        y="13.3"
        width="7.2"
        height="7.2"
        rx="2.1"
        fill="currentColor"
        fillOpacity={active ? 0.18 : 0.11}
        stroke="currentColor"
        strokeWidth="1.65"
      />
      <path
        d="M16.9 3.1 18.1 5.9 20.9 7.1 18.1 8.3 16.9 11.1 15.7 8.3 12.9 7.1 15.7 5.9Z"
        fill="currentColor"
        fillOpacity={active ? 0.28 : 0.18}
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function AutoPlaceIcon({ size = 18, active = false, className }: PlaceIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <path
        d="M3.2 7.4V5.7A2.5 2.5 0 0 1 5.7 3.2h1.7M16.6 3.2h1.7a2.5 2.5 0 0 1 2.5 2.5v1.7M20.8 16.6v1.7a2.5 2.5 0 0 1-2.5 2.5h-1.7M7.4 20.8H5.7a2.5 2.5 0 0 1-2.5-2.5v-1.7"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeOpacity={active ? 0.92 : 0.62}
      />
      <rect
        x="7"
        y="7.4"
        width="10"
        height="7.2"
        rx="1.75"
        fill="currentColor"
        fillOpacity={active ? 0.15 : 0.08}
        stroke="currentColor"
        strokeWidth="1.55"
      />
      <circle
        cx="12"
        cy="11"
        r="1.15"
        fill="currentColor"
        fillOpacity={active ? 0.95 : 0.65}
      />
      <path
        d="M9.7 17h4.6"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinecap="round"
        strokeOpacity={active ? 0.85 : 0.6}
      />
    </svg>
  );
}

export function CloudDesktopIcon({ size = 18, active = false, className }: PlaceIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <rect x="3" y="6.8" width="15.2" height="10.2" rx="2.2" fill="currentColor" fillOpacity={active ? 0.13 : 0.06} />
      <path
        d="M9.6 6.8H5.2A2.2 2.2 0 0 0 3 9v5.8A2.2 2.2 0 0 0 5.2 17h10.8a2.2 2.2 0 0 0 2.2-2.2v-1.8"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M10.6 17v3.1M7.5 20.1h6.2" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
      <path
        d="M13.7 10.6h5.35c1.25 0 2.15-.9 2.15-2.05 0-1.08-.78-1.95-1.85-2.06-.3-1.66-1.68-2.74-3.35-2.74-1.48 0-2.66.88-3.08 2.22-1.08.22-1.82 1.1-1.82 2.18 0 1.38 1.12 2.45 2.6 2.45Z"
        fill="currentColor"
        fillOpacity={active ? 0.24 : 0.12}
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function LocalMacIcon({ size = 18, active = false, className }: PlaceIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <rect
        x="4.5"
        y="4.9"
        width="15"
        height="10.9"
        rx="1.8"
        fill="currentColor"
        fillOpacity={active ? 0.14 : 0.07}
        stroke="currentColor"
        strokeWidth="1.65"
      />
      <path d="M10.8 5.2h2.4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeOpacity="0.45" />
      <path
        d="M2.4 16.2h19.2c0 1.65-1.05 2.8-2.55 2.8H4.95C3.45 19 2.4 17.85 2.4 16.2Z"
        fill="currentColor"
        fillOpacity={active ? 0.24 : 0.11}
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinejoin="round"
      />
      <path d="M10.2 16.2h3.6" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}

export function BrowserWindowIcon({ size = 18, active = false, className }: PlaceIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <path
        d="M3.2 7.2A3 3 0 0 1 6.2 4.2h11.6a3 3 0 0 1 3 3v2H3.2v-2Z"
        fill="currentColor"
        fillOpacity={active ? 0.2 : 0.09}
      />
      <rect x="3.2" y="4.2" width="17.6" height="15.6" rx="3" stroke="currentColor" strokeWidth="1.65" />
      <path d="M3.2 9.2h17.6" stroke="currentColor" strokeWidth="1.45" />
      <circle cx="6.2" cy="6.7" r="0.85" fill="currentColor" />
      <circle cx="8.7" cy="6.7" r="0.85" fill="currentColor" fillOpacity="0.42" />
      <path d="M11.8 6.7h5.8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeOpacity="0.48" />
      <rect
        x="6.2"
        y="11.8"
        width="5.1"
        height="5.1"
        rx="1.2"
        fill="currentColor"
        fillOpacity={active ? 0.24 : 0.12}
        stroke="currentColor"
        strokeWidth="1.35"
      />
      <path d="M13.5 12.9h4.1M13.5 15.6h2.7" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeOpacity="0.62" />
    </svg>
  );
}

export function ScreenOffIcon({ size = 18, active = false, className }: PlaceIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <rect x="3.2" y="5" width="17.6" height="11.5" rx="2.2" fill="currentColor" fillOpacity={active ? 0.12 : 0.05} />
      <path
        d="M8.2 5H18.6a2.2 2.2 0 0 1 2.2 2.2v7.1a2.2 2.2 0 0 1-.65 1.55"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M3.2 7.5v6.8a2.2 2.2 0 0 0 2.2 2.2h8.4"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M12 16.5v3.1M8.8 19.6h6.4" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
      <path d="M4.2 3.8L19.8 19.4" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
    </svg>
  );
}

export function PermissionShieldIcon({ size = 18, className }: PlaceIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <path
        d="M12 3.1 5 5.9v5.4c0 4.55 2.95 8.2 7 9.6 4.05-1.4 7-5.05 7-9.6V5.9L12 3.1Z"
        fill="currentColor"
        fillOpacity="0.11"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="10.8" r="1.45" fill="currentColor" />
      <path d="M12 12.25v2.6" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
    </svg>
  );
}

export function DataWorkspaceIcon({ size = 18, className }: PlaceIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <path d="M3.5 7A2.5 2.5 0 0 1 6 4.5h12A2.5 2.5 0 0 1 20.5 7v2.4h-17V7Z" fill="currentColor" fillOpacity="0.11" />
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" stroke="currentColor" strokeWidth="1.65" />
      <path d="M3.5 9.4h17" stroke="currentColor" strokeWidth="1.45" />
      <path d="M9.5 9.4v10.1" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.55" />
      <path d="M3.5 14.4h17" stroke="currentColor" strokeWidth="1.35" strokeOpacity="0.4" />
    </svg>
  );
}

export function FolderWorkspaceIcon({ size = 18, className }: PlaceIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <path
        d="M3.2 7.2A2.2 2.2 0 0 1 5.4 5h3.85c.62 0 1.2.28 1.58.77l1.02 1.28c.38.49.96.77 1.58.77h5.17a2.2 2.2 0 0 1 2.2 2.2v6.8a2.2 2.2 0 0 1-2.2 2.2H5.4a2.2 2.2 0 0 1-2.2-2.2V7.2Z"
        fill="currentColor"
        fillOpacity="0.09"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M3.2 10.6h17.6" stroke="currentColor" strokeWidth="1.35" strokeOpacity="0.38" />
    </svg>
  );
}

export function DepartmentMarkIcon({ size = 15, className }: PlaceIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <rect
        x="7.5"
        y="3.5"
        width="9"
        height="5.5"
        rx="2"
        fill="currentColor"
        fillOpacity="0.14"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <path
        d="M12 9v3.4M6.5 15.5v-1.3a1.8 1.8 0 0 1 1.8-1.8h7.4a1.8 1.8 0 0 1 1.8 1.8v1.3"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect
        x="3.2"
        y="15.5"
        width="6.6"
        height="5"
        rx="1.8"
        fill="currentColor"
        fillOpacity="0.08"
        stroke="currentColor"
        strokeWidth="1.65"
      />
      <rect
        x="14.2"
        y="15.5"
        width="6.6"
        height="5"
        rx="1.8"
        fill="currentColor"
        fillOpacity="0.08"
        stroke="currentColor"
        strokeWidth="1.65"
      />
    </svg>
  );
}

export function OfflineSignalIcon({ size = 14, className }: PlaceIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <path
        d="M4.4 11.4a10.6 10.6 0 0 1 1.5-1.3M10.4 8.3a10.6 10.6 0 0 1 9.2 3.1"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M7.4 14.2a6.5 6.5 0 0 1 2.3-1.5M14.7 12.9a6.5 6.5 0 0 1 1.9 1.3"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <circle cx="12" cy="18.6" r="1.45" fill="currentColor" />
      <path
        d="M3.8 4.4 19.6 20.2"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function HandoffSkipIcon({ size = 15, className }: PlaceIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <path
        d="M5.6 7.4Q5.6 5.8 7 6.7L13.6 11Q15 12 13.6 13L7 17.3Q5.6 18.2 5.6 16.6Z"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M18.2 6.6v10.8"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function HandoffDoneIcon({ size = 15, className }: PlaceIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <circle
        cx="12"
        cy="12"
        r="8.2"
        fill="currentColor"
        fillOpacity="0.15"
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <path
        d="m8.6 12.2 2.25 2.25 4.75-4.9"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function HandoffTakeOverIcon({ size = 15, className }: PlaceIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <path
        d="M9 8.6 11.7 18.9 14.2 14.6 19.3 12Z"
        fill="currentColor"
        fillOpacity="0.18"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M5.1 4.8 6.7 6.4M9.6 4 9.3 5.8M4.4 9.2 6.2 8.9"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function BrowserProfileIcon({ size = 17, active = false, className }: PlaceIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <rect
        x="3.2"
        y="3.2"
        width="17.6"
        height="17.6"
        rx="5.5"
        fill="currentColor"
        fillOpacity={active ? 0.14 : 0.08}
        stroke="currentColor"
        strokeWidth="1.65"
      />
      <circle
        cx="12"
        cy="9.6"
        r="2.75"
        fill="currentColor"
        fillOpacity={active ? 0.28 : 0.22}
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <path
        d="M7.1 17.8c.8-2.2 2.55-3.35 4.9-3.35s4.1 1.15 4.9 3.35c-1.5.55-3.15.8-4.9.8s-3.4-.25-4.9-.8Z"
        fill="currentColor"
        fillOpacity={active ? 0.22 : 0.16}
      />
      <path
        d="M7.1 17.8c.8-2.2 2.55-3.35 4.9-3.35s4.1 1.15 4.9 3.35"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function BrowserExpandIcon({ size = 17, active = false, className }: PlaceIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      data-icon="browser-expand"
      className={cn("shrink-0", className)}
    >
      <rect
        x="3.2"
        y="3.2"
        width="17.6"
        height="17.6"
        rx="5.5"
        fill="currentColor"
        fillOpacity={active ? 0.14 : 0.08}
        stroke="currentColor"
        strokeWidth="1.65"
      />
      <path
        d="M13.5 7.5h3v3M16.4 7.6 13.2 10.8M10.5 16.5h-3v-3M7.6 16.4l3.2-3.2"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function BrowserRestoreIcon({ size = 17, active = false, className }: PlaceIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      data-icon="browser-restore"
      className={cn("shrink-0", className)}
    >
      <rect
        x="3.2"
        y="3.2"
        width="17.6"
        height="17.6"
        rx="5.5"
        fill="currentColor"
        fillOpacity={active ? 0.14 : 0.08}
        stroke="currentColor"
        strokeWidth="1.65"
      />
      <path
        d="M16.2 10.6h-2.9V7.7M16.7 7.3l-3.3 3.3M7.8 13.4h2.9v2.9M7.3 16.7l3.3-3.3"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function BrowserBackIcon({ size = 15, active = false, className }: PlaceIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <rect
        x="3.2"
        y="3.2"
        width="17.6"
        height="17.6"
        rx="5.5"
        fill="currentColor"
        fillOpacity={active ? 0.14 : 0.08}
        stroke="currentColor"
        strokeWidth="1.65"
      />
      <path
        d="M15.4 12H8.8M11.8 8.8 8.6 12l3.2 3.2"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function BrowserForwardIcon({ size = 15, active = false, className }: PlaceIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <rect
        x="3.2"
        y="3.2"
        width="17.6"
        height="17.6"
        rx="5.5"
        fill="currentColor"
        fillOpacity={active ? 0.14 : 0.08}
        stroke="currentColor"
        strokeWidth="1.65"
      />
      <path
        d="M8.6 12h6.6M12.2 8.8 15.4 12l-3.2 3.2"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function BrowserReloadIcon({ size = 15, active = false, spinning = false, className }: PlaceIconProps & { spinning?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <rect
        x="3.2"
        y="3.2"
        width="17.6"
        height="17.6"
        rx="5.5"
        fill="currentColor"
        fillOpacity={active ? 0.14 : 0.08}
        stroke="currentColor"
        strokeWidth="1.65"
      />
      <g className={spinning ? "origin-center motion-safe:animate-spin" : undefined}>
        <path
          d="M15.4 10.1a4 4 0 1 0 .55 3.1"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <path
          d="M15.8 7.5v2.7h-2.7"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}

export function BrowserExtensionsIcon({ size = 15, active = false, className }: PlaceIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <rect
        x="3.2"
        y="3.2"
        width="17.6"
        height="17.6"
        rx="5.5"
        fill="currentColor"
        fillOpacity={active ? 0.14 : 0.08}
        stroke="currentColor"
        strokeWidth="1.65"
      />
      <rect
        x="7.4"
        y="7.4"
        width="3.8"
        height="3.8"
        rx="1.1"
        fill="currentColor"
        fillOpacity="0.24"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <rect
        x="7.4"
        y="12.8"
        width="3.8"
        height="3.8"
        rx="1.1"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <rect
        x="12.8"
        y="12.8"
        width="3.8"
        height="3.8"
        rx="1.1"
        fill="currentColor"
        fillOpacity="0.24"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path
        d="M14.7 6.9 15.6 8.4 17.1 9.3 15.6 10.2 14.7 11.7 13.8 10.2 12.3 9.3 13.8 8.4Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function BrowserMoreIcon({ size = 15, active = false, className }: PlaceIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <rect
        x="3.2"
        y="3.2"
        width="17.6"
        height="17.6"
        rx="5.5"
        fill="currentColor"
        fillOpacity={active ? 0.14 : 0.08}
        stroke="currentColor"
        strokeWidth="1.65"
      />
      <circle cx="12" cy="8.3" r="1.2" fill="currentColor" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" />
      <circle cx="12" cy="15.7" r="1.2" fill="currentColor" />
    </svg>
  );
}

export function BrowserHandIcon({ size = 17, active = false, className }: PlaceIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <rect
        x="3.2"
        y="3.2"
        width="17.6"
        height="17.6"
        rx="5.5"
        fill="currentColor"
        fillOpacity={active ? 0.14 : 0.08}
        stroke="currentColor"
        strokeWidth="1.65"
      />
      <path
        d="M8.7 11.8h6.6v1.7a3.3 3.3 0 0 1-6.6 0Z"
        fill="currentColor"
        fillOpacity={active ? 0.26 : 0.2}
      />
      <path
        d="M8.7 10.3v3.2a3.3 3.3 0 0 0 6.6 0V9.3M10.9 11.8V7.9M13.1 11.8V7.4"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function HandoffHandBackIcon({ size = 14, className }: PlaceIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <circle
        cx="12"
        cy="12"
        r="8.2"
        fill="currentColor"
        fillOpacity="0.14"
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <path
        d="M10.2 8.9 7.8 11.3l2.4 2.4M8.3 11.3h5a2.6 2.6 0 0 1 0 5.2h-1.8"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
