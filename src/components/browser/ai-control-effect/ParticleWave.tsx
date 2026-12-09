import { useEffect, useRef } from "react";
import "./ai-control-effect.css";

export interface ParticleWaveProps {
  className?: string;
  showGlow?: boolean;
  /** Render inside a positioned container instead of fixed to the full window viewport. */
  contained?: boolean;
}

const RIM_LAYERS = 18;
const RIM_OUTER_INWARD = -32;
const RIM_RETREATED_INWARD = -18;
const RIM_FADE_DEPTH = 48;

export interface RimSample {
  along: number;
  depth: number;
}

export interface RimFrame {
  cornerPresence: [number, number, number, number];
  sides: [RimSample[], RimSample[], RimSample[], RimSample[]];
}

function ease(value: number): number {
  return value * value * (3 - 2 * value);
}

function createNoise(seed: number) {
  return (x: number, y: number): number => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = ease(x - ix);
    const fy = ease(y - iy);
    const hash = (a: number, b: number) => {
      const n = Math.sin(a * 127.1 + b * 311.7 + seed) * 43758.5453;
      return n - Math.floor(n);
    };
    const low = hash(ix, iy) * (1 - fx) + hash(ix + 1, iy) * fx;
    const high = hash(ix, iy + 1) * (1 - fx) + hash(ix + 1, iy + 1) * fx;
    return low * (1 - fy) + high * fy;
  };
}

export function computeRimFrame(width: number, height: number, time: number, seed: number): RimFrame {
  const noise = createNoise(seed);
  const maxDepth = Math.min(190, Math.min(width, height) * 0.28);
  const edgeTime = time * 0.42;
  const verticalBias = ease(noise(12.4, edgeTime * 0.82));
  const horizontalBias = ease(noise(53.7, edgeTime * 0.76 + 11));
  const verticalBudget = 0.62 + 0.38 * noise(89.2, edgeTime * 0.52 + 23);
  const horizontalBudget = 1.62 - verticalBudget;
  const edgeStrength = [
    (0.24 + 0.76 * verticalBias) * verticalBudget,
    (0.24 + 0.76 * horizontalBias) * horizontalBudget,
    (0.24 + 0.76 * (1 - verticalBias)) * verticalBudget,
    (0.24 + 0.76 * (1 - horizontalBias)) * horizontalBudget,
  ];

  const cornerPresence = [0, 1, 2, 3].map((corner) => {
    const rate = 0.52 + corner * 0.06;
    const raw =
      noise(17 + corner * 31, time * rate + corner * 13.7) * 0.78
      + noise(101 + corner * 19, time * (rate * 1.63) + 5.3) * 0.22;
    return ease(Math.max(0, Math.min(1, (raw - 0.48) / 0.34)));
  }) as [number, number, number, number];

  const sides: RimSample[][] = [];
  for (let side = 0; side < 4; side++) {
    const length = side % 2 === 0 ? width : height;
    const startCorner = side;
    const endCorner = (side + 1) % 4;
    const cornerSpan = Math.max(1, Math.min(210, length * 0.34));
    const profile: RimSample[] = [];
    for (let along = -32; along <= length + 32; along += 16) {
      const broad = noise(along / 260 + side * 29, edgeTime * 1.15 + side * 7);
      const detail = noise(along / 100 + side * 43, edgeTime * 1.75 + 40);
      const value = broad * 0.74 + detail * 0.26;
      const swell = ease(Math.max(0, Math.min(1, (value - 0.30) / 0.44)));

      const dStart = Math.max(0, along);
      const dEnd = Math.max(0, length - along);
      const wStart = Math.exp(-((dStart / cornerSpan) ** 2.4));
      const wEnd = Math.exp(-((dEnd / cornerSpan) ** 2.4));
      const wSum = wStart + wEnd;
      const cornerMix = Math.min(1, wSum);
      const cornerLevel = wSum > 0
        ? (wStart * cornerPresence[startCorner]! + wEnd * cornerPresence[endCorner]!) / Math.max(1, wSum)
        : 0;

      const edgeLevel = swell * edgeStrength[side]!;
      const amplitude = edgeLevel * (1 - cornerMix) + cornerLevel * (0.62 + 0.38 * swell) * cornerMix;
      const depth = amplitude > 0.01 ? maxDepth * amplitude : 0;
      profile.push({ along, depth });
    }
    sides.push(profile);
  }

  return {
    cornerPresence,
    sides: sides as [RimSample[], RimSample[], RimSample[], RimSample[]],
  };
}

function rimLayerInward(depth: number, fraction: number): number {
  if (depth <= 0) return RIM_RETREATED_INWARD;
  const retreat = (1 - Math.min(1, depth / RIM_FADE_DEPTH)) * 10 * (1 - fraction);
  return Math.max(RIM_RETREATED_INWARD, depth * fraction - retreat);
}

/** A transparent, viewport- or container-sized particle wave and soft blue edge glow. All pointer events pass through it. */
export default function ParticleWave({ className = "", showGlow = true, contained = false }: ParticleWaveProps) {
  const particlesRef = useRef<HTMLCanvasElement>(null);
  const glowRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const particles = particlesRef.current;
    const glow = glowRef.current;
    if (!particles) return;
    const rawCtx = particles.getContext("2d");
    const rawRim = showGlow ? glow?.getContext("2d") : null;
    const isCanvas2d = (context: CanvasRenderingContext2D | null | undefined): context is CanvasRenderingContext2D =>
      Boolean(
        context
        && typeof context.setTransform === "function"
        && typeof context.clearRect === "function"
        && typeof context.beginPath === "function"
        && typeof context.fill === "function",
      );
    if (!isCanvas2d(rawCtx)) return;
    const ctx = rawCtx;
    const rim = isCanvas2d(rawRim) ? rawRim : null;

    const motion = typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : null;
    const reducedMotion = () =>
      Boolean(motion?.matches) || document.documentElement.dataset.reducedMotion === "true";

    let width = 0;
    let height = 0;
    let frame = 0;
    let lastFrame = -Infinity;
    let elapsed = 0;
    let previousTime = 0;
    let points: Array<{ x: number; y: number; edge: number; radius: number; directionX: number; directionY: number }> = [];
    const buckets: number[][] = Array.from({ length: 20 }, () => []);

    const seed = Math.random() * 10000;

    function rimPoint(side: number, along: number, inward: number) {
      if (side === 0) return { x: along, y: inward };
      if (side === 1) return { x: width - inward, y: along };
      if (side === 2) return { x: width - along, y: height - inward };
      return { x: inward, y: height - along };
    }

    function paint(time: number) {
      if (!ctx || width <= 0 || height <= 0) return;
      ctx.clearRect(0, 0, width, height);
      rim?.clearRect(0, 0, width, height);

      if (rim) {
        const { sides } = computeRimFrame(width, height, time, seed);
        for (let layer = 0; layer < RIM_LAYERS; layer++) {
          const fraction = 1 - layer / RIM_LAYERS;
          rim.beginPath();
          for (let side = 0; side < 4; side++) {
            const length = side % 2 === 0 ? width : height;
            const profile = sides[side]!;
            let p = rimPoint(side, -32, RIM_OUTER_INWARD);
            rim.moveTo(p.x, p.y);
            p = rimPoint(side, length + 32, RIM_OUTER_INWARD);
            rim.lineTo(p.x, p.y);
            for (let i = profile.length - 1; i >= 0; i--) {
              const sample = profile[i]!;
              p = rimPoint(side, sample.along, rimLayerInward(sample.depth, fraction));
              rim.lineTo(p.x, p.y);
            }
            rim.closePath();
          }
          rim.fillStyle = `rgba(86, 158, 250, ${0.022 + (1 - fraction) * 0.022})`;
          rim.fill();
        }
      }

      for (const bucket of buckets) bucket.length = 0;
      const wavelength = Math.max(240, Math.min(420, Math.min(width, height) * 0.48));
      const speed = 165;
      const maxRadius = Math.max(1, Math.hypot(width / 2, height / 2));
      for (const p of points) {
        const phase = ((p.radius - time * speed) / wavelength) * Math.PI * 2;
        const swell = 0.5 + 0.32 * Math.sin(phase) + 0.18 * Math.sin(phase * 0.61 + 1.2);
        const crest = Math.pow(Math.max(0, swell), 1.3);
        const falloff = 1 - (0.28 * p.radius) / maxRadius;
        const wave = crest * falloff;
        const opacity = Math.min(0.62, 0.06 + wave * 0.50 + p.edge * 0.03);
        const index = Math.min(19, Math.floor((opacity / 0.64) * 20));
        const displacement = Math.sin(phase) * (1.1 + crest * 2.4) * falloff;
        buckets[index]!.push(
          p.x + p.directionX * displacement,
          p.y + p.directionY * displacement,
          1.5 + wave * 1.15,
        );
      }
      for (let i = 0; i < buckets.length; i++) {
        const bucket = buckets[i]!;
        if (bucket.length === 0) continue;
        ctx.fillStyle = `rgba(110, 175, 252, ${((i + 0.5) / 20) * 0.64})`;
        ctx.beginPath();
        for (let j = 0; j < bucket.length; j += 3) {
          const size = bucket[j + 2]!;
          ctx.rect(bucket[j]! - size / 2, bucket[j + 1]! - size / 2, size, size);
        }
        ctx.fill();
      }
    }

    function resize() {
      width = particles!.parentElement?.clientWidth || window.innerWidth;
      height = particles!.parentElement?.clientHeight || window.innerHeight;
      if (width <= 0 || height <= 0) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      particles!.width = Math.round(width * ratio);
      particles!.height = Math.round(height * ratio);
      ctx!.setTransform(ratio, 0, 0, ratio, 0, 0);
      if (glow && rim) {
        glow.width = Math.max(1, Math.ceil(width / 2));
        glow.height = Math.max(1, Math.ceil(height / 2));
        rim.setTransform(0.5, 0, 0, 0.5, 0, 0);
      }
      const spacing = Math.max(10, Math.sqrt((width * height) / 14000));
      points = [];
      for (let y = spacing / 2; y < height; y += spacing) {
        for (let x = spacing / 2; x < width; x += spacing) {
          const distance = Math.min(x, y, width - x, height - y);
          const dx = x - width / 2;
          const dy = y - height / 2;
          const radius = Math.hypot(dx, dy);
          points.push({
            x,
            y,
            edge: Math.exp(-distance / 110),
            radius,
            directionX: radius > 0 ? dx / radius : 0,
            directionY: radius > 0 ? dy / radius : 0,
          });
        }
      }
      paint(elapsed);
    }

    function animate(now: number) {
      if (document.hidden || reducedMotion()) {
        frame = 0;
        return;
      }
      if (now - lastFrame >= 1000 / 40) {
        if (previousTime) elapsed += Math.min((now - previousTime) / 1000, 0.08);
        previousTime = now;
        lastFrame = now;
        paint(elapsed);
      }
      frame = requestAnimationFrame(animate);
    }

    function resume() {
      cancelAnimationFrame(frame);
      frame = 0;
      previousTime = 0;
      lastFrame = -Infinity;
      if (!document.hidden && !reducedMotion()) frame = requestAnimationFrame(animate);
      else if (!document.hidden) paint(elapsed);
    }

    resize();
    resume();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(resize) : null;
    if (observer && particles.parentElement) observer.observe(particles.parentElement);
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", resume);
    motion?.addEventListener("change", resume);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", resume);
      motion?.removeEventListener("change", resume);
    };
  }, [showGlow]);

  return (
    <div
      className={`particle-wave ${contained ? "particle-wave--contained" : ""} ${className}`.trim()}
      aria-hidden="true"
      data-particle-wave
    >
      {showGlow && <canvas ref={glowRef} className="particle-wave-glow" />}
      <canvas ref={particlesRef} className="particle-wave-dots" />
    </div>
  );
}
