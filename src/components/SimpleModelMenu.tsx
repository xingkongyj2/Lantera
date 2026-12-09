import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Lightbulb, Loader2, Search, Settings, Star, X } from "lucide-react";
import type { Bot, InstanceInfo } from "@/state/store";
import type { EffortLevel } from "../../shared/wire";
import { SIMPLE_SEARCH_AFTER, type MenuGroup, type MenuModelRow, type SimpleMenu } from "@/lib/simple-model-menu";
import { favoriteKey, toggleFavoriteModel, useFavoriteModels } from "@/lib/favorite-models";
import { modelOptionLabel } from "@/lib/model-label";
import { takesTypedModels } from "@/lib/model-choices";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { BotAvatar } from "./Avatar";
import { InstanceProviderMark } from "./ProviderIcons";
import { MENU_GUTTER, MENU_ICON, MENU_LINE, MENU_NOTE, MENU_SEPARATOR, MENU_TRAILING, SIMPLE_MENU_META } from "./menu-recipe";
import { effortLabel } from "./ModelPicker";

export type SimpleThinking =
  | { levels: readonly EffortLevel[]; current?: EffortLevel; onPick: (level: EffortLevel) => void; onReset: () => void }
  | { variants: ReactNode };

export interface SimpleMenuActions {
  onQuery: (query: string) => void;
  onPick: (instance: InstanceInfo, model: string, variant?: string) => void;
  onPickCurrent: () => void;
  onFollowBot: () => void;
  onToggle: (instance: InstanceInfo) => void;
  onSetUp?: (instance: InstanceInfo, keyboard: boolean) => void;
  onCheckAgain: (instance: InstanceInfo) => void;
  /** Opens the provider settings; left out where they live on another computer. */
  onManage?: () => void;
  onResetVariant?: () => void;
}

export interface SimpleModelMenuProps extends SimpleMenuActions {
  menu: SimpleMenu;
  query: string;
  bot: Pick<Bot, "name" | "color" | "avatarUrl" | "avatarCrop" | "avatarZoom" | "avatarFocusX" | "avatarFocusY" | "mascotBody">;
  botModel: { label: string; title: string };
  thinking?: SimpleThinking | null;
  idPrefix: string;
  /** Optional parent back handler when embedded inside another popover (e.g. ComposerContextMenu). */
  onBack?: () => void;
  backLabel?: string;
}

const ROW_BASE =
  "flex min-h-[34px] w-full min-w-0 shrink-0 items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-[13px] leading-[18px] text-ink transition-colors duration-[120ms] motion-reduce:transition-none hover:bg-ink/[0.05] focus:bg-ink/[0.06] active:bg-ink/[0.08] disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent touch:min-h-10";

const Gutter = ({ children }: { children?: ReactNode }) => <span className={MENU_GUTTER}>{children}</span>;
const Forward = () => <ChevronRight size={15} className={MENU_TRAILING} aria-hidden="true" />;

function RowLines({ label, children }: { label: ReactNode; children?: ReactNode }) {
  return (
    <span data-simple-model-text className="flex min-w-0 flex-1 flex-col">
      <span className="truncate">{label}</span>
      {children}
    </span>
  );
}

/** Stays where it is when pressed: the row moves up the next time the menu opens, not under the pointer. The arrow away
 * from the start of the line moves from its row to it and back (model-menu-keys.ts); it shows while either has keyboard focus. */
export function FavoriteStar({ instanceId, model, name, shifted = false }: {
  instanceId: string;
  model: string;
  name: string;
  shifted?: boolean;
}) {
  const favorite = useFavoriteModels().has(favoriteKey(instanceId, model));
  return (
    <button
      type="button"
      data-model-favorite
      tabIndex={-1}
      aria-pressed={favorite}
      aria-label={t(favorite ? "model.favorite.remove" : "model.favorite.add", { name })}
      title={t(favorite ? "model.favorite.remove" : "model.favorite.add", { name })}
      onClick={() => toggleFavoriteModel(instanceId, model)}
      className={cn(
        "absolute top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-ink-tertiary transition-colors hover:text-ink",
        shifted ? "end-7" : "end-1.5",
        favorite
          ? "opacity-100"
          : "opacity-0 group-hover/model:opacity-100 touch:opacity-100 focus-visible:opacity-100 peer-focus-visible/row:opacity-100",
      )}
    >
      <Star size={13} aria-hidden="true" className={cn(favorite && "fill-current")} />
    </button>
  );
}

function MenuModel({ instance, row, onPick, onPickCurrent }: {
  instance: InstanceInfo;
  row: MenuModelRow;
  onPick: SimpleMenuActions["onPick"];
  onPickCurrent: SimpleMenuActions["onPickCurrent"];
}) {
  const { option } = row;
  const reason = row.blocked ? t(option.needsCliUpdate ? "chat.claudeUpdate.offer" : "model.orgBlocked") : undefined;
  const badge = row.route ?? row.source ?? row.detail;
  const accessible = [modelOptionLabel(option), option.provider, row.detail, reason].filter(Boolean).join(" · ");
  const active = row.current && !row.blocked;
  return (
    <div className="group/model relative">
      <button
        type="button"
        data-menu-row
        data-current-model={active || undefined}
        data-org-blocked={row.blocked || undefined}
        disabled={row.blocked}
        aria-pressed={row.current}
        aria-label={accessible}
        title={accessible}
        tabIndex={-1}
        onClick={() => (active ? onPickCurrent() : onPick(instance, row.model ?? option.id, row.variant))}
        className={cn(
          ROW_BASE,
          "peer/row",
          active ? "bg-ink/[0.06] font-medium hover:bg-ink/[0.08]" : "pe-8",
        )}
      >
        <span data-simple-model-text className={cn("flex min-w-0 flex-1 flex-col", active && "pe-6")}>
          <span className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 flex-1 truncate">{row.label}</span>
            {badge && !reason && (
              <span
                data-simple-route={row.route ? "" : undefined}
                data-simple-model-detail={row.detail ? "" : undefined}
                className="max-w-[44%] shrink-0 truncate rounded-md bg-ink/[0.045] px-1.5 py-0.5 text-[11px] font-normal leading-none text-ink-tertiary"
              >
                {badge}
              </span>
            )}
          </span>
          {reason && <span data-simple-org-blocked className={SIMPLE_MENU_META}>{reason}</span>}
        </span>
        {active && <Check size={14} strokeWidth={2.2} className="shrink-0 text-ink" aria-hidden="true" />}
      </button>
      {!row.blocked && <FavoriteStar instanceId={instance.instanceId} model={option.id} name={modelOptionLabel(option)} shifted={active} />}
    </div>
  );
}

function GroupBody({ group, filtered, props }: { group: MenuGroup; filtered: boolean; props: SimpleModelMenuProps }) {
  const { instance, body } = group;
  switch (body.kind) {
    case "policy":
      return (
        <div data-simple-policy className="flex flex-col gap-0.5 px-2.5 py-1">
          <p className="text-[13px] leading-[18px] text-ink-secondary">{t("policy.managedBy", { organization: body.organization })}</p>
          <p className="text-[12px] leading-4 text-ink-tertiary">{t(body.team ? "policy.teamModelBlocked" : "policy.modelBlocked", { organization: body.organization })}</p>
        </div>
      );
    case "empty":
      return (
        <div role="status" className={cn(MENU_LINE, "px-2.5 text-ink-tertiary")}>
          <Gutter><Loader2 size={14} className="animate-spin" aria-hidden="true" /></Gutter>
          <span className="min-w-0 flex-1 truncate">{t("model.loadingModels", { name: group.provider })}</span>
        </div>
      );
    case "models": {
      const visibleRows = filtered ? body.allRows : body.rows;
      const showToggle = !filtered && body.toggle !== null;
      return (
        <>
          {visibleRows.map((row) => (
            <MenuModel
              key={row.option.id}
              instance={instance}
              row={row}
              onPick={props.onPick}
              onPickCurrent={props.onPickCurrent}
            />
          ))}
          {body.probing && (
            <div role="status" className={cn(MENU_LINE, "px-2.5 text-ink-tertiary")}>
              <Gutter><Loader2 size={14} className="animate-spin" aria-hidden="true" /></Gutter>
              <span className="min-w-0 flex-1 truncate">{t("model.lookingLocal")}</span>
            </div>
          )}
          {showToggle && (
            <div className={cn(body.toggle === "less" && "sticky bottom-0 z-[1] -mx-1.5 bg-linear-to-b from-transparent to-menu to-[12px] px-1.5 pt-3")}>
              <button
                type="button"
                data-menu-row
                data-simple-show-all
                tabIndex={-1}
                aria-expanded={body.toggle === "less"}
                onClick={() => props.onToggle(instance)}
                className={cn(ROW_BASE, "min-h-[30px] text-[12px] text-ink-tertiary hover:text-ink focus:text-ink")}
              >
                <span className="min-w-0 flex-1 truncate">
                  {body.toggle === "less" ? t("model.showSuggested") : t("model.showAll", { count: body.total })}
                </span>
                {body.toggle === "less"
                  ? <ChevronUp size={14} className={MENU_TRAILING} aria-hidden="true" />
                  : <ChevronDown size={14} className={MENU_TRAILING} aria-hidden="true" />}
              </button>
            </div>
          )}
        </>
      );
    }
  }
}

/** Thinking folds to one row that names the level; the steps open under it, so most people only ever read "Auto". */
function Thinking({ thinking, labelId }: { thinking: SimpleThinking; labelId: string }) {
  const [open, setOpen] = useState(false);
  if ("variants" in thinking) return <div data-simple-thinking>{thinking.variants}</div>;
  const levels = thinking;
  const auto = levels.current === undefined;
  const pill = (pressed: boolean) => cn(
    "h-8 min-w-0 truncate rounded-full px-1.5 text-[13px] leading-4 transition-colors",
    pressed ? "bg-ink/[0.1] font-medium text-ink" : "text-ink-secondary hover:text-ink",
  );
  return (
    <div data-simple-thinking className="flex flex-col">
      <button
        type="button"
        data-menu-row
        data-simple-thinking-toggle
        tabIndex={-1}
        aria-expanded={open}
        aria-controls={`${labelId}-steps`}
        onClick={() => setOpen(!open)}
        className={cn(ROW_BASE, open && "hover:bg-transparent focus:bg-transparent")}
      >
        <Gutter><Lightbulb size={15} className={MENU_ICON} aria-hidden="true" /></Gutter>
        <span id={labelId} className="min-w-0 flex-1 truncate">{t("botSettings.simple.thinking")}</span>
        {!open && <span className="shrink-0 text-[12px] text-ink-tertiary">{auto ? t("model.simple.auto") : effortLabel(levels.current!)}</span>}
        {open
          ? <ChevronUp size={15} className={MENU_TRAILING} aria-hidden="true" />
          : <ChevronDown size={15} className={MENU_TRAILING} aria-hidden="true" />}
      </button>
      <div id={`${labelId}-steps`} hidden={!open}>
        <div
          data-simple-effort
          role="group"
          aria-labelledby={labelId}
          className="m-1 grid rounded-full bg-ink/[0.05] p-[3px]"
          style={{ gridTemplateColumns: `repeat(${levels.levels.length + 1}, auto)` }}
        >
          <button
            type="button"
            data-effort-pill
            data-effort-auto
            aria-pressed={auto}
            tabIndex={auto ? 0 : -1}
            title={t("model.simple.thinkingDefault")}
            onClick={levels.onReset}
            className={pill(auto)}
          >
            {t("model.simple.auto")}
          </button>
          {levels.levels.map((level) => (
            <button
              key={level}
              type="button"
              data-effort-pill
              aria-pressed={levels.current === level}
              tabIndex={levels.current === level ? 0 : -1}
              title={t("model.simple.thinkingLevel", { level: effortLabel(level) })}
              onClick={() => levels.onPick(level)}
              className={pill(levels.current === level)}
            >
              {effortLabel(level)}
            </button>
          ))}
        </div>
        <p data-simple-effort-auto={auto || undefined} className="px-2.5 pb-1 text-[12px] leading-4 text-ink-tertiary">
          {auto ? t("model.simple.thinkingAuto") : t(`model.simple.effortHint.${levels.current!}`)}
        </p>
      </div>
    </div>
  );
}

interface SelectedCategory {
  instanceId: string;
  label: string;
  instance: InstanceInfo;
}

export function SimpleModelMenu(props: SimpleModelMenuProps) {
  const { menu, query, idPrefix } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  const [selectedCategory, setSelectedCategory] = useState<SelectedCategory | null>(null);
  const pendingFocus = useRef<string | null>(null);

  const inCategory = selectedCategory !== null;
  const categoryGroup = inCategory
    ? menu.groups.find((group) => group.instance.instanceId === selectedCategory.instanceId)
    : undefined;
  const showCategoryList = !inCategory && !query && menu.groups.length >= 2;
  const categoryNeedsSearch = inCategory && (
    Boolean(query)
    || takesTypedModels(selectedCategory.instance)
    || (categoryGroup?.body.kind === "models" && categoryGroup.body.total > SIMPLE_SEARCH_AFTER)
  );
  const showSearch = inCategory ? categoryNeedsSearch : menu.search;
  const visibleGroups = inCategory
    ? (categoryGroup ? [categoryGroup] : [])
    : menu.groups;

  const current = !inCategory ? menu.current : null;
  const top = Boolean(current || (!inCategory && menu.follow));
  const hasExpanded = !inCategory && !showCategoryList
    && visibleGroups.some((group) => group.body.kind === "models" && group.body.toggle === "less");

  useEffect(() => {
    const targetSelector = pendingFocus.current;
    if (!targetSelector) return;
    pendingFocus.current = null;
    const root = rootRef.current;
    if (!root) return;
    const target = root.querySelector<HTMLElement>(targetSelector)
      ?? root.querySelector<HTMLElement>("[data-current-model]:not(:disabled)")
      ?? root.querySelector<HTMLElement>("[data-menu-row]:not(:disabled)");
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: "nearest" });
  }, [selectedCategory]);

  const openCategory = (group: MenuGroup) => {
    if (query) props.onQuery("");
    pendingFocus.current = "[data-current-model]:not(:disabled)";
    setSelectedCategory({ instanceId: group.instance.instanceId, label: group.label, instance: group.instance });
  };

  const goBack = () => {
    if (!selectedCategory) return;
    const id = selectedCategory.instanceId.replace(/["\\]/g, "\\$&");
    if (query) props.onQuery("");
    pendingFocus.current = `[data-simple-category="${id}"]`;
    setSelectedCategory(null);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || event.defaultPrevented || !(event.target instanceof HTMLElement)) return;
    if (event.key === "Escape" && !query) {
      if (inCategory) {
        event.preventDefault();
        event.stopPropagation();
        goBack();
        return;
      }
      if (props.onBack) {
        event.preventDefault();
        event.stopPropagation();
        props.onBack();
        return;
      }
    }
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const backKey = rtl ? "ArrowRight" : "ArrowLeft";
    if (
      event.key === backKey
      && !(event.target instanceof HTMLInputElement)
      && !(event.target instanceof HTMLSelectElement)
      && !event.target.matches("[data-model-favorite]")
      && !event.target.closest("[data-simple-effort]")
    ) {
      if (inCategory) {
        event.preventDefault();
        event.stopPropagation();
        goBack();
      } else if (props.onBack) {
        event.preventDefault();
        event.stopPropagation();
        props.onBack();
      }
    }
  };

  return (
    <div ref={rootRef} data-simple-model-menu onKeyDown={onKeyDown} className="flex min-h-0 flex-1 flex-col">
      {(inCategory || props.onBack) && (
        <div data-simple-category-header className="flex shrink-0 items-center border-b border-ink/[0.07] p-1.5">
          <button
            type="button"
            data-simple-category-back
            aria-label={t("model.simple.back")}
            onClick={inCategory ? goBack : props.onBack}
            className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-start text-[13px] font-medium leading-[18px] text-ink transition-colors duration-[120ms] hover:bg-ink/[0.05] focus:bg-ink/[0.06] motion-reduce:transition-none"
          >
            <ChevronLeft size={15} className="shrink-0 text-ink-secondary rtl:-scale-x-100" aria-hidden="true" />
            {inCategory && <InstanceProviderMark instance={selectedCategory.instance} size={14} />}
            <span className="min-w-0 flex-1 truncate">
              {inCategory ? selectedCategory.label : (props.backLabel ?? t("model.simple.model"))}
            </span>
          </button>
        </div>
      )}

      {showSearch && (
        <div data-simple-model-search className="shrink-0 px-2 pb-1 pt-2">
          <div className="group/search flex h-8 items-center gap-2 rounded-lg bg-ink/[0.045] px-2.5 transition-colors focus-within:bg-ink/[0.065]">
            <Search size={14} className="shrink-0 text-ink-tertiary group-focus-within/search:text-ink-secondary" aria-hidden="true" />
            <input
              data-menu-search
              value={query}
              onChange={(event) => props.onQuery(event.target.value)}
              placeholder={t("model.search")}
              aria-label={menu.groups.every((group) => group.instance.access === "custom") ? t("model.searchLocal") : t("model.search")}
              className="min-w-0 flex-1 bg-transparent text-[13px] leading-[18px] text-ink outline-none placeholder:text-ink-tertiary"
            />
            {query && (
              <button
                type="button"
                aria-label={t("model.simple.clearSearch")}
                onClick={() => props.onQuery("")}
                className="flex size-5 shrink-0 items-center justify-center rounded-full text-ink-tertiary hover:bg-ink/[0.08] hover:text-ink"
              >
                <X size={13} aria-hidden="true" />
              </button>
            )}
            {menu.results !== null && <span role="status" className="sr-only">{t("model.results", { count: menu.results })}</span>}
          </div>
        </div>
      )}

      <div
        data-simple-models
        className={cn(
          "min-h-0 flex-1 overflow-y-auto overscroll-contain",
          hasExpanded && "scroll-pt-8 scroll-pb-12",
        )}
      >
        <div className="flex flex-col gap-0.5 p-1.5">
          {current && (() => {
            const setUp = current.warning && current.instance && !current.blocked ? current.instance : undefined;
            const opensSetup = Boolean(setUp && props.onSetUp);
            return (
              <button
                type="button"
                data-menu-row
                data-current-model
                aria-pressed="true"
                title={current.title}
                onClick={(event) => {
                  if (setUp && props.onSetUp) props.onSetUp(setUp, event.detail === 0);
                  else props.onPickCurrent();
                }}
                className={cn(ROW_BASE, "bg-ink/[0.04]")}
              >
                <Gutter>
                  {current.instance
                    ? <InstanceProviderMark instance={current.instance} size={14} subtle />
                    : <span className="size-3.5 rounded-full bg-ink/[0.08]" aria-hidden="true" />}
                </Gutter>
                <RowLines label={current.label}>
                  {current.meta && <span className={cn(SIMPLE_MENU_META, current.warning && "text-warning")}>{current.meta}</span>}
                </RowLines>
                {current.pending && <Loader2 size={14} className="shrink-0 animate-spin text-ink-tertiary" aria-hidden="true" />}
                {opensSetup
                  ? <Forward />
                  : <Check size={14} strokeWidth={2.2} className="shrink-0 text-ink" aria-hidden="true" />}
              </button>
            );
          })()}
          {!inCategory && menu.follow && (
            <button
              type="button"
              data-menu-row
              data-follow-bot-model
              aria-pressed="false"
              tabIndex={-1}
              title={props.botModel.title}
              onClick={props.onFollowBot}
              className={ROW_BASE}
            >
              <Gutter><BotAvatar bot={props.bot} size={16} state="happy" animated={false} label="" /></Gutter>
              <RowLines label={t("model.useBotModel", { name: props.bot.name })}>
                <span className={SIMPLE_MENU_META}>{props.botModel.label}</span>
              </RowLines>
            </button>
          )}
          {top && visibleGroups.length > 0 && <div role="separator" className={MENU_SEPARATOR} />}

          {showCategoryList ? (
            <div data-simple-categories className="flex flex-col gap-0.5">
              {menu.groups.map((group) => {
                const currentModel = group.body.kind === "models"
                  ? group.body.allRows.find((row) => row.current && !row.blocked)
                  : undefined;
                const count = group.body.kind === "models" ? group.body.total : null;
                const active = Boolean(currentModel);
                return (
                  <button
                    key={group.instance.instanceId}
                    type="button"
                    data-menu-row
                    data-simple-category={group.instance.instanceId}
                    data-current-model={active || undefined}
                    aria-label={currentModel ? `${group.label} · ${currentModel.label}` : group.label}
                    title={group.label}
                    tabIndex={-1}
                    onClick={() => openCategory(group)}
                    className={cn(
                      "flex min-h-[38px] w-full min-w-0 shrink-0 items-center gap-2.5 rounded-lg px-2.5 py-2 text-start text-[13px] leading-[18px] text-ink transition-colors duration-[120ms] motion-reduce:transition-none touch:min-h-11",
                      active
                        ? "bg-ink/[0.06] font-medium hover:bg-ink/[0.08] focus:bg-ink/[0.08]"
                        : "hover:bg-ink/[0.05] focus:bg-ink/[0.06] active:bg-ink/[0.08]",
                    )}
                  >
                    <span className="flex size-5 shrink-0 items-center justify-center">
                      <InstanceProviderMark instance={group.instance} size={15} subtle={!active} />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate">{group.label}</span>
                      {group.note && <span className={SIMPLE_MENU_META}>{group.note}</span>}
                    </span>
                    {currentModel ? (
                      <span className="max-w-[44%] shrink-0 truncate text-[12px] font-normal leading-4 text-ink-secondary">
                        {currentModel.label}
                      </span>
                    ) : count !== null ? (
                      <span className="shrink-0 text-[12px] tabular-nums leading-4 text-ink-tertiary">{count}</span>
                    ) : null}
                    <Forward />
                  </button>
                );
              })}
            </div>
          ) : (
            visibleGroups.map((group, index) => {
              const labelId = `${idPrefix}-group-${index}`;
              const expanded = !inCategory && group.body.kind === "models" && group.body.toggle === "less";
              return (
                <div
                  key={group.instance.instanceId}
                  role="group"
                  aria-labelledby={inCategory ? undefined : labelId}
                  aria-label={inCategory ? group.label : undefined}
                  data-simple-provider={group.instance.instanceId}
                  className={cn("flex flex-col gap-0.5", index > 0 && "mt-2")}
                >
                  {!inCategory && (
                    <div
                      id={labelId}
                      className={cn(
                        "flex h-6 shrink-0 items-center gap-1.5 px-2.5 text-[12px] font-medium leading-4 text-ink-tertiary",
                        expanded && "sticky top-0 z-[1] -mx-1.5 bg-menu px-4",
                      )}
                    >
                      <InstanceProviderMark instance={group.instance} size={13} subtle />
                      <span className="min-w-0 truncate">{group.label}</span>
                    </div>
                  )}
                  {group.note && <p className={cn(MENU_NOTE, "px-2.5 pt-0")}>{group.note}</p>}
                  <GroupBody group={group} filtered={inCategory} props={props} />
                </div>
              );
            })
          )}

          {menu.empty === "loading" && (
            <div role="status" className={cn(MENU_LINE, "px-2.5 text-ink-tertiary")}>
              <Gutter><Loader2 size={14} className="animate-spin" aria-hidden="true" /></Gutter>
              <span className="min-w-0 flex-1 truncate">{t("model.simple.lookingModels")}</span>
            </div>
          )}
          {menu.empty === "none" && (
            <p className={cn(MENU_NOTE, "px-2.5 py-3 text-center")}>{t("model.noProviders")}</p>
          )}
          {(menu.results === 0 || (inCategory && query && visibleGroups.length === 0)) && (
            <p className={cn(MENU_NOTE, "px-2.5 py-3 text-center")}>{t("model.noMatch", { query: menu.query })}</p>
          )}
        </div>
      </div>

      {(props.thinking || props.onResetVariant || props.onManage) && (
        <div data-simple-effort-band className="flex shrink-0 flex-col gap-0.5 border-t border-ink/[0.07] p-1.5">
          {props.thinking && (
            <>
              <Thinking thinking={props.thinking} labelId={`${idPrefix}-thinking`} />
              {(props.onResetVariant || props.onManage) && <div role="separator" className={MENU_SEPARATOR} />}
            </>
          )}
          {props.onResetVariant && (
            <button type="button" data-menu-row data-simple-variant-default onClick={props.onResetVariant} className={ROW_BASE}>
              <span className="min-w-0 flex-1 truncate">{t("model.variant.session")}</span>
            </button>
          )}
          {props.onManage && (
            <button type="button" data-menu-row data-simple-manage onClick={props.onManage} className={cn(ROW_BASE, "text-ink-secondary hover:text-ink")}>
              <Gutter><Settings size={15} className={MENU_ICON} aria-hidden="true" /></Gutter>
              <span className="min-w-0 flex-1 truncate">{t("model.simple.manage")}</span>
              <Forward />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
