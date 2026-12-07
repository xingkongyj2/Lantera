import type { InstanceInfo, ModelSelection } from "@/state/store";
import { needsCli, needsSignIn } from "@/components/EngineSetup";
import { t } from "./i18n";
import { modelOptionLabel } from "./model-label";
import { filterCustomModels, partitionCustomModels, suggestedModels } from "./custom-models";
import { engineDisplayName, isCustomOnly, SIGN_IN_FAMILY_LABEL, signInFamily, splitEngineRail } from "./engine-rail";
import { favoriteKey, favoriteModels } from "./favorite-models";
import { localModelDetail } from "./local-model";
import { displayModelLabel, shortModelLabel } from "./model-friendly";
import { choiceIsSelected, modelChoices, takesTypedModels, variantLabel, type ModelChoice } from "./model-choices";

export type ModelOption = InstanceInfo["models"]["options"][number];

export const SIMPLE_SEARCH_AFTER = 8;
export const SINGLE_GROUP_SUGGESTIONS = 8;
export const CURRENT_GROUP_SUGGESTIONS = 5;
export const GROUP_SUGGESTIONS = 4;

export interface MenuModelRow {
  option: ModelChoice;
  model?: string;
  variant?: string;
  label: string;
  route?: string;
  /** Source suffix stripped from a custom model's label when the group mixes sources. */
  source?: string;
  /** What a local server says about the model: parameters, quantization, size. */
  detail?: string;
  current: boolean;
  blocked: boolean;
}

export type MenuGroupBody =
  | { kind: "policy"; organization: string; team?: boolean }
  | { kind: "empty"; loading: boolean }
  | {
    kind: "models";
    rows: MenuModelRow[];
    /** Every model of this provider in display order, used when filtered to this provider. */
    allRows: MenuModelRow[];
    total: number;
    toggle: "more" | "less" | null;
    probing: boolean;
  };

export interface MenuGroup {
  instance: InstanceInfo;
  label: string;
  /** Compact label for provider filter pills. */
  pillLabel: string;
  provider: string;
  account?: string;
  /** A short line under the heading, such as why this account is special here. */
  note?: string;
  body: MenuGroupBody;
}

export interface MenuCurrent {
  instance?: InstanceInfo;
  label: string;
  title: string;
  meta?: string;
  warning: boolean;
  pending: boolean;
  /** The organization turned the selected model off: nothing to set up, only another model to pick. */
  blocked?: boolean;
}

export interface SimpleMenu {
  current: MenuCurrent | null;
  follow: boolean;
  groups: MenuGroup[];
  search: boolean;
  query: string;
  results: number | null;
  empty: "loading" | "none" | null;
  busy: boolean;
}

export interface SimpleMenuInput {
  instances: readonly InstanceInfo[];
  listed: readonly InstanceInfo[];
  selection: ModelSelection;
  bot: { name: string; selection: ModelSelection; follows?: boolean };
  query: string;
  expanded: ReadonlySet<string>;
  probing: ReadonlySet<string>;
  loading: boolean;
  refreshing?: string | null;
  /** Picking a model also changes the bot's own model, not just this conversation's. */
  updatesBotDefault?: boolean;
}

export function providerName(instance: InstanceInfo): string {
  const family = signInFamily(instance);
  if (family) return SIGN_IN_FAMILY_LABEL[family];
  if (instance.access !== "api") return engineDisplayName(instance);
  return engineDisplayName(instance).replace(/\s*\((?:API key|API|chave de API)\)$/i, "") || engineDisplayName(instance);
}

export function variantSuffix(instance: InstanceInfo | undefined, model: string, variant?: string): string {
  const option = instance?.models.options.find((candidate) => candidate.id === model);
  if (!instance || !option || variant === undefined) return "";
  const listed = modelChoices(instance, [option]).some((choice) => choiceIsSelected(choice, { instanceId: instance.instanceId, model, variant }));
  const found = listed ? option.variants?.find((candidate) => candidate.id === variant) : undefined;
  const label = found ? variantLabel(found, instance.driverKind) : undefined;
  return label ? ` · ${label}` : "";
}

export function modelName(instance: InstanceInfo | undefined, model: string, variant?: string): string {
  const option = instance?.models.options.find((candidate) => candidate.id === model);
  if (!instance || !option) return model;
  return displayModelLabel(modelOptionLabel(option), providerName(instance), option.custom) + variantSuffix(instance, model, variant);
}

export function repeatedModelLabels(options: readonly ModelOption[]): Set<string> {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const option of options) (seen.has(option.label) ? repeated : seen).add(option.label);
  return repeated;
}

function listedModels(instance: InstanceInfo) {
  if (needsCli(instance)) return { signedOut: true, own: [] as ModelChoice[], all: [] as ModelChoice[] };
  const signedOut = !isCustomOnly(instance) && needsSignIn(instance);
  const own = signedOut ? [] : modelChoices(instance, instance.models.options.filter((option) => !option.custom));
  const local = partitionCustomModels(instance.models.options.filter((option) => option.custom));
  return { signedOut, own, all: [...own, ...local.pinned, ...local.rest] };
}

function splitCustomSource(label: string, custom?: boolean): { name: string; source?: string } {
  if (!custom) return { name: label };
  const match = /^(.+?)\s+\(([^()]+)\)$/.exec(label);
  if (!match) return { name: label };
  return { name: match[1]!.trim(), source: match[2]!.trim() };
}

function sharedCustomSource(options: readonly ModelChoice[]): string | undefined {
  if (options.length === 0) return undefined;
  let shared: string | undefined;
  for (const option of options) {
    if (!option.custom) return undefined;
    const { source } = splitCustomSource(modelOptionLabel(option), true);
    if (!source) return undefined;
    if (shared === undefined) shared = source;
    else if (shared.toLowerCase() !== source.toLowerCase()) return undefined;
  }
  return shared;
}

function heading(
  instance: InstanceInfo,
  ready: readonly InstanceInfo[],
  sharedSource?: string,
): Pick<MenuGroup, "label" | "pillLabel" | "provider" | "account"> {
  const provider = providerName(instance);
  const family = signInFamily(instance);
  const sameProviderCount = ready.filter((other) => providerName(other) === provider).length;
  let baseLabel = provider;
  let account: string | undefined;
  if (instance.access === "api") {
    baseLabel = sameProviderCount > 1 ? `${provider} · ${t("model.simple.apiKey")}` : provider;
  } else {
    const several = family !== undefined && ready.filter((other) => signInFamily(other) === family).length > 1;
    account = several && engineDisplayName(instance) !== provider ? engineDisplayName(instance) : undefined;
    baseLabel = account ? `${provider} · ${account}` : provider;
  }
  if (sharedSource) {
    const sameAsBase = sharedSource.toLowerCase() === baseLabel.toLowerCase()
      || sharedSource.toLowerCase() === provider.toLowerCase();
    return {
      label: sameAsBase ? baseLabel : `${baseLabel} · ${sharedSource}`,
      pillLabel: sameAsBase ? baseLabel : sharedSource,
      provider,
      account,
    };
  }
  return { label: baseLabel, pillLabel: baseLabel, provider, account };
}

function currentRow(input: SimpleMenuInput): MenuCurrent {
  const { instances, selection, bot, loading } = input;
  const active = instances.find((instance) => instance.instanceId === selection.instanceId);
  const option = active?.models.options.find((candidate) => candidate.id === selection.model);
  const name = option ? modelOptionLabel(option) : selection.model;
  const detail = localModelDetail(option?.local);
  const row = { instance: active, label: modelName(active, selection.model, selection.variant), title: `${active ? `${engineDisplayName(active)} · ${name}${variantSuffix(active, selection.model, selection.variant)}` : name}${detail ? ` · ${detail}` : ""}`, warning: false, pending: false };
  if (!active) return loading ? { ...row, pending: true } : { ...row, meta: t("model.simple.unavailable"), warning: true };
  if (!option && input.refreshing === active.instanceId) return { ...row, pending: true };
  if (option?.orgBlocked) return { ...row, meta: t("model.orgBlocked"), warning: true, blocked: true };
  if (option?.needsCliUpdate) return { ...row, meta: t("engines.updateClaude"), warning: true, blocked: true };
  if (needsCli(active)) return { ...row, meta: t("model.setupRequired"), warning: true };
  if (needsSignIn(active) && !isCustomOnly(active) && !option?.custom) return { ...row, meta: t("model.signInRequired"), warning: true };
  if (bot.follows === true) return { ...row, meta: t(input.updatesBotDefault ? "model.simple.botsModelScope" : "model.simple.botsModel", { name: bot.name }) };
  const family = signInFamily(active);
  const accounts = family ? instances.filter((instance) => signInFamily(instance) === family).length : 0;
  if (accounts > 1 || active.snapshot.chatgptPlan) return { ...row, meta: engineDisplayName(active) };
  return option?.provider || detail ? { ...row, meta: option?.provider ?? detail } : row;
}

export function simpleModelMenu(input: SimpleMenuInput): SimpleMenu {
  const { listed, selection, bot, expanded, probing } = input;
  const models = new Map(listed.map((instance) => [instance.instanceId, listedModels(instance)]));
  const ready = listed.filter((instance) => {
    const entry = models.get(instance.instanceId)!;
    return entry.all.length > 0 || (!needsCli(instance) && !entry.signedOut && input.refreshing === instance.instanceId);
  });
  const total = ready.reduce((sum, instance) => sum + models.get(instance.instanceId)!.all.length, 0);
  const search = total > SIMPLE_SEARCH_AFTER || ready.some((instance) => takesTypedModels(instance));
  const query = search ? input.query.trim() : "";
  const { subscription, api, custom } = splitEngineRail(ready);
  const ordered = [...subscription, ...api, ...custom];
  const currentInstance = ordered.find((instance) => instance.instanceId === selection.instanceId);
  const singleGroup = ordered.length === 1;

  function groupBody(
    instance: InstanceInfo,
    provider: string,
    groupLabel: string,
    sharedSource?: string,
  ): MenuGroupBody | null {
    const { own, all } = models.get(instance.instanceId)!;
    if (all.length === 0) {
      return !query && input.refreshing === instance.instanceId ? { kind: "empty", loading: true } : null;
    }
    const currentSelection = instance.instanceId === selection.instanceId ? selection : undefined;
    const repeated = repeatedModelLabels(all);
    const prefix = `${provider} `.toLowerCase();
    // Only strip the provider prefix inside a group when every prefixed model shortens cleanly,
    // so "DeepSeek Flash" and "DeepSeek V4 Pro" never sit side by side as "Flash" and "DeepSeek V4 Pro".
    const shortenNames = all.every((option) => {
      const { name } = splitCustomSource(modelOptionLabel(option), option.custom);
      return !name.toLowerCase().startsWith(prefix) || shortModelLabel(name, provider) !== name;
    });
    const row = (option: ModelChoice): MenuModelRow => {
      const detail = localModelDetail(option.local);
      const rawLabel = modelOptionLabel(option);
      const { name, source } = splitCustomSource(rawLabel, option.custom);
      const cleanLabel = shortenNames ? shortModelLabel(name, provider) : name;
      return {
        option,
        ...(option.nativeModel ? { model: option.nativeModel } : {}),
        ...(option.variant ? { variant: option.variant } : {}),
        label: cleanLabel,
        ...(repeated.has(option.label) && option.provider ? { route: option.provider } : {}),
        ...(!sharedSource && source ? { source } : {}),
        ...(detail ? { detail } : {}),
        current: currentSelection ? choiceIsSelected(option, currentSelection) : false,
        blocked: option.orgBlocked === true || option.needsCliUpdate !== undefined,
      };
    };
    if (query) {
      const needle = query.toLowerCase();
      const matched = groupLabel.toLowerCase().includes(needle) || provider.toLowerCase().includes(needle)
        ? all
        : filterCustomModels(all, query);
      const rows = matched.map(row);
      return rows.length === 0 ? null
        : { kind: "models", rows, allRows: rows, total: all.length, toggle: null, probing: false };
    }
    const starred = favoriteModels();
    const favorites = all.filter((option) => starred.has(favoriteKey(instance.instanceId, option.id)));
    const nonFavorites = all.filter((option) => !favorites.includes(option));
    const currentId = currentSelection
      ? all.find((option) => choiceIsSelected(option, currentSelection))?.id
      : undefined;
    const limit = singleGroup
      ? SINGLE_GROUP_SUGGESTIONS
      : currentSelection !== undefined
        ? CURRENT_GROUP_SUGGESTIONS
        : GROUP_SUGGESTIONS;
    const catalogOrder = [...favorites, ...nonFavorites];
    const allRows = catalogOrder.map(row);
    const looking = probing.has(instance.instanceId) && own.length === all.length;
    if (all.length <= limit + 1 || expanded.has(instance.instanceId)) {
      return {
        kind: "models",
        rows: allRows,
        allRows,
        total: all.length,
        toggle: all.length > limit + 1 ? "less" : null,
        probing: looking,
      };
    }
    const pinned = currentId && !favorites.some((option) => option.id === currentId)
      ? [all.find((option) => option.id === currentId)!, ...favorites]
      : favorites;
    const pinnedSet = new Set(pinned);
    const remaining = catalogOrder.filter((option) => !pinnedSet.has(option));
    const suggested = [
      ...pinned,
      ...suggestedModels(remaining, instance.models.default, undefined, Math.max(0, limit - pinned.length)),
    ];
    const suggestedSet = new Set(suggested);
    const rest = catalogOrder.filter((option) => !suggestedSet.has(option));
    return {
      kind: "models",
      rows: suggested.map(row),
      allRows: [...suggested, ...rest].map(row),
      total: all.length,
      toggle: rest.length > 0 ? "more" : null,
      probing: looking,
    };
  }

  const groups = (currentInstance ? [currentInstance, ...ordered.filter((instance) => instance !== currentInstance)] : ordered)
    .flatMap((instance): MenuGroup[] => {
      const { all } = models.get(instance.instanceId)!;
      const sharedSource = sharedCustomSource(all);
      const named = heading(instance, ordered, sharedSource);
      const body = groupBody(instance, named.provider, named.label, sharedSource);
      return body ? [{ instance, ...named, body }] : [];
    });

  const currentInGroups = groups.some((group) =>
    group.body.kind === "models" && group.body.allRows.some((row) => row.current && !row.blocked));
  const fallbackCurrent = !query && selection.model.trim() !== "" && !currentInGroups ? currentRow(input) : null;

  return {
    current: fallbackCurrent,
    follow: !query && bot.follows === false,
    groups,
    search,
    query,
    results: query ? groups.reduce((sum, group) => sum + (group.body.kind === "models" ? group.body.rows.length : 0), 0) : null,
    empty: query || groups.length > 0 ? null : input.loading ? "loading" : "none",
    busy: input.loading || input.refreshing != null,
  };
}
