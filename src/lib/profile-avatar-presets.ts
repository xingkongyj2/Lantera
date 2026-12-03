import type { AvatarFocalLayout, AvatarPalette } from "@/components/tuanzi/avatar-orbs";

export const PROFILE_AVATAR_STORED_SIDE = 512;

export interface TimestampOrbAvatar {
  timestamp: number;
  palette: AvatarPalette;
  layoutIndex: number;
  previewUrl: string;
  svg: (size?: number) => string;
}

const FOCAL_LAYOUTS: readonly AvatarFocalLayout[] = [
  { angle: [14, 10, 86, 90], mid: [36, 41, -18], core: [43, 47, -15], deep: [46, 51], highlight: [23, 21], sheen: [30, 23] },
  { angle: [16, 12, 84, 88], mid: [40, 39, 12], core: [46, 44, 15], deep: [49, 47], highlight: [21, 23], sheen: [27, 25] },
  { angle: [22, 8, 78, 92], mid: [33, 43, -8], core: [39, 49, -10], deep: [41, 53], highlight: [25, 20], sheen: [33, 21] },
  { angle: [86, 10, 14, 90], mid: [28, 41, 18], core: [21, 47, 15], deep: [18, 51], highlight: [41, 21], sheen: [70, 23] },
];

function mixTimestamp(timestamp: number): number {
  let x = (Math.floor(timestamp) ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

function hslToHex(hue: number, saturation: number, lightness: number): string {
  const h = ((hue % 360) + 360) % 360;
  const s = Math.max(0, Math.min(100, saturation)) / 100;
  const l = Math.max(0, Math.min(100, lightness)) / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const hex = (channel: number) => Math.round((channel + m) * 255).toString(16).padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

/**
 * Generates a luminous, harmonious multi-stop glass orb palette deterministically from a timestamp.
 * Hue sweeps continuously across the spectrum while keeping pastel-porcelain shell luminance and rich jewel core saturation.
 */
export function timestampOrbPalette(timestamp: number): AvatarPalette {
  const seed = mixTimestamp(timestamp);
  const seed2 = mixTimestamp(seed ^ 0x517cc1b7);
  const primaryHue = (seed % 360 + (seed2 % 100) / 100) % 360;
  const shiftSign = (seed2 & 1) === 0 ? 1 : -1;
  const hueShift = shiftSign * (28 + ((seed >>> 9) % 34));
  const secondaryHue = (primaryHue + hueShift + 360) % 360;
  const deepHue = (primaryHue - shiftSign * (6 + ((seed >>> 17) % 10)) + 360) % 360;

  return {
    id: `ts-${Math.floor(timestamp)}`,
    name: `Orb ${Math.round(primaryHue)}°`,
    light: hslToHex(secondaryHue, 68, 96),
    base: hslToHex(secondaryHue, 66, 89),
    rim: hslToHex(secondaryHue, 74, 79),
    mid: hslToHex(secondaryHue, 84, 65),
    core: hslToHex(primaryHue, 85, 54),
    deep: hslToHex(deepHue, 82, 42),
  };
}

function buildOrbSvg(palette: AvatarPalette, layout: AvatarFocalLayout, uid: string, size: number): string {
  const [x1, y1, x2, y2] = layout.angle;
  const [mx, my, mRot] = layout.mid;
  const [cx, cy, cRot] = layout.core;
  const [dx, dy] = layout.deep;
  const [hx, hy] = layout.highlight;
  const [sx, sy] = layout.sheen;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64" fill="none">`,
    `<defs>`,
    `<clipPath id="cp-${uid}"><circle cx="32" cy="32" r="32"/></clipPath>`,
    `<filter id="bs-${uid}" x="-32" y="-32" width="128" height="128" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="7.5"/></filter>`,
    `<filter id="bc-${uid}" x="-32" y="-32" width="128" height="128" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="5.8"/></filter>`,
    `<linearGradient id="sh-${uid}" x1="${x1}%" y1="${y1}%" x2="${x2}%" y2="${y2}%">`,
    `<stop offset="0%" stop-color="${palette.base}"/>`,
    `<stop offset="48%" stop-color="${palette.light}"/>`,
    `<stop offset="100%" stop-color="${palette.base}"/>`,
    `</linearGradient>`,
    `<radialGradient id="fr-${uid}" cx="50%" cy="50%" r="50%">`,
    `<stop offset="0%" stop-color="${palette.rim}" stop-opacity="0"/>`,
    `<stop offset="76%" stop-color="${palette.rim}" stop-opacity="0"/>`,
    `<stop offset="92%" stop-color="${palette.rim}" stop-opacity="0.14"/>`,
    `<stop offset="100%" stop-color="${palette.rim}" stop-opacity="0.32"/>`,
    `</radialGradient>`,
    `<radialGradient id="sp-${uid}" cx="${sx}%" cy="${sy}%" r="42%">`,
    `<stop offset="0%" stop-color="#ffffff" stop-opacity="0.28"/>`,
    `<stop offset="48%" stop-color="#ffffff" stop-opacity="0.09"/>`,
    `<stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>`,
    `</radialGradient>`,
    `</defs>`,
    `<g clip-path="url(#cp-${uid})">`,
    `<rect width="64" height="64" fill="url(#sh-${uid})"/>`,
    `<circle cx="32" cy="32" r="32" fill="url(#fr-${uid})"/>`,
    `<g filter="url(#bs-${uid})">`,
    `<ellipse cx="${hx}" cy="${hy}" rx="17" ry="14" transform="rotate(-30 ${hx} ${hy})" fill="${palette.light}" fill-opacity="0.92"/>`,
    `<ellipse cx="${hx}" cy="${hy}" rx="10" ry="8.5" transform="rotate(-30 ${hx} ${hy})" fill="#ffffff" fill-opacity="0.36"/>`,
    `<ellipse cx="${mx}" cy="${my}" rx="20.5" ry="18.5" transform="rotate(${mRot} ${mx} ${my})" fill="${palette.mid}" fill-opacity="0.92"/>`,
    `</g>`,
    `<g filter="url(#bc-${uid})">`,
    `<ellipse cx="${cx}" cy="${cy}" rx="16.5" ry="15" transform="rotate(${cRot} ${cx} ${cy})" fill="${palette.core}" fill-opacity="0.92"/>`,
    `<ellipse cx="${dx}" cy="${dy}" rx="9.5" ry="9" fill="${palette.deep}" fill-opacity="0.48"/>`,
    `</g>`,
    `<circle cx="32" cy="32" r="32" fill="url(#sp-${uid})"/>`,
    `</g>`,
    `</svg>`,
  ].join("");
}

export function createTimestampOrbAvatar(timestamp: number = Date.now()): TimestampOrbAvatar {
  const safeTs = Number.isFinite(timestamp) ? Math.floor(timestamp) : Date.now();
  const palette = timestampOrbPalette(safeTs);
  const layoutIndex = (mixTimestamp(safeTs) >>> 12) % FOCAL_LAYOUTS.length;
  const layout = FOCAL_LAYOUTS[layoutIndex]!;
  const uid = `${palette.id}-${layoutIndex}`;
  const svg = (size = PROFILE_AVATAR_STORED_SIDE) => buildOrbSvg(palette, layout, uid, size);
  const previewUrl = `data:image/svg+xml;utf8,${encodeURIComponent(svg(256))}`;
  return { timestamp: safeTs, palette, layoutIndex, previewUrl, svg };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("avatar-image-load-failed"));
    image.src = src;
  });
}

async function canvasToAvatarFile(canvas: HTMLCanvasElement, name: string): Promise<File> {
  const webp = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.92));
  if (webp) return new File([webp], `${name}.webp`, { type: "image/webp" });
  const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!png) throw new Error("avatar-encode-failed");
  return new File([png], `${name}.png`, { type: "image/png" });
}

/** Rasterizes a timestamp-generated glass orb SVG into a crisp 512px WebP uploadable to /api/attachments. */
export async function renderTimestampOrbFile(orb: TimestampOrbAvatar): Promise<File> {
  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(orb.svg(PROFILE_AVATAR_STORED_SIDE))}`;
  const image = await loadImage(src);
  const canvas = document.createElement("canvas");
  canvas.width = PROFILE_AVATAR_STORED_SIDE;
  canvas.height = PROFILE_AVATAR_STORED_SIDE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas-unavailable");
  ctx.drawImage(image, 0, 0, PROFILE_AVATAR_STORED_SIDE, PROFILE_AVATAR_STORED_SIDE);
  return canvasToAvatarFile(canvas, "profile-orb");
}

/** Crops an uploaded user photo around its center with the requested zoom factor, stripping EXIF metadata. */
export async function cropPhotoToAvatarFile(file: File, zoom: number): Promise<File> {
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    if (image.naturalWidth <= 0 || image.naturalHeight <= 0) throw new Error("invalid-image");
    const side = Math.min(image.naturalWidth, image.naturalHeight) / Math.max(1, zoom);
    const canvas = document.createElement("canvas");
    canvas.width = PROFILE_AVATAR_STORED_SIDE;
    canvas.height = PROFILE_AVATAR_STORED_SIDE;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas-unavailable");
    ctx.drawImage(
      image,
      (image.naturalWidth - side) / 2,
      (image.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      PROFILE_AVATAR_STORED_SIDE,
      PROFILE_AVATAR_STORED_SIDE,
    );
    return await canvasToAvatarFile(canvas, "profile-photo");
  } finally {
    URL.revokeObjectURL(url);
  }
}
