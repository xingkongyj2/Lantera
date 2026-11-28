import { useEffect, useState } from "react";
import type { LocaleKey } from "@/locales";

export type PlaceColor = "blue" | "teal" | "purple" | "orange" | "red" | "yellow";
export type PlaceSwatch = "blue" | "green" | "amber" | "rose" | "violet" | "slate";
export type PlaceColorOutcome = "saved" | "refused" | "unsupported" | "failed";

export interface PlaceLook {
  name: string;
  color: PlaceColor | null;
  swatch: PlaceSwatch | null;
  change: "admin" | "local" | null;
  reason?: "member" | "signed-out";
}

export const PLACE_COLORS = ["blue", "teal", "purple", "orange", "red", "yellow"] as const satisfies readonly PlaceColor[];
export const PLACE_SWATCH_ORDER: readonly PlaceSwatch[] = ["blue", "green", "amber", "rose", "violet", "slate"];
export const PLACE_SWATCH_LABEL: Record<PlaceSwatch, LocaleKey> = {
  blue: "cloudBuy.color.blue",
  green: "cloudBuy.color.teal",
  amber: "cloudBuy.color.orange",
  rose: "cloudBuy.color.red",
  violet: "cloudBuy.color.purple",
  slate: "placeLook.none",
};
const SWATCH_COLOR: Record<PlaceSwatch, PlaceColor | null> = {
  blue: "blue",
  green: "teal",
  amber: "orange",
  rose: "red",
  violet: "purple",
  slate: null,
};

export function placeColor(value: unknown): PlaceColor | null {
  return PLACE_COLORS.includes(value as PlaceColor) ? (value as PlaceColor) : null;
}

export function placeColorFill(value: unknown): string {
  const color = placeColor(value);
  return color ? `var(--identity-${color})` : "var(--color-control)";
}

export function swatchFill(swatch: PlaceSwatch): string {
  const color = SWATCH_COLOR[swatch];
  return color ? `var(--identity-${color})` : "var(--color-control)";
}

let current: PlaceLook | null = null;
let started = false;
const listeners = new Set<(look: PlaceLook | null) => void>();

function bridge() {
  const workspaces = typeof window === "undefined" || window.ogb?.remoteClient?.active ? undefined : window.ogb?.workspaces;
  return workspaces?.look ? workspaces : undefined;
}

function publish(next: PlaceLook | null) {
  current = next;
  for (const listener of listeners) listener(current);
}

export function refreshPlaceLook(): Promise<void> {
  const workspaces = bridge();
  if (!workspaces?.look) return Promise.resolve();
  return workspaces.look().then((next) => publish(next ?? null), () => {});
}

function start() {
  if (started) return;
  started = true;
  bridge()?.onChanged?.(() => void refreshPlaceLook());
  window.addEventListener("focus", () => void refreshPlaceLook());
  void refreshPlaceLook();
}

export function usePlaceLook(): PlaceLook | null {
  const [look, setLook] = useState<PlaceLook | null>(current);
  useEffect(() => {
    if (!bridge()) return;
    listeners.add(setLook);
    start();
    setLook(current);
    return () => { listeners.delete(setLook); };
  }, []);
  return look;
}

export async function choosePlaceColor(swatch: PlaceSwatch | null): Promise<PlaceColorOutcome> {
  const workspaces = bridge();
  if (!workspaces?.color) return "failed";
  const answer = await workspaces.color(swatch).catch(() => null);
  if (!answer) return "failed";
  publish(answer.look ?? current);
  return answer.outcome;
}

export function placeTint(color: unknown): { "--place-tint": string } | null {
  const known = placeColor(color);
  return known ? { "--place-tint": `var(--identity-${known})` } : null;
}
