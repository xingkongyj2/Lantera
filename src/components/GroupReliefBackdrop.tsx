import { useEffect, useRef } from "react";

export interface ReliefPointer {
  x: number;
  y: number;
  strength: number;
}

const STATIC_TIME = 2.8;

const RELIEF_PLANES = [
  { cx: 0.14, cy: 0.12, rScale: 0.54, drift: 0.24, dir: 1 },
  { cx: 0.90, cy: 0.86, rScale: 0.58, drift: 0.19, dir: -1 },
  { cx: 0.86, cy: 0.08, rScale: 0.40, drift: 0.28, dir: 1 },
  { cx: 0.18, cy: 0.94, rScale: 0.42, drift: 0.22, dir: -1 },
] as const;

function prefersReducedMotion(): boolean {
  if (typeof document === "undefined") return true;
  if (document.documentElement.dataset.reducedMotion === "true") return true;
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

function isDarkSkin(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.dataset.skin === "midnight";
}

export function drawReliefFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  simTime: number,
  dark: boolean,
  pointer?: ReliefPointer,
): void {
  ctx.clearRect(0, 0, width, height);

  const idleAngle = Math.sin(simTime * 0.22) * 0.65 - 0.85;
  let lx = Math.cos(idleAngle);
  let ly = Math.sin(idleAngle);

  const strength = pointer?.strength ?? 0;
  if (strength > 0.005) {
    const dx = (pointer?.x ?? 0.5) - 0.5;
    const dy = (pointer?.y ?? 0.5) - 0.5;
    const len = Math.hypot(dx, dy);
    if (len > 0.001) {
      const px = dx / len;
      const py = dy / len;
      const mx = lx * (1 - strength) + px * strength;
      const my = ly * (1 - strength) + py * strength;
      const mLen = Math.hypot(mx, my);
      if (mLen > 0.001) {
        lx = mx / mLen;
        ly = my / mLen;
      }
    }
  }

  const maxDim = Math.max(width, height);

  for (let i = 0; i < RELIEF_PLANES.length; i += 1) {
    const plane = RELIEF_PLANES[i];
    const radius = maxDim * plane.rScale;
    const px = width * plane.cx + Math.sin(simTime * plane.drift + i * 1.6) * 14 - lx * 10 * plane.dir;
    const py = height * plane.cy + Math.cos(simTime * plane.drift * 0.8 + i * 2.1) * 12 - ly * 8 * plane.dir;

    ctx.save();
    ctx.beginPath();
    ctx.arc(px, py, radius, 0, Math.PI * 2);
    ctx.shadowColor = dark ? "rgba(0, 0, 0, 0.52)" : "rgba(56, 48, 38, 0.095)";
    ctx.shadowBlur = 38;
    ctx.shadowOffsetX = -lx * 14;
    ctx.shadowOffsetY = -ly * 14;

    const surfGrad = ctx.createLinearGradient(
      px + lx * radius,
      py + ly * radius,
      px - lx * radius,
      py - ly * radius,
    );
    if (dark) {
      surfGrad.addColorStop(0, "rgba(255, 255, 255, 0.036)");
      surfGrad.addColorStop(0.5, "rgba(255, 255, 255, 0.012)");
      surfGrad.addColorStop(1, "rgba(0, 0, 0, 0.16)");
    } else {
      surfGrad.addColorStop(0, "rgba(255, 255, 255, 0.82)");
      surfGrad.addColorStop(0.55, "rgba(249, 248, 245, 0.48)");
      surfGrad.addColorStop(1, "rgba(235, 231, 223, 0.44)");
    }
    ctx.fillStyle = surfGrad;
    ctx.fill();
    ctx.restore();

    const rimGrad = ctx.createLinearGradient(
      px + lx * radius,
      py + ly * radius,
      px - lx * radius,
      py - ly * radius,
    );
    if (dark) {
      rimGrad.addColorStop(0, "rgba(255, 255, 255, 0.18)");
      rimGrad.addColorStop(0.45, "rgba(255, 255, 255, 0.04)");
      rimGrad.addColorStop(1, "rgba(0, 0, 0, 0.22)");
    } else {
      rimGrad.addColorStop(0, "rgba(255, 255, 255, 0.98)");
      rimGrad.addColorStop(0.45, "rgba(120, 110, 96, 0.05)");
      rimGrad.addColorStop(1, "rgba(60, 52, 42, 0.11)");
    }
    ctx.beginPath();
    ctx.arc(px, py, radius, 0, Math.PI * 2);
    ctx.strokeStyle = rimGrad;
    ctx.lineWidth = 1.15;
    ctx.stroke();
  }
}

export function GroupReliefBackdrop() {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const pointer = { x: 0.5, y: 0.45, sx: 0.5, sy: 0.45, active: false, strength: 0 };
    let rafId = 0;
    let width = 0;
    let height = 0;
    let simTime = STATIC_TIME;
    let lastTs = performance.now();

    const syncSize = () => {
      const rect = host.getBoundingClientRect();
      if (rect.width < 4 || rect.height < 4) return false;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const nextW = Math.round(rect.width * dpr);
      const nextH = Math.round(rect.height * dpr);
      width = rect.width;
      height = rect.height;
      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return true;
    };

    const paint = () => {
      if (!syncSize()) return;
      drawReliefFrame(ctx, width, height, simTime, isDarkSkin(), {
        x: pointer.sx,
        y: pointer.sy,
        strength: pointer.strength,
      });
    };

    const stopLoop = () => {
      if (!rafId) return;
      cancelAnimationFrame(rafId);
      rafId = 0;
    };

    const tick = (now: number) => {
      rafId = 0;
      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      simTime += dt;

      const targetStrength = pointer.active ? 1 : 0;
      pointer.strength += (targetStrength - pointer.strength) * Math.min(1, dt * 5.5);
      pointer.sx += (pointer.x - pointer.sx) * Math.min(1, dt * 7.5);
      pointer.sy += (pointer.y - pointer.sy) * Math.min(1, dt * 7.5);

      paint();
      if (!document.hidden && !prefersReducedMotion()) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const syncMotion = () => {
      if (document.hidden || prefersReducedMotion()) {
        stopLoop();
        pointer.active = false;
        pointer.strength = 0;
        paint();
        return;
      }
      if (!rafId) {
        paint();
        lastTs = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    };

    const stage = host.parentElement;
    const onPointerMove = (event: PointerEvent) => {
      if (prefersReducedMotion()) return;
      const rect = host.getBoundingClientRect();
      pointer.x = Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(rect.width, 1)));
      pointer.y = Math.min(1, Math.max(0, (event.clientY - rect.top) / Math.max(rect.height, 1)));
      if (!pointer.active) {
        pointer.sx = pointer.x;
        pointer.sy = pointer.y;
      }
      pointer.active = true;
    };
    const onPointerLeave = () => {
      pointer.active = false;
    };

    syncMotion();

    stage?.addEventListener("pointermove", onPointerMove, { passive: true });
    stage?.addEventListener("pointerleave", onPointerLeave, { passive: true });

    const resizeObserver = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => {
          paint();
        })
      : null;
    resizeObserver?.observe(host);

    const attrObserver = new MutationObserver(() => {
      syncMotion();
      paint();
    });
    attrObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-skin", "data-reduced-motion"],
    });

    const motionQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    motionQuery?.addEventListener?.("change", syncMotion);
    document.addEventListener("visibilitychange", syncMotion);

    return () => {
      stopLoop();
      stage?.removeEventListener("pointermove", onPointerMove);
      stage?.removeEventListener("pointerleave", onPointerLeave);
      resizeObserver?.disconnect();
      attrObserver.disconnect();
      motionQuery?.removeEventListener?.("change", syncMotion);
      document.removeEventListener("visibilitychange", syncMotion);
    };
  }, []);

  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      data-group-empty-wallpaper=""
      className="group-relief-backdrop pointer-events-none absolute inset-0 z-0 select-none overflow-hidden"
    >
      <canvas ref={canvasRef} data-group-relief="" className="block h-full w-full" />
    </div>
  );
}
