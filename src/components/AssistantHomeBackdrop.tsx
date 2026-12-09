import { useEffect, useRef } from "react";
import type { AssistantBackdropStyle } from "@/lib/assistant-backdrop";

export interface BackdropPointer {
  x: number;
  y: number;
  nx: number;
  ny: number;
  active: boolean;
}

const STATIC_TIME = 3.2;

let grainLightCanvas: HTMLCanvasElement | null = null;
let grainDarkCanvas: HTMLCanvasElement | null = null;

function getPaperGrainCanvas(dark: boolean): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  if (!dark && grainLightCanvas) return grainLightCanvas;
  if (dark && grainDarkCanvas) return grainDarkCanvas;

  const canvas = document.createElement("canvas");
  canvas.width = 160;
  canvas.height = 160;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const image = ctx.createImageData(160, 160);
  const data = image.data;
  let seed = dark ? 918273 : 135791;
  for (let i = 0; i < data.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const v = (seed >>> 24) & 255;
    if (dark) {
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
      data[i + 3] = Math.round((v / 255) * 11);
    } else {
      data[i] = 70;
      data[i + 1] = 60;
      data[i + 2] = 48;
      data[i + 3] = Math.round((v / 255) * 10);
    }
  }
  ctx.putImageData(image, 0, 0);
  if (dark) grainDarkCanvas = canvas;
  else grainLightCanvas = canvas;
  return canvas;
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

function drawContours(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  dark: boolean,
  ptr: BackdropPointer,
): void {
  const count = 11;
  const steps = 64;

  const drawBundle = (baseYFrac: number, ampScale: number, dir: number, opacityMul: number, isUpper: boolean) => {
    let prevPts: Array<[number, number]> | null = null;
    for (let i = 0; i < count; i += 1) {
      const frac = i / (count - 1);
      const pts: Array<[number, number]> = [];
      const spread = (frac - 0.5) * h * (isUpper ? 0.24 : 0.34);

      for (let s = 0; s <= steps; s += 1) {
        const u = s / steps;
        const x = -24 + u * (w + 48);
        const wave1 = Math.sin(u * Math.PI * 2.1 + t * 0.32 * dir + frac * 1.35) * h * 0.042 * ampScale;
        const wave2 = Math.cos(u * Math.PI * 3.4 - t * 0.21 * dir + frac * 2.1) * h * 0.018 * ampScale;
        const tilt = (u - 0.5) * h * (isUpper ? -0.14 : 0.12);
        let y = h * baseYFrac + spread + tilt + wave1 + wave2;

        if (ptr.active) {
          const dx = x - ptr.x;
          const dy = y - ptr.y;
          const dist = Math.hypot(dx, dy);
          const reach = 190;
          if (dist < reach) {
            const influence = (1 - dist / reach) ** 2;
            y += (dy >= 0 ? 1 : -1) * influence * 14;
          }
        }
        pts.push([x, y]);
      }

      if (prevPts) {
        ctx.beginPath();
        ctx.moveTo(prevPts[0][0], prevPts[0][1]);
        for (let k = 1; k < prevPts.length; k += 1) ctx.lineTo(prevPts[k][0], prevPts[k][1]);
        for (let k = pts.length - 1; k >= 0; k -= 1) ctx.lineTo(pts[k][0], pts[k][1]);
        ctx.closePath();
        const bandAlpha = (0.013 + 0.008 * Math.sin(frac * Math.PI)) * opacityMul;
        ctx.fillStyle = dark
          ? `rgba(220, 226, 236, ${bandAlpha * 0.7})`
          : `rgba(145, 134, 118, ${bandAlpha * 1.4})`;
        ctx.fill();
      }

      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length; k += 1) ctx.lineTo(pts[k][0], pts[k][1]);
      const lineAlpha = (0.055 + 0.075 * Math.sin(frac * Math.PI)) * opacityMul;
      ctx.strokeStyle = dark
        ? `rgba(245, 245, 245, ${lineAlpha * 0.95})`
        : `rgba(60, 54, 46, ${lineAlpha * 1.05})`;
      ctx.lineWidth = i === Math.floor(count / 2) ? 1.15 : 0.85;
      ctx.stroke();

      prevPts = pts;
    }
  };

  drawBundle(0.84, 1.0, 1, 1.0, false);
  drawBundle(0.11, 0.75, -0.8, 0.58, true);

  const clearMask = ctx.createRadialGradient(
    w * 0.5,
    h * 0.46,
    Math.min(w, h) * 0.14,
    w * 0.5,
    h * 0.46,
    Math.max(w, h) * 0.52,
  );
  if (dark) {
    clearMask.addColorStop(0, "rgba(18, 18, 18, 0.95)");
    clearMask.addColorStop(0.55, "rgba(18, 18, 18, 0.55)");
    clearMask.addColorStop(1, "rgba(18, 18, 18, 0)");
  } else {
    clearMask.addColorStop(0, "rgba(253, 253, 252, 0.96)");
    clearMask.addColorStop(0.55, "rgba(253, 253, 252, 0.58)");
    clearMask.addColorStop(1, "rgba(253, 253, 252, 0)");
  }
  ctx.fillStyle = clearMask;
  ctx.fillRect(0, 0, w, h);
}

function drawInkWash(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  dark: boolean,
  ptr: BackdropPointer,
): void {
  const px = ptr.active ? (ptr.nx - 0.5) * 16 : 0;
  const py = ptr.active ? (ptr.ny - 0.5) * 12 : 0;

  const clouds = dark
    ? [
        { bx: 0.24, by: 0.18, r: 0.48, sx: 0.08, sy: 0.05, sp: 0.19, ph: 0.0, col: [98, 112, 138], a: 0.16 },
        { bx: 0.78, by: 0.24, r: 0.44, sx: 0.07, sy: 0.06, sp: 0.15, ph: 2.1, col: [122, 108, 96], a: 0.14 },
        { bx: 0.52, by: 0.92, r: 0.52, sx: 0.09, sy: 0.04, sp: 0.17, ph: 4.0, col: [84, 96, 112], a: 0.14 },
      ]
    : [
        { bx: 0.2, by: 0.16, r: 0.48, sx: 0.08, sy: 0.05, sp: 0.19, ph: 0.0, col: [214, 198, 178], a: 0.42 },
        { bx: 0.82, by: 0.22, r: 0.44, sx: 0.07, sy: 0.06, sp: 0.15, ph: 2.1, col: [194, 206, 204], a: 0.38 },
        { bx: 0.5, by: 0.94, r: 0.5, sx: 0.09, sy: 0.04, sp: 0.17, ph: 4.0, col: [212, 202, 190], a: 0.34 },
      ];

  for (const c of clouds) {
    const cx = w * (c.bx + Math.sin(t * c.sp + c.ph) * c.sx) + px;
    const cy = h * (c.by + Math.cos(t * c.sp * 0.85 + c.ph) * c.sy) + py;
    const rad = Math.max(w, h) * c.r;
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    grad.addColorStop(0, `rgba(${c.col[0]}, ${c.col[1]}, ${c.col[2]}, ${c.a})`);
    grad.addColorStop(0.45, `rgba(${c.col[0]}, ${c.col[1]}, ${c.col[2]}, ${c.a * 0.42})`);
    grad.addColorStop(1, `rgba(${c.col[0]}, ${c.col[1]}, ${c.col[2]}, 0)`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }

  const grain = getPaperGrainCanvas(dark);
  const pattern = grain ? ctx.createPattern(grain, "repeat") : null;
  if (pattern) {
    ctx.save();
    ctx.globalAlpha = dark ? 0.65 : 0.85;
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}

function drawDotWave(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  dark: boolean,
  ptr: BackdropPointer,
): void {
  const spacing = 26;
  const cols = Math.ceil(w / spacing) + 1;
  const rows = Math.ceil(h / spacing) + 1;
  const offsetX = (w - (cols - 1) * spacing) * 0.5;
  const offsetY = (h - (rows - 1) * spacing) * 0.5;

  const waveCenter = ((t * 0.11) % 1.8) - 0.35;
  const cx = w * 0.5;
  const cy = h * 0.47;

  for (let r = 0; r < rows; r += 1) {
    const y0 = offsetY + r * spacing;
    for (let c = 0; c < cols; c += 1) {
      const x0 = offsetX + c * spacing;
      const nx = (x0 - cx) / (w * 0.5);
      const ny = (y0 - cy) / (h * 0.5);
      const distFromCenter = Math.hypot(nx * 0.92, ny * 1.05);

      const centerClear = Math.min(1, Math.max(0.14, (distFromCenter - 0.32) / 0.48));
      const edgeSoft = Math.min(1, Math.max(0, 1.32 - distFromCenter * 0.58));
      const spatial = centerClear * edgeSoft;
      if (spatial <= 0.02) continue;

      const diagPos = (x0 / w) * 0.65 + (y0 / h) * 0.35;
      const dWave = Math.abs(diagPos - waveCenter);
      const waveGlow = Math.exp(-(dWave * dWave) / 0.016);

      let ptrGlow = 0;
      let nudgeX = 0;
      let nudgeY = 0;
      if (ptr.active) {
        const dx = x0 - ptr.x;
        const dy = y0 - ptr.y;
        const pd = Math.hypot(dx, dy);
        const reach = 135;
        if (pd < reach && pd > 0.5) {
          const k = (1 - pd / reach) ** 2;
          ptrGlow = k;
          nudgeX = (dx / pd) * k * 2.2;
          nudgeY = (dy / pd) * k * 2.2;
        }
      }

      const baseAlpha = (dark ? 0.085 : 0.095) * spatial;
      const boostAlpha = (waveGlow * (dark ? 0.16 : 0.15) + ptrGlow * (dark ? 0.22 : 0.2)) * (0.45 + 0.55 * spatial);
      const alpha = Math.min(0.45, baseAlpha + boostAlpha);
      const radius = 0.95 + waveGlow * 0.65 + ptrGlow * 0.75;

      ctx.fillStyle = dark ? `rgba(245, 245, 245, ${alpha})` : `rgba(28, 25, 22, ${alpha})`;
      ctx.beginPath();
      ctx.arc(x0 + nudgeX, y0 + nudgeY, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawHorizon(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  dark: boolean,
  ptr: BackdropPointer,
): void {
  const px = ptr.active ? (ptr.nx - 0.5) * 10 : 0;
  const py = ptr.active ? (ptr.ny - 0.5) * 6 : 0;

  const radius = Math.max(w * 0.78, h * 0.98);
  const cx = w * 0.5 + px * 0.4;
  const apexY = h * 0.155 + py * 0.35;
  const cy = apexY + radius;
  const breath = 0.86 + 0.14 * Math.sin(t * 0.42);

  const aura = ctx.createRadialGradient(cx, apexY + 24, 0, cx, apexY + 40, w * 0.58);
  if (dark) {
    aura.addColorStop(0, `rgba(220, 230, 248, ${0.08 * breath})`);
    aura.addColorStop(0.42, `rgba(180, 196, 224, ${0.032 * breath})`);
    aura.addColorStop(1, "rgba(180, 196, 224, 0)");
  } else {
    aura.addColorStop(0, `rgba(224, 206, 182, ${0.28 * breath})`);
    aura.addColorStop(0.45, `rgba(218, 206, 190, ${0.1 * breath})`);
    aura.addColorStop(1, "rgba(218, 206, 190, 0)");
  }
  ctx.fillStyle = aura;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, Math.PI * 1.18, Math.PI * 1.82);
  ctx.lineTo(w + 20, h + 20);
  ctx.lineTo(-20, h + 20);
  ctx.closePath();
  const domeFill = ctx.createLinearGradient(0, apexY, 0, apexY + h * 0.42);
  if (dark) {
    domeFill.addColorStop(0, "rgba(255, 255, 255, 0.028)");
    domeFill.addColorStop(1, "rgba(255, 255, 255, 0)");
  } else {
    domeFill.addColorStop(0, "rgba(170, 158, 142, 0.055)");
    domeFill.addColorStop(1, "rgba(170, 158, 142, 0)");
  }
  ctx.fillStyle = domeFill;
  ctx.fill();
  ctx.restore();

  const span = Math.asin(Math.min(0.95, (w * 0.56) / radius));
  const startAng = -Math.PI / 2 - span;
  const endAng = -Math.PI / 2 + span;

  const arcGrad = ctx.createLinearGradient(w * 0.04, 0, w * 0.96, 0);
  if (dark) {
    arcGrad.addColorStop(0, "rgba(245, 245, 245, 0)");
    arcGrad.addColorStop(0.25, "rgba(245, 245, 245, 0.11)");
    arcGrad.addColorStop(0.5, "rgba(245, 245, 245, 0.22)");
    arcGrad.addColorStop(0.75, "rgba(245, 245, 245, 0.11)");
    arcGrad.addColorStop(1, "rgba(245, 245, 245, 0)");
  } else {
    arcGrad.addColorStop(0, "rgba(30, 26, 22, 0)");
    arcGrad.addColorStop(0.25, "rgba(30, 26, 22, 0.08)");
    arcGrad.addColorStop(0.5, "rgba(30, 26, 22, 0.16)");
    arcGrad.addColorStop(0.75, "rgba(30, 26, 22, 0.08)");
    arcGrad.addColorStop(1, "rgba(30, 26, 22, 0)");
  }
  ctx.beginPath();
  ctx.arc(cx, cy, radius, startAng, endAng);
  ctx.strokeStyle = arcGrad;
  ctx.lineWidth = 1.05;
  ctx.stroke();

  const innerGrad = ctx.createLinearGradient(w * 0.14, 0, w * 0.86, 0);
  const innerA = dark ? 0.065 : 0.055;
  innerGrad.addColorStop(0, dark ? "rgba(245, 245, 245, 0)" : "rgba(30, 26, 22, 0)");
  innerGrad.addColorStop(0.5, dark ? `rgba(245, 245, 245, ${innerA})` : `rgba(30, 26, 22, ${innerA})`);
  innerGrad.addColorStop(1, dark ? "rgba(245, 245, 245, 0)" : "rgba(30, 26, 22, 0)");
  ctx.beginPath();
  ctx.arc(cx, cy, radius - 18, startAng * 0.94 - Math.PI * 0.03, endAng * 0.94 - Math.PI * 0.03);
  ctx.strokeStyle = innerGrad;
  ctx.lineWidth = 0.75;
  ctx.stroke();

  const phase = (t * 0.075) % 1;
  const eased = phase < 0.5 ? 2 * phase * phase : 1 - ((-2 * phase + 2) ** 2) / 2;
  const shimmerAng = startAng + (endAng - startAng) * (0.08 + eased * 0.84);
  const shimmerHalf = span * 0.16;
  const fadeEnds = Math.sin(phase * Math.PI);

  const sx1 = cx + Math.cos(shimmerAng - shimmerHalf) * radius;
  const sy1 = cy + Math.sin(shimmerAng - shimmerHalf) * radius;
  const sx2 = cx + Math.cos(shimmerAng + shimmerHalf) * radius;
  const sy2 = cy + Math.sin(shimmerAng + shimmerHalf) * radius;
  const smx = cx + Math.cos(shimmerAng) * radius;
  const smy = cy + Math.sin(shimmerAng) * radius;

  const sGrad = ctx.createLinearGradient(sx1, sy1, sx2, sy2);
  if (dark) {
    sGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
    sGrad.addColorStop(0.5, `rgba(255, 255, 255, ${0.52 * fadeEnds})`);
    sGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
  } else {
    sGrad.addColorStop(0, "rgba(130, 108, 82, 0)");
    sGrad.addColorStop(0.5, `rgba(96, 82, 64, ${0.34 * fadeEnds})`);
    sGrad.addColorStop(1, "rgba(130, 108, 82, 0)");
  }
  ctx.beginPath();
  ctx.arc(cx, cy, radius, shimmerAng - shimmerHalf, shimmerAng + shimmerHalf);
  ctx.strokeStyle = sGrad;
  ctx.lineWidth = 1.6;
  ctx.lineCap = "round";
  ctx.stroke();

  const halo = ctx.createRadialGradient(smx, smy, 0, smx, smy, 26);
  if (dark) {
    halo.addColorStop(0, `rgba(245, 248, 255, ${0.22 * fadeEnds})`);
    halo.addColorStop(1, "rgba(245, 248, 255, 0)");
  } else {
    halo.addColorStop(0, `rgba(176, 152, 122, ${0.18 * fadeEnds})`);
    halo.addColorStop(1, "rgba(176, 152, 122, 0)");
  }
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(smx, smy, 26, 0, Math.PI * 2);
  ctx.fill();
}

export function drawAssistantBackdropFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  simTime: number,
  style: AssistantBackdropStyle,
  dark: boolean,
  pointer: BackdropPointer = { x: 0, y: 0, nx: 0.5, ny: 0.5, active: false },
): void {
  ctx.clearRect(0, 0, width, height);
  switch (style) {
    case "contours":
      drawContours(ctx, width, height, simTime, dark, pointer);
      return;
    case "inkwash":
      drawInkWash(ctx, width, height, simTime, dark, pointer);
      return;
    case "dotwave":
      drawDotWave(ctx, width, height, simTime, dark, pointer);
      return;
    case "horizon":
      drawHorizon(ctx, width, height, simTime, dark, pointer);
      return;
  }
}

export function AssistantHomeBackdrop({ style }: { style: AssistantBackdropStyle }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const styleRef = useRef<AssistantBackdropStyle>(style);

  useEffect(() => {
    styleRef.current = style;
  }, [style]);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const pointer: BackdropPointer = { x: 0, y: 0, nx: 0.5, ny: 0.5, active: false };
    const target = { x: 0, y: 0, nx: 0.5, ny: 0.5 };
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
      drawAssistantBackdropFrame(ctx, width, height, simTime, styleRef.current, isDarkSkin(), pointer);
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

      const k = Math.min(1, dt * 6);
      pointer.x += (target.x - pointer.x) * k;
      pointer.y += (target.y - pointer.y) * k;
      pointer.nx += (target.nx - pointer.nx) * k;
      pointer.ny += (target.ny - pointer.ny) * k;

      paint();
      if (!document.hidden && !prefersReducedMotion()) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const syncMotion = () => {
      if (document.hidden || prefersReducedMotion()) {
        stopLoop();
        pointer.active = false;
        pointer.nx = 0.5;
        pointer.ny = 0.5;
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
      if (rect.width < 4 || rect.height < 4) return;
      target.x = event.clientX - rect.left;
      target.y = event.clientY - rect.top;
      target.nx = Math.max(0, Math.min(1, target.x / rect.width));
      target.ny = Math.max(0, Math.min(1, target.y / rect.height));
      if (!pointer.active) {
        pointer.x = target.x;
        pointer.y = target.y;
        pointer.nx = target.nx;
        pointer.ny = target.ny;
      }
      pointer.active = true;
    };
    const onPointerLeave = () => {
      pointer.active = false;
      target.nx = 0.5;
      target.ny = 0.5;
    };

    paint();
    syncMotion();

    stage?.addEventListener("pointermove", onPointerMove, { passive: true });
    stage?.addEventListener("pointerleave", onPointerLeave, { passive: true });

    const resizeObserver = typeof ResizeObserver !== "undefined" ? new ResizeObserver(paint) : null;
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
    drawAssistantBackdropFrame(ctx, rect.width, rect.height, STATIC_TIME, style, isDarkSkin());
  }, [style]);

  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      data-home-wallpaper={style}
      className="pointer-events-none absolute inset-0 z-0 select-none overflow-hidden"
    >
      <canvas ref={canvasRef} data-home-backdrop={style} className="block h-full w-full" />
    </div>
  );
}
