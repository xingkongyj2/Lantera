import type { InstanceInfo, ModelSelection } from "@/state/store";
import { offeredEffortLevels } from "../../shared/wire";

type ModelOption = InstanceInfo["models"]["options"][number];

export type ModelChoice = ModelOption & { nativeModel?: string; variant?: string };

/** Antigravity exposes one model plus a thinking level; present its levels wherever models are picked. */
export function modelChoices(instance: InstanceInfo, options: readonly ModelOption[]): ModelChoice[] {
  if (instance.driverKind !== "antigravityAgent") return [...options];
  return options.flatMap((option) => option.variants?.length
    ? option.variants.map((variant) => ({
      ...option,
      id: JSON.stringify([option.id, variant.id]),
      label: `${option.label} · ${variant.label}`,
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
