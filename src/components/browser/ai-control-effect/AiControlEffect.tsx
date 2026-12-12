import ParticleWave from "./ParticleWave";
import "./ai-control-effect.css";

export type AiControlEffectProps = {
  /** Controls both the particle field and the control notice. */
  enabled?: boolean;
  /** Capture pointer input across the full surface while keeping the floating notice interactive. */
  blockInput?: boolean;
  /** Render inside a positioned browser container (`position: absolute`) instead of full viewport (`position: fixed`). */
  contained?: boolean;
  /** Keep the particle field visible while hiding the notice. */
  showParticles?: boolean;
  /** Keep the notice visible while hiding the particle field. */
  showBanner?: boolean;
  /** Who currently holds control: drives the floating pill indicator styling. */
  variant?: "ai" | "user";
  /** True when the host view is sized tightly around the floating pill alone. */
  pillOnly?: boolean;
  /** Main status text shown in the notice. */
  title?: string;
  /** Optional context text shown beside the title. */
  subtitle?: string;
  /** Label for the control toggle action. */
  stopLabel?: string;
  /** Disable the action button while a handoff is in flight. */
  stopDisabled?: boolean;
  /** Hide the action button when the parent owns the lifecycle elsewhere. */
  showStopButton?: boolean;
  /** Called when the user presses the control toggle action. */
  onStop?: () => void;
  /** Optional class applied to the notice. */
  className?: string;
};

/**
 * Full-viewport or container-scoped AI control visual effect:
 * center-out particle wave canvas, soft organic blue edge glow, and a liquid frosted glass floating pill.
 */
export default function AiControlEffect({
  enabled = true,
  blockInput = false,
  contained = false,
  showParticles = true,
  showBanner = true,
  variant = "ai",
  pillOnly = false,
  title = "",
  subtitle = "",
  stopLabel = "接管控制",
  stopDisabled = false,
  showStopButton = true,
  onStop,
  className = "",
}: AiControlEffectProps) {
  if (!enabled) return null;

  const bannerVisible = showBanner;
  const particlesVisible = showParticles && !pillOnly;
  const blocking = blockInput && !pillOnly;
  if (!bannerVisible && !particlesVisible && !blocking) return null;

  return (
    <div
      className={`ai-control-layer ${contained ? "ai-control-layer--contained" : ""} ${pillOnly ? "ai-control-layer--pill-only" : ""} ${blocking ? "ai-control-layer--blocking" : ""}`.trim()}
      {...(particlesVisible ? { "data-ai-control-effect": "active" } : {})}
      {...(blocking ? { "data-browser-input-shield": "true" } : {})}
      onMouseDown={blocking ? (event) => {
        if (!(event.target instanceof Element && event.target.closest("[data-ai-control-banner]"))) {
          event.preventDefault();
        }
      } : undefined}
      onContextMenu={blocking ? (event) => event.preventDefault() : undefined}
      onDragStart={blocking ? (event) => event.preventDefault() : undefined}
    >
      {particlesVisible && <ParticleWave contained={contained} />}
      {bannerVisible && (
        <section
          className={`ai-control-notice ${contained ? "ai-control-notice--contained" : ""} ${pillOnly ? "ai-control-notice--pill-only" : ""} ${variant === "user" ? "ai-control-notice--user" : ""} ${className}`.trim()}
          aria-label={title}
          data-ai-control-banner
          data-control-owner={variant}
        >
          <span className={`ai-notice-dot ${variant === "user" ? "ai-notice-dot--user" : ""}`.trim()} aria-hidden="true" />
          <div className="ai-notice-copy" role="status" aria-live="polite">
            <strong>{title}</strong>
            {subtitle ? <span className="ai-notice-sub">{subtitle}</span> : null}
          </div>
          {showStopButton && (
            <button
              className="ai-stop-control"
              type="button"
              disabled={stopDisabled}
              onClick={onStop}
              data-ai-stop-control
            >
              {stopLabel}
            </button>
          )}
        </section>
      )}
    </div>
  );
}

export { ParticleWave };
