import { useEffect, useState } from "react";

export interface PointerPosition {
  x: number;
  y: number;
  active: boolean;
}

const current: PointerPosition = { x: -1, y: -1, active: false };
const listeners = new Set<() => void>();
let installed = false;
let rafId = 0;

function notify() {
  for (const listener of listeners) listener();
}

function installGlobalPointer() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const onMove = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      current.x = event.clientX;
      current.y = event.clientY;
      current.active = true;
      notify();
    });
  };
  const onLeave = () => {
    current.active = false;
    notify();
  };
  window.addEventListener("pointermove", onMove, { passive: true });
  document.documentElement.addEventListener("pointerleave", onLeave);
}

/** Shared pointer subscription so multiple 小团子 mascots track the cursor with one listener. */
export function useGlobalPointer(enabled: boolean): PointerPosition {
  const [pos, setPos] = useState<PointerPosition>(() => ({ ...current }));
  useEffect(() => {
    if (!enabled) return;
    installGlobalPointer();
    const update = () => setPos({ ...current });
    listeners.add(update);
    if (current.active) update();
    return () => {
      listeners.delete(update);
    };
  }, [enabled]);
  return enabled ? pos : { x: -1, y: -1, active: false };
}
