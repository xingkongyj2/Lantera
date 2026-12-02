import { Search, SquarePlus, X } from "lucide-react";
import { useId, type CSSProperties, type ReactNode, type Ref } from "react";

import { brandStatus, productName } from "@/lib/brand";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useActiveLocale } from "@/lib/use-active-locale";
import { ChromeRailToggle } from "./ChromeRailToggle";
import { ELEVATED_CONTROL, ELEVATED_HOVER, ELEVATED_TINT } from "./elevated";
import { SidebarModeIcon } from "./SidePanelIcon";

export function LanteraMark({ className }: { className?: string }) {
  const maskId = useId();
  return (
    <svg
      data-sidebar-brand-icon=""
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      className={cn("shrink-0 text-ink", className)}
    >
      <defs>
        <mask id={maskId}>
          <rect width="24" height="24" fill="#ffffff" />
          <path
            d="M 2.5 18.8 C 7.5 14.8 13.8 10.8 21.4 5.4"
            fill="none"
            stroke="#000000"
            strokeWidth={3.2}
            strokeLinecap="round"
          />
        </mask>
      </defs>
      <circle cx="11.2" cy="12.6" r="8.2" fill="currentColor" mask={`url(#${maskId})`} />
      <path
        d="M 4.4 20 C 9.2 16.4 14.6 12.4 20.8 6.4"
        stroke="currentColor"
        strokeWidth={1.6}
        strokeLinecap="round"
      />
      <path
        d="M 18.4 2.4 L 19.15 4.45 L 21.2 5.2 L 19.15 5.95 L 18.4 8 L 17.65 5.95 L 15.6 5.2 L 17.65 4.45 Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function SidebarBrandHeader({ compact = false }: { compact?: boolean }) {
  const customBrand = brandStatus().source === "file";
  const name = productName("en");
  const svgHeight = compact ? "h-[15px]" : "h-[18px]";
  const iconSize = compact ? "size-[18px]" : "size-[21px]";
  return (
    <div
      data-sidebar-brand=""
      className={cn(
        "flex w-full min-w-0 items-center justify-center",
        compact ? "gap-1.5 px-1.5" : "gap-2 px-3 pb-1.5 pt-1",
      )}
    >
      {!customBrand && <LanteraMark className={iconSize} />}
      {customBrand ? (
        <span
          data-sidebar-brand-title=""
          className={cn(
            "min-w-0 truncate text-center font-semibold uppercase tracking-[0.08em] text-ink",
            compact ? "text-[15px] leading-5" : "text-[16px] leading-6",
          )}
        >
          {name}
        </span>
      ) : (
        <svg
          data-sidebar-brand-title=""
          viewBox="10.4 8.4 123.2 17.2"
          role="img"
          aria-label={name}
          fill="none"
          stroke="currentColor"
          strokeWidth={2.05}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={cn("w-auto shrink-0 text-ink", svgHeight)}
        >
          <path d="M 12 10 L 12 24 L 21 24" />
          <path d="M 28 24 L 34 10 L 40 24 M 32 19.6 L 36 19.6" />
          <path d="M 48 24 L 48 10 L 58 24 L 58 10" />
          <path d="M 65 10 L 77 10 M 71 10 L 71 24" />
          <path d="M 84 10 L 94 10 M 84 17 L 92.2 17 M 84 24 L 94 24" />
          <path d="M 102 10 L 102 24 M 105.6 10 L 108.5 10 A 3.5 3.5 0 0 1 108.5 17 L 105.6 17 M 108 17 L 112.5 24" />
          <path d="M 120 24 L 126 10 L 132 24 M 124 19.6 L 128 19.6" />
        </svg>
      )}
    </div>
  );
}

/** Keyboard focus on a Simple row or tile: the focus ring drawn inside its edge. */
export const SIMPLE_ROW_FOCUS = "focus-visible:outline-2 focus-visible:-outline-offset-2! focus-visible:outline-focus";

const SIMPLE_TOP = "flex size-9 shrink-0 items-center justify-center rounded-full text-ink/90";
const SIMPLE_TOP_FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
export const SIMPLE_TOP_BUTTON = `${SIMPLE_TOP} ${ELEVATED_CONTROL} ${ELEVATED_HOVER} ${SIMPLE_TOP_FOCUS}`;
export const SIMPLE_TOP_TOGGLE = `${SIMPLE_TOP} ${ELEVATED_CONTROL} ${ELEVATED_TINT} ${SIMPLE_TOP_FOCUS}`;

/** Quiet borderless toolbar button used in Simple sidebar top row and rail. */
export const SIDEBAR_GHOST_BUTTON = `flex size-8 shrink-0 items-center justify-center rounded-lg text-ink-secondary transition-colors duration-[120ms] hover:bg-ink/[0.06] hover:text-ink active:bg-ink/[0.08] ${SIMPLE_TOP_FOCUS}`;

/** Top-level Simple sidebar menu row: transparent at rest, soft tint on hover, white float card only when active. */
export const SIDEBAR_NAV_ROW = `flex h-9 w-full min-w-0 items-center gap-2.5 rounded-xl px-3 text-left text-[13.5px] font-medium leading-5 text-ink/85 transition-[background-color,box-shadow,color] duration-150 ${SIMPLE_ROW_FOCUS}`;

const NAV_KBD = "ms-auto shrink-0 rounded-md border border-ink/[0.08] px-1.5 font-sans text-[11px] font-normal leading-5 text-ink-tertiary";

export function shortcutPrefix(): string {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl ";
}

export function SidebarSimpleNavTop({
  searchOpen = false,
  createOpen = false,
  onSearch,
  onCreate,
}: {
  searchOpen?: boolean;
  createOpen?: boolean;
  onSearch: () => void;
  onCreate: () => void;
}) {
  useActiveLocale();
  const mod = shortcutPrefix();
  return (
    <div data-sidebar-nav-top="" className="flex flex-col gap-0.5 px-3 pb-0.5 pt-0">
      <SidebarBrandHeader />
      <button
        type="button"
        data-sidebar-search-item=""
        aria-haspopup="dialog"
        aria-expanded={searchOpen}
        onClick={onSearch}
        aria-label={t("sidebar.searchAria")}
        title={`${t("sidebar.search")} (${mod}K)`}
        className={cn(SIDEBAR_NAV_ROW, searchOpen ? "bg-composer text-ink shadow-(--shadow-float)" : "hover:bg-ink/[0.045]")}
      >
        <span className="flex size-5 shrink-0 items-center justify-center text-ink-secondary">
          <Search size={17} strokeWidth={2} aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 truncate">{t("sidebar.search")}</span>
        <kbd className={NAV_KBD}>{mod}K</kbd>
      </button>
      <button
        type="button"
        data-sidebar-new-item=""
        aria-haspopup="dialog"
        aria-expanded={createOpen}
        onClick={onCreate}
        aria-label={t("sidebar.newAction")}
        title={`${t("sidebar.newAction")} (${mod}N)`}
        className={cn(SIDEBAR_NAV_ROW, createOpen ? "bg-composer text-ink shadow-(--shadow-float)" : "hover:bg-ink/[0.045]")}
      >
        <span className="flex size-5 shrink-0 items-center justify-center text-ink-secondary">
          <SquarePlus size={17} strokeWidth={2} aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 truncate">{t("sidebar.newAction")}</span>
        <kbd className={NAV_KBD}>{mod}N</kbd>
      </button>
    </div>
  );
}

/** Search and New in the top corner of Simple's sidebar in a framed window: plain icons, each its own button. */
export const SIMPLE_CORNER_BUTTON = `flex size-[26px] shrink-0 items-center justify-center rounded-lg text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink aria-expanded:bg-ink/[0.06] aria-expanded:text-ink ${SIMPLE_TOP_FOCUS}`;

/** The round control at either end of the phone bot list's top row. */
export const PHONE_TOP_BUTTON = "flex size-10 shrink-0 items-center justify-center rounded-full border border-hairline bg-card text-ink hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

export const SIMPLE_RAIL_BUTTON = "flex size-9 shrink-0 items-center justify-center rounded-xl text-ink-secondary hover:bg-raised/60 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

export function SidebarSearchToggle({ open, onToggle, corner = false, ref }: { open: boolean; onToggle: () => void; corner?: boolean; ref?: Ref<HTMLButtonElement> }) {
  useActiveLocale();
  return (
    <button
      ref={ref}
      type="button"
      data-sidebar-search-toggle
      onClick={onToggle}
      aria-label={t("sidebar.searchAria")}
      aria-expanded={open}
      title={t("sidebar.searchAria")}
      className={corner ? SIMPLE_CORNER_BUTTON : SIMPLE_TOP_BUTTON}
    >
      <Search size={16} aria-hidden="true" />
    </button>
  );
}

export function SidebarModeToggle({ split, onToggle, rail = false }: { split: boolean; onToggle: () => void; rail?: boolean }) {
  useActiveLocale();
  const label = t(split ? "sidebar.expandToList" : "sidebar.collapseToRail");
  return (
    <button
      type="button"
      data-sidebar-mode-toggle={split ? "split" : "single"}
      onClick={onToggle}
      aria-label={label}
      title={label}
      aria-pressed={split}
      className={cn(
        rail ? "flex size-9 shrink-0 items-center justify-center rounded-xl text-ink-secondary transition-colors duration-[120ms] hover:bg-ink/[0.06] hover:text-ink" : SIDEBAR_GHOST_BUTTON,
        "text-ink-tertiary hover:text-ink",
        SIMPLE_TOP_FOCUS,
      )}
    >
      <SidebarModeIcon size={17} split={split} />
    </button>
  );
}

export function SidebarSimpleSearchBar({
  query,
  onQuery,
  inputRef,
}: {
  query: string;
  onQuery: (query: string) => void;
  inputRef?: Ref<HTMLInputElement>;
}) {
  useActiveLocale();
  return (
    <div
      data-sidebar-search-bar=""
      className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-full bg-ink/[0.045] pl-3 pr-2 text-ink-secondary transition-colors hover:bg-ink/[0.065] focus-within:bg-composer focus-within:shadow-(--shadow-float)"
    >
      <Search size={14} aria-hidden="true" className="shrink-0 text-ink-tertiary" />
      <input
        ref={inputRef}
        value={query}
        onChange={(event) => onQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          onQuery("");
        }}
        placeholder={t("sidebar.searchPlaceholder")}
        aria-label={t("sidebar.searchAria")}
        className="min-w-0 flex-1 bg-transparent text-[12.5px] text-ink placeholder:text-ink-tertiary focus:outline-none"
      />
      {query && (
        <button
          type="button"
          onClick={() => onQuery("")}
          aria-label={t("sidebar.searchClose")}
          title={t("sidebar.searchClose")}
          className="flex size-5 shrink-0 items-center justify-center rounded-full text-ink-tertiary hover:bg-ink/[0.06] hover:text-ink"
        >
          <X size={13} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function SidebarSimpleTopBar({
  lights,
  framed,
  collapseToIcons,
  query,
  onQuery,
  inputRef,
  plusControl,
  onToggleMode,
  windowDragStyle,
  windowNoDragStyle,
}: {
  lights: boolean;
  framed: boolean;
  collapseToIcons: boolean;
  query: string;
  onQuery: (query: string) => void;
  inputRef?: Ref<HTMLInputElement>;
  plusControl: ReactNode;
  onToggleMode: () => void;
  windowDragStyle?: CSSProperties;
  windowNoDragStyle?: CSSProperties;
}) {
  return (
    <div data-sidebar-top-row="simple" className="flex flex-col" style={windowDragStyle}>
      {lights && (
        <div className="flex h-10 items-center justify-between px-3">
          <div aria-hidden="true" data-traffic-light-space className="w-[72px] shrink-0 md:w-[calc(72px_-_var(--rail-beside,0px))]" />
          {!framed && (
            <div className="flex items-center gap-1" style={windowNoDragStyle}>
              <ChromeRailToggle advanced={false} icons={false} style={windowNoDragStyle} />
            </div>
          )}
        </div>
      )}
      <div className={cn("px-3", lights ? "pt-0.5" : "pt-3")} style={windowNoDragStyle}>
        <SidebarBrandHeader />
      </div>
      <div
        data-sidebar-top-buttons
        className="relative flex items-center gap-1 px-3 pb-2 pt-0.5"
        style={windowNoDragStyle}
      >
        {!lights && !framed && <ChromeRailToggle advanced={false} icons={false} style={windowNoDragStyle} />}
        <SidebarSimpleSearchBar query={query} onQuery={onQuery} inputRef={inputRef} />
        {plusControl}
        {!collapseToIcons && <SidebarModeToggle split={false} onToggle={onToggleMode} />}
      </div>
    </div>
  );
}

export function SidebarSearchPill({ query, onQuery, onClose }: { query: string; onQuery: (query: string) => void; onClose: () => void }) {
  useActiveLocale();
  return (
    <div data-sidebar-search-pill className="px-3 pb-2 pt-0.5">
      <div className={cn("flex h-[34px] items-center gap-2 rounded-full pl-3 pr-1.5 text-ink-secondary focus-within:ring-focus", ELEVATED_CONTROL)}>
        <Search size={15} aria-hidden="true" className="shrink-0" />
        <input
          autoFocus
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            onClose();
          }}
          placeholder={t("sidebar.searchAria")}
          aria-label={t("sidebar.searchAria")}
          className="min-w-0 flex-1 bg-transparent text-[13px] text-ink placeholder:text-ink-tertiary focus:outline-none"
        />
        <button
          type="button"
          onClick={onClose}
          aria-label={t("sidebar.searchClose")}
          title={t("sidebar.searchClose")}
          className="flex size-6 shrink-0 items-center justify-center rounded-full text-ink-tertiary hover:bg-raised hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
