import { useEffect, useRef, useState, type ComponentProps, type CSSProperties } from "react";
import { ChevronDown, Search, X } from "lucide-react";

import { type Bot } from "@/state/store";
import { cn } from "@/lib/cn";
import { BotAvatar } from "./Avatar";
import { ChatActivityPanelSection } from "./ChatActivity";
import { ChatHeaderMenu } from "./ChatMoreMenu";
import { settingsCardCls } from "./bot-settings/field";
import { useCaptionChrome } from "./DesktopCapabilities";
import { BOT_SECTIONS, searchEmptyText, sectionLabel, sectionMatches } from "./bot-settings/sections";
import { useBotSettingsDerived } from "./bot-settings/useBotSettingsDerived";
import { OverviewSection } from "./bot-settings/OverviewSection";
import { IdentitySection } from "./bot-settings/IdentitySection";
import { SlackSection } from "./bot-settings/SlackSection";
import { useSlackManagementUrl } from "./bot-settings/useSlackManagement";
import { SoulSection } from "./bot-settings/SoulSection";
import { SkillsSection } from "./bot-settings/SkillsSection";
import { MemorySection } from "./bot-settings/MemorySection";
import { RoutinesSection } from "./bot-settings/RoutinesSection";
import { AccessSection } from "./bot-settings/AccessSection";
import { ModelSection } from "./bot-settings/ModelSection";
import { PermissionsSection } from "./bot-settings/PermissionsSection";
import { HistorySection } from "./bot-settings/HistorySection";
import { UsageSection } from "./bot-settings/UsageSection";
import { t } from "@/lib/i18n";
import { useAdvancedMode } from "@/lib/interface-mode";
import { BotPanel } from "./bot-panel/PanelShell";
import { LibraryTab } from "./bot-panel/LibraryTab";
import { BOT_PANEL_ID, sidePanelCls, useSidePanelLeave } from "./bot-panel/side-panel";
import { SidePanelResizeHandle, useBotPanelWidth } from "./bot-panel/SidePanelResizeHandle";
import { HistoryRollbackDialog, useBotHistory, useBotOverview } from "./bot-settings/useBotOverview";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";

/** The avatar moves with every turn of the bot, so only this section follows its motion. */
function MovingIdentitySection(props: Omit<ComponentProps<typeof IdentitySection>, "mascotMotion">) {
  const mascotMotion = useStoreSelector((state) => state.mascotMotion?.botId === props.bot.id ? state.mascotMotion : null);
  return <IdentitySection {...props} mascotMotion={mascotMotion} />;
}

export function BotSettingsDialog({ bot, overlay = false }: {
  bot: Bot;
  overlay?: boolean;
}) {
  const state = useStoreSelector((s) => ({ botSettingsExpandAccordion: s.botSettingsExpandAccordion, botSettingsExpandRemembered: s.botSettingsExpandRemembered, botSettingsSection: s.botSettingsSection, routineRuns: s.routineRuns }), sameFields), dispatch = useStoreDispatch();
  const section = state.botSettingsSection;
  const derived = useBotSettingsDerived(bot);
  const dialogRef = useRef<HTMLElement | null>(null);
  useSidePanelLeave(dialogRef);
  const panelSizing = useBotPanelWidth(dialogRef);
  const { dragProps } = useCaptionChrome();
  const [query, setQuery] = useState("");
  const collapsed = !state.botSettingsExpandAccordion;
  const q = query.trim().toLowerCase();
  const advanced = useAdvancedMode();
  const simpleView = !advanced;
  const linkedSection = !collapsed && !state.botSettingsExpandRemembered ? section : null;
  const slackUrl = useSlackManagementUrl(bot.id);
  const sections = BOT_SECTIONS.filter((entry) => entry.id !== "slack" || slackUrl !== null);
  const visibleSections = sections.filter((entry) => sectionMatches(entry, q));

  const { overview, overviewError, prompt, promptError } = useBotOverview(bot, {
    overview: section === "overview" && !simpleView,
    prompt: section === "overview" && !simpleView,
  });
  const history = useBotHistory(bot, section === "history" && !simpleView);

  useEffect(() => {
    if (collapsed) return;
    if (q) { setQuery(""); return; }
    dialogRef.current?.querySelector(`[data-bot-settings-section="${section}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [collapsed, section, q]);

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    dialog?.focus();

    const onKey = (event: KeyboardEvent) => {
      const nested = dialog?.querySelector<HTMLElement>('[role="dialog"], [role="alertdialog"]');
      if (nested && nested.getClientRects().length > 0) return;
      // BotInstructionsDialog portals to document.body: a key pressed with focus outside this dialog is not ours.
      if (dialog && event.target instanceof Node && !dialog.contains(event.target)) return;
      // A popover or field inside that already handled this Escape keeps the panel open.
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        dispatch({ type: "toggleSettings", open: false });
      }
    };

    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      previousFocus?.focus();
    };
  }, [dispatch]);

  const renderSectionBody = (id: (typeof BOT_SECTIONS)[number]["id"]) => {
    switch (id) {
      case "overview":
        return overview === null && overviewError ? (
          <div className={cn(settingsCardCls, "text-[13px] text-ink-secondary")}>{t("botSettings.overviewFailed")}</div>
        ) : (
          <OverviewSection
            overview={overview}
            refreshError={overview !== null && overviewError}
            prompt={prompt}
            promptError={promptError}
            onOpen={(target) => dispatch({ type: "toggleSettings", open: true, section: target })}
            onSetup={derived.canCoordinate && !bot.busy ? () => {
              dispatch({ type: "toggleSettings", open: false });
              dispatch({ type: "send", botId: bot.id, text: "/setup", threadId: bot.threadId });
            } : undefined}
          />
        );
      case "identity":
        return (
          <MovingIdentitySection
            bot={bot}
            patch={derived.patch}
            activeState={derived.activeState}
          />
        );
      case "soul":
        return <SoulSection bot={bot} patch={derived.patch} />;
      case "slack":
        return slackUrl ? <SlackSection managementUrl={slackUrl} /> : null;
      case "skills":
        return <SkillsSection bot={bot} />;
      case "memory":
        return <MemorySection bot={bot} active={!collapsed && section === "memory"} onToggle={(enabled) => derived.patch({ memoryEnabled: enabled })} />;
      case "library":
        return <LibraryTab bot={bot} />;
      case "routines":
        return <RoutinesSection bot={bot} routines={derived.botRoutines} runs={state.routineRuns} />;
      case "access":
        return <AccessSection bot={bot} derived={derived} />;
      case "model":
        return <ModelSection bot={bot} />;
      case "permissions":
        return <PermissionsSection bot={bot} derived={derived} />;
      case "history":
        return history.rows === null && history.error ? (
          <div className={cn(settingsCardCls, "text-[13px] text-ink-secondary")}>{t("botSettings.historyFailed")}</div>
        ) : (
          <HistorySection
            bot={bot}
            rows={history.rows}
            refreshError={history.rows !== null && history.error}
            onRollback={history.requestRollback}
            rollingBack={history.rollingBack || !history.revision}
          />
        );
      case "usage":
        return <UsageSection bot={bot} />;
      default:
        return null;
    }
  };

  return (
    <>
      <aside
        ref={dialogRef}
        id={simpleView ? BOT_PANEL_ID : undefined}
        data-bot-settings-panel={simpleView ? undefined : ""}
        role="dialog"
        aria-labelledby="bot-settings-title"
        tabIndex={-1}
        style={{ "--side-panel-w": `${panelSizing.width}px` } as CSSProperties}
        className={sidePanelCls(overlay, simpleView)}
      >
        <SidePanelResizeHandle sizing={panelSizing} panelRef={dialogRef} />
        {simpleView ? (
          <BotPanel
            bot={bot}
            derived={derived}
            linkedSection={linkedSection}
            onClose={() => dispatch({ type: "toggleSettings", open: false })}
          />
        ) : <>
        <div {...dragProps} className="flex shrink-0 items-center justify-between gap-2 px-4 pb-2 pt-3">
          <div className="flex min-w-0 items-center gap-2">
            <BotAvatar bot={bot} size={24} animated={false} />
            <span id="bot-settings-title" className="truncate text-[14.5px] font-semibold tracking-[-0.01em] text-ink">
              {bot.name}
            </span>
          </div>
          <span className="flex shrink-0 items-center gap-1">
            <ChatHeaderMenu key={`menu:${bot.threadId}`} bot={bot} compact />
            <button
              type="button"
              onClick={() => dispatch({ type: "toggleSettings", open: false })}
              aria-label={t("botSettings.simple.close")}
              className="flex size-7 items-center justify-center rounded-full text-ink-tertiary transition-colors hover:bg-ink/[0.06] hover:text-ink"
            >
              <X size={16} className="pointer-events-none" />
            </button>
          </span>
        </div>

        <div className="mx-4 mb-2.5 flex h-9 shrink-0 items-center gap-2 rounded-xl bg-ink/[0.045] px-3 ring-1 ring-inset ring-ink/[0.05] transition-[background-color,box-shadow] focus-within:bg-composer focus-within:shadow-(--shadow-float) focus-within:ring-ink/20">
          <Search size={14} className="shrink-0 text-ink-tertiary" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              dispatch({ type: "toggleSettings", open: true });
            }}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.stopPropagation();
              if (query) setQuery("");
              else dispatch({ type: "toggleSettings", open: false });
            }}
            placeholder={t("botSettings.search")}
            aria-label={t("botSettings.searchAria")}
            className="w-full bg-transparent text-[13px] text-ink placeholder:text-ink-tertiary focus:outline-none"
          />
        </div>

        <div data-bot-settings-scroller="" className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-4 pb-6 pt-0.5">
          {(!q || t("chat.automation.activity").toLowerCase().includes(q) || "activity".includes(q)) && (
            <ChatActivityPanelSection botId={bot.id} />
          )}
          {visibleSections.length === 0 && !(!q || t("chat.automation.activity").toLowerCase().includes(q) || "activity".includes(q)) && (
            <div className="px-2 py-4 text-[13px] leading-relaxed text-ink-secondary">
              {searchEmptyText(query.trim())}
            </div>
          )}
          {sections.map((entry) => {
            const { id, icon: Icon } = entry;
            const label = sectionLabel(entry);
            const matched = sectionMatches(entry, q);
            if (!matched && id !== "memory") return null;
            const open = !collapsed && section === id;
            return (
              <div
                key={id}
                data-bot-settings-section={id}
                className="shrink-0"
                hidden={!matched}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (section === id && !collapsed) {
                      dispatch({ type: "toggleSettings", open: true });
                      return;
                    }
                    dispatch({ type: "toggleSettings", open: true, section: id });
                  }}
                  aria-expanded={open}
                  className={cn(
                    "group flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13.5px] transition-all duration-150",
                    open
                      ? "computer-surface-card font-semibold text-ink"
                      : "font-medium text-ink-secondary hover:bg-ink/[0.045] hover:text-ink",
                  )}
                >
                  <span
                    className={cn(
                      "flex size-6 shrink-0 items-center justify-center rounded-lg transition-colors",
                      open ? "bg-ink text-app" : "bg-ink/[0.05] text-ink-secondary group-hover:text-ink",
                    )}
                  >
                    <Icon size={13.5} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{label}</span>
                  <ChevronDown
                    size={14}
                    className={cn(
                      "shrink-0 text-ink-tertiary transition-transform duration-150",
                      open && "rotate-180 text-ink",
                    )}
                  />
                </button>
                {/* Memory stays mounted (hidden when collapsed) so its unsaved draft survives. */}
                {id === "memory" ? (
                  <div hidden={!open} className="pb-2 pt-2.5">
                    {renderSectionBody("memory")}
                  </div>
                ) : (
                  open && <div className="pb-2 pt-2.5">{renderSectionBody(id)}</div>
                )}
              </div>
            );
          })}
        </div>
        </>}
      </aside>
      <HistoryRollbackDialog history={history} returnFocusRef={dialogRef} />
    </>
  );
}
