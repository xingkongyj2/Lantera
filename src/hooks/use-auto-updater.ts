import { useEffect, useState } from "react";
import type { AutoUpdaterState } from "../../electron/auto-updater.mjs";

export function useAutoUpdater() {
  const bridge = typeof window !== "undefined" ? window.ogb?.updater : undefined;
  const [state, setState] = useState<AutoUpdaterState | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!bridge) return;
    let active = true;
    void bridge.state().then((initial) => {
      if (active) setState(initial);
    }).catch(() => {});
    const unsubscribe = bridge.onState((next) => {
      if (active) setState(next);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [bridge]);

  const restartAt = state?.status === "ready" ? state.autoRestartAt : null;
  useEffect(() => {
    if (!restartAt) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [restartAt]);

  const remainingSeconds = restartAt ? Math.max(1, Math.ceil((restartAt - now) / 1000)) : null;

  return { bridge, state, remainingSeconds };
}
