import { useEffect, useState } from "react";
import type { PlaceColor, PlaceColorOutcome, PlaceSwatch } from "@/lib/place-look";
import { t } from "@/lib/i18n";

export interface RailPlace {
  id: string;
  name: string;
  color: PlaceColor | null;
  kind: "computer" | "server";
  profile?: string;
  named?: true;
  settling?: string;
  opens: boolean;
  active?: true;
  attention?: true;
  server?: true;
  offline?: true;
  lastSeenAt?: number;
  ownNetwork?: true;
  pairs?: true;
  paint?: { swatch: PlaceSwatch | null; locked?: "member" | "signed-out" };
  forget?: true;
  renames?: true;
  makeHome?: true;
}

export interface RailAddChoices {
  link: boolean;
  address: boolean;
  local?: boolean;
}

export interface RailState {
  places: RailPlace[];
  add: RailAddChoices;
  beside?: true;
  switching?: { id: string };
}

const NONE: RailState = { places: [], add: { link: false, address: false } };
let current: RailState = NONE;
let started = false;
const listeners = new Set<(state: RailState) => void>();

function ipcErrorText(cause: unknown): string | null {
  const raw = cause instanceof Error ? cause.message : typeof cause === "string" ? cause : "";
  const cleaned = raw.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, "").trim();
  return cleaned || null;
}

function bridge() {
  const workspaces = typeof window === "undefined" || window.ogb?.remoteClient?.active ? undefined : window.ogb?.workspaces;
  return workspaces?.places ? workspaces : undefined;
}

export function refreshPlaces(): Promise<void> {
  const workspaces = bridge();
  if (!workspaces?.places) return Promise.resolve();
  return workspaces.places().then((next) => {
    current = next && Array.isArray(next.places) ? next : NONE;
    for (const listener of listeners) listener(current);
  }, () => {});
}

function start() {
  if (started) return;
  started = true;
  bridge()?.onChanged?.(() => void refreshPlaces());
  window.addEventListener("focus", () => void refreshPlaces());
  void refreshPlaces();
}

export function usePlaces(): RailState {
  const [state, setState] = useState<RailState>(current);
  useEffect(() => {
    if (!bridge()) return;
    listeners.add(setState);
    start();
    setState(current);
    return () => { listeners.delete(setState); };
  }, []);
  return state;
}

export async function recolorPlace(id: string, swatch: PlaceSwatch | null): Promise<PlaceColorOutcome> {
  const answer = await bridge()?.recolor?.(id, swatch).catch(() => null);
  if (!answer) return "failed";
  if (answer.outcome === "saved") void refreshPlaces();
  return answer.outcome;
}

export async function renamePlace(id: string, name: string): Promise<"saved" | "name" | "failed"> {
  const answer = await bridge()?.rename?.(id, name).catch(() => null);
  if (!answer) return "failed";
  if (answer.outcome === "saved") void refreshPlaces();
  return answer.outcome === "saved" || answer.outcome === "name" ? answer.outcome : "failed";
}

export async function makeHome(id: string): Promise<true | string> {
  const startMove = bridge()?.makeHome;
  if (!startMove) return t("rail.makeHomeFailed");
  try {
    await startMove(id);
    void refreshPlaces();
    return true;
  } catch (cause) {
    return ipcErrorText(cause) ?? t("rail.makeHomeFailed");
  }
}

export const railShown = (state: RailState): boolean => state.beside === true || state.places.length > 0;

export function computerName(place: Pick<RailPlace, "profile"> & Partial<Pick<RailPlace, "named" | "name">>): string {
  return place.profile && place.named && place.name ? place.name : t("rail.thisComputer");
}

export type WorkspaceState = Awaited<ReturnType<NonNullable<NonNullable<typeof window.ogb>["workspaces"]>["state"]>>;

export function windowPlaceName(place: WorkspaceState): string {
  if (place.profile) return place.profileName || computerName({ profile: place.profile });
  if (place.local && !place.localPath) return t("rail.thisComputer");
  return place.name;
}

export function suggestedLocalName(taken: readonly string[]): string {
  const used = new Set(taken.map((name) => name.toLocaleLowerCase()));
  const free = (name: string) => !used.has(name.toLocaleLowerCase());
  for (const name of [t("rail.localWork"), t("rail.localPersonal")]) if (free(name)) return name;
  for (let count = 2; ; count++) {
    const name = t("rail.localNumbered", { count });
    if (free(name)) return name;
  }
}

export async function createLocal(name: string, color: PlaceSwatch | null): Promise<"made" | "name" | "taken" | "failed"> {
  const answer = await bridge()?.local?.create(name, color).catch(() => null);
  if (!answer) return "failed";
  if (answer.outcome === "made") void refreshPlaces();
  return answer.outcome;
}

export async function editLocal(id: string, changes: { name: string } | { color: PlaceSwatch | null }): Promise<"saved" | "name" | "taken" | "failed"> {
  const answer = await bridge()?.local?.edit(id, changes).catch(() => null);
  if (!answer) return "failed";
  if (answer.outcome === "saved") void refreshPlaces();
  return answer.outcome === "saved" || answer.outcome === "name" || answer.outcome === "taken" ? answer.outcome : "failed";
}

export async function removeLocal(id: string): Promise<"removed" | "failed"> {
  const answer = await bridge()?.local?.remove(id).catch(() => null);
  if (answer?.outcome === "removed" || answer?.outcome === "gone") {
    void refreshPlaces();
    return "removed";
  }
  return "failed";
}

export function placeInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = (word: string | undefined) => (word ? Array.from(word)[0] ?? "" : "");
  return (first(words[0]) + (words.length > 1 ? first(words[1]) : "")).toLocaleUpperCase();
}
