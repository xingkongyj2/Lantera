import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { ChevronLeft } from "lucide-react";

import { approvalModeFor, modelSwitchNeedsAsk } from "../../shared/approval-mode";
import { offeredEffortLevels, type EffortLevel } from "../../shared/wire";
import { configuredModelInstances, engineDisplayName } from "@/lib/engine-rail";
import { t } from "@/lib/i18n";
import type { Typeahead } from "@/lib/menu-keys";
import { modelSelectionForPick, withTypedModels } from "@/lib/model-choices";
import { modelLabel } from "@/lib/model-label";
import { modelName, simpleModelMenu, variantSuffix } from "@/lib/simple-model-menu";
import { useAiSwitch } from "@/lib/ai-switch";
import { currentTaskBot, type Bot, type InstanceInfo, type ModelSelection } from "@/state/store";
import { sameFields, useStoreActions, useStoreSelector } from "@/state/store-select";
import { UsageMenuRows } from "./EngineUsage";
import { needsCli } from "@/lib/engine-sign-in";
import { openSetupFor } from "./keys/key-focus";
import { offersLocalModels, probeLocalModels } from "./local-model-probe";
import { modelMenuKey, modelMenuPointerMove } from "./model-menu-keys";
import { offersReasoning, useRefocusAfterPick, variantChoices } from "./model-picker-reasoning";
import { ModelVariantRow } from "./ModelPicker";
import { BusyModelMenu } from "./ModelPickerBusyMenu";
import { SimpleModelMenu, type SimpleThinking } from "./SimpleModelMenu";

export interface PendingInlineModelSwitch {
  botId: string;
  threadId: string;
  selection: ModelSelection;
  updateBotDefault: boolean;
  name: string;
}

/** Embedded two-level model selector rendered inside another popover (such as ComposerContextMenu). */
export function InlineModelSelector({
  bot: shown,
  threadId,
  onBack,
  onDone,
  onNeedConfirm,
}: {
  bot: Bot;
  threadId?: string;
  onBack: () => void;
  onDone: () => void;
  onNeedConfirm: (pending: PendingInlineModelSwitch) => void;
}) {
  const { dispatch: storeDispatch, refreshInstances, refreshModels: refreshInstanceModels } = useStoreActions();
  const state = useStoreSelector((s) => ({
    instances: s.instances ?? [],
    modelVariantSessions: s.modelVariantSessions ?? {},
    profile: s.bots?.find((candidate) => candidate.id === shown.id),
  }), sameFields);
  const { bot, dispatch } = useAiSwitch({
    bot: shown,
    threadId,
    contained: false,
    dispatch: storeDispatch,
    setOpen: (next) => { if (!next) onDone(); },
  });
  const [query, setQuery] = useState("");
  const [loadingInstances, setLoadingInstances] = useState(false);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [probing, setProbing] = useState<ReadonlySet<string>>(() => new Set());
  const containerRef = useRef<HTMLDivElement>(null);
  const typed = useRef<Typeahead | null>(null);
  const menuId = useId();

  useEffect(() => {
    let active = true;
    setLoadingInstances(true);
    void refreshInstances?.({ cached: true })
      ?.catch(() => {})
      ?.finally(() => { if (active) setLoadingInstances(false); });
    return () => { active = false; };
  }, [refreshInstances]);

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    const target = root.querySelector<HTMLElement>("[data-menu-search]")
      ?? root.querySelector<HTMLElement>("[data-current-model]:not(:disabled)")
      ?? root.querySelector<HTMLElement>("[data-menu-row]:not(:disabled)");
    target?.focus({ preventScroll: true });
  }, []);

  const selection = bot.modelSelection;
  const refocusAfterPick = useRefocusAfterPick(containerRef, true, selection, query);
  const instances = withTypedModels(state.instances, selection, query);
  const active = instances.find((instance) => instance.instanceId === selection.instanceId);
  const pickerInstances = configuredModelInstances(instances, selection.instanceId);
  const profile = (state.profile?.id === bot.id ? state.profile : undefined) ?? bot;
  const effectiveThreadId = threadId ?? bot.threadId;
  const follows = effectiveThreadId
    ? profile.tasks?.find((task) => task.threadId === effectiveThreadId)?.followsBotModel
    : undefined;
  const botModelInstance = state.instances.find((instance) => instance.instanceId === profile.modelSelection.instanceId);
  const botModelName = botModelInstance
    ? `${engineDisplayName(botModelInstance)} · ${modelLabel(botModelInstance, profile.modelSelection.model)}${variantSuffix(botModelInstance, profile.modelSelection.model, profile.modelSelection.variant)}`
    : profile.modelSelection.model;
  const remote = window.ogb?.remoteClient?.active === true;

  const openEngines = () => {
    onDone();
    dispatch({ type: "toggleAppSettings", open: true, section: "engines" });
  };
  const openSetup = (instance: InstanceInfo) => {
    onDone();
    dispatch(openSetupFor(instance));
  };

  const refreshModels = (instanceId: string) => {
    if (refreshingId !== null) return;
    setRefreshingId(instanceId);
    void refreshInstances?.()
      ?.then(() => refreshInstanceModels?.(instanceId))
      ?.catch(() => {})
      ?.finally(() => setRefreshingId(null));
  };

  const lookForLocalIn = (instance: InstanceInfo) => {
    if (needsCli(instance) || probing.has(instance.instanceId)) return;
    if (!offersLocalModels(instance, instance.models.options.filter((option) => option.custom).length)) return;
    setProbing((current) => new Set(current).add(instance.instanceId));
    void probeLocalModels(instance.instanceId, refreshInstanceModels).then(() => setProbing((current) => {
      const next = new Set(current);
      next.delete(instance.instanceId);
      return next;
    }));
  };

  const pickBotModel = () => {
    if (bot.busy) return;
    if (follows !== false) {
      onDone();
      return;
    }
    const target = currentTaskBot(profile, effectiveThreadId);
    if (modelSwitchNeedsAsk(
      approvalModeFor(target),
      state.instances.find((candidate) => candidate.instanceId === target.modelSelection.instanceId)?.driverKind,
      botModelInstance?.driverKind,
    )) {
      onDone();
      onNeedConfirm({ botId: bot.id, threadId: effectiveThreadId, selection: profile.modelSelection, updateBotDefault: false, name: botModelName });
      return;
    }
    onDone();
    dispatch({ type: "setModel", botId: bot.id, threadId: effectiveThreadId, updateBotDefault: false, selection: profile.modelSelection });
  };

  const pick = (instance: InstanceInfo, model: string, variant?: string) => {
    if (bot.busy) return;
    const nextSelection = modelSelectionForPick(selection, instance, model);
    if (variant !== undefined) nextSelection.variant = variant;
    const updateBotDefault = true;
    const targets = [currentTaskBot(profile, effectiveThreadId), profile];
    if (targets.some((target) => modelSwitchNeedsAsk(
      approvalModeFor(target),
      state.instances.find((candidate) => candidate.instanceId === target.modelSelection.instanceId)?.driverKind,
      instance.driverKind,
    ))) {
      onDone();
      onNeedConfirm({ botId: bot.id, threadId: effectiveThreadId, selection: nextSelection, updateBotDefault, name: modelLabel(instance, model) });
      return;
    }
    dispatch({
      type: "setModel",
      botId: bot.id,
      threadId: effectiveThreadId,
      updateBotDefault,
      selection: nextSelection,
    });
    if (variant !== undefined || !offersReasoning(state, instance, nextSelection, effectiveThreadId)) onDone();
    else refocusAfterPick();
  };

  const levels = offeredEffortLevels(active, selection.model);
  const writeEffort = (effort: EffortLevel | undefined) => {
    const { effort: _effort, ...model } = selection;
    dispatch({
      type: "setModel",
      botId: bot.id,
      threadId: effectiveThreadId,
      updateBotDefault: true,
      selection: effort ? { ...model, effort } : model,
    });
  };
  const thinking: SimpleThinking | null = variantChoices(state, selection, effectiveThreadId)
    ? {
      variants: (
        <ModelVariantRow
          compact
          quiet
          bot={shown}
          threadId={effectiveThreadId}
          updateBotDefault
          className="px-2.5 py-1"
          label={<span className="shrink-0 text-[12px] font-medium leading-4 text-ink-tertiary">{t("botSettings.simple.thinking")}</span>}
        />
      ),
    }
    : levels.length > 0 && !shown.busy
      ? { levels, current: selection.effort, onPick: writeEffort, onReset: () => writeEffort(undefined) }
      : null;

  const simpleMenu = simpleModelMenu({
    instances,
    listed: pickerInstances,
    selection,
    bot: { name: profile.name, selection: profile.modelSelection, follows },
    updatesBotDefault: true,
    query,
    expanded,
    probing,
    loading: loadingInstances,
    refreshing: refreshingId,
  });

  const busyUpdatesBotDefault = bot.modelSelection.instanceId === profile.modelSelection.instanceId
    && bot.modelSelection.model === profile.modelSelection.model;

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || event.defaultPrevented || !(event.target instanceof HTMLElement)) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (query) {
        setQuery("");
        refocusAfterPick();
      } else {
        onBack();
      }
      return;
    }
    modelMenuKey(event, { query, typed, close: onDone });
  };

  return (
    <div
      ref={containerRef}
      data-context-model-picker
      onKeyDown={onKeyDown}
      onPointerMove={modelMenuPointerMove}
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      <UsageMenuRows engine={selection.instanceId} />
      {bot.busy ? (
        <>
          <div data-simple-category-header className="flex shrink-0 items-center border-b border-ink/[0.07] p-1.5">
            <button
              type="button"
              data-simple-category-back
              aria-label={t("model.simple.back")}
              onClick={onBack}
              className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-start text-[13px] font-medium leading-[18px] text-ink transition-colors duration-[120ms] hover:bg-ink/[0.05] focus:bg-ink/[0.06] motion-reduce:transition-none"
            >
              <ChevronLeft size={15} className="shrink-0 text-ink-secondary rtl:-scale-x-100" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{t("model.simple.model")}</span>
            </button>
          </div>
          <BusyModelMenu
            bot={shown}
            threadId={effectiveThreadId}
            updateBotDefault={busyUpdatesBotDefault}
            variants={Boolean(active?.capabilities?.modelVariants)}
          />
        </>
      ) : (
        <SimpleModelMenu
          menu={simpleMenu}
          query={query}
          bot={profile}
          botModel={{ label: modelName(botModelInstance, profile.modelSelection.model, profile.modelSelection.variant), title: botModelName }}
          thinking={thinking}
          idPrefix={menuId}
          onBack={onBack}
          backLabel={t("model.simple.model")}
          onQuery={setQuery}
          onPick={pick}
          onPickCurrent={onDone}
          onFollowBot={pickBotModel}
          onToggle={(instance) => {
            const opening = !expanded.has(instance.instanceId);
            setExpanded((current) => {
              const next = new Set(current);
              if (opening) next.add(instance.instanceId);
              else next.delete(instance.instanceId);
              return next;
            });
            if (opening) lookForLocalIn(instance);
          }}
          onSetUp={remote ? undefined : openSetup}
          onCheckAgain={(instance) => refreshModels(instance.instanceId)}
          onManage={remote ? undefined : openEngines}
        />
      )}
    </div>
  );
}
