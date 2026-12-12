import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { usePopoverDismiss } from "@/hooks/use-popover-dismiss";
import { Layer } from "./Layer";
import { useMenuMotion } from "./MenuMotion";
import { FIELD_EDGE } from "./SettingsPrimitives";

export interface ComboboxOption {
  value: string;
  label?: string;
}

type FieldSize = "sm" | "md";

type DataAttributes = {
  [K in `data-${string}`]?: string | number | boolean | undefined;
};

interface DropdownPlacement {
  left: number;
  top: number;
  width: number;
  maxHeight: number;
}

const EDGE_MARGIN = 8;
const ANCHOR_GAP = 6;
const MAX_SHEET_HEIGHT = 260;
const MIN_SHEET_HEIGHT = 88;
const FLIP_THRESHOLD = 140;

const FIELD_SHELL = cn(
  "relative flex w-full min-w-0 items-center rounded-lg bg-app text-ink transition-[box-shadow,background-color] duration-[120ms] motion-reduce:transition-none",
  FIELD_EDGE,
);

const SHEET_CLS =
  "popover-surface fixed z-[70] flex flex-col gap-0.5 overflow-y-auto rounded-[var(--radius-menu)] border border-(--settings-edge) bg-menu p-1.5 text-ink";

const OPTION_ROW_CLS =
  "flex min-h-8 w-full min-w-0 shrink-0 cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-start text-[13px] leading-[18px] text-ink transition-colors duration-[120ms] motion-reduce:transition-none touch:min-h-10";

function computePlacement(anchor: DOMRect, contentHeight: number, viewport: { width: number; height: number }): DropdownPlacement {
  const width = Math.min(Math.max(anchor.width, 160), Math.max(160, viewport.width - EDGE_MARGIN * 2));
  const maxLeft = Math.max(EDGE_MARGIN, viewport.width - width - EDGE_MARGIN);
  const left = Math.min(Math.max(anchor.left, EDGE_MARGIN), maxLeft);
  const below = viewport.height - anchor.bottom - ANCHOR_GAP - EDGE_MARGIN;
  const above = anchor.top - ANCHOR_GAP - EDGE_MARGIN;
  const natural = Math.min(MAX_SHEET_HEIGHT, Math.max(contentHeight, 44));
  const upward = below < Math.min(natural, FLIP_THRESHOLD) && above > below;
  const maxHeight = Math.max(MIN_SHEET_HEIGHT, Math.min(MAX_SHEET_HEIGHT, upward ? above : below));
  const height = Math.min(natural, maxHeight);
  const rawTop = upward ? anchor.top - ANCHOR_GAP - height : anchor.bottom + ANCHOR_GAP;
  const maxTop = Math.max(EDGE_MARGIN, viewport.height - height - EDGE_MARGIN);
  return {
    left,
    top: Math.min(Math.max(rawTop, EDGE_MARGIN), maxTop),
    width,
    maxHeight,
  };
}

function useDropdownPlacement(
  shown: boolean,
  anchorRef: RefObject<HTMLElement | null>,
  listRef: RefObject<HTMLElement | null>,
  optionCount: number,
): DropdownPlacement | null {
  const [placement, setPlacement] = useState<DropdownPlacement | null>(null);

  useLayoutEffect(() => {
    if (!shown) {
      setPlacement(null);
      return;
    }
    const place = (event?: Event) => {
      if (event?.type === "scroll" && event.target instanceof Node && listRef.current?.contains(event.target)) return;
      const anchor = anchorRef.current?.getBoundingClientRect();
      const list = listRef.current;
      if (!anchor || !list) return;
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      setPlacement(computePlacement(anchor, list.scrollHeight + 2, viewport));
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [shown, anchorRef, listRef, optionCount]);

  return placement;
}

export interface ComboboxProps extends DataAttributes {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly ComboboxOption[];
  disabled?: boolean;
  placeholder?: string;
  mono?: boolean;
  size?: FieldSize;
  className?: string;
  onEnter?: () => void;
  "aria-label"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: HTMLAttributes<HTMLInputElement>["aria-invalid"];
}

/** Editable text field paired with a floating preset list that always shows every preset option while accepting custom input. */
export function Combobox({
  id,
  value,
  onChange,
  options,
  disabled = false,
  placeholder,
  mono = true,
  size = "md",
  className,
  onEnter,
  "aria-label": ariaLabel,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
  ...dataProps
}: ComboboxProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const hasOptions = options.length > 0;
  const isOpen = open && !disabled && hasOptions;
  const motion = useMenuMotion(isOpen);
  const placement = useDropdownPlacement(motion.shown, rootRef, listRef, options.length);

  const close = useCallback(() => {
    setOpen(false);
    setActiveIndex(-1);
  }, []);

  const insideRef = useRef({
    contains: (target: unknown) => [rootRef.current, listRef.current].some((node) => node?.contains(target as Node)),
  });
  usePopoverDismiss(isOpen, insideRef, close);

  useEffect(() => {
    if (!isOpen || activeIndex < 0) return;
    listRef.current?.querySelector<HTMLElement>(`[data-option-index="${activeIndex}"]`)?.scrollIntoView?.({ block: "nearest" });
  }, [isOpen, activeIndex]);

  const openList = (initialActive = -1) => {
    if (disabled || !hasOptions) return;
    setOpen(true);
    setActiveIndex(initialActive);
  };

  const pick = (nextValue: string) => {
    onChange(nextValue);
    close();
    inputRef.current?.focus();
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown") {
      if (!hasOptions) return;
      event.preventDefault();
      if (!isOpen) {
        const current = options.findIndex((item) => item.value === value.trim());
        openList(current >= 0 ? current : 0);
      } else {
        setActiveIndex((index) => (index + 1) % options.length);
      }
      return;
    }
    if (event.key === "ArrowUp") {
      if (!hasOptions) return;
      event.preventDefault();
      if (!isOpen) {
        const current = options.findIndex((item) => item.value === value.trim());
        openList(current >= 0 ? current : options.length - 1);
      } else {
        setActiveIndex((index) => (index <= 0 ? options.length - 1 : index - 1));
      }
      return;
    }
    if (event.key === "Enter") {
      if (isOpen && activeIndex >= 0 && options[activeIndex]) {
        event.preventDefault();
        pick(options[activeIndex].value);
        return;
      }
      if (isOpen) close();
      onEnter?.();
      return;
    }
    if (event.key === "Escape" && isOpen) {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.key === "Tab" && isOpen) {
      close();
    }
  };

  const trimmed = value.trim();
  const optionId = (index: number) => `${listId}-opt-${index}`;

  return (
    <div
      ref={rootRef}
      data-combobox-field=""
      data-open={isOpen ? "" : undefined}
      data-disabled={disabled ? "" : undefined}
      className={cn(
        FIELD_SHELL,
        size === "md" ? "h-9" : "h-8",
        disabled && "opacity-50",
        className,
      )}
    >
      <input
        {...dataProps}
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        dir="auto"
        data-combobox-input=""
        aria-autocomplete="list"
        aria-expanded={hasOptions ? isOpen : undefined}
        aria-controls={isOpen ? listId : undefined}
        aria-activedescendant={isOpen && activeIndex >= 0 ? optionId(activeIndex) : undefined}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        aria-invalid={ariaInvalid}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        autoComplete="off"
        spellCheck={false}
        onClick={() => { if (!isOpen && hasOptions && !disabled) openList(); }}
        onChange={(event) => {
          onChange(event.target.value);
          setActiveIndex(-1);
        }}
        onKeyDown={handleKeyDown}
        onBlur={(event) => {
          if (event.relatedTarget instanceof Node && insideRef.current.contains(event.relatedTarget)) return;
          close();
        }}
        className={cn(
          "h-full w-full min-w-0 flex-1 bg-transparent text-[13px] leading-5 text-ink placeholder:text-ink-tertiary focus:outline-none disabled:cursor-not-allowed",
          size === "md" ? "ps-3" : "ps-2",
          hasOptions ? "pe-1" : size === "md" ? "pe-3" : "pe-2",
          mono && "font-mono",
        )}
      />
      {hasOptions && (
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          data-combobox-toggle=""
          aria-label={t(isOpen ? "common.hideOptions" : "common.showOptions")}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            if (isOpen) close();
            else openList();
            inputRef.current?.focus();
          }}
          className={cn(
            "me-1 flex shrink-0 cursor-pointer items-center justify-center rounded-md text-ink-secondary transition-colors hover:bg-control hover:text-ink disabled:cursor-not-allowed disabled:opacity-40",
            size === "md" ? "size-7" : "size-6",
          )}
        >
          <ChevronDown
            size={14}
            aria-hidden="true"
            className={cn("transition-transform duration-150 motion-reduce:transition-none", isOpen && "rotate-180")}
          />
        </button>
      )}
      {motion.shown && (
        <Layer>
          <div
            ref={listRef}
            id={listId}
            role="listbox"
            data-combobox-list=""
            data-combobox-open={isOpen ? "" : undefined}
            {...motion.exitProps}
            onPointerLeave={() => setActiveIndex(-1)}
            style={placement ? { left: placement.left, top: placement.top, width: placement.width, maxHeight: placement.maxHeight } : { visibility: "hidden" }}
            className={cn(SHEET_CLS, motion.className)}
          >
            {options.map((option, index) => {
              const selected = trimmed === option.value;
              const highlighted = index === activeIndex;
              const subtitle = option.label && option.label !== option.value ? option.label : undefined;
              return (
                <div
                  key={option.value}
                  id={optionId(index)}
                  role="option"
                  aria-selected={selected}
                  data-combobox-option={option.value}
                  data-option-index={index}
                  onMouseDown={(event) => event.preventDefault()}
                  onPointerDown={(event) => event.preventDefault()}
                  onPointerEnter={() => setActiveIndex(index)}
                  onClick={() => pick(option.value)}
                  className={cn(
                    OPTION_ROW_CLS,
                    highlighted ? "bg-ink/[0.06]" : selected ? "bg-ink/[0.04]" : "hover:bg-ink/[0.06]",
                  )}
                >
                  <span className={cn("min-w-0 flex-1 truncate", mono && "font-mono", selected && "font-medium")}>
                    {option.value}
                  </span>
                  {subtitle && (
                    <span className="max-w-[48%] shrink-0 truncate text-[12px] font-normal leading-4 text-ink-tertiary">
                      {subtitle}
                    </span>
                  )}
                  <span className="flex size-4 shrink-0 items-center justify-center">
                    {selected && <Check size={14} strokeWidth={2.2} className="text-ink" aria-hidden="true" />}
                  </span>
                </div>
              );
            })}
          </div>
        </Layer>
      )}
    </div>
  );
}

export interface OptionSelectProps<T extends string> extends DataAttributes {
  id?: string;
  value: T;
  onChange: (value: T) => void;
  options: ReadonlyArray<{ value: T; label: string }>;
  disabled?: boolean;
  size?: FieldSize;
  className?: string;
  "aria-label"?: string;
}

/** Fixed-choice dropdown using the same field chrome and floating menu surface as Combobox. */
export function OptionSelect<T extends string>({
  id,
  value,
  onChange,
  options,
  disabled = false,
  size = "md",
  className,
  "aria-label": ariaLabel,
  ...dataProps
}: OptionSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const isOpen = open && !disabled && options.length > 0;
  const motion = useMenuMotion(isOpen);
  const placement = useDropdownPlacement(motion.shown, rootRef, listRef, options.length);
  const current = options.find((item) => item.value === value);

  const close = useCallback(() => {
    setOpen(false);
    setActiveIndex(-1);
  }, []);

  const insideRef = useRef({
    contains: (target: unknown) => [rootRef.current, listRef.current].some((node) => node?.contains(target as Node)),
  });
  usePopoverDismiss(isOpen, insideRef, close);

  useEffect(() => {
    if (!isOpen || activeIndex < 0) return;
    listRef.current?.querySelector<HTMLElement>(`[data-option-index="${activeIndex}"]`)?.scrollIntoView?.({ block: "nearest" });
  }, [isOpen, activeIndex]);

  const openList = (initialActive?: number) => {
    if (disabled || !options.length) return;
    const selectedIndex = options.findIndex((item) => item.value === value);
    setOpen(true);
    setActiveIndex(initialActive ?? (selectedIndex >= 0 ? selectedIndex : 0));
  };

  const pick = (nextValue: T) => {
    onChange(nextValue);
    close();
    triggerRef.current?.focus();
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!isOpen) openList();
      else setActiveIndex((index) => (index + 1) % options.length);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!isOpen) openList();
      else setActiveIndex((index) => (index <= 0 ? options.length - 1 : index - 1));
      return;
    }
    if (isOpen && event.key === "Home") {
      event.preventDefault();
      setActiveIndex(0);
      return;
    }
    if (isOpen && event.key === "End") {
      event.preventDefault();
      setActiveIndex(options.length - 1);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (!isOpen) openList();
      else if (activeIndex >= 0 && options[activeIndex]) pick(options[activeIndex].value);
      return;
    }
    if (event.key === "Escape" && isOpen) {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.key === "Tab" && isOpen) {
      close();
    }
  };

  const optionId = (index: number) => `${listId}-opt-${index}`;

  return (
    <div
      ref={rootRef}
      data-combobox-field=""
      data-open={isOpen ? "" : undefined}
      data-disabled={disabled ? "" : undefined}
      className={cn(
        FIELD_SHELL,
        size === "md" ? "h-9" : "h-8",
        disabled && "opacity-50",
        className,
      )}
    >
      <button
        {...dataProps}
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        data-combobox-trigger=""
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listId : undefined}
        aria-activedescendant={isOpen && activeIndex >= 0 ? optionId(activeIndex) : undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => (isOpen ? close() : openList())}
        onKeyDown={handleKeyDown}
        onBlur={(event) => {
          if (event.relatedTarget instanceof Node && insideRef.current.contains(event.relatedTarget)) return;
          close();
        }}
        className={cn(
          "flex h-full w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg text-start text-[13px] leading-5 text-ink focus:outline-none disabled:cursor-not-allowed",
          size === "md" ? "px-3" : "px-2",
        )}
      >
        <span className="min-w-0 flex-1 truncate">{current?.label ?? value}</span>
        <ChevronDown
          size={14}
          aria-hidden="true"
          className={cn("shrink-0 text-ink-secondary transition-transform duration-150 motion-reduce:transition-none", isOpen && "rotate-180")}
        />
      </button>
      {motion.shown && (
        <Layer>
          <div
            ref={listRef}
            id={listId}
            role="listbox"
            data-combobox-list=""
            data-combobox-open={isOpen ? "" : undefined}
            {...motion.exitProps}
            onPointerLeave={() => setActiveIndex(-1)}
            style={placement ? { left: placement.left, top: placement.top, width: placement.width, maxHeight: placement.maxHeight } : { visibility: "hidden" }}
            className={cn(SHEET_CLS, motion.className)}
          >
            {options.map((option, index) => {
              const selected = option.value === value;
              const highlighted = index === activeIndex;
              return (
                <div
                  key={option.value}
                  id={optionId(index)}
                  role="option"
                  aria-selected={selected}
                  data-combobox-option={option.value}
                  data-option-index={index}
                  onMouseDown={(event) => event.preventDefault()}
                  onPointerDown={(event) => event.preventDefault()}
                  onPointerEnter={() => setActiveIndex(index)}
                  onClick={() => pick(option.value)}
                  className={cn(
                    OPTION_ROW_CLS,
                    highlighted ? "bg-ink/[0.06]" : selected ? "bg-ink/[0.04]" : "hover:bg-ink/[0.06]",
                  )}
                >
                  <span className={cn("min-w-0 flex-1 truncate", selected && "font-medium")}>
                    {option.label}
                  </span>
                  <span className="flex size-4 shrink-0 items-center justify-center">
                    {selected && <Check size={14} strokeWidth={2.2} className="text-ink" aria-hidden="true" />}
                  </span>
                </div>
              );
            })}
          </div>
        </Layer>
      )}
    </div>
  );
}
