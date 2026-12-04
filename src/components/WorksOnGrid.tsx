import { Check } from "lucide-react";
import type { Bot } from "@/state/store";
import type { PlaceView } from "../../shared/place-view";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { pageOnRemoteServer } from "@/lib/local-computer";
import { placeOffered, type Place } from "@/lib/place";
import type { LocaleKey } from "@/locales";
import {
  AutoPlaceIcon,
  BrowserWindowIcon,
  CloudDesktopIcon,
  LocalMacIcon,
  ScreenOffIcon,
  type PlaceIconComponent,
} from "./PlaceIcons";

export type WorksOnMode = Place | "off" | null;

const WORKS_ON_CHOICES = [
  [null, "vm.dest.auto", "computer.dest.autoDesc", AutoPlaceIcon],
  ["cloud", "place.cloud", "computer.dest.cloudDesc", CloudDesktopIcon],
  ["local", "vm.dest.local", "computer.dest.localDesc", LocalMacIcon],
  ["browser", "vm.dest.browser", "computer.dest.browserDesc", BrowserWindowIcon],
  ["off", "vm.dest.off", "computer.dest.offDesc", ScreenOffIcon],
] as const satisfies ReadonlyArray<readonly [WorksOnMode, LocaleKey, LocaleKey, PlaceIconComponent]>;

export function worksOnChoices(config: Parameters<typeof placeOffered>[1], capabilities: DesktopCapabilities) {
  return WORKS_ON_CHOICES.filter(([mode]) => mode === null || mode === "off" || (placeOffered(mode, config) && !(mode === "local" && pageOnRemoteServer(capabilities))));
}

/** A page on a remote server can't offer the desktop's own computer, so its line says how a shared one is used instead. */
export function worksOnHintKey(_config: Parameters<typeof placeOffered>[1], capabilities: DesktopCapabilities): LocaleKey {
  return pageOnRemoteServer(capabilities) ? "computer.worksOnHintServer" : "computer.worksOnHint";
}

export function worksOnSelected(mode: WorksOnMode, computer: Bot["computer"], capabilities: DesktopCapabilities): boolean {
  return mode === null ? !computer || (computer === "local" && pageOnRemoteServer(capabilities)) : computer === mode;
}

export interface WorksOnOption {
  mode: WorksOnMode;
  labelKey: LocaleKey;
  descriptionKey: LocaleKey;
  Icon: PlaceIconComponent;
  selected: boolean;
  disabled: boolean;
  unavailableTitle?: string;
  note?: string;
  issue: boolean;
  view: PlaceView;
}

export function WorksOnGrid({ options, onSelect }: { options: readonly WorksOnOption[]; onSelect: (mode: WorksOnMode) => void }) {
  const nonAutoCount = options.filter((option) => option.mode !== null).length;

  return (
    <div role="group" aria-label={t("computer.destinationAria")} className="mt-2.5 grid grid-cols-2 gap-2">
      {options.map(({ mode, labelKey, descriptionKey, Icon, selected, disabled, unavailableTitle, note, issue, view }, index) => {
        const isAuto = mode === null;
        const isSoloTrailing = !isAuto && nonAutoCount % 2 === 1 && index === options.length - 1;
        const fullWidth = isAuto || isSoloTrailing;
        const subtitle = note ?? (disabled ? view.line : issue ? view.short : t(descriptionKey));

        return (
          <button
            key={mode ?? "auto"}
            disabled={disabled}
            title={unavailableTitle}
            onClick={() => onSelect(mode)}
            type="button"
            aria-pressed={selected}
            data-place-card
            data-place-mode={mode ?? "auto"}
            data-selected={selected ? "true" : undefined}
            className={cn(
              "computer-place-card min-w-0 rounded-xl text-start transition-[background-color,box-shadow,color,transform] duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-app",
              fullWidth ? "col-span-2 flex items-center gap-3 px-3.5 py-3" : "flex flex-col items-start gap-2.5 px-3.5 py-3",
              disabled && "cursor-not-allowed opacity-50",
            )}
          >
            {fullWidth ? (
              <>
                <span className="computer-place-icon-box flex size-9 shrink-0 items-center justify-center rounded-lg">
                  <Icon size={20} active={selected} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span data-place-label className="truncate text-[13px] font-medium leading-4">
                      {t(labelKey)}
                    </span>
                    {isAuto && (
                      <span className="computer-place-tag shrink-0 rounded-full px-1.5 py-[1px] text-[10px] font-medium leading-4">
                        {t("computer.dest.recommended")}
                      </span>
                    )}
                  </span>
                  <span
                    data-place-desc
                    className={cn("computer-place-desc mt-0.5 block text-[11px] leading-4", disabled || note ? "line-clamp-2" : "truncate")}
                  >
                    {subtitle}
                  </span>
                </span>
                <span className="computer-place-indicator flex size-[18px] shrink-0 items-center justify-center rounded-full" aria-hidden="true">
                  {selected && <Check size={11} strokeWidth={2.7} />}
                </span>
              </>
            ) : (
              <>
                <span className="flex w-full items-center justify-between">
                  <span className="computer-place-icon shrink-0">
                    <Icon size={19} active={selected} />
                  </span>
                  <span className="computer-place-indicator flex size-4 shrink-0 items-center justify-center rounded-full" aria-hidden="true">
                    {selected && <Check size={10} strokeWidth={2.8} />}
                  </span>
                </span>
                <span className="min-w-0 w-full">
                  <span data-place-label className="block truncate text-[13px] font-medium leading-4">
                    {t(labelKey)}
                  </span>
                  <span
                    data-place-desc
                    className={cn("computer-place-desc mt-1 block text-[11px] leading-4", disabled || note ? "line-clamp-2" : "truncate")}
                  >
                    {subtitle}
                  </span>
                </span>
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}
