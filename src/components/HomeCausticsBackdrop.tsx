import { useEffect, useRef } from "react";

type Rgb = [number, number, number];

const COLS = 14;
const ROWS = 10;
const STATIC_TIME = 2.4;
const LIGHT_EDGE_FALLBACK: Rgb = [198, 146, 98];
const LIGHT_COMPANION_FALLBACK: Rgb = [108, 142, 224];
const WHITE: Rgb = [255, 255, 255];

export interface CausticsPointer {
  x: number;
  y: number;
  active: boolean;
}

export function parseHexRgb(hex: string, fallback: Rgb = LIGHT_EDGE_FALLBACK): Rgb {
  const clean = hex.trim();
  if (!/^#[0-9a-f]{6}$/i.test(clean)) return [...fallback];
  return [
    Number.parseInt(clean.slice(1, 3), 16),
    Number.parseInt(clean.slice(3, 5), 16),
    Number.parseInt(clean.slice(5, 7), 16),
  ];
}

function rgba(rgb: Rgb, alpha: number): string {
  return `rgba(${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])}, ${alpha})`;
}

function mixRgb(a: Rgb, b: Rgb, k: number): Rgb {
  return [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ];
}

function deepenForLightCanvas(rgb: Rgb): Rgb {
  const lum = (rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114) / 255;
  if (lum <= 0.72) return rgb;
  const factor = 0.72 / lum;
  return [rgb[0] * factor, rgb[1] * factor, rgb[2] * factor];
}

function prefersReducedMotion(): boolean {
  if (typeof document === "undefined") return true;
  if (document.documentElement.dataset.reducedMotion === "true") return true;
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

function isDarkSkin(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.dataset.skin === "midnight";
}

export function drawCausticsFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  simTime: number,
  primary: Rgb,
  secondary: Rgb,
  dark: boolean,
  pointer?: CausticsPointer,
): void {
  ctx.clearRect(0, 0, width, height);

  const pTone = dark ? primary : deepenForLightCanvas(primary);
  const sTone = dark ? secondary : deepenForLightCanvas(secondary);

  // Subtle sunlit water sheen beneath the caustic filaments so the glass pool reads clearly.
  const sheenX = width * (0.5 + Math.sin(simTime * 0.26) * 0.12);
  const sheenY = height * (0.42 + Math.cos(simTime * 0.22) * 0.08);
  const sheenR = Math.max(width, height) * 0.5;
  const sheen = ctx.createRadialGradient(sheenX, sheenY, 0, sheenX, sheenY, sheenR);
  sheen.addColorStop(0, rgba(pTone, dark ? 0.07 : 0.06));
  sheen.addColorStop(0.5, rgba(sTone, dark ? 0.035 : 0.035));
  sheen.addColorStop(1, rgba(sTone, 0));
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, width, height);

  const scale = Math.min(width / 860, height / 560);
  const clampedScale = Math.max(0.72, scale);
  const cellW = width / (COLS - 2);
  const cellH = height / (ROWS - 2);
  const grid: { x: number; y: number; wake: number }[][] = [];

  for (let r = 0; r < ROWS; r += 1) {
    const row: { x: number; y: number; wake: number }[] = [];
    for (let c = 0; c < COLS; c += 1) {
      const bx = (c - 0.5) * cellW;
      const by = (r - 0.5) * cellH;
      const w1 = Math.sin(c * 0.72 + simTime * 0.68 + Math.cos(r * 0.58 - simTime * 0.45));
      const w2 = Math.cos(r * 0.68 - simTime * 0.56 + Math.sin(c * 0.54 + simTime * 0.51));
      let dx = w1 * cellW * 0.44;
      let dy = w2 * cellH * 0.44;
      let wake = 0;

      if (pointer?.active) {
        const pdx = bx - pointer.x;
        const pdy = by - pointer.y;
        const pd = Math.hypot(pdx, pdy);
        const reach = 200 * clampedScale;
        if (pd < reach && pd > 1) {
          const proximity = 1 - pd / reach;
          const ripple = Math.sin(pd * 0.046 - simTime * 3.3) * proximity * 26 * clampedScale;
          dx += (pdx / pd) * ripple;
          dy += (pdy / pd) * ripple;
          wake = proximity;
        }
      }
      row.push({ x: bx + dx, y: by + dy, wake });
    }
    grid.push(row);
  }

  for (let r = 0; r < ROWS - 1; r += 1) {
    for (let c = 0; c < COLS - 1; c += 1) {
      const p00 = grid[r][c];
      const p10 = grid[r][c + 1];
      const p11 = grid[r + 1][c + 1];
      const p01 = grid[r + 1][c];

      const area = Math.abs(
        (p10.x - p00.x) * (p01.y - p00.y) - (p10.y - p00.y) * (p01.x - p00.x),
      );
      const normArea = area / (cellW * cellH);
      const focus = Math.max(0, Math.min(1, 1.31 - normArea * 0.96));

      const cxCell = (p00.x + p10.x + p11.x + p01.x) * 0.25;
      const cyCell = (p00.y + p10.y + p11.y + p01.y) * 0.25;
      const rawRadial = 1 - Math.hypot((cxCell - width * 0.5) / (width * 0.66), (cyCell - height * 0.46) / (height * 0.66));
      if (rawRadial <= 0) continue;
      const radial = Math.pow(rawRadial, 0.85);

      const cellWake = (p00.wake + p10.wake + p11.wake + p01.wake) * 0.25;
      const intensity = Math.min(1, focus * radial + cellWake * 0.2);
      if (intensity < 0.07) continue;

      const mx1 = (p00.x + p10.x) * 0.5;
      const my1 = (p00.y + p10.y) * 0.5;
      const mx2 = (p10.x + p11.x) * 0.5;
      const my2 = (p10.y + p11.y) * 0.5;
      const mx3 = (p11.x + p01.x) * 0.5;
      const my3 = (p11.y + p01.y) * 0.5;
      const mx4 = (p01.x + p00.x) * 0.5;
      const my4 = (p01.y + p00.y) * 0.5;

      ctx.beginPath();
      ctx.moveTo(mx1, my1);
      ctx.quadraticCurveTo(p10.x, p10.y, mx2, my2);
      ctx.quadraticCurveTo(p11.x, p11.y, mx3, my3);
      ctx.quadraticCurveTo(p01.x, p01.y, mx4, my4);
      ctx.quadraticCurveTo(p00.x, p00.y, mx1, my1);

      const tint = mixRgb(pTone, sTone, (Math.sin(c * 0.5 + r * 0.4 + simTime * 0.5) + 1) * 0.5);
      ctx.fillStyle = rgba(tint, intensity * (dark ? 0.16 : 0.14));
      ctx.fill();
      ctx.strokeStyle = rgba(dark ? WHITE : tint, intensity * (dark ? 0.3 : 0.34));
      ctx.lineWidth = 1.15;
      ctx.stroke();

      // Secondary specular crest on compressed high-focus caustic cells.
      if (focus > 0.58) {
        const crest = ((focus - 0.58) / 0.42) * radial;
        ctx.strokeStyle = rgba(dark ? WHITE : mixRgb(tint, WHITE, 0.38), crest * (dark ? 0.3 : 0.32));
        ctx.lineWidth = 1.45;
        ctx.stroke();
      }
    }
  }
}

export function HomeCausticsBackdrop({
  primaryHex,
  secondaryHex,
}: {
  primaryHex: string;
  secondaryHex: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const targetPrimaryRef = useRef<Rgb>(parseHexRgb(primaryHex, LIGHT_EDGE_FALLBACK));
  const currentPrimaryRef = useRef<Rgb>(parseHexRgb(primaryHex, LIGHT_EDGE_FALLBACK));
  const targetSecondaryRef = useRef<Rgb>(parseHexRgb(secondaryHex, LIGHT_COMPANION_FALLBACK));
  const currentSecondaryRef = useRef<Rgb>(parseHexRgb(secondaryHex, LIGHT_COMPANION_FALLBACK));

  useEffect(() => {
    targetPrimaryRef.current = parseHexRgb(primaryHex, LIGHT_EDGE_FALLBACK);
    targetSecondaryRef.current = parseHexRgb(secondaryHex, LIGHT_COMPANION_FALLBACK);
  }, [primaryHex, secondaryHex]);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const pointer: CausticsPointer = { x: 0, y: 0, active: false };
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
      drawCausticsFrame(
        ctx,
        width,
        height,
        simTime,
        currentPrimaryRef.current,
        currentSecondaryRef.current,
        isDarkSkin(),
        pointer,
      );
    };

    const stopLoop = () => {
      if (!rafId) return;
      cancelAnimationFrame(rafId);
      rafId = 0;
    };

    const lerpRgb = (cur: Rgb, target: Rgb, k: number) => {
      cur[0] += (target[0] - cur[0]) * k;
      cur[1] += (target[1] - cur[1]) * k;
      cur[2] += (target[2] - cur[2]) * k;
    };

    const tick = (now: number) => {
      rafId = 0;
      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      simTime += dt;

      const mix = Math.min(1, dt * 4.5);
      lerpRgb(currentPrimaryRef.current, targetPrimaryRef.current, mix);
      lerpRgb(currentSecondaryRef.current, targetSecondaryRef.current, mix);

      paint();
      if (!document.hidden && !prefersReducedMotion()) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const syncMotion = () => {
      if (document.hidden || prefersReducedMotion()) {
        stopLoop();
        currentPrimaryRef.current = [...targetPrimaryRef.current];
        currentSecondaryRef.current = [...targetSecondaryRef.current];
        pointer.active = false;
        paint();
        return;
      }
      if (!rafId) {
        lastTs = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    };

    const stage = host.parentElement;
    const onPointerMove = (event: PointerEvent) => {
      if (prefersReducedMotion()) return;
      const rect = host.getBoundingClientRect();
      pointer.x = event.clientX - rect.left;
      pointer.y = event.clientY - rect.top;
      pointer.active = true;
    };
    const onPointerLeave = () => {
      pointer.active = false;
    };

    paint();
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

  // Re-paint immediately on bot switch when the animation loop is paused for reduced motion.
  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas || !prefersReducedMotion()) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rect = host.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 4) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const primary = parseHexRgb(primaryHex, LIGHT_EDGE_FALLBACK);
    const secondary = parseHexRgb(secondaryHex, LIGHT_COMPANION_FALLBACK);
    currentPrimaryRef.current = primary;
    currentSecondaryRef.current = secondary;
    drawCausticsFrame(ctx, rect.width, rect.height, STATIC_TIME, primary, secondary, isDarkSkin());
  }, [primaryHex, secondaryHex]);

  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      data-home-wallpaper=""
      className="home-caustics-backdrop pointer-events-none absolute inset-0 z-0 select-none overflow-hidden"
    >
      <canvas ref={canvasRef} data-home-caustics="" className="block h-full w-full" />
    </div>
  );
}
