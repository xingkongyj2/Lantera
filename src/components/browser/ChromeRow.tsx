// The tab strip and address bar above a bot's browser. The address bar follows pingdotgg/t3code@00cdceb1
// apps/web/src/components/preview/PreviewChromeRow.tsx, MIT License, Copyright (c) 2026 T3 Tools Inc. (full text in
// third_party/t3-code/LICENSE); modified: Lantera's tabs, control pill and profile button.
import { Loader2, Plus, X } from "lucide-react";
import { forwardRef, useState, type ReactNode } from "react";
import {
  BrowserBackIcon,
  BrowserExpandIcon,
  BrowserForwardIcon,
  BrowserHandIcon,
  BrowserProfileIcon,
  BrowserReloadIcon,
  BrowserRestoreIcon,
  BrowserWindowIcon,
  HandoffHandBackIcon,
  HandoffTakeOverIcon,
} from "../PlaceIcons";

import type { PreviewStreamControl } from "@/lib/browser-stream-client";
import type { BrowserTakeStatus } from "@/lib/browser-control";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useCaptionChrome, useDesktopCapabilities, useWindowFullScreen } from "../DesktopCapabilities";

export interface BrowserTab {
  tabId: string;
  title: string;
  url: string;
  active: boolean;
}

export interface BrowserNav {
  url: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
}

const iconButtonBase = "inline-flex h-[26px] w-[26px] shrink-0 items-center justify-center text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink disabled:cursor-not-allowed disabled:opacity-40";
const button = `${iconButtonBase} rounded-[7px]`;
const tabCloseButton = "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-ink-secondary hover:bg-ink/[0.07] hover:text-ink disabled:cursor-not-allowed disabled:opacity-40";

export type PillState = "connecting" | "watching" | "bot" | "yours" | "held" | "elsewhere" | "taking" | "waiting";

/** What the pill says: who has the browser now, from this viewer's side. AI holds control by default until taken. */
export function controlPill(connected: boolean, control: PreviewStreamControl | null, takeStatus: BrowserTakeStatus): PillState {
  if (!connected || !control) return "connecting";
  if (takeStatus === "pending") return "taking";
  if (takeStatus === "slow") return "waiting";
  if (control.controller === "you") return "yours";
  // The person's hold, used from another view of theirs or not granted yet: they can hand it back from here.
  if (control.owned) return "held";
  if (control.controller === "another-viewer") return "elsewhere";
  return "bot";
}

const PILL_TEXT: Record<PillState, (bot: string) => string> = {
  connecting: () => t("browser.panel.connecting"),
  watching: () => t("browser.control.watching"),
  bot: (bot) => t("browser.control.botHas", { name: bot }),
  yours: () => t("vm.workspace.youHaveControl"),
  held: (bot) => t("browser.control.held", { name: bot }),
  elsewhere: () => t("browser.control.elsewhere"),
  taking: () => t("browser.control.taking"),
  waiting: (bot) => t("browser.control.waiting", { name: bot }),
};

export function BrowserControlPill({
  botName,
  connected,
  control,
  takeStatus,
  hint,
  variant = "inline",
  onTake,
  onHandBack,
}: {
  botName: string;
  connected: boolean;
  control: PreviewStreamControl | null;
  takeStatus: BrowserTakeStatus;
  hint?: string;
  variant?: "inline" | "bar";
  onTake: () => void;
  onHandBack: () => void;
}) {
  const pill = controlPill(connected, control, takeStatus);
  const yours = pill === "yours";
  // Whenever the person holds the browser, from this view or another, the pill hands it back.
  const handsBack = yours || pill === "held";
  const busy = pill === "taking" || pill === "waiting" || pill === "connecting";
  const canTake = pill === "bot" || pill === "watching";
  const disabled = !connected || pill === "elsewhere" || busy;

  if (variant === "bar") {
    const buttonLabel = t(handsBack ? "browser.control.handBack" : "browser.control.take");
    return (
      <div
        data-control-status={pill}
        data-selected={handsBack ? "true" : undefined}
        className={`flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 transition-shadow duration-150 ${
          handsBack
            ? "computer-place-card"
            : "computer-surface-card text-ink-secondary"
        }`}
      >
        <span className="flex min-w-0 items-center gap-2 text-[12.5px]">
          {busy ? (
            <Loader2 size={15} className="shrink-0 animate-spin text-ink-secondary" aria-hidden="true" />
          ) : handsBack ? (
            <span className="size-2 shrink-0 rounded-full bg-success" aria-hidden="true" />
          ) : (
            <BrowserHandIcon size={17} className="shrink-0 text-ink-secondary" />
          )}
          <span className="truncate font-medium text-ink">{PILL_TEXT[pill](botName)}</span>
        </span>
        <button
          type="button"
          aria-pressed={handsBack}
          aria-label={`${PILL_TEXT[pill](botName)}. ${buttonLabel}`}
          aria-description={yours ? hint : undefined}
          title={yours && hint ? hint : buttonLabel}
          disabled={disabled}
          onClick={handsBack ? onHandBack : onTake}
          data-pill={pill}
          className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-medium transition-[background-color,box-shadow,opacity,transform] duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:opacity-50 ${
            handsBack
              ? "computer-screen-cta"
              : "computer-action-primary"
          }`}
        >
          {busy ? (
            <Loader2 size={14} className="shrink-0 animate-spin" aria-hidden="true" />
          ) : handsBack ? (
            <HandoffHandBackIcon size={14} />
          ) : (
            <HandoffTakeOverIcon size={14} />
          )}
          {buttonLabel}
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      aria-pressed={handsBack}
      aria-label={`${PILL_TEXT[pill](botName)}. ${t(handsBack ? "browser.control.handBack" : "browser.control.take")}`}
      aria-description={yours ? hint : undefined}
      title={yours && hint ? hint : t(handsBack ? "browser.control.handBack" : "browser.control.take")}
      disabled={disabled}
      onClick={handsBack ? onHandBack : onTake}
      className={`flex max-w-56 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium disabled:cursor-default ${handsBack ? "computer-action-primary" : "computer-screen-cta"}`}
      data-pill={pill}
    >
      {busy ? <Loader2 size={12} className="shrink-0 animate-spin" aria-hidden="true" /> : <BrowserHandIcon size={14} className="shrink-0" />}
      <span className="truncate">{PILL_TEXT[pill](botName)}</span>
      {canTake ? <span className="shrink-0">· {t("browser.control.take")}</span> : handsBack ? <span className="shrink-0">· {t("browser.control.handBack")}</span> : null}
    </button>
  );
}

export const ChromeRow = forwardRef<HTMLInputElement, {
  botName: string;
  tabs: BrowserTab[];
  nav: BrowserNav;
  connected: boolean;
  control: PreviewStreamControl | null;
  takeStatus: BrowserTakeStatus;
  /** What holding the browser means for the bot, while this view has control. */
  hint?: string;
  /** Toolbar commands are open while connected and the browser is not held on another device. */
  commandsReady: boolean;
  /** Allows opening a fresh tab or entering a URL from a blank new chat before its thread exists. */
  blankReady?: boolean;
  /** Tab selection is also open while idle so open tabs can be inspected freely. */
  canSwitchTabs?: boolean;
  profileName: string;
  /** Maximized: the panel overlays the whole window, instead of its usual share of it. */
  maximized: boolean;
  /** When the control pill renders outside the browser card, this row hides its inline copy. */
  pillBelow?: boolean;
  menu: ReactNode;
  onCommand: (command: { type: "navigate"; url: string } | { type: "history"; delta: -1 | 1 } | { type: "reload" } | { type: "tabSelect"; tabId: string } | { type: "tabClose"; tabId: string } | { type: "tabNew" }) => void;
  onAddress: (text: string) => void;
  onTake: () => void;
  onHandBack: () => void;
  onMaximize: () => void;
  onProfiles: () => void;
}>(function ChromeRow(props, addressRef) {
  const { botName, tabs, nav, connected, control, takeStatus, commandsReady, blankReady = false } = props;
  const tabSwitchReady = props.canSwitchTabs ?? commandsReady;
  const addressReady = commandsReady || blankReady;
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(false);
  const { capabilities } = useDesktopCapabilities();
  const { dragProps } = useCaptionChrome();
  const windowFullScreen = useWindowFullScreen(capabilities.windowFullScreen);
  const macInset = props.maximized && capabilities.windowChrome === "mac-inset" && !windowFullScreen;
  const winInset = props.maximized && capabilities.windowChrome === "win-caption";
  const shown = nav.url === "about:blank" ? "" : nav.url;
  return (
    <div className="computer-browser-chrome shrink-0 border-b border-ink/[0.06]">
      <div
        data-browser-tab-row=""
        {...(props.maximized ? dragProps : undefined)}
        className={cn("flex h-9 items-center gap-1 px-2", macInset && "pl-[86px]", winInset && "pr-[140px]")}
      >
        <div
          className="flex h-[26px] min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          role="tablist"
          aria-label={t("browser.panel.tabs")}
          onWheel={(event) => {
            if (Math.abs(event.deltaY) > Math.abs(event.deltaX) && event.currentTarget.scrollWidth > event.currentTarget.clientWidth) {
              event.currentTarget.scrollLeft += event.deltaY;
            }
          }}
        >
          {tabs.length ? tabs.map((tab) => (
            <div key={tab.tabId} className={`flex h-[26px] max-w-52 shrink-0 items-center gap-1 rounded-lg px-2 text-[12px] ${tab.active ? "computer-browser-tab-active font-medium text-ink" : "text-ink-secondary hover:bg-ink/[0.04]"}`}>
              <BrowserWindowIcon size={13} className="shrink-0 opacity-65" />
              <button type="button" role="tab" aria-selected={tab.active} className="truncate px-1 leading-none text-left disabled:cursor-default" disabled={!tabSwitchReady} onClick={() => props.onCommand({ type: "tabSelect", tabId: tab.tabId })} title={tab.title || tab.url}>{tab.title || t("browser.panel.newTab")}</button>
              <button type="button" className={tabCloseButton} aria-label={t("browser.panel.closeTab", { title: tab.title || t("browser.panel.tab") })} disabled={!commandsReady} onClick={() => props.onCommand({ type: "tabClose", tabId: tab.tabId })}><X size={13} /></button>
            </div>
          )) : <div className="computer-browser-tab-active flex h-[26px] items-center gap-1.5 rounded-lg px-2.5 text-[12px] text-ink-secondary"><BrowserWindowIcon size={13} className="opacity-70" />{t("browser.panel.newTab")}</div>}
          <button type="button" className={button} disabled={!addressReady} aria-label={t("browser.panel.newTab")} title={t("browser.panel.newTab")} onClick={() => props.onCommand({ type: "tabNew" })}><Plus size={15} /></button>
        </div>
        {!props.pillBelow && (
          <BrowserControlPill
            botName={botName}
            connected={connected}
            control={control}
            takeStatus={takeStatus}
            hint={props.hint}
            onTake={props.onTake}
            onHandBack={props.onHandBack}
          />
        )}
        <button type="button" className={button} title={t(props.maximized ? "browser.panel.restore" : "browser.panel.maximizeHint")} aria-label={t(props.maximized ? "browser.panel.restore" : "browser.panel.maximize")} onClick={props.onMaximize}>{props.maximized ? <BrowserRestoreIcon size={16} /> : <BrowserExpandIcon size={16} />}</button>
        <button type="button" className={button} title={t("browser.panel.profileTitle", { name: props.profileName })} aria-label={t("browser.panel.profiles")} onClick={props.onProfiles}><BrowserProfileIcon size={16} /></button>
      </div>
      <form
        className="relative flex h-[34px] items-center gap-1 px-2"
        onSubmit={(event) => {
          event.preventDefault();
          props.onAddress(draft);
          (addressRef && typeof addressRef === "object" ? addressRef.current : null)?.blur();
        }}
      >
        <div className="flex shrink-0 items-center gap-0.5" role="group" aria-label={t("browser.panel.navigation")}>
          <button type="button" className={button} disabled={!commandsReady || !nav.canGoBack} aria-label={t("browser.panel.back")} title={t("browser.panel.back")} onClick={() => props.onCommand({ type: "history", delta: -1 })}><BrowserBackIcon size={15} /></button>
          <button type="button" className={button} disabled={!commandsReady || !nav.canGoForward} aria-label={t("browser.panel.forward")} title={t("browser.panel.forward")} onClick={() => props.onCommand({ type: "history", delta: 1 })}><BrowserForwardIcon size={15} /></button>
          <button type="button" className={button} disabled={!commandsReady} aria-label={t(nav.loading ? "browser.panel.loadingReload" : "browser.panel.reload")} title={t("browser.panel.reloadShort")} onClick={() => props.onCommand({ type: "reload" })}>
            <BrowserReloadIcon size={15} spinning={nav.loading} />
          </button>
        </div>
        <input
          ref={addressRef}
          aria-label={t("browser.panel.address")}
          readOnly={!addressReady}
          value={editing ? draft : shown}
          onChange={(event) => setDraft(event.target.value)}
          onFocus={(event) => {
            setDraft(shown);
            setEditing(true);
            if (addressReady) queueMicrotask(() => event.target.select());
          }}
          onBlur={() => setEditing(false)}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            setDraft(shown);
            event.currentTarget.blur();
          }}
          placeholder={t(connected || blankReady ? "browser.panel.searchOrAddress" : "browser.panel.connecting")}
          spellCheck={false}
          className="computer-browser-address mx-0.5 h-[26px] min-w-0 flex-1 rounded-lg px-2.5 text-left text-[11.5px] leading-none outline-none placeholder:text-ink-tertiary"
        />
        {props.menu}
        <div aria-hidden="true" data-loading={nav.loading} className={`pointer-events-none absolute bottom-0 left-0 h-0.5 bg-ink transition-[width,opacity] duration-500 ${nav.loading ? "w-2/3 opacity-100" : "w-full opacity-0"}`} />
      </form>
    </div>
  );
});
