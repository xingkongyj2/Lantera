import { toolSurfaceKind } from "../../shared/tool-surface";
import type { Bot, Task } from "@/state/store";
import type { LocaleKey } from "@/locales";

export type Place = "cloud" | "local" | "browser";
export const PLACES: readonly Place[] = ["cloud", "local", "browser"];
export type EffectivePlace = Place | "auto" | "off";

export function placeOffered(_place: Place, _config?: unknown): boolean {
  return true;
}

export function effectivePlace(bot: Pick<Bot, "computer">, task?: Pick<Task, "surface"> | null): EffectivePlace {
  if (bot.computer === "off") return "off";
  return task?.surface ?? bot.computer ?? "auto";
}

/** The place the person pinned this conversation to; a place Auto picked and recorded for it is not their pin. */
export function personPin(task?: Pick<Task, "surface" | "surfaceAuto"> | null): Place | undefined {
  return task?.surfaceAuto ? undefined : task?.surface;
}

export function isComputerPlace(place: EffectivePlace): place is "cloud" | "local" {
  return place === "cloud" || place === "local";
}

export function placeLabelKey(place: EffectivePlace): LocaleKey {
  return `place.${place}` as LocaleKey;
}

export function toolPlace(toolName: string, effective: EffectivePlace): Place | null {
  const kind = toolSurfaceKind(toolName);
  if (kind === "browser") return "browser";
  if (kind === "computer") return isComputerPlace(effective) ? effective : null;
  return null;
}

/** Where a running tool call is using the bot's screen right now (its browser or its computer), so the chat can offer
 * to watch it; null when none is. Only the live calls matter, and they sit at the end of the transcript. A call that
 * already finished (ok set) does not count, even while the turn goes on. */
export function liveScreenPlace(messages: readonly { id: string; tool?: { name: string; ok?: boolean } | null }[], liveTools: ReadonlySet<string>, effective: EffectivePlace): Place | null {
  let left = liveTools.size;
  for (let index = messages.length - 1; index >= 0 && left > 0; index--) {
    const message = messages[index];
    if (!liveTools.has(message.id)) continue;
    left--;
    const place = message.tool && message.tool.ok === undefined ? toolPlace(message.tool.name, effective) : null;
    if (place) return place;
  }
  return null;
}

/** Which panel surface a running tool call is actively using right now ("browser" or "computer"), or null while a turn
 * is only thinking or running non-screen tools. */
export function liveScreenSurface(
  messages: readonly { id: string; tool?: { name: string; ok?: boolean } | null }[],
  liveTools: ReadonlySet<string>,
  effective: EffectivePlace,
): ActiveScreenTarget | null {
  if (effective === "off") return null;
  let left = liveTools.size;
  for (let index = messages.length - 1; index >= 0 && left > 0; index--) {
    const message = messages[index];
    if (!liveTools.has(message.id)) continue;
    left--;
    const tool = message.tool;
    if (!tool || tool.ok !== undefined) continue;
    const kind = toolSurfaceKind(tool.name);
    if (kind === "browser") return "browser";
    if (kind === "computer" && effective !== "browser") return "computer";
  }
  return null;
}

export type ActiveScreenTarget = "browser" | "computer";

export interface ActiveScreenInput {
  messages: readonly { id: string; tool?: { name: string; ok?: boolean } | null }[];
  browserEnabled: boolean;
  hasDesktopSurface: boolean;
  helpPlace?: Place | null;
  resolvedPlace?: Bot["computer"];
  liveDesktopHeld?: boolean;
}

/** Decide whether the Screen tab should display the built-in browser or the desktop based on the bot's active work. */
export function resolveActiveScreenSurface({
  messages,
  browserEnabled,
  hasDesktopSurface,
  helpPlace,
  resolvedPlace,
  liveDesktopHeld = false,
}: ActiveScreenInput): ActiveScreenTarget {
  if (liveDesktopHeld || resolvedPlace === "off") return "computer";

  for (let index = messages.length - 1; index >= 0; index--) {
    const tool = messages[index]?.tool;
    if (!tool || tool.ok !== undefined) continue;
    const kind = toolSurfaceKind(tool.name);
    if (kind === "browser" && browserEnabled) return "browser";
    if (kind === "computer" && hasDesktopSurface) return "computer";
  }

  if (helpPlace === "browser" && browserEnabled) return "browser";
  if (helpPlace && isComputerPlace(helpPlace) && hasDesktopSurface) return "computer";

  for (let index = messages.length - 1; index >= 0; index--) {
    const tool = messages[index]?.tool;
    if (!tool) continue;
    const kind = toolSurfaceKind(tool.name);
    if (kind === "browser" && browserEnabled) return "browser";
    if (kind === "computer" && hasDesktopSurface) return "computer";
  }

  if (resolvedPlace === "browser" && browserEnabled) return "browser";
  return "computer";
}

/** Token that changes when browser work starts, finishes, or requests sign-in help, so an idle preview can re-peek. */
export function latestBrowserActivityKey(
  messages: readonly { id: string; tool?: { name: string; ok?: boolean } | null }[],
  helpPlace?: Place | null,
): string {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    const tool = message?.tool;
    if (!tool || toolSurfaceKind(tool.name) !== "browser") continue;
    const done = tool.ok === undefined ? "live" : tool.ok ? "ok" : "err";
    return `${message.id}:${done}:${helpPlace === "browser" ? "help" : ""}`;
  }
  return helpPlace === "browser" ? "help" : "";
}

/** True when a tab URL points to an actual page rather than an empty/blank tab. */
export function isRealBrowserPageUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  const trimmed = url.trim().toLowerCase();
  return Boolean(trimmed) && trimmed !== "about:blank" && trimmed !== "about:newtab" && !trimmed.startsWith("chrome://newtab");
}
