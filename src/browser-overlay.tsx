import "@fontsource-variable/outfit";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { AiControlEffect } from "./components/browser/ai-control-effect";

interface OverlayState {
  active: boolean;
  blockInput: boolean;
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
  blockInput: false,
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
    document.documentElement.style.height = "100%";
    document.documentElement.style.background = "transparent";
    document.body.style.height = "100%";
    document.body.style.background = "transparent";
    document.body.style.fontFamily = '"Outfit Variable", "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", system-ui, sans-serif';
    const suppressContextMenu = (event: MouseEvent) => event.preventDefault();
    window.addEventListener("contextmenu", suppressContextMenu, true);
    const offState = window.lanteraBrowserOverlay?.onState((next) => {
      setState({
        active: next?.active === true,
        blockInput: next?.blockInput === true,
        showParticles: next?.showParticles !== false,
        showBanner: next?.showBanner !== false,
        variant: next?.variant === "user" ? "user" : "ai",
        title: typeof next?.title === "string" && next.title ? next.title : DEFAULT_STATE.title,
        subtitle: typeof next?.subtitle === "string" ? next.subtitle : "",
        stopLabel: typeof next?.stopLabel === "string" && next.stopLabel ? next.stopLabel : DEFAULT_STATE.stopLabel,
        stopDisabled: next?.stopDisabled === true,
      });
    });
    return () => {
      window.removeEventListener("contextmenu", suppressContextMenu, true);
      offState?.();
    };
  }, []);

  const pillOnly = !state.blockInput && !state.showParticles && state.showBanner;

  return (
    <AiControlEffect
      enabled={state.active}
      blockInput={state.blockInput}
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
