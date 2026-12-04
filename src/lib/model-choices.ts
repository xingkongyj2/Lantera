import type { InstanceInfo, ModelSelection } from "@/state/store";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import type { ModelVariantOption } from "../../shared/runtime-events";
import { offeredEffortLevels } from "../../shared/wire";

type ModelOption = InstanceInfo["models"]["options"][number];

export type ModelChoice = ModelOption & { nativeModel?: string; variant?: string };

/** Thinking-level variants whose canonical ids or labels map to localized effort names. */
const THINKING_VARIANTS: Readonly<Record<string, LocaleKey>> = {
  off: "model.effort.off",
  on: "model.variant.on",
  none: "model.effort.none",
  default: "model.effort.default",
  minimal: "model.effort.minimal",
  "extra-low": "model.effort.extraLow",
  extra_low: "model.effort.extraLow",
  "extra low": "model.effort.extraLow",
  low: "model.effort.low",
  medium: "model.effort.medium",
  high: "model.effort.high",
  extra: "model.effort.extra",
  "extra-high": "model.effort.extraHigh",
  extra_high: "model.effort.extraHigh",
  "extra high": "model.effort.extraHigh",
  xhigh: "model.effort.xhigh",
  "x-high": "model.effort.xhigh",
  max: "model.effort.max",
  ultra: "model.effort.ultra",
};

const LOCALIZED_VARIANT_DRIVERS = new Set(["openai-compat", "antigravityAgent"]);

export function variantLabel(option: ModelVariantOption, driverKind?: string): string {
  if (!driverKind || !LOCALIZED_VARIANT_DRIVERS.has(driverKind)) return option.label;
  const byLabel = option.label.trim().toLowerCase();
  if (Object.hasOwn(THINKING_VARIANTS, byLabel)) return t(THINKING_VARIANTS[byLabel]!);
  const byId = option.id.trim().toLowerCase();
  if (Object.hasOwn(THINKING_VARIANTS, byId)) return t(THINKING_VARIANTS[byId]!);
  return option.label;
}

/** Antigravity exposes one model plus a thinking level; present its levels wherever models are picked. */
export function modelChoices(instance: InstanceInfo, options: readonly ModelOption[]): ModelChoice[] {
  if (instance.driverKind !== "antigravityAgent") return [...options];
  return options.flatMap((option) => option.variants?.length
    ? option.variants.map((variant) => ({
      ...option,
      id: JSON.stringify([option.id, variant.id]),
      label: `${option.label} · ${variantLabel(variant, instance.driverKind)}`,
      nativeModel: option.id,
      variant: variant.id,
    }))
    : [option]);
}

export function choiceIsSelected(choice: ModelChoice, selection: ModelSelection): boolean {
  return (choice.nativeModel ?? choice.id) === selection.model && choice.variant === selection.variant;
}

export function modelSelectionForPick(selection: ModelSelection, instance: InstanceInfo, model: string): ModelSelection {
  const next: ModelSelection = { instanceId: instance.instanceId, model };
  if (instance.instanceId === selection.instanceId) {
    if (instance.capabilities?.modelVariants && model === selection.model && selection.variant !== undefined) next.variant = selection.variant;
    else if (!instance.capabilities?.modelVariants && selection.effort && offeredEffortLevels(instance, model).includes(selection.effort)) next.effort = selection.effort;
  }
  return next;
}

export function takesTypedModels(_instance: InstanceInfo | undefined): boolean {
  return false;
}

export function withTypedModels(instances: readonly InstanceInfo[], _selection: ModelSelection, _query: string): InstanceInfo[] {
  return [...instances];
}
