import { useSyncExternalStore } from "react";
import { ASSISTANT_BACKDROP_STYLES } from "../../shared/app-settings";
import { windowPrefChanged } from "./window-pref-changes";

export { ASSISTANT_BACKDROP_STYLES };
export type AssistantBackdropStyle = (typeof ASSISTANT_BACKDROP_STYLES)[number];

export const TIANSHU_DEFAULT_BACKDROP: AssistantBackdropStyle = "horizon";
export const OTHER_ASSISTANT_DEFAULT_BACKDROP: AssistantBackdropStyle = "contours";

export const TIANSHU_BACKDROP_KEY = "lantera-tianshu-backdrop";
export const OTHER_ASSISTANT_BACKDROP_KEY = "lantera-other-assistant-backdrop";

const listeners = new Set<() => void>();
let memoryTianshu: AssistantBackdropStyle = TIANSHU_DEFAULT_BACKDROP;
let memoryOther: AssistantBackdropStyle = OTHER_ASSISTANT_DEFAULT_BACKDROP;

function getStore(): Storage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

export function isAssistantBackdropStyle(value: unknown): value is AssistantBackdropStyle {
  return (ASSISTANT_BACKDROP_STYLES as readonly unknown[]).includes(value);
}

export function parseAssistantBackdropStyle(
  value: unknown,
  fallback: AssistantBackdropStyle,
): AssistantBackdropStyle {
  return isAssistantBackdropStyle(value) ? value : fallback;
}

export function readTianshuBackdrop(): AssistantBackdropStyle {
  try {
    const store = getStore();
    if (!store) return memoryTianshu;
    return parseAssistantBackdropStyle(store.getItem(TIANSHU_BACKDROP_KEY), TIANSHU_DEFAULT_BACKDROP);
  } catch {
    return memoryTianshu;
  }
}

export function readOtherAssistantBackdrop(): AssistantBackdropStyle {
  try {
    const store = getStore();
    if (!store) return memoryOther;
    return parseAssistantBackdropStyle(store.getItem(OTHER_ASSISTANT_BACKDROP_KEY), OTHER_ASSISTANT_DEFAULT_BACKDROP);
  } catch {
    return memoryOther;
  }
}

export function setTianshuBackdrop(style: AssistantBackdropStyle): void {
  const next = parseAssistantBackdropStyle(style, TIANSHU_DEFAULT_BACKDROP);
  memoryTianshu = next;
  try {
    if (next === TIANSHU_DEFAULT_BACKDROP) getStore()?.removeItem(TIANSHU_BACKDROP_KEY);
    else getStore()?.setItem(TIANSHU_BACKDROP_KEY, next);
  } catch {
    // Storage may be blocked in private contexts.
  }
  for (const listener of listeners) listener();
  windowPrefChanged();
}

export function setOtherAssistantBackdrop(style: AssistantBackdropStyle): void {
  const next = parseAssistantBackdropStyle(style, OTHER_ASSISTANT_DEFAULT_BACKDROP);
  memoryOther = next;
  try {
    if (next === OTHER_ASSISTANT_DEFAULT_BACKDROP) getStore()?.removeItem(OTHER_ASSISTANT_BACKDROP_KEY);
    else getStore()?.setItem(OTHER_ASSISTANT_BACKDROP_KEY, next);
  } catch {
    // Storage may be blocked in private contexts.
  }
  for (const listener of listeners) listener();
  windowPrefChanged();
}

function subscribeBackdrops(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (
      event.key === null
      || event.key === TIANSHU_BACKDROP_KEY
      || event.key === OTHER_ASSISTANT_BACKDROP_KEY
    ) {
      listener();
    }
  };
  if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
  };
}

export function useTianshuBackdrop(): AssistantBackdropStyle {
  return useSyncExternalStore(subscribeBackdrops, readTianshuBackdrop, readTianshuBackdrop);
}

export function useOtherAssistantBackdrop(): AssistantBackdropStyle {
  return useSyncExternalStore(subscribeBackdrops, readOtherAssistantBackdrop, readOtherAssistantBackdrop);
}

export function useAssistantBackdropForBot(isTianshu: boolean): AssistantBackdropStyle {
  const tianshu = useTianshuBackdrop();
  const other = useOtherAssistantBackdrop();
  return isTianshu ? tianshu : other;
}
