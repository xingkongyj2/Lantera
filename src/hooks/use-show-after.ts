import { useEffect, useState } from "react";

/** DESIGN.md: a spinner only once the wait is over 300ms, so a quick load never flashes one. */
export const SPINNER_DELAY_MS = 300;

/** Whether `active` has held for `ms`: the space stays reserved the whole time, the sign comes late. */
export function useShowAfter(active: boolean, ms: number = SPINNER_DELAY_MS): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!active) {
      setShown(false);
      return;
    }
    const timer = setTimeout(() => setShown(true), ms);
    return () => clearTimeout(timer);
  }, [active, ms]);
  return shown;
}
