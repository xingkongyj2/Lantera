import "@fontsource-variable/outfit";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { AiControlEffect } from "./components/browser/ai-control-effect";

interface OverlayState {
  active: boolean;
  showParticles: boolean;
  showBanner: boolean;
  variant: "ai" | "user";
  title: string;
  subtitle: string;
  stopLabel: string;
  stopDisabled: boolean;
}

declare global {
  interface Window {
    lanteraBrowserOverlay?: {
      onState(cb: (state: OverlayState) => void): () => void;
      stop(): Promise<void>;
    };
  }
}

const DEFAULT_STATE: OverlayState = {
  active: false,
  showParticles: true,
  showBanner: false,
  variant: "ai",
  title: "AI 正在控制",
  subtitle: "",
  stopLabel: "接管控制",
  stopDisabled: false,
};

function BrowserOverlayApp() {
  const [state, setState] = useState<OverlayState>(DEFAULT_STATE);

  useEffect(() => {
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
    document.body.style.fontFamily = '"Outfit Variable", "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", system-ui, sans-serif';
    return window.lanteraBrowserOverlay?.onState((next) => {
      setState({
        active: next?.active === true,
        showParticles: next?.showParticles !== false,
        showBanner: next?.showBanner !== false,
        variant: next?.variant === "user" ? "user" : "ai",
        title: typeof next?.title === "string" && next.title ? next.title : DEFAULT_STATE.title,
        subtitle: typeof next?.subtitle === "string" ? next.subtitle : "",
        stopLabel: typeof next?.stopLabel === "string" && next.stopLabel ? next.stopLabel : DEFAULT_STATE.stopLabel,
        stopDisabled: next?.stopDisabled === true,
      });
    });
  }, []);

  const pillOnly = !state.showParticles && state.showBanner;

  return (
    <AiControlEffect
      enabled={state.active}
      showParticles={state.showParticles}
      showBanner={state.showBanner}
      variant={state.variant}
      pillOnly={pillOnly}
      title={state.title}
      subtitle={state.subtitle}
      stopLabel={state.stopLabel}
      stopDisabled={state.stopDisabled}
      onStop={() => {
        void window.lanteraBrowserOverlay?.stop();
      }}
    />
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<BrowserOverlayApp />);
