import type { Surface } from "./surface.ts";

export interface ComputerOption {
  surface: Surface;
  available: boolean;
  ready: boolean;
  canStart: boolean;
  canCreate: boolean;
}

/** The place a person chose for this conversation: their own pin in it, else the bot's Works on. A pin a turn made on
 * its own is not a choice, and Auto or Off chooses no place. */
export function chosenPlace(task: { surface?: Surface; surfaceSource?: "user" | "auto" } | undefined, worksOn: string | undefined): Surface | undefined {
  if (task?.surface && task.surfaceSource !== "auto") return task.surface;
  return worksOn === "cloud" || worksOn === "local" || worksOn === "browser" ? worksOn : undefined;
}

export function pickComputer<T extends ComputerOption>(
  options: readonly T[],
  requested: Surface | "auto",
  current: string | undefined,
  startsOnFirstCall: boolean,
  chosen?: Surface,
): { option: T | undefined; current: boolean } {
  const isCurrent = (option: T) => option.surface === current && (option.ready || (startsOnFirstCall && option.available));
  const kept = chosen === undefined ? undefined : options.find((candidate) => candidate.surface === chosen && candidate.available);
  const option = requested !== "auto" ? options.find((candidate) => candidate.surface === requested)
    : kept ?? options.find(isCurrent)
      ?? options.find((candidate) => candidate.ready)
      ?? options.find((candidate) => candidate.canStart)
      ?? options.find((candidate) => candidate.canCreate);
  return { option, current: option !== undefined && isCurrent(option) };
}
