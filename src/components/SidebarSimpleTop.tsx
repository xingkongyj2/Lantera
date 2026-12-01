import { Search, X } from "lucide-react";
import type { CSSProperties, ReactNode, Ref } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { ChromeRailToggle } from "./ChromeRailToggle";
import { ELEVATED_CONTROL, ELEVATED_HOVER, ELEVATED_TINT } from "./elevated";
import { SidebarModeIcon } from "./SidePanelIcon";

/** Keyboard focus on a Simple row or tile: the focus ring drawn inside its edge. */
export const SIMPLE_ROW_FOCUS = "focus-visible:outline-2 focus-visible:-outline-offset-2! focus-visible:outline-focus";

const SIMPLE_TOP = "flex size-9 shrink-0 items-center justify-center rounded-full text-ink/90";
const SIMPLE_TOP_FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
export const SIMPLE_TOP_BUTTON = `${SIMPLE_TOP} ${ELEVATED_CONTROL} ${ELEVATED_HOVER} ${SIMPLE_TOP_FOCUS}`;
export const SIMPLE_TOP_TOGGLE = `${SIMPLE_TOP} ${ELEVATED_CONTROL} ${ELEVATED_TINT} ${SIMPLE_TOP_FOCUS}`;

/** Quiet borderless toolbar button used in Simple sidebar top row and rail. */
export const SIDEBAR_GHOST_BUTTON = `flex size-8 shrink-0 items-center justify-center rounded-lg text-ink-secondary transition-colors duration-[120ms] hover:bg-ink/[0.06] hover:text-ink active:bg-ink/[0.08] ${SIMPLE_TOP_FOCUS}`;

/** Search and New in the top corner of Simple's sidebar in a framed window: plain icons, each its own button. */
export const SIMPLE_CORNER_BUTTON = `flex size-[26px] shrink-0 items-center justify-center rounded-lg text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink aria-expanded:bg-ink/[0.06] aria-expanded:text-ink ${SIMPLE_TOP_FOCUS}`;

/** The round control at either end of the phone bot list's top row. */
export const PHONE_TOP_BUTTON = "flex size-10 shrink-0 items-center justify-center rounded-full border border-hairline bg-card text-ink hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

export const SIMPLE_RAIL_BUTTON = "flex size-9 shrink-0 items-center justify-center rounded-xl text-ink-secondary hover:bg-raised/60 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

export function SidebarSearchToggle({ open, onToggle, corner = false, ref }: { open: boolean; onToggle: () => void; corner?: boolean; ref?: Ref<HTMLButtonElement> }) {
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
      <div
        data-sidebar-top-buttons
        className={cn("relative flex items-center gap-1 px-3 pb-2", lights ? "pt-0.5" : "pt-3.5")}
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
