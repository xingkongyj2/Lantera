import { useSyncExternalStore } from "react";
import type { Action, InstanceInfo } from "@/state/store";
import type { KeyId } from "./key-catalog";

const INSTANCE_KEYS: Readonly<Record<string, KeyId>> = {
  claudeApi: "anthropic", deepseek: "deepseek", qwenApi: "qwenApi", openaiCompat: "openaiCompat",
};

export function keyForInstance(instanceId: string | undefined): KeyId | undefined {
  return instanceId ? INSTANCE_KEYS[instanceId] : undefined;
}

export const openKeysFor = (instance?: Pick<InstanceInfo, "instanceId" | "driverKind">) =>
  openKeySettings(instance ? keyForInstance(instance.instanceId) ?? (instance.driverKind === "openai-compat" ? "openaiCompat" : undefined) : undefined);

export function openSetupFor(instance?: Pick<InstanceInfo, "instanceId" | "driverKind" | "access">): Action {
  const key = instance ? keyForInstance(instance.instanceId) ?? (instance.driverKind === "openai-compat" ? "openaiCompat" : undefined) : undefined;
  if (key || instance?.access === "api") return openKeySettings(key);
  return { type: "toggleAppSettings", open: true, section: "engines" };
}

/** A named open of the keys page: `row` is where it lands, the key's own row or a row in another section that uses it.
 * Every request is a new object, so following the same link again lands there again. */
export interface KeyFocusRequest { id?: KeyId; row?: KeyId; nonce: number }

const OPEN_KEYS = { type: "toggleAppSettings", open: true, section: "connections" } as const satisfies Action;
const OPEN_VAULT = { type: "toggleAppSettings", open: true, section: "vault" } as const satisfies Action;

let latest: KeyFocusRequest | null = null;
let nonce = 0;
const watchers = new Set<() => void>();

function publish(next: KeyFocusRequest | null) {
  latest = next;
  for (const watch of Array.from(watchers)) watch();
}

/** The action that opens Settings on the keys page, at the row for `id` (or, with `purpose`, the row of that name that
 * uses the key): its section opens, the row scrolls into view, its field takes focus and the row lights up briefly.
 * With no key it opens the page at its first section. */
export function openKeySettings(id?: KeyId, purpose?: KeyId): typeof OPEN_KEYS | typeof OPEN_VAULT {
  requestKeyFocus(id, purpose);
  const target = purpose ?? id;
  if (target === "box" || target === "vps") return OPEN_VAULT;
  return OPEN_KEYS;
}

/** Asks the keys page for a row without opening Settings: for a caller that navigates to AI itself, with {@link KEYS_ANCHOR_FOR_FOCUS}. */
export function requestKeyFocus(id?: KeyId, purpose?: KeyId): void {
  nonce += 1;
  publish(id ? { id, row: purpose ?? id, nonce } : { nonce });
}

/** The AI page anchor that opens Other services for a requested row without scrolling to its top block or listing AI providers first. */
export const KEYS_ANCHOR_FOR_FOCUS = "keys-focus";

export function finishKeyFocus(request: KeyFocusRequest) {
  if (latest?.nonce === request.nonce) publish(null);
}

function subscribe(watch: () => void) {
  watchers.add(watch);
  return () => { watchers.delete(watch); };
}

const snapshot = () => latest;

export function useKeyFocus(): KeyFocusRequest | null {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
